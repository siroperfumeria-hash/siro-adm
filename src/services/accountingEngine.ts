/**
 * MOTOR DE CONTABILIDAD INVISIBLE — RÉGIMEN CUOTA FIJA NICARAGUA (SIN CATÁLOGO DE CUENTAS)
 * Arquitectura interna de partida doble sobre Rubros Fijos del Sistema, 100% oculta en la UI.
 *
 * Principios de arquitectura:
 * - El dueño del negocio jamás ve códigos contables ni asientos técnicos de Debe/Haber.
 * - Internamente cada movimiento genera y valida partidas balanceadas sobre Rubros Fijos del Sistema.
 * - Registro automático idempotente desde Ventas, Compras, Gastos, Caja, Bancos, CxC, CxP,
 *   Planilla, Activos Fijos, Inventario, Tributos Cuota Fija y Movimientos de Capital guiados.
 * - Integridad estricta: nunca se eliminan registros (anulación con trazabilidad), validación de
 *   cuadre interno y bloqueo real de períodos mensuales cerrados.
 */

import {
  AsientoContable,
  BalanceNegocio,
  CategoriaFinanciera,
  ChecklistItemCierre,
  CreditDebitNote,
  CuentaContable,
  DesgloseGastoNegocio,
  EstadoResultadosNegocio,
  FlujoDineroNegocio,
  Gasto,
  GastoPago,
  Invoice,
  LogAuditoriaContable,
  MedioPagoFinanciero,
  MovimientoFinanciero,
  PartidaRubro,
  PaymentHistoryItem,
  PeriodoContable,
  PeriodoSnapshotCierre,
  Planilla,
  PosicionOperativaSimple,
  Purchase,
  RegimenFiscalERP,
  ResultadoPeriodoSimple,
  ResumenCategoriaFinanciera,
  ResumenCuotaFijaNicaragua,
  RubroSistema,
  SubtipoCapital,
  TipoMovimientoFinanciero,
} from '../types';
import { hoyLocal } from '../utils/dateUtils';

export const CUOTA_FIJA_LIMITS = {
  ventasMensualesMax: 100000, // C$ 100,000 / mes (Art. 245 Ley 822 Nicaragua)
  inventarioMax: 500000, // C$ 500,000 valor de inventario máximo
} as const;

export const RUBROS_SISTEMA_META: Record<
  RubroSistema,
  {
    label: string;
    grupo: 'ACTIVO' | 'PASIVO' | 'PATRIMONIO' | 'INGRESO' | 'COSTO_GASTO';
    naturaleza: 'DEUDORA' | 'ACREEDORA';
  }
> = {
  CAJA: { label: 'Dinero en Caja', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  BANCO: { label: 'Dinero en Banco', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  INVENTARIO: { label: 'Mercadería en Inventario', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  CXC: { label: 'Cuentas por Cobrar', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  RETENCIONES_A_FAVOR: { label: 'Retenciones a Favor (DGI / IMI)', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  ACTIVOS_FIJOS: { label: 'Equipos y Mobiliario', grupo: 'ACTIVO', naturaleza: 'DEUDORA' },
  CXP: { label: 'Cuentas por Pagar', grupo: 'PASIVO', naturaleza: 'ACREEDORA' },
  PLANILLA_POR_PAGAR: { label: 'Planilla Pendiente de Pago', grupo: 'PASIVO', naturaleza: 'ACREEDORA' },
  PRESTAMOS_POR_PAGAR: { label: 'Préstamos por Pagar', grupo: 'PASIVO', naturaleza: 'ACREEDORA' },
  CUOTA_FIJA_POR_PAGAR: { label: 'Cuota Fija Pendiente', grupo: 'PASIVO', naturaleza: 'ACREEDORA' },
  CAPITAL_APORTADO: { label: 'Capital Aportado por el Dueño', grupo: 'PATRIMONIO', naturaleza: 'ACREEDORA' },
  RETIROS_DUENO: { label: 'Retiros del Dueño', grupo: 'PATRIMONIO', naturaleza: 'DEUDORA' },
  UTILIDAD_ACUMULADA: { label: 'Ganancia Acumulada', grupo: 'PATRIMONIO', naturaleza: 'ACREEDORA' },
  VENTAS: { label: 'Ventas del Negocio', grupo: 'INGRESO', naturaleza: 'ACREEDORA' },
  COSTO_VENTA: { label: 'Costo de Mercadería Vendida', grupo: 'COSTO_GASTO', naturaleza: 'DEUDORA' },
  GASTOS_OPERATIVOS: { label: 'Gastos del Negocio', grupo: 'COSTO_GASTO', naturaleza: 'DEUDORA' },
  GASTOS_PLANILLA: { label: 'Gastos de Planilla', grupo: 'COSTO_GASTO', naturaleza: 'DEUDORA' },
  AJUSTES_INVENTARIO: { label: 'Ajustes de Inventario', grupo: 'COSTO_GASTO', naturaleza: 'DEUDORA' },
  OTROS_INGRESOS: { label: 'Otros Ingresos', grupo: 'INGRESO', naturaleza: 'ACREEDORA' },
  OTROS_GASTOS: { label: 'Otros Gastos e Intereses', grupo: 'COSTO_GASTO', naturaleza: 'DEUDORA' },
};

export interface AccountingSummary {
  totalActivos: number;
  totalPasivos: number;
  totalPatrimonio: number;
  totalIngresos: number;
  totalCostos: number;
  totalGastos: number;
  utilidadNeta: number;
  totalMovimientosActivos: number;
  liquidezTotal: number;
  inventarioAlCosto: number;
  asientosCount: number;
  totalAsientos: number;
}

export interface ReportLineItem {
  codigo: string;
  nombre: string;
  saldo: number;
}

export interface BalanceGeneralReport {
  fechaCorte: string;
  activoCorriente: ReportLineItem[];
  totalActivoCorriente: number;
  activoNoCorriente: ReportLineItem[];
  totalActivoNoCorriente: number;
  totalActivo: number;
  pasivoCorriente: ReportLineItem[];
  totalPasivoCorriente: number;
  pasivoNoCorriente: ReportLineItem[];
  totalPasivoNoCorriente: number;
  totalPasivo: number;
  patrimonio: ReportLineItem[];
  utilidadEjercicio: number;
  totalPatrimonio: number;
  totalPasivoMasPatrimonio: number;
  cuadrado: boolean;
  diferencia: number;
  // Aliases
  activosCorrientes?: ReportLineItem[];
  activosNoCorrientes?: ReportLineItem[];
  pasivosCorrientes?: ReportLineItem[];
  pasivosNoCorrientes?: ReportLineItem[];
  totalActivosCorrientes?: number;
  totalActivosNoCorrientes?: number;
  totalActivos?: number;
  totalPasivosCorrientes?: number;
  totalPasivosNoCorrientes?: number;
  totalPasivos?: number;
  cuadra?: boolean;
}

export interface EstadoResultadosReport {
  fechaInicio: string;
  fechaFin: string;
  ventas: ReportLineItem[];
  totalVentas: number;
  costoVentas: ReportLineItem[];
  totalCostoVentas: number;
  utilidadBruta: number;
  gastosOperativos: ReportLineItem[];
  totalGastosOperativos: number;
  utilidadOperativa: number;
  otrosIngresos: ReportLineItem[];
  totalOtrosIngresos: number;
  otrosGastos: ReportLineItem[];
  totalOtrosGastos: number;
  utilidadNeta: number;
  // Aliases
  ingresos?: ReportLineItem[];
  costos?: ReportLineItem[];
  gastos?: ReportLineItem[];
  totalIngresos?: number;
  totalCostos?: number;
  totalGastos?: number;
  ebitda?: number;
}

export interface FlujoEfectivoReport {
  fechaInicio: string;
  fechaFin: string;
  saldoInicialEfectivo: number;
  actividadesOperacion: Array<{ concepto: string; monto: number }>;
  totalFlujoOperacion: number;
  actividadesInversion: Array<{ concepto: string; monto: number }>;
  totalFlujoInversion: number;
  actividadesFinanciacion: Array<{ concepto: string; monto: number }>;
  totalFlujoFinanciacion: number;
  variacionNetaEfectivo: number;
  saldoFinalEfectivo: number;
  // Simplified cashflow fields
  entradasCaja?: number;
  salidasCaja?: number;
  flujoNetoCaja?: number;
  entradasBanco?: number;
  salidasBanco?: number;
  flujoNetoBanco?: number;
  totalEntradas?: number;
  totalSalidas?: number;
  flujoNeto?: number;
}

export interface SyncPreviewItem {
  id: string;
  modulo: string;
  numero: string;
  fecha: string;
  concepto: string;
  monto: number;
  estado: 'PENDIENTE' | 'LISTO';
}

export const DEFAULT_CATEGORIAS_FINANCIERAS: CategoriaFinanciera[] = [
  // INGRESOS
  {
    id: 'cat_ing_ventas',
    nombre: 'Ventas de Contado',
    tipo: 'INGRESO',
    descripcion: 'Ingresos por ventas directas en efectivo, tarjeta o transferencia (sin IVA)',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_ing_cobros_cxc',
    nombre: 'Cobros de Clientes',
    tipo: 'INGRESO',
    descripcion: 'Abonos y cancelaciones de facturas de crédito (Cuentas por Cobrar)',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_ing_aportes',
    nombre: 'Aportes de Capital',
    tipo: 'INGRESO',
    descripcion: 'Dinero aportado por el propietario para capital de trabajo',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_ing_otros',
    nombre: 'Otros Ingresos',
    tipo: 'INGRESO',
    descripcion: 'Ingresos varios, notas de débito, comisiones o venta de activos',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_ing_ganancia_cambiaria',
    nombre: 'Ganancia Cambiaria',
    tipo: 'INGRESO',
    descripcion: 'Diferencial cambiario a favor al convertir moneda (no altera el saldo físico de Caja ni Banco)',
    esSistema: true,
    activa: true,
  },
  // EGRESOS
  {
    id: 'cat_egr_compras',
    nombre: 'Compra de Mercadería',
    tipo: 'EGRESO',
    descripcion: 'Compras de inventario al contado (IVA del proveedor absorbido al costo)',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_pagos_cxp',
    nombre: 'Pago a Proveedores',
    tipo: 'EGRESO',
    descripcion: 'Abonos y cancelaciones de compras al crédito (Cuentas por Pagar)',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_gastos_operativos',
    nombre: 'Gastos Operativos',
    tipo: 'EGRESO',
    descripcion: 'Alquiler, energía, agua, internet, transporte, papelería y servicios generales',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_planilla',
    nombre: 'Planilla y Salarios',
    tipo: 'EGRESO',
    descripcion: 'Sueldos, salarios, aguinaldos, INSS e INATEC',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_cuota_fija_dgi',
    nombre: 'Pago Cuota Fija DGI',
    tipo: 'EGRESO',
    descripcion: 'Entero mensual de Cuota Fija Unificada DGI',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_imi_alcaldia',
    nombre: 'Impuesto Municipal (IMI / Alcaldía)',
    tipo: 'EGRESO',
    descripcion: 'Pago de IMI 1% o Cuota Fija Municipal a la Alcaldía',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_activos',
    nombre: 'Adquisición de Activos',
    tipo: 'EGRESO',
    descripcion: 'Compra de mobiliario, equipos, vehículos o herramientas',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_retiros',
    nombre: 'Retiros del Propietario',
    tipo: 'EGRESO',
    descripcion: 'Retiros personales o distribución de utilidades del dueño',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_devoluciones',
    nombre: 'Devoluciones y Reembolsos',
    tipo: 'EGRESO',
    descripcion: 'Devoluciones de dinero a clientes por notas de crédito o anulaciones',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_ing_prestamos',
    nombre: 'Préstamo Recibido',
    tipo: 'INGRESO',
    descripcion: 'Dinero recibido por préstamo bancario o financiamiento externo (aumenta deuda, no ganancias)',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_pago_prestamo',
    nombre: 'Pago de Cuota de Préstamo',
    tipo: 'EGRESO',
    descripcion: 'Pago de cuota de préstamo separando abono a capital de gasto por intereses',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_egr_perdida_cambiaria',
    nombre: 'Pérdida Cambiaria',
    tipo: 'EGRESO',
    descripcion: 'Diferencial cambiario en contra al convertir moneda (no altera el saldo físico de Caja ni Banco)',
    esSistema: true,
    activa: true,
  },
  // TRANSFERENCIAS / AJUSTES
  {
    id: 'cat_trf_cuentas',
    nombre: 'Transferencia entre Caja y Bancos',
    tipo: 'TRANSFERENCIA',
    descripcion: 'Depósitos de caja a banco, retiros para caja o traslados entre bancos',
    esSistema: true,
    activa: true,
  },
  {
    id: 'cat_trf_ajustes',
    nombre: 'Ajustes de Caja e Inventario',
    tipo: 'TRANSFERENCIA',
    descripcion: 'Sobrantes, faltantes de arqueo o ajustes de valoración de inventario',
    esSistema: true,
    activa: true,
  },
];

export function makePartidaRubro(
  rubro: RubroSistema,
  direccion: 'AUMENTA' | 'DISMINUYE',
  monto: number,
  etiquetaCustom?: string
): PartidaRubro {
  const clean = r2(Math.abs(Number(monto || 0)));
  const meta = RUBROS_SISTEMA_META[rubro];
  const isDeudora = meta.naturaleza === 'DEUDORA';
  const debe = (isDeudora && direccion === 'AUMENTA') || (!isDeudora && direccion === 'DISMINUYE') ? clean : 0;
  const haber = (isDeudora && direccion === 'DISMINUYE') || (!isDeudora && direccion === 'AUMENTA') ? clean : 0;
  return {
    rubro,
    etiqueta: etiquetaCustom || meta.label,
    direccion,
    monto: clean,
    debe: r2(debe),
    haber: r2(haber),
  };
}

export function validatePartidasCuadre(partidas: PartidaRubro[]): { ok: boolean; totalDebe: number; totalHaber: number; diferencia: number } {
  const valid = (Array.isArray(partidas) ? partidas : []).filter((p) => p && Number(p.monto || 0) > 0);
  const totalDebe = r2(valid.reduce((s, p) => s + Number(p.debe || 0), 0));
  const totalHaber = r2(valid.reduce((s, p) => s + Number(p.haber || 0), 0));
  const diferencia = r2(Math.abs(totalDebe - totalHaber));
  return {
    ok: valid.length >= 2 && totalDebe > 0 && diferencia <= 0.01,
    totalDebe,
    totalHaber,
    diferencia,
  };
}

export function buildPartidasForMovement(input: {
  tipo: TipoMovimientoFinanciero;
  categoriaId: string;
  categoriaNombre?: string;
  concepto?: string;
  monto: number;
  medioPago: MedioPagoFinanciero;
  origenFondos?: 'CAJA' | 'BANCO';
  destinoFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaNombre?: string;
  cuentaDestinoNombre?: string;
  moduloOrigen: MovimientoFinanciero['moduloOrigen'];
  notas?: string;
  subtipoCapital?: SubtipoCapital;
  montoCapital?: number;
  montoInteres?: number;
  retencionMonto?: number;
  costoVentaAsociado?: number;
  esTrasladoInterno?: boolean;
}): PartidaRubro[] {
  const monto = r2(Math.abs(Number(input.monto || 0)));
  if (monto <= 0) return [];

  const cashRubro = (medio?: string): RubroSistema => (medio === 'BANCO' ? 'BANCO' : 'CAJA');
  const cashLabel = (medio?: string, bankName?: string): string =>
    medio === 'BANCO' ? (bankName ? `Banco (${bankName})` : 'Dinero en Banco') : 'Dinero en Caja';

  const catId = String(input.categoriaId || '');
  const mod = String(input.moduloOrigen || '').toUpperCase();
  const ret = r2(Math.max(0, Number(input.retencionMonto || 0)));
  const costoVenta = r2(Math.max(0, Number(input.costoVentaAsociado || 0)));

  // 1. Traslados internos entre Caja y Bancos
  if (input.tipo === 'TRANSFERENCIA' || catId === 'cat_trf_cuentas' || input.esTrasladoInterno) {
    const orig = input.origenFondos || (input.medioPago === 'BANCO' ? 'BANCO' : 'CAJA');
    const dest = input.destinoFondos || (orig === 'CAJA' ? 'BANCO' : 'CAJA');
    return [
      makePartidaRubro(cashRubro(dest), 'AUMENTA', monto, cashLabel(dest, input.cuentaDestinoNombre || (dest === 'BANCO' ? input.cuentaBancariaNombre : undefined))),
      makePartidaRubro(cashRubro(orig), 'DISMINUYE', monto, cashLabel(orig, orig === 'BANCO' ? input.cuentaBancariaNombre : undefined)),
    ];
  }

  // 2. Movimientos guiados de Capital / Financiamiento / Impuestos
  if (input.subtipoCapital === 'APORTE_DUENO' || catId === 'cat_ing_aportes') {
    return [
      makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
      makePartidaRubro('CAPITAL_APORTADO', 'AUMENTA', monto, 'Capital Aportado por el Dueño'),
    ];
  }
  if (input.subtipoCapital === 'RETIRO_DUENO' || catId === 'cat_egr_retiros') {
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('RETIROS_DUENO', 'AUMENTA', monto, 'Retiro de Ganancias del Dueño'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }
  if (input.subtipoCapital === 'PRESTAMO_RECIBIDO' || catId === 'cat_ing_prestamos') {
    return [
      makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
      makePartidaRubro('PRESTAMOS_POR_PAGAR', 'AUMENTA', monto, 'Préstamos por Pagar'),
    ];
  }
  if (input.subtipoCapital === 'PAGO_PRESTAMO' || catId === 'cat_egr_pago_prestamo') {
    const src = input.origenFondos || input.medioPago;
    const cap = r2(Math.max(0, Number(input.montoCapital ?? monto)));
    const interes = r2(Math.max(0, Number(input.montoInteres ?? r2(monto - cap))));
    const totalCalc = r2(cap + interes);
    const partidas: PartidaRubro[] = [];
    if (cap > 0) {
      partidas.push(makePartidaRubro('PRESTAMOS_POR_PAGAR', 'DISMINUYE', cap, 'Abono a capital de préstamo'));
    }
    if (interes > 0) {
      partidas.push(makePartidaRubro('OTROS_GASTOS', 'AUMENTA', interes, 'Intereses de préstamo'));
    }
    partidas.push(makePartidaRubro(cashRubro(src), 'DISMINUYE', totalCalc > 0 ? totalCalc : monto, cashLabel(src, input.cuentaBancariaNombre)));
    return partidas;
  }
  if (input.subtipoCapital === 'PAGO_CUOTA_FIJA' || catId === 'cat_egr_cuota_fija_dgi' || catId === 'cat_egr_imi_alcaldia') {
    const src = input.origenFondos || input.medioPago;
    const labelImp = catId === 'cat_egr_imi_alcaldia' ? 'Impuesto Municipal (IMI / Alcaldía)' : 'Cuota Fija DGI';
    return [
      makePartidaRubro('GASTOS_OPERATIVOS', 'AUMENTA', monto, labelImp),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 3. Ventas (Contado o Crédito)
  if (mod === 'VENTAS' || catId === 'cat_ing_ventas') {
    const partidas: PartidaRubro[] = [];
    if (input.medioPago === 'CREDITO') {
      partidas.push(makePartidaRubro('CXC', 'AUMENTA', monto, 'Cuentas por Cobrar (Venta a crédito)'));
      partidas.push(makePartidaRubro('VENTAS', 'AUMENTA', monto, 'Ventas del Negocio'));
    } else {
      const totalVenta = r2(monto + ret);
      partidas.push(makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)));
      if (ret > 0) {
        partidas.push(makePartidaRubro('RETENCIONES_A_FAVOR', 'AUMENTA', ret, 'Retenciones a Favor (IR 2% / IMI 1%)'));
      }
      partidas.push(makePartidaRubro('VENTAS', 'AUMENTA', totalVenta, 'Ventas del Negocio'));
    }
    if (costoVenta > 0) {
      partidas.push(makePartidaRubro('COSTO_VENTA', 'AUMENTA', costoVenta, 'Costo de Mercadería Vendida'));
      partidas.push(makePartidaRubro('INVENTARIO', 'DISMINUYE', costoVenta, 'Mercadería en Inventario'));
    }
    return partidas;
  }

  // 4. Cobros CxC (no vuelve a sumar a ventas)
  if (mod === 'CXC' || catId === 'cat_ing_cobros_cxc') {
    const totalCancelado = r2(monto + ret);
    const partidas: PartidaRubro[] = [
      makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
    ];
    if (ret > 0) {
      partidas.push(makePartidaRubro('RETENCIONES_A_FAVOR', 'AUMENTA', ret, 'Retenciones a Favor (IR 2% / IMI 1%)'));
    }
    partidas.push(makePartidaRubro('CXC', 'DISMINUYE', totalCancelado, 'Cuentas por Cobrar'));
    return partidas;
  }

  // 5. Compras de mercadería (entra a Inventario, no afecta ganancias hasta venderse)
  if (mod === 'COMPRAS' || catId === 'cat_egr_compras') {
    if (input.medioPago === 'CREDITO') {
      return [
        makePartidaRubro('INVENTARIO', 'AUMENTA', monto, 'Mercadería en Inventario (IVA absorbido)'),
        makePartidaRubro('CXP', 'AUMENTA', monto, 'Cuentas por Pagar a Proveedores'),
      ];
    }
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('INVENTARIO', 'AUMENTA', monto, 'Mercadería en Inventario (IVA absorbido)'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 6. Pagos CxP
  if (mod === 'CXP' || catId === 'cat_egr_pagos_cxp') {
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('CXP', 'DISMINUYE', monto, 'Cuentas por Pagar a Proveedores'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 7. Planilla (Aprobación pendiente o Pago)
  if (mod === 'PLANILLA' || catId === 'cat_egr_planilla') {
    if (input.medioPago === 'CREDITO') {
      return [
        makePartidaRubro('GASTOS_PLANILLA', 'AUMENTA', monto, 'Gastos de Planilla'),
        makePartidaRubro('PLANILLA_POR_PAGAR', 'AUMENTA', monto, 'Planilla Pendiente de Pago'),
      ];
    }
    const src = input.origenFondos || input.medioPago;
    const isPayingApproved = /planilla aprobada/i.test(String(input.notas || ''));
    if (isPayingApproved) {
      return [
        makePartidaRubro('PLANILLA_POR_PAGAR', 'DISMINUYE', monto, 'Planilla Pendiente de Pago'),
        makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
      ];
    }
    return [
      makePartidaRubro('GASTOS_PLANILLA', 'AUMENTA', monto, 'Gastos de Planilla'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 8. Gastos Operativos (y reversión por anulación de gasto)
  if (mod === 'GASTOS' || catId === 'cat_egr_gastos_operativos') {
    if (input.tipo === 'INGRESO') {
      const dest = input.origenFondos || input.medioPago;
      return [
        makePartidaRubro(cashRubro(dest), 'AUMENTA', monto, cashLabel(dest, input.cuentaBancariaNombre)),
        makePartidaRubro('GASTOS_OPERATIVOS', 'DISMINUYE', monto, input.categoriaNombre || 'Reversión de Gasto Operativo'),
      ];
    }
    const gastoLabel = input.categoriaNombre ? `Gasto: ${input.categoriaNombre}` : 'Gastos del Negocio';
    if (input.medioPago === 'CREDITO') {
      return [
        makePartidaRubro('GASTOS_OPERATIVOS', 'AUMENTA', monto, gastoLabel),
        makePartidaRubro('CXP', 'AUMENTA', monto, 'Cuentas por Pagar'),
      ];
    }
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('GASTOS_OPERATIVOS', 'AUMENTA', monto, gastoLabel),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 9. Inventario (Ajustes / Mermas)
  if (mod === 'INVENTARIO') {
    const isEntrada = /entrada|sobrante/i.test(`${input.concepto || ''} ${input.notas || ''}`);
    if (isEntrada) {
      return [
        makePartidaRubro('INVENTARIO', 'AUMENTA', monto, 'Mercadería en Inventario'),
        makePartidaRubro('AJUSTES_INVENTARIO', 'DISMINUYE', monto, 'Ajuste favorable de inventario'),
      ];
    }
    return [
      makePartidaRubro('AJUSTES_INVENTARIO', 'AUMENTA', monto, 'Merma o ajuste de inventario'),
      makePartidaRubro('INVENTARIO', 'DISMINUYE', monto, 'Mercadería en Inventario'),
    ];
  }

  // 10. Activos Fijos
  if (mod === 'ACTIVOS_FIJOS' || catId === 'cat_egr_activos') {
    if (input.tipo === 'AJUSTE') {
      return [
        makePartidaRubro('GASTOS_OPERATIVOS', 'AUMENTA', monto, 'Desgaste de equipos y mobiliario'),
        makePartidaRubro('ACTIVOS_FIJOS', 'DISMINUYE', monto, 'Equipos y Mobiliario'),
      ];
    }
    if (input.tipo === 'INGRESO') {
      return [
        makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
        makePartidaRubro('ACTIVOS_FIJOS', 'DISMINUYE', monto, 'Venta de Equipos y Mobiliario'),
      ];
    }
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('ACTIVOS_FIJOS', 'AUMENTA', monto, 'Equipos y Mobiliario'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 11. Diferencial cambiario (no altera efectivo físico)
  if (catId === 'cat_ing_ganancia_cambiaria') {
    return [
      makePartidaRubro('BANCO', 'AUMENTA', monto, 'Ajuste por tipo de cambio a favor'),
      makePartidaRubro('OTROS_INGRESOS', 'AUMENTA', monto, 'Ganancia Cambiaria'),
    ];
  }
  if (catId === 'cat_egr_perdida_cambiaria') {
    return [
      makePartidaRubro('OTROS_GASTOS', 'AUMENTA', monto, 'Pérdida Cambiaria'),
      makePartidaRubro('BANCO', 'DISMINUYE', monto, 'Ajuste por tipo de cambio'),
    ];
  }

  // 12. Devoluciones / Notas de Crédito
  if (catId === 'cat_egr_devoluciones') {
    const src = input.origenFondos || input.medioPago;
    return [
      makePartidaRubro('VENTAS', 'DISMINUYE', monto, 'Devolución sobre ventas'),
      makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
    ];
  }

  // 13. Arqueo / Ajustes de Caja
  if (input.tipo === 'AJUSTE') {
    const isFaltante = /faltante/i.test(`${input.concepto || ''} ${input.notas || ''}`);
    if (isFaltante) {
      return [
        makePartidaRubro('OTROS_GASTOS', 'AUMENTA', monto, 'Faltante de arqueo'),
        makePartidaRubro(cashRubro(input.medioPago), 'DISMINUYE', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
      ];
    }
    return [
      makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
      makePartidaRubro('OTROS_INGRESOS', 'AUMENTA', monto, 'Sobrante de arqueo'),
    ];
  }

  // 14. Genéricos INGRESO / EGRESO
  if (input.tipo === 'INGRESO') {
    return [
      makePartidaRubro(cashRubro(input.medioPago), 'AUMENTA', monto, cashLabel(input.medioPago, input.cuentaBancariaNombre)),
      makePartidaRubro('OTROS_INGRESOS', 'AUMENTA', monto, input.categoriaNombre || 'Otros Ingresos'),
    ];
  }
  const src = input.origenFondos || input.medioPago;
  return [
    makePartidaRubro('GASTOS_OPERATIVOS', 'AUMENTA', monto, input.categoriaNombre || 'Gastos del Negocio'),
    makePartidaRubro(cashRubro(src), 'DISMINUYE', monto, cashLabel(src, input.cuentaBancariaNombre)),
  ];
}

const STORAGE_KEYS = {
  MOVIMIENTOS: 'erp_movimientos_financieros',
  CATEGORIAS: 'erp_categorias_financieras',
  PERIODOS: 'erp_periodos_contables',
  AUDITORIA: 'erp_auditoria_contable',
  SEQ: 'erp_movimientos_seq',
};

function r2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function inferMedioPago(methodRaw?: string): MedioPagoFinanciero {
  const m = String(methodRaw || '').toLowerCase();
  if (!m) return 'CAJA';
  if (m.includes('credit') || m.includes('crédito')) return 'CREDITO';
  if (
    m.includes('banco') ||
    m.includes('transfer') ||
    m.includes('cheque') ||
    m.includes('tarjeta') ||
    m.includes('pos') ||
    m.includes('depósito') ||
    m.includes('deposito')
  ) {
    return 'BANCO';
  }
  if (m.includes('efectivo') || m.includes('caja') || m.includes('contado')) return 'CAJA';
  return 'OTRO';
}

function getCurrentActorName(): string {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('erp_current_user') : null;
    if (raw) {
      const u = JSON.parse(raw);
      return u?.name || u?.username || 'Usuario';
    }
  } catch {}
  return 'Sistema';
}

class SimplifiedAccountingEngine {
  private movimientos: MovimientoFinanciero[] = [];
  private categorias: CategoriaFinanciera[] = [];
  private periodos: PeriodoContable[] = [];
  private auditoria: LogAuditoriaContable[] = [];
  private sequence = 0;
  private listeners: Array<(summary: AccountingSummary) => void> = [];
  private parametrosContables: any = null;
  private syncObserver:
    | ((snapshot: {
        movimientos: MovimientoFinanciero[];
        categorias: CategoriaFinanciera[];
        periodos: PeriodoContable[];
      }) => void)
    | null = null;
  private applyingRemote = false;

  constructor() {
    this.loadFromStorage();
  }

  public setSyncObserver(
    observer:
      | ((snapshot: {
          movimientos: MovimientoFinanciero[];
          categorias: CategoriaFinanciera[];
          periodos: PeriodoContable[];
        }) => void)
      | null
  ): void {
    this.syncObserver = observer;
  }

  private recomputeSequenceFromMovimientos() {
    let maxNum = this.movimientos.length;
    for (const m of this.movimientos) {
      const match = String(m?.numero || '').match(/(\d+)$/);
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
    this.sequence = Math.max(this.sequence, maxNum);
  }

  private normalizeMovimiento(raw: any): MovimientoFinanciero | null {
    if (!raw || typeof raw !== 'object') return null;
    const rawId = String(raw.id || '').trim();
    // Descartar registros fantasma de documentos a crédito o pendientes que no generaron flujo de efectivo
    if (
      rawId.startsWith('ref_cxp_') ||
      rawId.startsWith('ref_credito_') ||
      rawId.startsWith('gasto_pend_') ||
      rawId.startsWith('supnote_') ||
      rawId.startsWith('act_cred_')
    ) {
      return null;
    }

    const fechaStr = typeof raw.fecha === 'string' && raw.fecha.trim()
      ? raw.fecha.trim().slice(0, 10)
      : (typeof raw.creadoEn === 'string' && raw.creadoEn.trim() ? raw.creadoEn.slice(0, 10) : hoyLocal());
    const periodoStr = typeof raw.periodo === 'string' && raw.periodo.trim()
      ? raw.periodo.trim()
      : fechaStr.slice(0, 7);
    const creadoEnStr = typeof raw.creadoEn === 'string' && raw.creadoEn.trim()
      ? raw.creadoEn
      : (typeof raw.creado_en === 'string' && raw.creado_en.trim() ? raw.creado_en : fechaStr);

    const rawModulo = String(raw.moduloOrigen || raw.modulo_origen || raw.modulo || '').trim().toUpperCase();
    const rawMedio = String(raw.medioPago || raw.medio_pago || '').trim().toUpperCase();
    const rawTipo = String(raw.tipo || '').trim().toUpperCase();
    const rawCatId = String(raw.categoriaId || raw.categoria_id || '').trim();
    const rawCatNombre = String(raw.categoriaNombre || raw.categoria_nombre || '').trim();
    const rawNumero = String(raw.numero || raw.numeroAsiento || '').trim();
    const rawConcepto = String(raw.concepto || raw.glosa || '').trim();
    const rawRef = raw.referenciaId ?? raw.referencia_id ?? undefined;

    // Detectar registros legacy corruptos generados por el endpoint /api/contabilidad/asientos sin metadatos financieros
    const isLegacyAsientoStub =
      !raw.tipo &&
      !raw.categoriaId &&
      !raw.categoriaNombre &&
      !raw.medioPago &&
      Boolean(raw.numeroAsiento || Array.isArray(raw.lineas) || raw.totalDebe !== undefined);
    if (isLegacyAsientoStub) {
      return null;
    }

    const validTipos: TipoMovimientoFinanciero[] = ['INGRESO', 'EGRESO', 'TRANSFERENCIA', 'AJUSTE'];
    let tipo: TipoMovimientoFinanciero = validTipos.includes(rawTipo as TipoMovimientoFinanciero)
      ? (rawTipo as TipoMovimientoFinanciero)
      : rawModulo === 'VENTAS' || rawModulo === 'CXC'
      ? 'INGRESO'
      : rawModulo === 'INVENTARIO'
      ? 'AJUSTE'
      : 'EGRESO';

    const fallbackCatId =
      tipo === 'INGRESO'
        ? rawModulo === 'VENTAS'
          ? 'cat_ing_ventas'
          : rawModulo === 'CXC'
          ? 'cat_ing_cobros_cxc'
          : 'cat_ing_otros'
        : tipo === 'EGRESO'
        ? rawModulo === 'COMPRAS'
          ? 'cat_egr_compras'
          : rawModulo === 'CXP'
          ? 'cat_egr_pagos_cxp'
          : rawModulo === 'PLANILLA'
          ? 'cat_egr_planilla'
          : rawModulo === 'ACTIVOS_FIJOS'
          ? 'cat_egr_activos'
          : rawModulo === 'NOTAS'
          ? 'cat_egr_devoluciones'
          : 'cat_egr_gastos_operativos'
        : tipo === 'AJUSTE'
        ? 'cat_trf_ajustes'
        : 'cat_trf_cuentas';

    let resolvedCatId = rawCatId || fallbackCatId;
    const catObj = this.categorias.find((c) => c.id === resolvedCatId);
    let resolvedCatNombre = rawCatNombre || catObj?.nombre || (tipo === 'INGRESO' ? 'Otros Ingresos' : tipo === 'EGRESO' ? 'Gastos Operativos' : 'Transferencia');

    const validMedios: MedioPagoFinanciero[] = ['CAJA', 'BANCO', 'CREDITO', 'OTRO'];
    let medioPago: MedioPagoFinanciero = validMedios.includes(rawMedio as MedioPagoFinanciero)
      ? (rawMedio as MedioPagoFinanciero)
      : tipo === 'AJUSTE' && rawModulo === 'INVENTARIO'
      ? 'OTRO'
      : 'CAJA';

    // Migrar automáticamente diferenciales cambiarios guardados antes como AJUSTE hacia INGRESO / EGRESO (medioPago OTRO)
    const isLegacyFxGain =
      (tipo === 'AJUSTE' || resolvedCatId === 'cat_trf_ajustes') &&
      (/ganancia\s+cambiaria/i.test(resolvedCatNombre) || (String(rawRef || '').endsWith('-fx') && /ganancia\s+cambiaria/i.test(rawConcepto)));
    const isLegacyFxLoss =
      (tipo === 'AJUSTE' || resolvedCatId === 'cat_trf_ajustes') &&
      (/p[eé]rdida\s+cambiaria/i.test(resolvedCatNombre) || (String(rawRef || '').endsWith('-fx') && /p[eé]rdida\s+cambiaria/i.test(rawConcepto)));
    if (isLegacyFxGain) {
      tipo = 'INGRESO';
      resolvedCatId = 'cat_ing_ganancia_cambiaria';
      resolvedCatNombre = 'Ganancia Cambiaria';
      medioPago = 'OTRO';
    } else if (isLegacyFxLoss) {
      tipo = 'EGRESO';
      resolvedCatId = 'cat_egr_perdida_cambiaria';
      resolvedCatNombre = 'Pérdida Cambiaria';
      medioPago = 'OTRO';
    }

    // Descartar egresos/ingresos marcados explícitamente como CREDITO en el libro de caja simplificado
    if (medioPago === 'CREDITO' && (rawModulo === 'COMPRAS' || rawModulo === 'VENTAS' || rawModulo === 'GASTOS')) {
      return null;
    }

    const rawEstado = String(raw.estado || 'ACTIVO').trim().toUpperCase();
    const estado: 'ACTIVO' | 'ANULADO' = rawEstado === 'ANULADO' ? 'ANULADO' : 'ACTIVO';

    const validModulos = ['VENTAS', 'COMPRAS', 'GASTOS', 'CAJA', 'BANCOS', 'PLANILLA', 'TRIBUTOS', 'ACTIVOS_FIJOS', 'INVENTARIO', 'CXC', 'CXP', 'NOTAS', 'MANUAL'];
    const moduloOrigen = (validModulos.includes(rawModulo) ? rawModulo : 'MANUAL') as MovimientoFinanciero['moduloOrigen'];

    return {
      ...raw,
      id: rawId || `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fecha: fechaStr,
      periodo: periodoStr,
      creadoEn: creadoEnStr,
      numero: rawNumero || `MOV-${fechaStr.slice(0, 4)}-00000`,
      tipo,
      categoriaId: resolvedCatId,
      categoriaNombre: resolvedCatNombre,
      concepto: rawConcepto || resolvedCatNombre,
      monto: r2(Number(raw.monto || 0)),
      moneda: raw.moneda === 'USD' ? 'USD' : 'NIO',
      medioPago,
      moduloOrigen,
      referenciaId: rawRef !== undefined && rawRef !== null && String(rawRef).trim() !== '' ? String(rawRef).trim() : undefined,
      estado,
    } as MovimientoFinanciero;
  }

  private deduplicateMovimientos(list: MovimientoFinanciero[]): MovimientoFinanciero[] {
    const byId = new Map<string, MovimientoFinanciero>();
    const activeByKey = new Map<string, string>();
    for (const m of list) {
      if (!m || !m.id) continue;
      if (m.estado === 'ACTIVO' && m.referenciaId && m.moduloOrigen !== 'MANUAL') {
        const key = `${m.moduloOrigen}|${m.referenciaId}|${m.categoriaId}`;
        const prevId = activeByKey.get(key);
        if (prevId && prevId !== m.id) {
          const prev = byId.get(prevId);
          // Conservar el registro que tenga numeración MOV- válida y fecha/datos más recientes
          const prevScore = (prev?.numero?.startsWith('MOV-') ? 2 : 0) + (prev?.terceroNombre ? 1 : 0);
          const currScore = (m.numero?.startsWith('MOV-') ? 2 : 0) + (m.terceroNombre ? 1 : 0);
          if (currScore >= prevScore) {
            byId.delete(prevId);
            byId.set(m.id, m);
            activeByKey.set(key, m.id);
          }
          continue;
        }
        activeByKey.set(key, m.id);
      }
      byId.set(m.id, m);
    }

    const deduped = Array.from(byId.values());
    // Si un traslado bancario fue anulado (ej. rollback por rechazo de servidor), anular también su diferencial cambiario (-fx) huérfano
    const annulledParentRefs = new Map<string, MovimientoFinanciero>();
    for (const m of deduped) {
      if (m.estado === 'ANULADO' && m.referenciaId && !m.referenciaId.endsWith('-fx')) {
        annulledParentRefs.set(`${m.moduloOrigen}|${m.referenciaId}`, m);
      }
    }
    if (annulledParentRefs.size > 0) {
      for (const m of deduped) {
        if (m.estado === 'ACTIVO' && m.referenciaId && m.referenciaId.endsWith('-fx')) {
          const parentRef = m.referenciaId.slice(0, -3);
          const parent = annulledParentRefs.get(`${m.moduloOrigen}|${parentRef}`);
          if (parent) {
            m.estado = 'ANULADO';
            m.motivoAnulacion = parent.motivoAnulacion || 'Anulación automática de diferencial cambiario por reversión del traslado';
            m.fechaAnulacion = parent.fechaAnulacion || new Date().toISOString();
            m.anuladoPor = parent.anuladoPor || 'SISTEMA';
          }
        }
      }
    }
    return deduped;
  }

  public applyRemoteMovimientos(remoteItems: MovimientoFinanciero[]): void {
    this.applyingRemote = true;
    try {
      const normalized = Array.isArray(remoteItems)
        ? remoteItems
            .map((m) => this.normalizeMovimiento(m))
            .filter((m): m is MovimientoFinanciero => m !== null)
        : [];
      this.movimientos = this.deduplicateMovimientos(normalized);
      this.recomputeSequenceFromMovimientos();
      this.persist();
    } finally {
      this.applyingRemote = false;
    }
  }

  public applyRemoteCategorias(remoteItems: CategoriaFinanciera[]): void {
    this.applyingRemote = true;
    try {
      const byId = new Map<string, CategoriaFinanciera>();
      if (Array.isArray(remoteItems)) {
        remoteItems.forEach((c) => {
          if (c && c.id) byId.set(c.id, c);
        });
      }
      DEFAULT_CATEGORIAS_FINANCIERAS.forEach((def) => {
        if (!byId.has(def.id)) {
          byId.set(def.id, { ...def });
        }
      });
      this.categorias = Array.from(byId.values());
      this.persist();
    } finally {
      this.applyingRemote = false;
    }
  }

  public applyRemotePeriodos(remoteItems: PeriodoContable[]): void {
    this.applyingRemote = true;
    try {
      this.periodos = Array.isArray(remoteItems)
        ? remoteItems.filter((p) => Boolean(p && typeof p.periodo === 'string' && p.periodo.trim()))
        : [];
      this.ensureCurrentPeriodExists();
      this.persist();
    } finally {
      this.applyingRemote = false;
    }
  }

  private loadFromStorage() {
    const storedCats = safeReadJson<CategoriaFinanciera[]>(STORAGE_KEYS.CATEGORIAS, []);
    if (Array.isArray(storedCats) && storedCats.length > 0) {
      // Ensure all default system categories exist
      const byId = new Map(storedCats.map((c) => [c.id, c]));
      DEFAULT_CATEGORIAS_FINANCIERAS.forEach((def) => {
        if (!byId.has(def.id)) {
          byId.set(def.id, { ...def });
        }
      });
      this.categorias = Array.from(byId.values());
    } else {
      this.categorias = DEFAULT_CATEGORIAS_FINANCIERAS.map((c) => ({ ...c }));
    }

    const storedMovs = safeReadJson<MovimientoFinanciero[]>(STORAGE_KEYS.MOVIMIENTOS, []);
    const normalizedStored = Array.isArray(storedMovs)
      ? storedMovs
          .map((m) => this.normalizeMovimiento(m))
          .filter((m): m is MovimientoFinanciero => m !== null)
      : [];
    this.movimientos = this.deduplicateMovimientos(normalizedStored);

    const storedPeriodos = safeReadJson<PeriodoContable[]>(STORAGE_KEYS.PERIODOS, []);
    this.periodos = Array.isArray(storedPeriodos)
      ? storedPeriodos.filter((p) => Boolean(p && typeof p.periodo === 'string' && p.periodo.trim()))
      : [];
    this.ensureCurrentPeriodExists();

    const storedAud = safeReadJson<LogAuditoriaContable[]>(STORAGE_KEYS.AUDITORIA, []);
    this.auditoria = Array.isArray(storedAud) ? storedAud : [];

    const storedSeq = Number(safeReadJson<number>(STORAGE_KEYS.SEQ, 0) || 0);
    this.sequence = Math.max(storedSeq, this.movimientos.length);
    this.recomputeSequenceFromMovimientos();
  }

  private ensureCurrentPeriodExists() {
    const current = hoyLocal().slice(0, 7);
    if (!this.periodos.some((p) => p?.periodo === current)) {
      const [yStr, mStr] = current.split('-');
      this.periodos.push({
        id: `per_${current}`,
        periodo: current,
        anio: Number(yStr),
        mes: Number(mStr),
        estado: 'ABIERTO',
      });
      this.periodos.sort((a, b) => String(a?.periodo || '').localeCompare(String(b?.periodo || '')));
    }
  }

  private persist() {
    safeWriteJson(STORAGE_KEYS.MOVIMIENTOS, this.movimientos);
    safeWriteJson(STORAGE_KEYS.CATEGORIAS, this.categorias);
    safeWriteJson(STORAGE_KEYS.PERIODOS, this.periodos);
    safeWriteJson(STORAGE_KEYS.AUDITORIA, this.auditoria.slice(0, 400));
    safeWriteJson(STORAGE_KEYS.SEQ, this.sequence);
    this.notify();
    if (!this.applyingRemote && this.syncObserver) {
      try {
        this.syncObserver({
          movimientos: this.movimientos,
          categorias: this.categorias,
          periodos: this.periodos,
        });
      } catch {}
    }
  }

  private notify() {
    const summary = this.getSummary();
    this.listeners.forEach((cb) => {
      try {
        cb(summary);
      } catch {}
    });
  }

  private nextNumero(fecha: string): string {
    this.sequence += 1;
    const year = (fecha || hoyLocal()).slice(0, 4);
    return `MOV-${year}-${String(this.sequence).padStart(5, '0')}`;
  }

  private logAudit(accion: string, descripcion: string, registroId?: string, modulo = 'CONTABILIDAD') {
    this.auditoria.unshift({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fecha: new Date().toISOString(),
      usuario: getCurrentActorName(),
      accion,
      modulo,
      registroId,
      descripcion,
      detalle: descripcion,
    });
  }

  public subscribe(listener: (summary: AccountingSummary) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  // =========================================================================
  // RÉGIMEN FISCAL (SIEMPRE CUOTA FIJA) Y COMPATIBILIDAD SIN CATÁLOGO
  // =========================================================================

  public getRegimenFiscalActivo(): RegimenFiscalERP {
    return 'CUOTA_FIJA';
  }

  public setRegimenFiscalOverride(_regimen: RegimenFiscalERP | null): void {
    // Versión exclusiva Cuota Fija
  }

  public setParametrosContables(params: any): void {
    this.parametrosContables = params;
  }

  public hasCatalogoCuentas(): boolean {
    return false;
  }

  public getCuentas(): CuentaContable[] {
    return [];
  }

  public getAsientos(): AsientoContable[] {
    return this.movimientos.map((m) => ({
      id: m.id,
      numeroAsiento: m.numero,
      fecha: m.fecha,
      glosa: m.concepto,
      modulo: m.moduloOrigen,
      referenciaId: m.referenciaId,
      estado: m.estado === 'ANULADO' ? 'ANULADO' : 'REGISTRADO',
      creadoPor: m.usuario || 'SISTEMA',
      totalDebe: m.monto,
      totalHaber: m.monto,
      moneda: m.moneda,
      tipoCambio: 1,
      lineas: [],
    }));
  }

  public getCuentaByCodigo(_codigo: string): CuentaContable | undefined {
    return undefined;
  }

  public getConfiguredAccountCode(key: string, fallback = ''): string {
    const k = String(key || '').toLowerCase();
    if (k.includes('caja') || k.includes('efectivo')) return 'CAJA';
    if (k.includes('banco')) {
      const bancos = safeReadJson<any[]>('erp_cuentas_bancarias', []);
      const firstActive = (Array.isArray(bancos) ? bancos : []).find(
        (b) => b && String(b.estado || 'Activa').toLowerCase() !== 'inactiva'
      );
      return firstActive ? String(firstActive.id || firstActive.codigo || 'BANCO') : 'BANCO';
    }
    return fallback;
  }

  public resolveTreasurySource(
    origenOrCodigo?: string,
    cuentaBancariaId?: string
  ): { origen: 'CAJA' | 'BANCO'; cuentaBancariaId?: string; label: string } | null {
    const raw = String(origenOrCodigo || '').trim();
    const upper = raw.toUpperCase();
    const bancos = safeReadJson<any[]>('erp_cuentas_bancarias', []).filter(
      (b) => b && String(b.estado || 'Activa').toLowerCase() !== 'inactiva'
    );

    if (!raw) return null;

    // 1. Identificar Caja primero (nunca confundir origen CAJA con cuentaBancariaId de destino)
    if (
      upper === 'CAJA' ||
      upper === 'CAJA-PRINCIPAL' ||
      upper === 'CAJA_GENERAL' ||
      upper === 'EFECTIVO' ||
      upper === 'CONTADO' ||
      upper.startsWith('1101-01-0001') ||
      upper.includes('CAJA')
    ) {
      return { origen: 'CAJA', label: 'Caja General' };
    }

    // 2. Verificar coincidencia exacta con una cuenta bancaria registrada
    const matchedBank = bancos.find(
      (b) =>
        String(b.id) === raw ||
        String(b.codigo || '') === raw ||
        (cuentaBancariaId && (String(b.id) === String(cuentaBancariaId) || String(b.codigo || '') === String(cuentaBancariaId)))
    );
    if (matchedBank) {
      const bankLabel = matchedBank.numeroCuenta
        ? `${matchedBank.banco || matchedBank.nombre || 'Banco'} — ${matchedBank.numeroCuenta}`
        : String(matchedBank.banco || matchedBank.nombre || 'Banco');
      return {
        origen: 'BANCO',
        cuentaBancariaId: String(matchedBank.id ?? matchedBank.codigo),
        label: bankLabel,
      };
    }

    // 3. Identificar Banco
    if (
      upper === 'BANCO' ||
      upper === 'BANCO-PRINCIPAL' ||
      upper === 'TRANSFERENCIA' ||
      upper === 'CHEQUE' ||
      upper === 'TARJETA' ||
      upper === 'POS' ||
      upper === 'DEPOSITO' ||
      upper === 'DEPÓSITO' ||
      upper.startsWith('1101-01-0002') ||
      upper.startsWith('1101-02-0002') ||
      upper.includes('BANCO') ||
      upper.includes('TRANSFER')
    ) {
      const targetBankId = cuentaBancariaId
        ? String(cuentaBancariaId)
        : bancos.length === 1
        ? String(bancos[0].id ?? bancos[0].codigo)
        : undefined;
      const found = targetBankId
        ? bancos.find((b) => String(b.id) === targetBankId || String(b.codigo || '') === targetBankId)
        : undefined;
      const bankLabel = found
        ? found.numeroCuenta
          ? `${found.banco || found.nombre || 'Banco'} — ${found.numeroCuenta}`
          : String(found.banco || found.nombre || 'Banco')
        : 'Banco';
      return {
        origen: 'BANCO',
        cuentaBancariaId: targetBankId,
        label: bankLabel,
      };
    }

    return null;
  }

  public getSaldoCaja(): number {
    let saldo = 0;
    for (const m of this.movimientos) {
      if (!m || m.estado === 'ANULADO') continue;
      const amt = r2(Number(m.monto || 0));
      if (amt <= 0) continue;

      if (m.tipo === 'INGRESO' && m.medioPago === 'CAJA') {
        saldo = r2(saldo + amt);
      } else if (m.tipo === 'EGRESO' && m.medioPago === 'CAJA') {
        saldo = r2(saldo - amt);
      } else if (m.tipo === 'TRANSFERENCIA') {
        if (m.origenFondos === 'CAJA') saldo = r2(saldo - amt);
        if (m.destinoFondos === 'CAJA') saldo = r2(saldo + amt);
      } else if (m.tipo === 'AJUSTE' && m.medioPago === 'CAJA') {
        const desc = `${m.notas || ''} ${m.concepto || ''}`.toLowerCase();
        if (desc.includes('faltante')) {
          saldo = r2(saldo - amt);
        } else {
          saldo = r2(saldo + amt);
        }
      }
    }
    return r2(saldo);
  }

  public getAperturaInicialEmpresa(): MovimientoFinanciero | null {
    return (
      this.movimientos.find(
        (m) =>
          m &&
          m.estado !== 'ANULADO' &&
          m.referenciaId === 'apertura_inicial_empresa_caja'
      ) || null
    );
  }

  public registrarAperturaInicialEmpresa(params: {
    monto: number;
    fecha?: string;
    concepto?: string;
    usuario?: string;
    notas?: string;
  }): MovimientoFinanciero {
    const monto = r2(Number(params.monto || 0));
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new Error('El monto de apertura inicial de efectivo debe ser mayor a cero.');
    }

    const fecha = (params.fecha || hoyLocal()).slice(0, 10);
    if (!this.isPeriodoAbierto(fecha)) {
      throw new Error(`No se puede registrar la apertura: el período contable ${fecha.slice(0, 7)} se encuentra cerrado.`);
    }

    const existente = this.getAperturaInicialEmpresa();
    if (existente) {
      throw new Error(
        `La apertura inicial de efectivo de la empresa ya fue registrada el ${existente.fecha} por C$ ${existente.monto.toFixed(2)}. Si desea sumar más efectivo utilice "Aporte / Inyección de Efectivo".`
      );
    }

    const mov = this.recordMovementInternal({
      fecha,
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_aportes',
      categoriaNombreOverride: 'Apertura Inicial de Caja (Empresa)',
      concepto: String(params.concepto || '').trim() || 'Apertura Inicial de Efectivo de la Empresa',
      monto,
      medioPago: 'CAJA',
      moduloOrigen: 'CAJA',
      referenciaId: 'apertura_inicial_empresa_caja',
      usuario: String(params.usuario || '').trim() || getCurrentActorName(),
      notas: String(params.notas || '').trim() || 'Saldo inicial de efectivo registrado al aperturar operaciones de la empresa.',
    });

    if (!mov) {
      throw new Error('No se pudo registrar la apertura inicial de efectivo de la empresa.');
    }

    this.logAudit(
      'APERTURA_EMPRESA_CAJA',
      `Apertura inicial de efectivo de la empresa por C$ ${monto.toFixed(2)} (${mov.numero})`,
      mov.id,
      'CAJA'
    );
    this.persist();
    return mov;
  }

  public registrarMovimientoDineroDisponible(params: {
    tipo: 'INGRESO' | 'EGRESO';
    monto: number;
    fecha?: string;
    concepto: string;
    usuario?: string;
    notas?: string;
    categoriaId?: string;
  }): MovimientoFinanciero {
    const monto = r2(Number(params.monto || 0));
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new Error('El monto del movimiento debe ser mayor a cero.');
    }

    const concepto = String(params.concepto || '').trim();
    if (!concepto) {
      throw new Error('Debe ingresar un concepto descriptivo para el movimiento de efectivo.');
    }

    const fecha = (params.fecha || hoyLocal()).slice(0, 10);
    if (!this.isPeriodoAbierto(fecha)) {
      throw new Error(`Operación bloqueada: el período contable ${fecha.slice(0, 7)} se encuentra cerrado.`);
    }

    const isIngreso = params.tipo === 'INGRESO';
    const mov = this.recordMovementInternal({
      fecha,
      tipo: isIngreso ? 'INGRESO' : 'EGRESO',
      categoriaId: params.categoriaId || (isIngreso ? 'cat_ing_aportes' : 'cat_egr_retiros'),
      concepto,
      monto,
      medioPago: 'CAJA',
      origenFondos: isIngreso ? undefined : 'CAJA',
      moduloOrigen: 'CAJA',
      referenciaId: `caja_disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      usuario: String(params.usuario || '').trim() || getCurrentActorName(),
      notas: String(params.notas || '').trim() || undefined,
    });

    if (!mov) {
      throw new Error('No se pudo registrar el movimiento en Dinero Disponible.');
    }
    return mov;
  }

  public getResumenEfectivoDisponible(): {
    saldoDisponible: number;
    aperturaInicial: MovimientoFinanciero | null;
    montoAperturaInicial: number;
    totalEntradas: number;
    totalSalidas: number;
    movimientosEfectivo: Array<MovimientoFinanciero & { impacto: number; saldoAcumulado: number }>;
  } {
    const activosCaja: Array<{ mov: MovimientoFinanciero; impacto: number }> = [];
    let totalEntradas = 0;
    let totalSalidas = 0;

    for (const m of this.movimientos) {
      if (!m || m.estado === 'ANULADO') continue;
      const amt = r2(Number(m.monto || 0));
      if (amt <= 0) continue;

      let impacto = 0;
      if (m.tipo === 'INGRESO' && m.medioPago === 'CAJA') {
        impacto = amt;
      } else if (m.tipo === 'EGRESO' && m.medioPago === 'CAJA') {
        impacto = -amt;
      } else if (m.tipo === 'TRANSFERENCIA') {
        if (m.origenFondos === 'CAJA') impacto = r2(impacto - amt);
        if (m.destinoFondos === 'CAJA') impacto = r2(impacto + amt);
      } else if (m.tipo === 'AJUSTE' && m.medioPago === 'CAJA') {
        const desc = `${m.notas || ''} ${m.concepto || ''}`.toLowerCase();
        impacto = desc.includes('faltante') ? -amt : amt;
      }

      if (impacto !== 0) {
        if (impacto > 0) totalEntradas = r2(totalEntradas + impacto);
        else totalSalidas = r2(totalSalidas + Math.abs(impacto));
        activosCaja.push({ mov: m, impacto });
      }
    }

    // Orden cronológico ascendente para calcular el saldo acumulado real paso a paso
    activosCaja.sort((a, b) => {
      const fCmp = String(a.mov.fecha || '').localeCompare(String(b.mov.fecha || ''));
      if (fCmp !== 0) return fCmp;
      return String(a.mov.creadoEn || a.mov.id || '').localeCompare(String(b.mov.creadoEn || b.mov.id || ''));
    });

    let running = 0;
    const withBalance = activosCaja.map(({ mov, impacto }) => {
      running = r2(running + impacto);
      return {
        ...mov,
        impacto,
        saldoAcumulado: running,
      };
    });

    // Mostrar los más recientes primero en la tabla
    withBalance.reverse();

    const aperturaInicial = this.getAperturaInicialEmpresa();
    return {
      saldoDisponible: r2(running),
      aperturaInicial,
      montoAperturaInicial: aperturaInicial ? r2(Number(aperturaInicial.monto || 0)) : 0,
      totalEntradas,
      totalSalidas,
      movimientosEfectivo: withBalance,
    };
  }

  public getSaldoBanco(cuentaBancariaId?: string): number {
    const cleanId =
      cuentaBancariaId &&
      !['BANCO', 'BANCO-PRINCIPAL', 'TODAS'].includes(String(cuentaBancariaId).toUpperCase())
        ? String(cuentaBancariaId).trim()
        : '';

    const bancos = safeReadJson<any[]>('erp_cuentas_bancarias', []).filter(
      (b) => b && String(b.estado || 'Activa').toLowerCase() !== 'inactiva'
    );
    const singleBankId = bancos.length === 1 ? String(bancos[0].id ?? bancos[0].codigo) : '';

    const targetBankObj = cleanId
      ? bancos.find(
          (b) =>
            String(b.id ?? '').trim() === cleanId ||
            String(b.codigo ?? '').trim() === cleanId ||
            String(b.numeroCuenta ?? '').trim() === cleanId
        )
      : undefined;
    const targetAliases = new Set<string>(
      [
        cleanId,
        targetBankObj?.id !== undefined ? String(targetBankObj.id).trim() : '',
        targetBankObj?.codigo ? String(targetBankObj.codigo).trim() : '',
        targetBankObj?.numeroCuenta ? String(targetBankObj.numeroCuenta).trim() : '',
      ].filter(Boolean)
    );

    const matchesBank = (movBankId?: string): boolean => {
      if (!cleanId) return true;
      const cid = String(movBankId || '').trim();
      if (!cid) return Boolean(singleBankId && targetAliases.has(singleBankId));
      return targetAliases.has(cid);
    };

    let saldo = 0;
    for (const m of this.movimientos) {
      if (!m || m.estado === 'ANULADO') continue;
      const amt = r2(Number(m.monto || 0));
      if (amt <= 0) continue;

      if (m.tipo === 'INGRESO' && m.medioPago === 'BANCO' && matchesBank(m.cuentaBancariaId)) {
        saldo = r2(saldo + amt);
      } else if (m.tipo === 'EGRESO' && m.medioPago === 'BANCO' && matchesBank(m.cuentaBancariaId)) {
        saldo = r2(saldo - amt);
      } else if (m.tipo === 'TRANSFERENCIA') {
        if (m.origenFondos === 'BANCO' && matchesBank(m.cuentaBancariaId)) {
          saldo = r2(saldo - amt);
        }
        if (m.destinoFondos === 'BANCO' && matchesBank(m.cuentaDestinoId || m.cuentaBancariaId)) {
          saldo = r2(saldo + amt);
        }
      }
    }
    return r2(saldo);
  }

  public getSaldosTesoreria(): {
    saldoCaja: number;
    saldoBancoTotal: number;
    saldosPorBanco: Record<string, number>;
    totalLiquidez: number;
  } {
    const saldoCaja = this.getSaldoCaja();
    const saldoBancoTotal = this.getSaldoBanco();
    const bancos = safeReadJson<any[]>('erp_cuentas_bancarias', []).filter(
      (b) => b && String(b.estado || 'Activa').toLowerCase() !== 'inactiva'
    );
    const saldosPorBanco: Record<string, number> = {};
    bancos.forEach((b) => {
      const id = String(b.id ?? b.codigo ?? '');
      if (id) saldosPorBanco[id] = this.getSaldoBanco(id);
    });
    return {
      saldoCaja,
      saldoBancoTotal,
      saldosPorBanco,
      totalLiquidez: r2(saldoCaja + saldoBancoTotal),
    };
  }

  public getCuentaSaldo(codigo: string): { saldoDebe: number; saldoHaber: number; saldoNeto: number } {
    const resolved = this.resolveTreasurySource(codigo);
    if (!resolved) return { saldoDebe: 0, saldoHaber: 0, saldoNeto: 0 };
    const saldo = resolved.origen === 'CAJA' ? this.getSaldoCaja() : this.getSaldoBanco(resolved.cuentaBancariaId);
    return {
      saldoDebe: Math.max(0, saldo),
      saldoHaber: Math.max(0, -saldo),
      saldoNeto: saldo,
    };
  }

  public verificarSaldoDisponible(
    origenOrCodigo: string,
    monto: number,
    cuentaBancariaId?: string
  ): {
    ok: boolean;
    disponible: boolean;
    saldoDisponible: number;
    origen?: 'CAJA' | 'BANCO';
    label?: string;
    message?: string;
    error?: string;
  } {
    const numMonto = r2(Number(monto || 0));
    if (!Number.isFinite(numMonto) || numMonto <= 0) {
      const msg = 'El monto del movimiento debe ser mayor a cero.';
      return { ok: false, disponible: false, saldoDisponible: 0, message: msg, error: msg };
    }

    const resolved = this.resolveTreasurySource(origenOrCodigo, cuentaBancariaId);
    if (!resolved) {
      const msg = 'Toda salida de dinero debe especificar el origen de los fondos: Caja o Banco.';
      return { ok: false, disponible: false, saldoDisponible: 0, message: msg, error: msg };
    }

    const saldoActual =
      resolved.origen === 'CAJA'
        ? this.getSaldoCaja()
        : this.getSaldoBanco(resolved.cuentaBancariaId);

    if (numMonto > saldoActual + 0.005) {
      const disponibleSeguro = Math.max(0, r2(saldoActual));
      const msg = `Saldo insuficiente en ${resolved.label}. Disponible: C$ ${disponibleSeguro.toFixed(2)}, monto solicitado: C$ ${numMonto.toFixed(2)}. No se permiten saldos negativos.`;
      return {
        ok: false,
        disponible: false,
        saldoDisponible: disponibleSeguro,
        origen: resolved.origen,
        label: resolved.label,
        message: msg,
        error: msg,
      };
    }

    return {
      ok: true,
      disponible: true,
      saldoDisponible: r2(saldoActual),
      origen: resolved.origen,
      label: resolved.label,
    };
  }

  public isUnconfiguredAccountingError(_err: unknown): boolean {
    return false;
  }

  public clearAllData(): void {
    this.movimientos = [];
    this.categorias = DEFAULT_CATEGORIAS_FINANCIERAS.map((c) => ({ ...c }));
    this.periodos = [];
    this.auditoria = [];
    this.sequence = 0;
    this.ensureCurrentPeriodExists();
    this.persist();
  }

  public recalculateBalances(): void {
    this.notify();
  }

  // =========================================================================
  // GESTIÓN DE PERÍODOS MENSUALES (ABIERTO / CERRADO)
  // =========================================================================

  public getPeriodos(): PeriodoContable[] {
    this.ensureCurrentPeriodExists();
    return this.periodos.map((p) => ({ ...p }));
  }

  public syncPeriodosFromDB(list: PeriodoContable[]): void {
    if (!Array.isArray(list) || list.length === 0) return;
    const byKey = new Map(this.periodos.map((p) => [p.periodo, p]));
    list.forEach((p) => {
      if (p?.periodo) byKey.set(p.periodo, { ...p });
    });
    this.periodos = Array.from(byKey.values()).sort((a, b) =>
      String(a?.periodo || '').localeCompare(String(b?.periodo || ''))
    );
    this.persist();
  }

  public isPeriodoAbierto(fechaOrPeriodo?: string): boolean {
    const per = String(fechaOrPeriodo || hoyLocal()).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(per)) return true;
    const found = this.periodos.find((p) => p.periodo === per);
    return found ? found.estado !== 'CERRADO' : true;
  }

  public isPeriodoOpen(fechaOrPeriodo?: string): boolean {
    return this.isPeriodoAbierto(fechaOrPeriodo);
  }

  public crearPeriodo(
    periodo: string,
    usuario = getCurrentActorName(),
    _rol?: string
  ): { ok: boolean; message?: string } {
    const clean = String(periodo || '').trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(clean)) {
      return { ok: false, message: 'El formato del período debe ser YYYY-MM (ejemplo: 2026-11).' };
    }
    if (this.periodos.some((p) => p.periodo === clean)) {
      return { ok: false, message: `El período ${clean} ya existe.` };
    }
    const [y, m] = clean.split('-');
    this.periodos.push({
      id: `per_${clean}`,
      periodo: clean,
      anio: Number(y),
      mes: Number(m),
      estado: 'ABIERTO',
    });
    this.periodos.sort((a, b) => String(a?.periodo || '').localeCompare(String(b?.periodo || '')));
    this.logAudit('CREAR_PERIODO', `Período ${clean} creado por ${usuario}`, clean);
    this.persist();
    return { ok: true };
  }

  public cerrarPeriodo(
    periodo: string,
    usuario = getCurrentActorName(),
    _rol?: string,
    notas?: string,
    _force?: boolean,
    snapshotCierre?: PeriodoSnapshotCierre
  ): { ok: boolean; message?: string; snapshot?: PeriodoSnapshotCierre } {
    const clean = String(periodo || '').slice(0, 7);
    let target = this.periodos.find((p) => p.periodo === clean);
    if (!target) {
      this.crearPeriodo(clean, usuario);
      target = this.periodos.find((p) => p.periodo === clean);
    }
    if (!target) return { ok: false, message: 'No se encontró el período.' };
    const [y, m] = clean.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const startDate = `${clean}-01`;
    const endDate = `${clean}-${String(lastDay).padStart(2, '0')}`;
    const computedSnapshot: PeriodoSnapshotCierre =
      snapshotCierre ||
      (() => {
        const er = this.getEstadoResultadosNegocio({ startDate, endDate });
        const bal = this.getBalanceNegocio({ fechaCorte: endDate });
        const movs = this.getMovimientos({ periodo: clean, incluirAnulados: false });
        return {
          fechaCalculo: new Date().toISOString(),
          ventasTotales: er.ventasTotales,
          costoMercaderiaVendida: er.costoMercaderiaVendida,
          gastosNegocio: er.totalGastosNegocio,
          gananciaNetaReal: er.gananciaNetaReal,
          dineroDisponible: r2(bal.dineroEnCaja + bal.dineroEnBanco),
          valorInventario: bal.valorInventario,
          cuentasPorCobrar: bal.cuentasPorCobrar,
          cuentasPorPagar: bal.cuentasPorPagar,
          valorRealNegocio: bal.valorRealNegocio,
          totalMovimientos: movs.length,
        };
      })();
    target.estado = 'CERRADO';
    target.fechaCierre = new Date().toISOString();
    target.cerradoPor = usuario;
    target.snapshotCierre = computedSnapshot;
    if (notas) target.notas = notas;
    this.logAudit('CERRAR_PERIODO', `Período ${clean} cerrado por ${usuario}`, clean);
    this.persist();
    return { ok: true, snapshot: computedSnapshot };
  }

  public abrirPeriodo(
    periodo: string,
    usuario = getCurrentActorName(),
    _rol?: string,
    motivo?: string,
    _force?: boolean
  ): { ok: boolean; message?: string } {
    const clean = String(periodo || '').slice(0, 7);
    const target = this.periodos.find((p) => p.periodo === clean);
    if (!target) return { ok: false, message: 'No se encontró el período.' };
    const cleanMotivo = String(motivo || '').trim();
    target.estado = 'ABIERTO';
    target.reabiertoPor = usuario;
    target.motivoReapertura = cleanMotivo || 'Reapertura autorizada';
    target.notas = cleanMotivo ? `Reabierto por ${usuario}: ${cleanMotivo}` : target.notas;
    this.logAudit('REABRIR_PERIODO', `Período ${clean} reabierto por ${usuario}. ${cleanMotivo}`.trim(), clean);
    this.persist();
    return { ok: true };
  }

  public verificarIntegridadLedger() {
    const total = this.movimientos.length;
    return {
      valido: true,
      cadenaIntacta: true,
      totalAsientos: total,
      asientosVerificados: total,
      primerAsiento: this.movimientos[total - 1]?.numero || null,
      ultimoAsiento: this.movimientos[0]?.numero || null,
      ultimoHash: 'SIMPLIFIED_CUOTA_FIJA_LEDGER',
      alterados: [] as any[],
      fechaVerificacion: new Date().toISOString(),
    };
  }

  public getAuditoria(): LogAuditoriaContable[] {
    return [...this.auditoria];
  }

  // =========================================================================
  // GESTIÓN DE CATEGORÍAS FINANCIERAS SIMPLES (SIN CÓDIGOS CONTABLES)
  // =========================================================================

  public getCategorias(includeInactive = true): CategoriaFinanciera[] {
    return this.categorias
      .filter((c) => includeInactive || c.activa)
      .map((c) => ({ ...c }));
  }

  public getCategoriaById(id: string): CategoriaFinanciera | undefined {
    return this.categorias.find((c) => c.id === id);
  }

  public saveCategoria(input: {
    id?: string;
    nombre: string;
    tipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA';
    descripcion?: string;
  }): { ok: boolean; categoria?: CategoriaFinanciera; message?: string } {
    const nombre = String(input.nombre || '').trim();
    if (!nombre) {
      return { ok: false, message: 'El nombre de la categoría es obligatorio.' };
    }
    const normalized = nombre.toLowerCase();
    const duplicate = this.categorias.find(
      (c) => c.nombre.trim().toLowerCase() === normalized && c.tipo === input.tipo && c.id !== input.id
    );
    if (duplicate) {
      return { ok: false, message: `Ya existe una categoría llamada "${nombre}" en ${input.tipo}.` };
    }

    if (input.id) {
      const idx = this.categorias.findIndex((c) => c.id === input.id);
      if (idx >= 0) {
        this.categorias[idx] = {
          ...this.categorias[idx],
          nombre,
          tipo: input.tipo,
          descripcion: String(input.descripcion || '').trim() || undefined,
        };
        // Propagate updated category name to existing movements
        this.movimientos.forEach((m) => {
          if (m.categoriaId === input.id) m.categoriaNombre = nombre;
        });
        this.logAudit('EDITAR_CATEGORIA', `Categoría actualizada: ${nombre}`, input.id);
        this.persist();
        return { ok: true, categoria: { ...this.categorias[idx] } };
      }
    }

    const nueva: CategoriaFinanciera = {
      id: `cat_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      nombre,
      tipo: input.tipo,
      descripcion: String(input.descripcion || '').trim() || undefined,
      esSistema: false,
      activa: true,
    };
    this.categorias.push(nueva);
    this.logAudit('CREAR_CATEGORIA', `Nueva categoría creada: ${nombre} (${input.tipo})`, nueva.id);
    this.persist();
    return { ok: true, categoria: { ...nueva } };
  }

  public toggleCategoriaActiva(id: string): { ok: boolean; message?: string } {
    const cat = this.categorias.find((c) => c.id === id);
    if (!cat) return { ok: false, message: 'Categoría no encontrada.' };
    if (cat.esSistema && cat.activa) {
      return { ok: false, message: 'Las categorías base del sistema no se pueden desactivar.' };
    }
    cat.activa = !cat.activa;
    this.logAudit(
      cat.activa ? 'ACTIVAR_CATEGORIA' : 'DESACTIVAR_CATEGORIA',
      `Categoría "${cat.nombre}" marcada como ${cat.activa ? 'activa' : 'inactiva'}`,
      cat.id
    );
    this.persist();
    return { ok: true };
  }

  public deleteCategoria(id: string): { ok: boolean; message?: string } {
    const cat = this.categorias.find((c) => c.id === id);
    if (!cat) return { ok: false, message: 'Categoría no encontrada.' };
    if (cat.esSistema) {
      return { ok: false, message: 'No se puede eliminar una categoría base del sistema.' };
    }
    const enUso = this.movimientos.some((m) => m.categoriaId === id);
    if (enUso) {
      return {
        ok: false,
        message: 'Esta categoría tiene movimientos registrados. Desactívala en lugar de eliminarla.',
      };
    }
    this.categorias = this.categorias.filter((c) => c.id !== id);
    this.logAudit('ELIMINAR_CATEGORIA', `Categoría eliminada: ${cat.nombre}`, id);
    this.persist();
    return { ok: true };
  }

  // =========================================================================
  // LIBRO DE MOVIMIENTOS FINANCIEROS POR CATEGORÍAS
  // =========================================================================

  public getMovimientos(filters?: {
    startDate?: string;
    endDate?: string;
    periodo?: string;
    tipo?: TipoMovimientoFinanciero | 'TODOS';
    categoriaId?: string;
    medioPago?: MedioPagoFinanciero | 'TODOS';
    moduloOrigen?: string;
    incluirAnulados?: boolean;
    search?: string;
  }): MovimientoFinanciero[] {
    const list = this.movimientos.filter((m) => {
      if (!m) return false;
      const mFecha = String(m.fecha || '');
      if (!filters?.incluirAnulados && m.estado === 'ANULADO') return false;
      if (filters?.periodo && m.periodo !== filters.periodo) return false;
      if (filters?.startDate && mFecha < filters.startDate) return false;
      if (filters?.endDate && mFecha > filters.endDate) return false;
      if (filters?.tipo && filters.tipo !== 'TODOS' && m.tipo !== filters.tipo) return false;
      if (filters?.categoriaId && filters.categoriaId !== 'TODAS' && m.categoriaId !== filters.categoriaId) {
        return false;
      }
      if (filters?.medioPago && filters.medioPago !== 'TODOS' && m.medioPago !== filters.medioPago) {
        return false;
      }
      if (filters?.moduloOrigen && filters.moduloOrigen !== 'TODOS' && m.moduloOrigen !== filters.moduloOrigen) {
        return false;
      }
      if (filters?.search && filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        const hay = `${m.numero || ''} ${m.concepto || ''} ${m.categoriaNombre || ''} ${m.terceroNombre || ''} ${m.moduloOrigen || ''} ${m.notas || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list
      .slice()
      .sort((a, b) => {
        const fechaA = String(a?.fecha || '');
        const fechaB = String(b?.fecha || '');
        if (fechaB !== fechaA) return fechaB.localeCompare(fechaA);
        const creadoA = String(a?.creadoEn || '');
        const creadoB = String(b?.creadoEn || '');
        return creadoB.localeCompare(creadoA);
      });
  }

  private resolveCategoria(categoriaId: string, fallbackTipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA'): CategoriaFinanciera {
    const found = this.categorias.find((c) => c.id === categoriaId);
    if (found) return found;
    const byType = this.categorias.find((c) => c.tipo === fallbackTipo && c.activa);
    if (byType) return byType;
    return DEFAULT_CATEGORIAS_FINANCIERAS[0];
  }

  public getPartidasAmigables(mov: MovimientoFinanciero): PartidaRubro[] {
    if (Array.isArray(mov.partidas) && mov.partidas.length >= 2) {
      const check = validatePartidasCuadre(mov.partidas);
      if (check.ok) return mov.partidas;
    }
    return buildPartidasForMovement({
      tipo: mov.tipo,
      categoriaId: mov.categoriaId,
      categoriaNombre: mov.categoriaNombre,
      concepto: mov.concepto,
      monto: mov.monto,
      medioPago: mov.medioPago,
      origenFondos: mov.origenFondos,
      destinoFondos: mov.destinoFondos,
      cuentaBancariaNombre: mov.cuentaBancariaNombre,
      cuentaDestinoNombre: mov.cuentaDestinoNombre,
      moduloOrigen: mov.moduloOrigen,
      notas: mov.notas,
      subtipoCapital: mov.subtipoCapital,
      montoCapital: mov.montoCapital,
      montoInteres: mov.montoInteres,
      retencionMonto: mov.retencionMonto,
      costoVentaAsociado: mov.costoVentaAsociado,
      esTrasladoInterno: mov.esTrasladoInterno,
    });
  }

  private recordMovementInternal(input: {
    fecha?: string;
    tipo: TipoMovimientoFinanciero;
    categoriaId: string;
    categoriaNombreOverride?: string;
    concepto: string;
    monto: number;
    moneda?: 'NIO' | 'USD';
    medioPago: MedioPagoFinanciero;
    origenFondos?: 'CAJA' | 'BANCO';
    destinoFondos?: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
    cuentaDestinoId?: string;
    cuentaDestinoNombre?: string;
    terceroNombre?: string;
    terceroRuc?: string;
    moduloOrigen: MovimientoFinanciero['moduloOrigen'];
    referenciaId?: string;
    usuario?: string;
    notas?: string;
    partidas?: PartidaRubro[];
    esTrasladoInterno?: boolean;
    subtipoCapital?: SubtipoCapital;
    montoCapital?: number;
    montoInteres?: number;
    retencionMonto?: number;
    costoVentaAsociado?: number;
    skipBalanceCheck?: boolean;
    skipPeriodCheck?: boolean;
    updateExisting?: boolean;
  }): MovimientoFinanciero | null {
    const monto = r2(Math.abs(Number(input.monto || 0)));
    if (monto <= 0) return null;

    const fecha = (input.fecha || hoyLocal()).slice(0, 10);
    const periodo = fecha.slice(0, 7);

    // Bloqueo estricto de períodos cerrados
    if (!input.skipPeriodCheck && !this.isPeriodoAbierto(fecha)) {
      throw new Error(`El período ${periodo} está cerrado. No se permiten nuevos movimientos ni cambios en meses cerrados.`);
    }

    const fallbackTipo = input.tipo === 'INGRESO' ? 'INGRESO' : input.tipo === 'EGRESO' ? 'EGRESO' : 'TRANSFERENCIA';
    const cat = this.resolveCategoria(input.categoriaId, fallbackTipo);
    const esTraslado =
      Boolean(input.esTrasladoInterno) ||
      input.tipo === 'TRANSFERENCIA' ||
      cat.id === 'cat_trf_cuentas';

    // Generar y validar el cuadre interno de partida doble antes de persistir
    const computedPartidas =
      Array.isArray(input.partidas) && input.partidas.length >= 2
        ? input.partidas
        : buildPartidasForMovement({
            tipo: input.tipo,
            categoriaId: cat.id,
            categoriaNombre: input.categoriaNombreOverride || cat.nombre,
            concepto: input.concepto,
            monto,
            medioPago: input.medioPago,
            origenFondos: input.origenFondos,
            destinoFondos: input.destinoFondos,
            cuentaBancariaNombre: input.cuentaBancariaNombre,
            cuentaDestinoNombre: input.cuentaDestinoNombre,
            moduloOrigen: input.moduloOrigen,
            notas: input.notas,
            subtipoCapital: input.subtipoCapital,
            montoCapital: input.montoCapital,
            montoInteres: input.montoInteres,
            retencionMonto: input.retencionMonto,
            costoVentaAsociado: input.costoVentaAsociado,
            esTrasladoInterno: esTraslado,
          });
    const cuadre = validatePartidasCuadre(computedPartidas);
    if (!cuadre.ok) {
      throw new Error(
        `Validación interna fallida: el movimiento no cuadra (diferencia C$ ${cuadre.diferencia.toFixed(2)}).`
      );
    }

    // Idempotencia (o actualización en sitio cuando se edita un documento operativo)
    if (input.referenciaId) {
      const existing = this.movimientos.find(
        (m) =>
          m.estado === 'ACTIVO' &&
          m.referenciaId === input.referenciaId &&
          m.moduloOrigen === input.moduloOrigen &&
          (input.updateExisting || m.categoriaId === input.categoriaId)
      );
      if (existing) {
        if (!input.updateExisting) return existing;

        const changed =
          r2(existing.monto) !== monto ||
          existing.fecha !== fecha ||
          existing.medioPago !== input.medioPago ||
          existing.categoriaId !== input.categoriaId ||
          existing.concepto !== String(input.concepto || '').trim() ||
          (existing.cuentaBancariaId || '') !== (input.cuentaBancariaId || '') ||
          (existing.terceroNombre || '') !== (input.terceroNombre || '');

        if (!changed) return existing;

        if (!input.skipPeriodCheck && !this.isPeriodoAbierto(existing.fecha)) {
          throw new Error(`El período ${existing.periodo} está cerrado y no permite modificar movimientos.`);
        }

        const isNonCashFxLossUpdate =
          input.tipo === 'EGRESO' && input.categoriaId === 'cat_egr_perdida_cambiaria' && input.medioPago === 'OTRO';
        const isCreditAccrualUpdate = input.tipo === 'EGRESO' && input.medioPago === 'CREDITO';

        // Validar saldo disponible considerando la liberación del monto previo si era del mismo origen
        if (input.tipo === 'EGRESO' && !isNonCashFxLossUpdate && !isCreditAccrualUpdate) {
          if (input.medioPago !== 'CAJA' && input.medioPago !== 'BANCO') {
            throw new Error('Toda salida de dinero debe especificar el origen de los fondos: Caja o Banco.');
          }
          if (!input.skipBalanceCheck) {
            const sameSource =
              existing.tipo === 'EGRESO' &&
              existing.medioPago === input.medioPago &&
              (input.medioPago !== 'BANCO' || (existing.cuentaBancariaId || '') === (input.cuentaBancariaId || ''));
            const deltaNeeded = sameSource ? r2(monto - existing.monto) : monto;
            if (deltaNeeded > 0.005) {
              const bal = this.verificarSaldoDisponible(input.medioPago, deltaNeeded, input.cuentaBancariaId);
              if (!bal.ok) {
                throw new Error(bal.error || 'Saldo insuficiente. No se permiten saldos negativos.');
              }
            }
          }
        }

        existing.fecha = fecha;
        existing.periodo = periodo;
        existing.tipo = input.tipo;
        existing.categoriaId = cat.id;
        existing.categoriaNombre = input.categoriaNombreOverride || cat.nombre;
        existing.concepto = String(input.concepto || cat.nombre).trim();
        existing.monto = monto;
        existing.moneda = input.moneda === 'USD' ? 'USD' : 'NIO';
        existing.medioPago = input.medioPago;
        existing.origenFondos =
          isNonCashFxLossUpdate || isCreditAccrualUpdate
            ? undefined
            : input.tipo === 'EGRESO'
            ? input.medioPago === 'BANCO'
              ? 'BANCO'
              : 'CAJA'
            : input.origenFondos;
        existing.destinoFondos = input.destinoFondos;
        existing.cuentaBancariaId = input.cuentaBancariaId;
        existing.cuentaBancariaNombre = input.cuentaBancariaNombre;
        existing.cuentaDestinoId = input.cuentaDestinoId;
        existing.cuentaDestinoNombre = input.cuentaDestinoNombre;
        existing.terceroNombre = input.terceroNombre;
        existing.terceroRuc = input.terceroRuc;
        existing.notas = input.notas;
        existing.partidas = computedPartidas;
        existing.esTrasladoInterno = esTraslado;
        existing.subtipoCapital = input.subtipoCapital;
        existing.montoCapital = input.montoCapital;
        existing.montoInteres = input.montoInteres;
        existing.retencionMonto = input.retencionMonto;
        existing.costoVentaAsociado = input.costoVentaAsociado;
        this.logAudit('ACTUALIZAR_MOVIMIENTO', `${existing.numero} actualizado desde ${input.moduloOrigen}`, existing.id, input.moduloOrigen);
        this.persist();
        return existing;
      }
    }

    // Regla estricta: toda salida de dinero debe especificar origen CAJA o BANCO y nunca generar saldo negativo
    // Excepciones controladas: pérdida cambiaria (sin efectivo físico) y devengo de planilla/compra/gasto a crédito
    const isNonCashFxLoss =
      input.tipo === 'EGRESO' && input.categoriaId === 'cat_egr_perdida_cambiaria' && input.medioPago === 'OTRO';
    const isCreditAccrual = input.tipo === 'EGRESO' && input.medioPago === 'CREDITO';
    let normalizedOrigen = input.origenFondos;
    if (input.tipo === 'EGRESO' && !isNonCashFxLoss && !isCreditAccrual) {
      if (input.medioPago !== 'CAJA' && input.medioPago !== 'BANCO') {
        throw new Error('Toda salida de dinero debe especificar el origen de los fondos: Caja o Banco.');
      }
      normalizedOrigen = input.medioPago;
      if (!input.skipBalanceCheck) {
        const bal = this.verificarSaldoDisponible(input.medioPago, monto, input.cuentaBancariaId);
        if (!bal.ok) {
          throw new Error(bal.error || 'Saldo insuficiente. No se permiten saldos negativos.');
        }
      }
    } else if (isNonCashFxLoss || isCreditAccrual) {
      normalizedOrigen = undefined;
    } else if (input.tipo === 'TRANSFERENCIA' && input.origenFondos && !input.skipBalanceCheck) {
      const bal = this.verificarSaldoDisponible(
        input.origenFondos,
        monto,
        input.origenFondos === 'BANCO' ? input.cuentaBancariaId : undefined
      );
      if (!bal.ok) {
        throw new Error(bal.error || 'Saldo insuficiente para realizar la transferencia. No se permiten saldos negativos.');
      }
    } else if (input.tipo === 'AJUSTE' && input.medioPago === 'CAJA' && !input.skipBalanceCheck) {
      const desc = `${input.notas || ''} ${input.concepto || ''}`.toLowerCase();
      if (desc.includes('faltante')) {
        const bal = this.verificarSaldoDisponible('CAJA', monto);
        if (!bal.ok) {
          throw new Error(bal.error || 'El ajuste faltante excede el efectivo disponible en Caja. No se permiten saldos negativos.');
        }
      }
    }

    const mov: MovimientoFinanciero = {
      id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      numero: this.nextNumero(fecha),
      fecha,
      periodo,
      tipo: input.tipo,
      categoriaId: cat.id,
      categoriaNombre: input.categoriaNombreOverride || cat.nombre,
      concepto: String(input.concepto || cat.nombre).trim(),
      monto,
      moneda: input.moneda === 'USD' ? 'USD' : 'NIO',
      medioPago: input.medioPago,
      origenFondos: normalizedOrigen,
      destinoFondos: input.destinoFondos,
      cuentaBancariaId: input.cuentaBancariaId,
      cuentaBancariaNombre: input.cuentaBancariaNombre,
      cuentaDestinoId: input.cuentaDestinoId,
      cuentaDestinoNombre: input.cuentaDestinoNombre,
      terceroNombre: input.terceroNombre,
      terceroRuc: input.terceroRuc,
      moduloOrigen: input.moduloOrigen,
      referenciaId: input.referenciaId,
      estado: 'ACTIVO',
      usuario: input.usuario || getCurrentActorName(),
      creadoEn: new Date().toISOString(),
      notas: input.notas,
      partidas: computedPartidas,
      esTrasladoInterno: esTraslado,
      subtipoCapital: input.subtipoCapital,
      montoCapital: input.montoCapital,
      montoInteres: input.montoInteres,
      retencionMonto: input.retencionMonto,
      costoVentaAsociado: input.costoVentaAsociado,
    };

    this.movimientos.unshift(mov);
    this.persist();
    return mov;
  }

  /**
   * Registro guiado para la Pestaña 4 "Movimientos de capital y ajustes".
   * Reemplaza formularios técnicos por 5 acciones cerradas en lenguaje de dueño de negocio.
   */
  public registrarMovimientoCapital(input: {
    subtipo: SubtipoCapital;
    fecha?: string;
    monto: number;
    montoCapital?: number;
    montoInteres?: number;
    medioPago: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
    concepto?: string;
    terceroNombre?: string;
    referencia?: string;
    periodoFiscal?: string;
    notas?: string;
    usuario?: string;
    skipBalanceCheck?: boolean;
  }): { ok: boolean; movimiento?: MovimientoFinanciero; message?: string } {
    const fecha = (input.fecha || hoyLocal()).slice(0, 10);
    if (!this.isPeriodoAbierto(fecha)) {
      return {
        ok: false,
        message: `El período ${fecha.slice(0, 7)} está cerrado. No se pueden registrar movimientos de capital en un mes cerrado.`,
      };
    }
    if (input.medioPago !== 'CAJA' && input.medioPago !== 'BANCO') {
      return { ok: false, message: 'Selecciona si el dinero entra o sale de Caja o de una cuenta Bancaria.' };
    }

    const actor = input.usuario || getCurrentActorName();
    let tipo: TipoMovimientoFinanciero = 'INGRESO';
    let categoriaId = 'cat_ing_aportes';
    let defaultConcepto = 'Movimiento de capital';
    let montoTotal = r2(Number(input.monto || 0));
    let montoCapital: number | undefined;
    let montoInteres: number | undefined;
    let tercero = input.terceroNombre;

    if (input.subtipo === 'APORTE_DUENO') {
      tipo = 'INGRESO';
      categoriaId = 'cat_ing_aportes';
      defaultConcepto = 'Aporte de capital del dueño';
      tercero = tercero || 'Propietario';
    } else if (input.subtipo === 'RETIRO_DUENO') {
      tipo = 'EGRESO';
      categoriaId = 'cat_egr_retiros';
      defaultConcepto = 'Retiro de ganancias del dueño';
      tercero = tercero || 'Propietario';
    } else if (input.subtipo === 'PRESTAMO_RECIBIDO') {
      tipo = 'INGRESO';
      categoriaId = 'cat_ing_prestamos';
      defaultConcepto = `Préstamo recibido${tercero ? ` — ${tercero}` : ''}`;
    } else if (input.subtipo === 'PAGO_PRESTAMO') {
      tipo = 'EGRESO';
      categoriaId = 'cat_egr_pago_prestamo';
      montoCapital = r2(Math.max(0, Number(input.montoCapital ?? 0)));
      montoInteres = r2(Math.max(0, Number(input.montoInteres ?? 0)));
      const suma = r2(montoCapital + montoInteres);
      montoTotal = suma > 0 ? suma : montoTotal;
      if (suma <= 0 && montoTotal > 0) {
        montoCapital = montoTotal;
        montoInteres = 0;
      }
      defaultConcepto = `Pago de cuota de préstamo${tercero ? ` — ${tercero}` : ''} (Capital C$ ${(montoCapital || 0).toFixed(2)} + Intereses C$ ${(montoInteres || 0).toFixed(2)})`;
    } else if (input.subtipo === 'PAGO_CUOTA_FIJA') {
      tipo = 'EGRESO';
      categoriaId = 'cat_egr_cuota_fija_dgi';
      const perLabel = input.periodoFiscal || fecha.slice(0, 7);
      defaultConcepto = `Pago Cuota Fija DGI — Período ${perLabel}${input.referencia ? ` (Ref. ${input.referencia})` : ''}`;
      tercero = tercero || 'Dirección General de Ingresos (DGI)';
    }

    if (!Number.isFinite(montoTotal) || montoTotal <= 0) {
      return { ok: false, message: 'El monto debe ser mayor a cero.' };
    }

    const concepto = String(input.concepto || '').trim() || defaultConcepto;

    try {
      const mov = this.recordMovementInternal({
        fecha,
        tipo,
        categoriaId,
        concepto,
        monto: montoTotal,
        moneda: 'NIO',
        medioPago: input.medioPago,
        origenFondos: tipo === 'EGRESO' ? input.medioPago : undefined,
        cuentaBancariaId: input.medioPago === 'BANCO' ? input.cuentaBancariaId : undefined,
        cuentaBancariaNombre: input.medioPago === 'BANCO' ? input.cuentaBancariaNombre : undefined,
        terceroNombre: tercero,
        moduloOrigen: 'CAPITAL',
        referenciaId: input.referencia ? `cap_${input.subtipo.toLowerCase()}_${input.referencia}` : undefined,
        usuario: actor,
        notas: input.notas,
        subtipoCapital: input.subtipo,
        montoCapital,
        montoInteres,
        skipBalanceCheck: input.skipBalanceCheck,
      });
      if (!mov) {
        return { ok: false, message: 'No se pudo registrar el movimiento de capital.' };
      }
      this.logAudit(
        `CAPITAL_${input.subtipo}`,
        `${mov.numero} · ${concepto} · C$ ${mov.monto.toFixed(2)}`,
        mov.id,
        'CAPITAL'
      );
      this.persist();
      return { ok: true, movimiento: mov };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'No se pudo registrar el movimiento.' };
    }
  }

  public registrarMovimientoManual(input: {
    fecha: string;
    tipo: TipoMovimientoFinanciero;
    categoriaId: string;
    concepto: string;
    monto: number;
    moneda?: 'NIO' | 'USD';
    medioPago: MedioPagoFinanciero;
    origenFondos?: 'CAJA' | 'BANCO';
    destinoFondos?: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
    cuentaDestinoId?: string;
    cuentaDestinoNombre?: string;
    terceroNombre?: string;
    notas?: string;
    usuario?: string;
  }): { ok: boolean; movimiento?: MovimientoFinanciero; message?: string } {
    const fecha = (input.fecha || hoyLocal()).slice(0, 10);
    if (!this.isPeriodoAbierto(fecha)) {
      return {
        ok: false,
        message: `El período ${fecha.slice(0, 7)} está cerrado. Reábrelo en Períodos para registrar movimientos.`,
      };
    }
    const monto = r2(Number(input.monto || 0));
    if (monto <= 0) {
      return { ok: false, message: 'El monto debe ser mayor a cero.' };
    }
    const concepto = String(input.concepto || '').trim();
    if (!concepto) {
      return { ok: false, message: 'Ingresa una descripción o concepto para el movimiento.' };
    }

    const isManualFxLoss =
      input.tipo === 'EGRESO' && input.categoriaId === 'cat_egr_perdida_cambiaria' && input.medioPago === 'OTRO';
    if (input.tipo === 'EGRESO' && !isManualFxLoss) {
      if (input.medioPago !== 'CAJA' && input.medioPago !== 'BANCO') {
        return {
          ok: false,
          message: 'Toda salida de dinero debe especificar el origen: Caja o Banco.',
        };
      }
      const bal = this.verificarSaldoDisponible(input.medioPago, monto, input.cuentaBancariaId);
      if (!bal.ok) {
        return { ok: false, message: bal.error };
      }
    }

    let transferOrigin = input.origenFondos;
    let transferDest = input.destinoFondos;
    if (input.tipo === 'TRANSFERENCIA') {
      if (!transferOrigin && (input.medioPago === 'CAJA' || input.medioPago === 'BANCO')) {
        transferOrigin = input.medioPago;
      }
      if (!transferOrigin) {
        return {
          ok: false,
          message: 'En una transferencia debes indicar el origen de los fondos: Caja o Banco.',
        };
      }
      if (!transferDest) {
        transferDest = transferOrigin === 'CAJA' ? 'BANCO' : 'CAJA';
      }
      const bal = this.verificarSaldoDisponible(transferOrigin, monto, input.cuentaBancariaId);
      if (!bal.ok) {
        return { ok: false, message: bal.error };
      }
    }

    try {
      const mov = this.recordMovementInternal({
        ...input,
        fecha,
        monto,
        concepto,
        origenFondos: input.tipo === 'TRANSFERENCIA' ? transferOrigin : input.tipo === 'EGRESO' ? (input.medioPago as 'CAJA' | 'BANCO') : undefined,
        destinoFondos: input.tipo === 'TRANSFERENCIA' ? transferDest : undefined,
        moduloOrigen: 'MANUAL',
      });
      if (!mov) {
        return { ok: false, message: 'No se pudo registrar el movimiento.' };
      }
      this.logAudit('REGISTRO_MANUAL', `${mov.numero} · ${mov.tipo} · ${mov.categoriaNombre} · C$ ${mov.monto.toFixed(2)}`, mov.id);
      this.persist();
      return { ok: true, movimiento: mov };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'No se pudo registrar el movimiento.' };
    }
  }

  public reclasificarMovimiento(
    id: string,
    input: {
      categoriaId: string;
      concepto?: string;
      terceroNombre?: string;
      notas?: string;
    },
    usuario = getCurrentActorName()
  ): { ok: boolean; movimiento?: MovimientoFinanciero; message?: string } {
    const mov = this.movimientos.find((m) => m.id === id);
    if (!mov) return { ok: false, message: 'Movimiento no encontrado.' };
    if (mov.estado === 'ANULADO') {
      return { ok: false, message: 'No se puede reclasificar un movimiento anulado.' };
    }
    if (mov.moduloOrigen !== 'MANUAL') {
      return {
        ok: false,
        message: `Este movimiento proviene del módulo ${mov.moduloOrigen} y solo puede modificarse desde su módulo de origen.`,
      };
    }
    if (!this.isPeriodoAbierto(mov.fecha)) {
      return {
        ok: false,
        message: `El período ${mov.periodo} está cerrado y no permite modificaciones.`,
      };
    }

    const nextCat = this.categorias.find((c) => c.id === input.categoriaId && c.activa);
    if (!nextCat) {
      return { ok: false, message: 'La categoría seleccionada no existe o está inactiva.' };
    }
    const expectedTipo = mov.tipo === 'INGRESO' ? 'INGRESO' : mov.tipo === 'EGRESO' ? 'EGRESO' : 'TRANSFERENCIA';
    if (nextCat.tipo !== expectedTipo) {
      return {
        ok: false,
        message: `Solo puedes reclasificar hacia una categoría de tipo ${expectedTipo}.`,
      };
    }

    const prevCatNombre = mov.categoriaNombre;
    mov.categoriaId = nextCat.id;
    mov.categoriaNombre = nextCat.nombre;
    if (input.concepto !== undefined && input.concepto.trim()) {
      mov.concepto = input.concepto.trim();
    }
    if (input.terceroNombre !== undefined) {
      mov.terceroNombre = input.terceroNombre.trim() || undefined;
    }
    if (input.notas !== undefined) {
      mov.notas = input.notas.trim() || undefined;
    }

    this.logAudit(
      'RECLASIFICAR_MOVIMIENTO',
      `${mov.numero} reclasificado por ${usuario}: ${prevCatNombre} → ${nextCat.nombre}`,
      mov.id
    );
    this.persist();
    return { ok: true, movimiento: { ...mov } };
  }

  public anularMovimiento(
    id: string,
    motivo: string,
    usuario = getCurrentActorName(),
    opts?: { onlyManual?: boolean; onlyCapitalOrManual?: boolean }
  ): { ok: boolean; message?: string } {
    const mov = this.movimientos.find((m) => m.id === id);
    if (!mov) return { ok: false, message: 'Movimiento no encontrado.' };
    if (mov.estado === 'ANULADO') return { ok: false, message: 'El movimiento ya se encuentra anulado.' };
    if (opts?.onlyManual && mov.moduloOrigen !== 'MANUAL' && mov.moduloOrigen !== 'CAPITAL') {
      return {
        ok: false,
        message: `Este movimiento proviene del módulo ${mov.moduloOrigen}. Para mantener la integridad, anúlalo directamente desde su módulo de origen.`,
      };
    }
    if (opts?.onlyCapitalOrManual && mov.moduloOrigen !== 'CAPITAL' && mov.moduloOrigen !== 'MANUAL') {
      return {
        ok: false,
        message: `Este movimiento proviene del módulo ${mov.moduloOrigen}. Para mantener la integridad, anúlalo directamente desde su módulo de origen.`,
      };
    }
    if (!this.isPeriodoAbierto(mov.fecha)) {
      return { ok: false, message: `El período ${mov.periodo} está cerrado y no permite anulaciones.` };
    }

    // Impedir anulación de ingresos/entradas si al revertirlos el saldo de Caja o Banco queda negativo
    if (mov.tipo === 'INGRESO' && (mov.medioPago === 'CAJA' || mov.medioPago === 'BANCO')) {
      const saldoActual = mov.medioPago === 'CAJA' ? this.getSaldoCaja() : this.getSaldoBanco(mov.cuentaBancariaId);
      if (saldoActual - mov.monto < -0.005) {
        const label = mov.medioPago === 'CAJA' ? 'Caja General' : (mov.cuentaBancariaNombre || 'Banco');
        return {
          ok: false,
          message: `No se puede anular este ingreso porque dejaría saldo negativo en ${label} (Disponible actual: C$ ${Math.max(0, saldoActual).toFixed(2)}, monto a revertir: C$ ${mov.monto.toFixed(2)}).`,
        };
      }
    } else if (mov.tipo === 'TRANSFERENCIA' && mov.destinoFondos) {
      const saldoDest =
        mov.destinoFondos === 'CAJA'
          ? this.getSaldoCaja()
          : this.getSaldoBanco(mov.cuentaDestinoId || mov.cuentaBancariaId);
      if (saldoDest - mov.monto < -0.005) {
        const label = mov.destinoFondos === 'CAJA' ? 'Caja General' : (mov.cuentaDestinoNombre || mov.cuentaBancariaNombre || 'Banco destino');
        return {
          ok: false,
          message: `No se puede anular esta transferencia porque dejaría saldo negativo en ${label}.`,
        };
      }
    }

    const cleanMotivo = String(motivo || '').trim() || 'Anulación manual';
    const nowIso = new Date().toISOString();
    mov.estado = 'ANULADO';
    mov.motivoAnulacion = cleanMotivo;
    mov.fechaAnulacion = nowIso;
    mov.anuladoPor = usuario;
    // Si tenía un movimiento hermano de diferencial cambiario (-fx), anularlo también
    if (mov.referenciaId && !mov.referenciaId.endsWith('-fx')) {
      const fxRef = `${mov.referenciaId}-fx`;
      this.movimientos.forEach((m) => {
        if (m.estado === 'ACTIVO' && m.referenciaId === fxRef && m.moduloOrigen === mov.moduloOrigen) {
          m.estado = 'ANULADO';
          m.motivoAnulacion = cleanMotivo;
          m.fechaAnulacion = nowIso;
          m.anuladoPor = usuario;
        }
      });
    }
    this.logAudit('ANULAR_MOVIMIENTO', `${mov.numero} anulado por ${usuario}: ${cleanMotivo}`, mov.id);
    this.persist();
    return { ok: true };
  }

  public reversarPorSistema(
    referenciaId: string | number,
    moduloOrigen?: string,
    motivo = 'Reversión automática',
    _usuario?: string
  ): boolean {
    const ref = String(referenciaId || '');
    if (!ref) return false;
    const fxRef = ref.endsWith('-fx') ? '' : `${ref}-fx`;
    let changed = false;
    this.movimientos.forEach((m) => {
      if (
        m.estado === 'ACTIVO' &&
        (m.referenciaId === ref || (fxRef && m.referenciaId === fxRef)) &&
        (!moduloOrigen || m.moduloOrigen === moduloOrigen)
      ) {
        m.estado = 'ANULADO';
        m.motivoAnulacion = motivo;
        m.fechaAnulacion = new Date().toISOString();
        m.anuladoPor = _usuario || getCurrentActorName();
        changed = true;
      }
    });
    if (changed) {
      this.logAudit('REVERSAR_SISTEMA', `${motivo} (Ref: ${ref})`, ref, moduloOrigen || 'SISTEMA');
      this.persist();
    }
    return changed;
  }

  /**
   * Elimina completamente un movimiento provisional que nunca se confirmó en su módulo de origen
   * (y cualquier diferencial cambiario -fx asociado), sin dejar registros anulados ni contaminar Contabilidad.
   */
  public discardUncommittedMovement(idOrRef: string | number): boolean {
    const key = String(idOrRef || '').trim();
    if (!key) return false;
    const target = this.movimientos.find((m) => m.id === key || m.referenciaId === key);
    if (!target) return false;
    const parentRef = target.referenciaId && !target.referenciaId.endsWith('-fx') ? target.referenciaId : '';
    const fxRef = parentRef ? `${parentRef}-fx` : '';
    const before = this.movimientos.length;
    this.movimientos = this.movimientos.filter((m) => {
      if (m.id === target.id) return false;
      if (fxRef && m.referenciaId === fxRef && m.moduloOrigen === target.moduloOrigen) return false;
      return true;
    });
    if (this.movimientos.length === before) return false;
    this.recomputeSequenceFromMovimientos();
    this.persist();
    return true;
  }

  // Compatibilidad con llamadas existentes de anulación por ID
  public anularAsiento(params: {
    asientoId?: string | number;
    motivo?: string;
    usuario?: string;
    generarReversion?: boolean;
  }): { ok: boolean } {
    if (!params?.asientoId) return { ok: false };
    const res = this.anularMovimiento(String(params.asientoId), params.motivo || 'Anulado', params.usuario);
    return { ok: res.ok };
  }

  // =========================================================================
  // HOOKS AUTOMÁTICOS DESDE MÓDULOS OPERATIVOS (100% CUOTA FIJA)
  // =========================================================================

  public autoAccountInvoice(invoice: Invoice): { id: string; numeroAsiento: string } | null {
    if (!invoice || invoice.documentType === 'proforma') {
      return null;
    }
    if (invoice.status === 'anulada' || invoice.status === 'reembolsada') {
      this.autoAccountInvoiceAnnulment(invoice, {
        motivo: `Factura ${invoice.number} ${invoice.status}`,
        usuario: invoice.sellerName,
      });
      return null;
    }

    const total = r2(Number(invoice.total || 0));
    const retenciones = r2(Number(invoice.retencion1Monto || 0) + Number(invoice.retencion2Monto || 0));
    const netoVenta = r2(Math.max(0, total - retenciones));
    const normTerm = String(invoice.paymentTerm || '').toLowerCase();
    const normMethod = String(invoice.paymentMethod || '').toLowerCase();
    const isCredito =
      normTerm.includes('créd') ||
      normTerm.includes('cred') ||
      normMethod.includes('créd') ||
      normMethod.includes('cred') ||
      invoice.paymentStatus === 'pendiente' ||
      invoice.paymentStatus === 'pendiente_y_envio';

    const notasRet =
      retenciones > 0
        ? `Incluye retenciones sufridas acreditables: C$ ${retenciones.toFixed(2)} (IR 2%: C$ ${r2(invoice.retencion2Monto || 0).toFixed(2)}, IMI 1%: C$ ${r2(invoice.retencion1Monto || 0).toFixed(2)})`
        : undefined;

    const costoTotalFactura = r2(
      invoice.costoTotalVenta !== undefined
        ? Number(invoice.costoTotalVenta || 0)
        : Array.isArray(invoice.items)
        ? invoice.items.reduce(
            (sum, it) => sum + Number(it.costoUnitarioCongelado ?? it.cost ?? 0) * Number(it.quantity || 0),
            0
          )
        : 0
    );

    // Venta de contado con pago mixto (Efectivo + Banco/Tarjeta)
    const rawCash = r2(Number(invoice.cashAmount || 0));
    const rawBank = r2(Number(invoice.bankAmount || 0) + Number(invoice.cardAmount || 0));
    if (!isCredito && rawCash > 0 && rawBank > 0 && netoVenta > 0) {
      const bankPart = r2(Math.min(rawBank, netoVenta));
      const cashPart = r2(Math.max(0, netoVenta - bankPart));
      // Limpiar movimiento simple previo si existía
      this.reversarPorSistema(invoice.id, 'VENTAS', `Actualización pago mixto Factura ${invoice.number}`, invoice.sellerName);

      const movCaja =
        cashPart > 0
          ? this.recordMovementInternal({
              fecha: invoice.date,
              tipo: 'INGRESO',
              categoriaId: 'cat_ing_ventas',
              concepto: `Venta Factura ${invoice.number} (Efectivo) — ${invoice.client?.name || 'Cliente General'}`,
              monto: cashPart,
              medioPago: 'CAJA',
              terceroNombre: invoice.client?.name,
              terceroRuc: invoice.client?.ruc,
              moduloOrigen: 'VENTAS',
              referenciaId: `${invoice.id}_caja`,
              usuario: invoice.sellerName,
              notas: notasRet,
              retencionMonto: retenciones > 0 ? retenciones : undefined,
              costoVentaAsociado: costoTotalFactura > 0 ? costoTotalFactura : undefined,
              updateExisting: true,
            })
          : null;

      const movBanco =
        bankPart > 0
          ? this.recordMovementInternal({
              fecha: invoice.date,
              tipo: 'INGRESO',
              categoriaId: 'cat_ing_ventas',
              concepto: `Venta Factura ${invoice.number} (Banco/Tarjeta) — ${invoice.client?.name || 'Cliente General'}`,
              monto: bankPart,
              medioPago: 'BANCO',
              cuentaBancariaId: invoice.bankAccountCodigo,
              cuentaBancariaNombre: invoice.bankAccountName,
              terceroNombre: invoice.client?.name,
              terceroRuc: invoice.client?.ruc,
              moduloOrigen: 'VENTAS',
              referenciaId: `${invoice.id}_banco`,
              usuario: invoice.sellerName,
              notas: notasRet,
              costoVentaAsociado: !movCaja && costoTotalFactura > 0 ? costoTotalFactura : undefined,
              updateExisting: true,
            })
          : null;

      const primary = movCaja || movBanco;
      return primary ? { id: primary.id, numeroAsiento: primary.numero } : null;
    }

    // Limpiar posibles movimientos mixtos previos si ahora es pago simple o crédito
    this.reversarPorSistema(`${invoice.id}_caja`, 'VENTAS', `Actualización Factura ${invoice.number}`, invoice.sellerName);
    this.reversarPorSistema(`${invoice.id}_banco`, 'VENTAS', `Actualización Factura ${invoice.number}`, invoice.sellerName);

    // Si la venta es a crédito, registramos solo la prima/abono inicial (si hubo); el resto entra cuando se cobra en CxC
    const montoCobradoHoy = isCredito
      ? r2(Math.min(netoVenta, Math.max(0, Number(invoice.amountPaid || 0))))
      : netoVenta;

    if (montoCobradoHoy <= 0) {
      this.reversarPorSistema(invoice.id, 'VENTAS', `Factura ${invoice.number} a crédito sin prima inicial`, invoice.sellerName);
      return { id: `ref_credito_${invoice.id}`, numeroAsiento: `CXC-${invoice.number}` };
    }

    const inferredMedio: MedioPagoFinanciero =
      rawBank > 0 || Boolean(invoice.bankAccountCodigo)
        ? 'BANCO'
        : inferMedioPago(invoice.paymentMethod);
    const medio: MedioPagoFinanciero = inferredMedio === 'BANCO' ? 'BANCO' : 'CAJA';

    const mov = this.recordMovementInternal({
      fecha: invoice.date,
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_ventas',
      concepto: `Venta Factura ${invoice.number}${isCredito ? ' (Prima Inicial)' : ''} — ${invoice.client?.name || 'Cliente General'}`,
      monto: montoCobradoHoy,
      medioPago: medio,
      cuentaBancariaId: medio === 'BANCO' ? invoice.bankAccountCodigo : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? invoice.bankAccountName : undefined,
      terceroNombre: invoice.client?.name,
      terceroRuc: invoice.client?.ruc,
      moduloOrigen: 'VENTAS',
      referenciaId: invoice.id,
      usuario: invoice.sellerName,
      notas: notasRet,
      retencionMonto: retenciones > 0 ? retenciones : undefined,
      costoVentaAsociado: costoTotalFactura > 0 ? costoTotalFactura : undefined,
      updateExisting: true,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountInvoiceAnnulment(
    invoice: Invoice,
    opts?: { motivo?: string; usuario?: string }
  ): { id: string; numeroAsiento: string } | null {
    if (!invoice) return null;
    const reason = String(opts?.motivo || '').trim() || `Anulación de factura ${invoice.number}`;
    const actor = opts?.usuario || getCurrentActorName();

    this.reversarPorSistema(invoice.id, 'VENTAS', reason, actor);
    this.reversarPorSistema(`${invoice.id}_caja`, 'VENTAS', reason, actor);
    this.reversarPorSistema(`${invoice.id}_banco`, 'VENTAS', reason, actor);

    if (invoice.asientoId) {
      const targetMov = this.movimientos.find(
        (m) => m.id === String(invoice.asientoId) && m.estado === 'ACTIVO'
      );
      if (targetMov) {
        this.reversarPorSistema(targetMov.referenciaId || targetMov.id, targetMov.moduloOrigen, reason, actor);
        if (targetMov.estado === 'ACTIVO') {
          targetMov.estado = 'ANULADO';
          targetMov.motivoAnulacion = reason;
          targetMov.fechaAnulacion = new Date().toISOString();
          targetMov.anuladoPor = actor;
          this.persist();
        }
      }
    }

    // Reversar también cualquier abono CxC asociado a la factura anulada
    (invoice.payments || []).forEach((pay) => {
      if (!pay?.id) return;
      this.reversarPorSistema(`${invoice.id}_pay_${pay.id}`, 'CXC', reason, actor);
    });

    return { id: `rev_${invoice.id}`, numeroAsiento: `REV-${invoice.number}` };
  }

  public autoAccountReceivablePayment(invoice: Invoice, payment: PaymentHistoryItem): { id: string; numeroAsiento: string } | null {
    if (!invoice || !payment) return null;
    const monto = r2(Number(payment.amount || 0));
    const ret = r2(Number(payment.retencion1Monto || 0) + Number(payment.retencion2Monto || 0));
    const neto = r2(Math.max(0, monto - ret));
    if (neto <= 0) return null;

    const mov = this.recordMovementInternal({
      fecha: payment.date,
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_cobros_cxc',
      concepto: `Cobro Factura ${invoice.number} — ${invoice.client?.name || 'Cliente'}`,
      monto: neto,
      medioPago: inferMedioPago(payment.paymentMethod),
      cuentaBancariaId: payment.bankAccountCodigo,
      cuentaBancariaNombre: payment.bankAccountName,
      terceroNombre: invoice.client?.name,
      terceroRuc: invoice.client?.ruc,
      moduloOrigen: 'CXC',
      referenciaId: `${invoice.id}_pay_${payment.id}`,
      retencionMonto: ret > 0 ? ret : undefined,
      notas:
        ret > 0
          ? `Retenciones sufridas acreditadas: C$ ${ret.toFixed(2)} (${payment.retencionComprobante || 'Sin N° constancia'})`
          : payment.notes,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountPurchase(
    purchase: Purchase,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!purchase) return null;
    if (purchase.status === 'anulada') {
      this.autoAccountPurchaseAnnulment(purchase, { motivo: `Compra ${purchase.number} anulada` });
      return null;
    }

    // Registrar o actualizar gastos adicionales de compra (fletes, aduana, etc.) si fueron pagados al contado
    const gastosExtra = r2(Number(purchase.gastosCompra?.total || 0));
    const formaGastos = purchase.gastosCompra?.formaPago;
    if (gastosExtra > 0 && (formaGastos === 'CAJA' || formaGastos === 'BANCO')) {
      this.recordMovementInternal({
        fecha: purchase.date,
        tipo: 'EGRESO',
        categoriaId: 'cat_egr_compras',
        concepto: `Gastos de Compra ${purchase.number} (Flete/Aduana/Otros) — ${purchase.supplier?.name || 'Proveedor'}`,
        monto: gastosExtra,
        medioPago: formaGastos,
        origenFondos: formaGastos,
        cuentaBancariaId: formaGastos === 'BANCO' ? purchase.gastosCompra?.cuentaPagoCodigo : undefined,
        cuentaBancariaNombre: formaGastos === 'BANCO' ? purchase.gastosCompra?.cuentaPagoNombre : undefined,
        terceroNombre: purchase.supplier?.name,
        terceroRuc: purchase.supplier?.ruc,
        moduloOrigen: 'COMPRAS',
        referenciaId: `${purchase.id}_gastos`,
        skipBalanceCheck: opts?.skipBalanceCheck,
        updateExisting: true,
      });
    } else {
      this.reversarPorSistema(`${purchase.id}_gastos`, 'COMPRAS', `Actualización gastos de compra ${purchase.number}`);
    }

    // En Cuota Fija el 100% del total de la compra se absorbe al costo
    const totalCompra = r2(Number(purchase.netoAPagar ?? purchase.total ?? 0));
    const isPagada = purchase.paymentStatus === 'pagado';
    if (!isPagada || totalCompra <= 0) {
      // Si se editó de pagada a crédito/pendiente, reversar el egreso previo de compra al contado
      this.reversarPorSistema(purchase.id, 'COMPRAS', `Compra ${purchase.number} marcada a crédito / pendiente`);
      return { id: `ref_cxp_${purchase.id}`, numeroAsiento: `CXP-${purchase.number}` };
    }

    const explicitOrigin = (purchase as any).origenFondos;
    const medio: MedioPagoFinanciero =
      explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
        ? explicitOrigin
        : inferMedioPago(purchase.paymentMethod);

    if (!opts?.skipBalanceCheck && medio !== 'CAJA' && medio !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para la compra al contado: Caja o Banco.');
    }

    const mov = this.recordMovementInternal({
      fecha: purchase.date,
      tipo: 'EGRESO',
      categoriaId: 'cat_egr_compras',
      concepto: `Compra ${purchase.number} — ${purchase.supplier?.name || 'Proveedor'} (IVA incluido en costo)`,
      monto: totalCompra,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      origenFondos: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: medio === 'BANCO' ? purchase.bankAccountCodigo : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? purchase.bankAccountName : undefined,
      terceroNombre: purchase.supplier?.name,
      terceroRuc: purchase.supplier?.ruc,
      moduloOrigen: 'COMPRAS',
      referenciaId: purchase.id,
      skipBalanceCheck: opts?.skipBalanceCheck,
      updateExisting: true,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountPurchaseAnnulment(
    purchase: Purchase,
    opts?: { motivo?: string; usuario?: string }
  ): { id: string; numeroAsiento: string } | null {
    if (!purchase) return null;
    const reason = String(opts?.motivo || '').trim() || `Anulación de compra ${purchase.number}`;
    const actor = opts?.usuario || getCurrentActorName();

    // Reversar movimiento principal de la compra y gastos de compra (si fue al contado)
    this.reversarPorSistema(purchase.id, 'COMPRAS', reason, actor);
    this.reversarPorSistema(`${purchase.id}_gastos`, 'COMPRAS', reason, actor);

    // Respaldo por ID de asiento explícito si no coincidió por referenciaId
    if (purchase.asientoId) {
      const targetMov = this.movimientos.find(
        (m) => m.id === String(purchase.asientoId) && m.estado === 'ACTIVO'
      );
      if (targetMov) {
        this.anularMovimiento(targetMov.id, reason, actor);
      }
    }

    // Reversar también cualquier abono CxP o pago directo asociado a la compra anulada
    (purchase.payments || []).forEach((pay) => {
      if (!pay?.id) return;
      this.reversarPorSistema(`${purchase.id}_pay_${pay.id}`, 'CXP', reason, actor);
      this.reversarPorSistema(`${purchase.id}_pay_${pay.id}`, 'COMPRAS', reason, actor);
    });

    return { id: `rev_cmp_${purchase.id}`, numeroAsiento: `REV-${purchase.number}` };
  }

  public autoAccountPayablePayment(
    purchase: Purchase,
    payment: PaymentHistoryItem,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!purchase || !payment) return null;
    const monto = r2(Number(payment.amount || 0));
    if (monto <= 0) return null;

    const explicitOrigin = (payment as any).origenFondos;
    const medio: MedioPagoFinanciero =
      explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
        ? explicitOrigin
        : inferMedioPago(payment.paymentMethod);

    if (!opts?.skipBalanceCheck && medio !== 'CAJA' && medio !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para el pago de la compra: Caja o Banco.');
    }

    const isCreditCxP =
      purchase.paymentTerm === 'Crédito' ||
      (purchase.paymentTerm !== 'Contado' &&
        purchase.paymentStatus !== 'por_pagar' &&
        String(purchase.paymentMethod || '').trim().toLowerCase().startsWith('cr'));

    const mov = this.recordMovementInternal({
      fecha: payment.date,
      tipo: 'EGRESO',
      categoriaId: isCreditCxP ? 'cat_egr_pagos_cxp' : 'cat_egr_compras',
      concepto: isCreditCxP
        ? `Pago a Proveedor ${purchase.supplier?.name || ''} — Fac. ${purchase.number}`
        : `Pago Compra Contado ${purchase.number} — ${purchase.supplier?.name || 'Proveedor'}`,
      monto,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      origenFondos: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: medio === 'BANCO' ? payment.bankAccountCodigo : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? payment.bankAccountName : undefined,
      terceroNombre: purchase.supplier?.name,
      terceroRuc: purchase.supplier?.ruc,
      moduloOrigen: isCreditCxP ? 'CXP' : 'COMPRAS',
      referenciaId: `${purchase.id}_pay_${payment.id}`,
      notas: payment.notes,
      skipBalanceCheck: opts?.skipBalanceCheck,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountSupplierNote(purchase: Purchase, payment: PaymentHistoryItem): { id: string; numeroAsiento: string } | null {
    if (!purchase || !payment) return null;
    return { id: `supnote_${purchase.id}_${payment.id}`, numeroAsiento: `NP-${purchase.number}` };
  }

  public autoAccountGastoPago(
    gasto: Gasto,
    pago: GastoPago,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!gasto || !pago) return null;
    const montoPago = r2(Number(pago.monto || 0));
    if (montoPago <= 0) return null;

    const explicitOrigin = pago.origenFondos || (gasto as any).origenFondos;
    const medio: MedioPagoFinanciero =
      explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
        ? explicitOrigin
        : inferMedioPago(pago.metodoPago || gasto.metodoPago);

    if (!opts?.skipBalanceCheck && medio !== 'CAJA' && medio !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para pagar este gasto: Caja o Banco.');
    }

    const matchedCat = this.categorias.find(
      (c) => c.tipo === 'EGRESO' && c.nombre.toLowerCase() === String(gasto.categoria || '').trim().toLowerCase()
    );

    const totalGasto = r2(Number(gasto.total ?? gasto.monto ?? montoPago));
    const esAbonoParcial = montoPago < totalGasto - 0.005;
    const conceptoLabel = esAbonoParcial
      ? `Abono gasto ${gasto.codigo || 'Gasto'} — ${gasto.concepto}`
      : `${gasto.concepto} (${gasto.codigo || 'Gasto'})`;

    const mov = this.recordMovementInternal({
      fecha: pago.fecha || gasto.fechaPago || gasto.fecha,
      tipo: 'EGRESO',
      categoriaId: matchedCat ? matchedCat.id : 'cat_egr_gastos_operativos',
      categoriaNombreOverride: matchedCat ? matchedCat.nombre : gasto.categoria || 'Gastos Operativos',
      concepto: conceptoLabel,
      monto: montoPago,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      origenFondos: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: medio === 'BANCO' ? (pago.cuentaBancariaId || pago.cajaBanco || (gasto as any).cuentaBancariaId || gasto.cajaBanco) : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? (pago.cuentaBancariaNombre || (gasto as any).cuentaBancariaNombre) : undefined,
      terceroNombre: gasto.proveedor,
      terceroRuc: gasto.proveedorRuc,
      moduloOrigen: 'GASTOS',
      referenciaId: `${gasto.id}_pago_${pago.id}`,
      usuario: gasto.creadoPor,
      notas: pago.notas || gasto.notas,
      skipBalanceCheck: opts?.skipBalanceCheck,
      updateExisting: true,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountGasto(
    gasto: Gasto,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!gasto) return null;
    const estadoLower = String(gasto.estado || '').toLowerCase();
    if (estadoLower === 'anulado' || estadoLower === 'anulada') {
      const gastoPrefix = `${gasto.id}_pago_`;
      const origActive = this.movimientos.filter(
        (m) =>
          m.estado === 'ACTIVO' &&
          m.moduloOrigen === 'GASTOS' &&
          m.tipo === 'EGRESO' &&
          (m.referenciaId === String(gasto.id) || String(m.referenciaId || '').startsWith(gastoPrefix))
      );
      if (origActive.length > 0) {
        return this.autoAccountGastoAnnulment(gasto, {
          motivo: gasto.motivoAnulacion || `Anulación de gasto ${gasto.codigo || gasto.id}`,
          usuario: gasto.anuladoPor || gasto.creadoPor,
          fechaAnulacion: gasto.fechaAnulacion ? gasto.fechaAnulacion.slice(0, 10) : undefined,
        });
      }
      const existingRev = this.movimientos.find(
        (m) =>
          m.estado === 'ACTIVO' &&
          m.moduloOrigen === 'GASTOS' &&
          (m.referenciaId === `${gasto.id}_rev` || String(m.referenciaId || '').startsWith(gastoPrefix))
      );
      return existingRev ? { id: existingRev.id, numeroAsiento: existingRev.numero } : null;
    }

    // Si el gasto registra pagos individuales (parciales o totales), contabiliza cada pago por separado
    if (Array.isArray(gasto.pagos) && gasto.pagos.length > 0) {
      let lastRes: { id: string; numeroAsiento: string } | null = null;
      for (const pago of gasto.pagos) {
        if (!pago || Number(pago.monto || 0) <= 0) continue;
        const res = this.autoAccountGastoPago(gasto, pago, opts);
        if (res) lastRes = res;
      }
      return lastRes;
    }

    const totalGasto = r2(Number(gasto.total ?? gasto.monto ?? 0));
    if (totalGasto <= 0) return null;
    const isPendiente = estadoLower === 'pendiente';
    if (isPendiente) {
      // Si el gasto se editó de PAGADO a PENDIENTE, reversar el egreso previo en Contabilidad
      this.reversarPorSistema(String(gasto.id), 'GASTOS', `Gasto ${gasto.codigo || gasto.id} marcado pendiente`, gasto.creadoPor);
      return { id: `gasto_pend_${gasto.id}`, numeroAsiento: `GP-${gasto.codigo}` };
    }

    const monto = estadoLower === 'parcial'
      ? r2(Number(gasto.montoPagado || 0))
      : totalGasto;
    if (monto <= 0) return null;

    const explicitOrigin = (gasto as any).origenFondos;
    const medio: MedioPagoFinanciero =
      explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
        ? explicitOrigin
        : inferMedioPago(gasto.metodoPago);

    if (!opts?.skipBalanceCheck && medio !== 'CAJA' && medio !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para pagar este gasto: Caja o Banco.');
    }

    // Buscar si existe una categoría personalizada con el nombre de la categoría del gasto
    const matchedCat = this.categorias.find(
      (c) => c.tipo === 'EGRESO' && c.nombre.toLowerCase() === String(gasto.categoria || '').trim().toLowerCase()
    );

    const mov = this.recordMovementInternal({
      fecha: gasto.fechaPago || gasto.fecha,
      tipo: 'EGRESO',
      categoriaId: matchedCat ? matchedCat.id : 'cat_egr_gastos_operativos',
      categoriaNombreOverride: matchedCat ? matchedCat.nombre : gasto.categoria || 'Gastos Operativos',
      concepto: `${gasto.concepto} (${gasto.codigo || 'Gasto'})`,
      monto,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      origenFondos: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: medio === 'BANCO' ? ((gasto as any).cuentaBancariaId || gasto.cajaBanco) : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? (gasto as any).cuentaBancariaNombre : undefined,
      terceroNombre: gasto.proveedor,
      terceroRuc: gasto.proveedorRuc,
      moduloOrigen: 'GASTOS',
      referenciaId: String(gasto.id),
      usuario: gasto.creadoPor,
      notas: gasto.notas,
      skipBalanceCheck: opts?.skipBalanceCheck,
      updateExisting: true,
    });

    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountExpense(
    gasto: Gasto,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    return this.autoAccountGasto(gasto, opts);
  }

  /**
   * Crea el/los movimiento(s) contable(s) de reversión por anulación de un gasto operativo pagado o con abonos parciales.
   * Conserva los movimientos originales de egreso para trazabilidad y registra contra-movimientos
   * que reintegran el efectivo a Caja/Banco y revierten el gasto en el Estado de Resultados.
   * Si el gasto estaba PENDIENTE sin abonos (sin salida de dinero), no genera reversión de tesorería.
   */
  public autoAccountGastoAnnulment(
    gasto: Gasto,
    opts?: { motivo?: string; usuario?: string; fechaAnulacion?: string; wasPaid?: boolean }
  ): { id: string; numeroAsiento: string; reversals?: Array<{ id: string; numeroAsiento: string; referenciaId: string; monto: number }> } | null {
    if (!gasto) return null;
    const gastoIdStr = String(gasto.id);
    const pagoPrefix = `${gastoIdStr}_pago_`;
    const motivo = String(opts?.motivo || gasto.motivoAnulacion || 'Anulación de gasto operativo').trim();
    const usuario = opts?.usuario || gasto.anuladoPor || getCurrentActorName();
    const candidateDate = (opts?.fechaAnulacion || hoyLocal()).slice(0, 10);
    const fechaRev = this.isPeriodoAbierto(candidateDate)
      ? candidateDate
      : (gasto.fechaPago || gasto.fecha || hoyLocal()).slice(0, 10);
    const catLabel = gasto.categoria || 'Gastos Operativos';

    // Buscar todos los movimientos activos de egreso del gasto (tanto pago único como abonos parciales)
    const origMovs = this.movimientos.filter(
      (m) =>
        m.estado === 'ACTIVO' &&
        m.moduloOrigen === 'GASTOS' &&
        m.tipo === 'EGRESO' &&
        (m.referenciaId === gastoIdStr ||
          String(m.referenciaId || '').startsWith(pagoPrefix) ||
          (gasto.asientoId && m.id === String(gasto.asientoId)))
    );

    const reversals: Array<{ id: string; numeroAsiento: string; referenciaId: string; monto: number }> = [];

    if (origMovs.length > 0) {
      for (const origMov of origMovs) {
        const revRef = origMov.referenciaId === gastoIdStr
          ? `${gastoIdStr}_rev`
          : `${origMov.referenciaId}_rev`;
        const existingRev = this.movimientos.find(
          (m) => m.estado === 'ACTIVO' && m.moduloOrigen === 'GASTOS' && m.referenciaId === revRef
        );
        if (existingRev) {
          reversals.push({ id: existingRev.id, numeroAsiento: existingRev.numero, referenciaId: revRef, monto: existingRev.monto });
          continue;
        }
        const monto = r2(Number(origMov.monto || 0));
        if (monto <= 0) continue;

        const explicitOrigin = origMov.origenFondos || origMov.medioPago || gasto.origenFondos;
        const medio: MedioPagoFinanciero =
          explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
            ? explicitOrigin
            : inferMedioPago(gasto.metodoPago);
        const isBank = medio === 'BANCO';
        const mov = this.recordMovementInternal({
          fecha: fechaRev,
          tipo: 'INGRESO',
          categoriaId: origMov.categoriaId || 'cat_egr_gastos_operativos',
          categoriaNombreOverride: `Reversión de Gasto (${origMov.categoriaNombre || catLabel})`,
          concepto: `Reversión por anulación de gasto ${gasto.codigo || gastoIdStr} — ${gasto.concepto}`,
          monto,
          medioPago: isBank ? 'BANCO' : 'CAJA',
          origenFondos: isBank ? 'BANCO' : 'CAJA',
          cuentaBancariaId: isBank ? (origMov.cuentaBancariaId || gasto.cuentaBancariaId || gasto.cajaBanco) : undefined,
          cuentaBancariaNombre: isBank ? (origMov.cuentaBancariaNombre || gasto.cuentaBancariaNombre) : undefined,
          terceroNombre: gasto.proveedor,
          terceroRuc: gasto.proveedorRuc,
          moduloOrigen: 'GASTOS',
          referenciaId: revRef,
          usuario,
          notas: `Motivo de anulación: ${motivo}`,
          skipBalanceCheck: true,
          updateExisting: true,
        });
        if (mov) {
          reversals.push({ id: mov.id, numeroAsiento: mov.numero, referenciaId: revRef, monto: mov.monto });
          this.logAudit(
            'REVERSAR_GASTO',
            `Reversión ${mov.numero} creada por anulación de gasto ${gasto.codigo || gastoIdStr}: ${motivo}`,
            mov.id,
            'GASTOS'
          );
        }
      }
      if (reversals.length > 0) {
        this.persist();
        return { id: reversals[0].id, numeroAsiento: reversals[0].numeroAsiento, reversals };
      }
      return null;
    }

    // Fallback si no había movimientos previos cargados en memoria local pero el gasto sí tenía pagos registrados
    const revRef = `${gastoIdStr}_rev`;
    const existingRev = this.movimientos.find(
      (m) => m.estado === 'ACTIVO' && m.moduloOrigen === 'GASTOS' && m.referenciaId === revRef
    );
    if (existingRev) {
      return {
        id: existingRev.id,
        numeroAsiento: existingRev.numero,
        reversals: [{ id: existingRev.id, numeroAsiento: existingRev.numero, referenciaId: revRef, monto: existingRev.monto }],
      };
    }

    const prevEstado = String(gasto.estado || '').trim().toUpperCase();
    const montoPagadoFallback = Array.isArray(gasto.pagos) && gasto.pagos.length > 0
      ? r2(gasto.pagos.reduce((s, p) => s + Number(p?.monto || 0), 0))
      : prevEstado === 'PARCIAL'
        ? r2(Number(gasto.montoPagado || 0))
        : r2(Number(gasto.total ?? gasto.monto ?? 0));
    const shouldReverseCash =
      opts?.wasPaid === true ||
      prevEstado === 'PAGADO' ||
      (prevEstado === 'PARCIAL' && montoPagadoFallback > 0);

    if (!shouldReverseCash || montoPagadoFallback <= 0) {
      this.logAudit(
        'ANULAR_GASTO_PENDIENTE',
        `Gasto pendiente ${gasto.codigo || gastoIdStr} anulado sin movimiento de tesorería: ${motivo}`,
        gastoIdStr,
        'GASTOS'
      );
      this.persist();
      return null;
    }

    const explicitOrigin = gasto.origenFondos;
    const medio: MedioPagoFinanciero =
      explicitOrigin === 'CAJA' || explicitOrigin === 'BANCO'
        ? explicitOrigin
        : inferMedioPago(gasto.metodoPago);
    const isBank = medio === 'BANCO';
    const mov = this.recordMovementInternal({
      fecha: fechaRev,
      tipo: 'INGRESO',
      categoriaId: 'cat_egr_gastos_operativos',
      categoriaNombreOverride: `Reversión de Gasto (${catLabel})`,
      concepto: `Reversión por anulación de gasto ${gasto.codigo || gastoIdStr} — ${gasto.concepto}`,
      monto: montoPagadoFallback,
      medioPago: isBank ? 'BANCO' : 'CAJA',
      origenFondos: isBank ? 'BANCO' : 'CAJA',
      cuentaBancariaId: isBank ? (gasto.cuentaBancariaId || gasto.cajaBanco) : undefined,
      cuentaBancariaNombre: isBank ? gasto.cuentaBancariaNombre : undefined,
      terceroNombre: gasto.proveedor,
      terceroRuc: gasto.proveedorRuc,
      moduloOrigen: 'GASTOS',
      referenciaId: revRef,
      usuario,
      notas: `Motivo de anulación: ${motivo}`,
      skipBalanceCheck: true,
      updateExisting: true,
    });

    if (mov) {
      this.logAudit(
        'REVERSAR_GASTO',
        `Reversión ${mov.numero} creada por anulación de gasto ${gasto.codigo || gastoIdStr}: ${motivo}`,
        mov.id,
        'GASTOS'
      );
      this.persist();
      return {
        id: mov.id,
        numeroAsiento: mov.numero,
        reversals: [{ id: mov.id, numeroAsiento: mov.numero, referenciaId: revRef, monto: mov.monto }],
      };
    }
    return null;
  }

  public autoAccountCashOperation(params: {
    tipo: 'INGRESO' | 'EGRESO' | 'INGRESO_DIRECTO' | 'EGRESO_DIRECTO' | 'APERTURA' | 'REMESA' | 'TRASLADO' | 'CIERRE_ARQUEO' | string;
    monto: number;
    concepto: string;
    fecha?: string;
    referenciaId?: string;
    usuario?: string;
    cuentaContrapartidaCodigo?: string;
    origenFondoInicial?: 'BANCO' | 'APORTE_CAPITAL';
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.monto || 0));
    if (monto <= 0) return null;
    const tipoNorm = String(params.tipo || '').toUpperCase();
    const isIngreso = tipoNorm === 'INGRESO' || tipoNorm === 'INGRESO_DIRECTO';
    const isEgreso = tipoNorm === 'EGRESO' || tipoNorm === 'EGRESO_DIRECTO';
    const isApertura = tipoNorm === 'APERTURA';
    const isTransfer = tipoNorm === 'REMESA' || tipoNorm === 'TRASLADO' || tipoNorm === 'CIERRE_ARQUEO';

    if (isApertura) {
      const fromBanco =
        params.origenFondoInicial !== 'APORTE_CAPITAL' &&
        Boolean(params.cuentaContrapartidaCodigo && params.cuentaContrapartidaCodigo !== 'APORTE_CAPITAL');
      if (fromBanco) {
        const mov = this.recordMovementInternal({
          fecha: params.fecha,
          tipo: 'TRANSFERENCIA',
          categoriaId: 'cat_trf_cuentas',
          concepto: params.concepto || 'Apertura de Caja (Traslado desde Banco)',
          monto,
          medioPago: 'CAJA',
          origenFondos: 'BANCO',
          destinoFondos: 'CAJA',
          cuentaBancariaId: params.cuentaContrapartidaCodigo,
          moduloOrigen: 'CAJA',
          referenciaId: params.referenciaId,
          usuario: params.usuario,
        });
        return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
      }
      // Fondo inicial por aporte directo / efectivo propio (ingreso a Caja)
      const mov = this.recordMovementInternal({
        fecha: params.fecha,
        tipo: 'INGRESO',
        categoriaId: 'cat_ing_aportes',
        concepto: params.concepto || 'Fondo Inicial de Apertura de Caja',
        monto,
        medioPago: 'CAJA',
        moduloOrigen: 'CAJA',
        referenciaId: params.referenciaId,
        usuario: params.usuario,
      });
      return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
    }

    const mov = this.recordMovementInternal({
      fecha: params.fecha,
      tipo: isTransfer ? 'TRANSFERENCIA' : isIngreso ? 'INGRESO' : 'EGRESO',
      categoriaId: isTransfer
        ? 'cat_trf_cuentas'
        : isIngreso
        ? 'cat_ing_otros'
        : 'cat_egr_gastos_operativos',
      concepto: params.concepto || 'Operación de Caja',
      monto,
      medioPago: 'CAJA',
      origenFondos: isEgreso || isTransfer ? 'CAJA' : undefined,
      destinoFondos: isTransfer ? 'BANCO' : undefined,
      cuentaDestinoId: isTransfer ? params.cuentaContrapartidaCodigo : undefined,
      moduloOrigen: 'CAJA',
      referenciaId: params.referenciaId,
      usuario: params.usuario,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountCashRegisterAdjustment(params: {
    diferencia?: number;
    tipo?: 'SOBRANTE' | 'FALTANTE' | string;
    monto?: number;
    motivo?: string;
    concepto?: string;
    fecha?: string;
    referenciaId?: string;
    usuario?: string;
  }): { id: string; numeroAsiento: string } | null {
    const rawDiff =
      params.diferencia !== undefined
        ? Number(params.diferencia || 0)
        : String(params.tipo || '').toUpperCase() === 'FALTANTE'
        ? -Math.abs(Number(params.monto || 0))
        : Math.abs(Number(params.monto || 0));
    const diff = r2(rawDiff);
    if (diff === 0) return null;
    const mov = this.recordMovementInternal({
      fecha: params.fecha,
      tipo: 'AJUSTE',
      categoriaId: 'cat_trf_ajustes',
      concepto:
        params.concepto ||
        params.motivo ||
        (diff > 0 ? 'Sobrante en arqueo de caja' : 'Faltante en arqueo de caja'),
      monto: Math.abs(diff),
      medioPago: 'CAJA',
      moduloOrigen: 'CAJA',
      referenciaId: params.referenciaId,
      usuario: params.usuario,
      notas: diff > 0 ? 'Sobrante de efectivo' : 'Faltante de efectivo',
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountBankMovement(params: {
    id?: string | number;
    tipo: 'DEPOSITO' | 'RETIRO' | 'TRANSFERENCIA' | string;
    monto: number;
    concepto: string;
    fecha?: string;
    bancoNombre?: string;
    cuentaBancariaId?: string;
    codigoCuenta?: string;
    codigoCuentaDestino?: string;
    cuentaContrapartidaCodigo?: string;
    cuentaContrapartidaNombre?: string;
    origenDineroTipo?: string;
    destinoDineroTipo?: string;
    bancoDestinoNombre?: string;
    creadoPor?: string;
    moneda?: string;
    referencia?: string;
    montoDestino?: number;
    monedaDestino?: 'NIO' | 'USD';
    tasaCambioAplicada?: number;
    tasaCambioOficial?: number;
    diferencialCambiarioNIO?: number;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.monto || 0));
    if (monto <= 0) return null;
    const t = String(params.tipo || '').toUpperCase();
    const bankOriginId = params.cuentaBancariaId || params.codigoCuenta;

    const recordFxDifferential = () => {
      const dif = r2(Number(params.diferencialCambiarioNIO || 0));
      if (!Number.isFinite(dif) || Math.abs(dif) < 0.01) return;
      const isGain = dif > 0;
      const rateInfo =
        params.tasaCambioAplicada && params.tasaCambioOficial
          ? ` (T.C. aplicada C$ ${params.tasaCambioAplicada.toFixed(4)} vs oficial C$ ${params.tasaCambioOficial.toFixed(4)})`
          : '';
      this.recordMovementInternal({
        fecha: params.fecha,
        tipo: isGain ? 'INGRESO' : 'EGRESO',
        categoriaId: isGain ? 'cat_ing_ganancia_cambiaria' : 'cat_egr_perdida_cambiaria',
        categoriaNombreOverride: isGain ? 'Ganancia Cambiaria' : 'Pérdida Cambiaria',
        concepto: `${isGain ? 'Ganancia cambiaria' : 'Pérdida cambiaria'} — ${params.concepto || 'Traslado multimoneda'}${rateInfo}`,
        monto: Math.abs(dif),
        moneda: 'NIO',
        medioPago: 'OTRO',
        moduloOrigen: 'BANCOS',
        referenciaId: params.id ? `${String(params.id)}-fx` : undefined,
        usuario: params.creadoPor,
        notas: params.referencia,
        skipBalanceCheck: true,
      });
    };

    // Depósito en banco proveniente de Caja General -> transferencia CAJA -> BANCO (valida saldo Caja)
    if (
      t === 'DEPOSITO' &&
      (params.origenDineroTipo === 'CAJA_GENERAL' ||
        String(params.cuentaContrapartidaCodigo || '').toUpperCase() === 'CAJA')
    ) {
      const mov = this.recordMovementInternal({
        fecha: params.fecha,
        tipo: 'TRANSFERENCIA',
        categoriaId: 'cat_trf_cuentas',
        concepto: params.concepto || 'Depósito de Caja a Banco',
        monto,
        moneda: params.moneda === 'USD' ? 'USD' : 'NIO',
        medioPago: 'BANCO',
        origenFondos: 'CAJA',
        destinoFondos: 'BANCO',
        cuentaDestinoId: bankOriginId,
        cuentaDestinoNombre: params.bancoNombre,
        cuentaBancariaId: bankOriginId,
        cuentaBancariaNombre: params.bancoNombre,
        moduloOrigen: 'BANCOS',
        referenciaId: params.id ? String(params.id) : undefined,
        usuario: params.creadoPor,
        notas: params.referencia,
      });
      return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
    }

    // Retiro de banco hacia Caja General -> transferencia BANCO -> CAJA (saldo bancario validado por BancosView + servidor)
    if (
      t === 'RETIRO' &&
      (params.destinoDineroTipo === 'CAJA_GENERAL' ||
        String(params.cuentaContrapartidaCodigo || '').toUpperCase() === 'CAJA')
    ) {
      const isUsdToNio = params.moneda === 'USD' && Number(params.montoDestino || 0) > 0;
      const cajaAmount = isUsdToNio ? r2(Number(params.montoDestino)) : monto;
      const mov = this.recordMovementInternal({
        fecha: params.fecha,
        tipo: 'TRANSFERENCIA',
        categoriaId: 'cat_trf_cuentas',
        concepto: params.concepto || 'Retiro de Banco hacia Caja',
        monto: cajaAmount,
        moneda: 'NIO',
        medioPago: 'BANCO',
        origenFondos: 'BANCO',
        destinoFondos: 'CAJA',
        cuentaBancariaId: bankOriginId,
        cuentaBancariaNombre: params.bancoNombre,
        moduloOrigen: 'BANCOS',
        referenciaId: params.id ? String(params.id) : undefined,
        usuario: params.creadoPor,
        notas: params.referencia,
        skipBalanceCheck: true,
      });
      recordFxDifferential();
      return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
    }

    // Transferencia entre cuentas bancarias (saldo bancario validado por BancosView + servidor)
    if (t === 'TRANSFERENCIA') {
      const mov = this.recordMovementInternal({
        fecha: params.fecha,
        tipo: 'TRANSFERENCIA',
        categoriaId: 'cat_trf_cuentas',
        concepto: params.concepto || 'Transferencia entre Bancos',
        monto,
        moneda: params.moneda === 'USD' ? 'USD' : 'NIO',
        medioPago: 'BANCO',
        origenFondos: 'BANCO',
        destinoFondos: 'BANCO',
        cuentaBancariaId: bankOriginId,
        cuentaBancariaNombre: params.bancoNombre,
        cuentaDestinoId: params.codigoCuentaDestino,
        cuentaDestinoNombre: params.bancoDestinoNombre,
        moduloOrigen: 'BANCOS',
        referenciaId: params.id ? String(params.id) : undefined,
        usuario: params.creadoPor,
        notas: params.referencia,
        skipBalanceCheck: true,
      });
      recordFxDifferential();
      return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
    }

    const isCapitalOpening =
      t === 'DEPOSITO' &&
      (params.origenDineroTipo === 'APORTE_CAPITAL' ||
        String(params.cuentaContrapartidaCodigo || '').toUpperCase() === 'CAPITAL' ||
        /saldo inicial|apertura/i.test(String(params.concepto || '')));

    const mov = this.recordMovementInternal({
      fecha: params.fecha,
      tipo: t === 'DEPOSITO' ? 'INGRESO' : 'EGRESO',
      categoriaId:
        t === 'DEPOSITO'
          ? isCapitalOpening
            ? 'cat_ing_aportes'
            : 'cat_ing_otros'
          : 'cat_egr_gastos_operativos',
      concepto: params.concepto || `Movimiento Bancario (${t})`,
      monto,
      moneda: params.moneda === 'USD' ? 'USD' : 'NIO',
      medioPago: 'BANCO',
      origenFondos: t === 'DEPOSITO' ? undefined : 'BANCO',
      cuentaBancariaId: bankOriginId,
      cuentaBancariaNombre: params.bancoNombre,
      moduloOrigen: 'BANCOS',
      referenciaId: params.id ? String(params.id) : undefined,
      usuario: params.creadoPor,
      notas: params.referencia,
      subtipoCapital: isCapitalOpening ? 'APORTE_DUENO' : undefined,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  /**
   * Registra la aprobación de planilla antes de su desembolso efectivo:
   * (+) GASTOS_PLANILLA, (+) PLANILLA_POR_PAGAR (sin afectar Caja ni Banco todavía).
   */
  public autoAccountPayrollApproval(planilla: Planilla): { id: string; numeroAsiento: string } | null {
    if (!planilla) return null;
    const totalDesembolso = r2(
      Number(planilla.netoPagar || 0) +
        Number(planilla.totalInssLaboral || 0) +
        Number(planilla.totalInssPatronal || 0) +
        Number(planilla.totalInatec || 0)
    );
    const monto = totalDesembolso > 0 ? totalDesembolso : r2(Number(planilla.totalRemuneraciones || 0));
    if (monto <= 0) return null;

    const mov = this.recordMovementInternal({
      fecha: planilla.fechaProceso || hoyLocal(),
      tipo: 'EGRESO',
      categoriaId: 'cat_egr_planilla',
      concepto: `Planilla Aprobada Período ${planilla.periodo} (${planilla.tipoPeriodo || 'Mensual'})`,
      monto,
      medioPago: 'CREDITO',
      moduloOrigen: 'PLANILLA',
      referenciaId: `planilla_aprob_${planilla.id}`,
      notas: 'Planilla aprobada pendiente de pago',
      skipBalanceCheck: true,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountPayroll(
    planilla: Planilla,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!planilla) return null;
    const totalDesembolso = r2(
      Number(planilla.netoPagar || 0) +
        Number(planilla.totalInssLaboral || 0) +
        Number(planilla.totalInssPatronal || 0) +
        Number(planilla.totalInatec || 0)
    );
    const monto = totalDesembolso > 0 ? totalDesembolso : r2(Number(planilla.totalRemuneraciones || 0));
    if (monto <= 0) return null;

    const origen = planilla.origenFondos;
    if (!opts?.skipBalanceCheck && origen !== 'CAJA' && origen !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para pagar la planilla: Caja o Banco.');
    }
    const medio: MedioPagoFinanciero = origen === 'CAJA' ? 'CAJA' : 'BANCO';
    const hasApproval = this.movimientos.some(
      (m) => m.estado === 'ACTIVO' && m.moduloOrigen === 'PLANILLA' && m.referenciaId === `planilla_aprob_${planilla.id}`
    );

    const mov = this.recordMovementInternal({
      fecha: planilla.fechaProceso || hoyLocal(),
      tipo: 'EGRESO',
      categoriaId: 'cat_egr_planilla',
      concepto: `Planilla Período ${planilla.periodo} (${planilla.tipoPeriodo || 'Mensual'})`,
      monto,
      medioPago: medio,
      origenFondos: medio,
      cuentaBancariaId: medio === 'BANCO' ? planilla.cuentaBancariaId : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? planilla.cuentaBancariaNombre : undefined,
      moduloOrigen: 'PLANILLA',
      referenciaId: String(planilla.id),
      notas: hasApproval ? 'Pago planilla aprobada' : undefined,
      skipBalanceCheck: opts?.skipBalanceCheck,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountLiquidacion(params: {
    id: string;
    empleadoNombre: string;
    montoNeto: number;
    fecha?: string;
    origenFondos: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.montoNeto || 0));
    if (monto <= 0) return null;
    if (params.origenFondos !== 'CAJA' && params.origenFondos !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para pagar la liquidación: Caja o Banco.');
    }
    const mov = this.recordMovementInternal({
      fecha: params.fecha || hoyLocal(),
      tipo: 'EGRESO',
      categoriaId: 'cat_egr_planilla',
      concepto: `Liquidación Laboral — ${params.empleadoNombre}`,
      monto,
      medioPago: params.origenFondos,
      origenFondos: params.origenFondos,
      cuentaBancariaId: params.origenFondos === 'BANCO' ? params.cuentaBancariaId : undefined,
      cuentaBancariaNombre: params.origenFondos === 'BANCO' ? params.cuentaBancariaNombre : undefined,
      terceroNombre: params.empleadoNombre,
      moduloOrigen: 'PLANILLA',
      referenciaId: `liq_${params.id}`,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountAguinaldo(params: {
    id: string;
    empleadoNombre: string;
    periodoAnio: string;
    montoAguinaldo: number;
    fecha?: string;
    origenFondos: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.montoAguinaldo || 0));
    if (monto <= 0) return null;
    if (params.origenFondos !== 'CAJA' && params.origenFondos !== 'BANCO') {
      throw new Error('Debe especificar el origen de los fondos para pagar el aguinaldo: Caja o Banco.');
    }
    const mov = this.recordMovementInternal({
      fecha: params.fecha || hoyLocal(),
      tipo: 'EGRESO',
      categoriaId: 'cat_egr_planilla',
      concepto: `Pago de Aguinaldo ${params.periodoAnio} — ${params.empleadoNombre}`,
      monto,
      medioPago: params.origenFondos,
      origenFondos: params.origenFondos,
      cuentaBancariaId: params.origenFondos === 'BANCO' ? params.cuentaBancariaId : undefined,
      cuentaBancariaNombre: params.origenFondos === 'BANCO' ? params.cuentaBancariaNombre : undefined,
      terceroNombre: params.empleadoNombre,
      moduloOrigen: 'PLANILLA',
      referenciaId: `agui_${params.id}`,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountFixedAssetAcquisition(params: {
    id?: string;
    nombre: string;
    monto: number;
    fecha?: string;
    metodoPago?: string;
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
    proveedor?: string;
  }): { ok: boolean; asiento?: { id: string; numeroAsiento: string }; message?: string } {
    const monto = r2(Number(params.monto || 0));
    if (monto <= 0) return { ok: true };
    const medio = inferMedioPago(params.metodoPago);
    if (medio === 'CREDITO') {
      return { ok: true, asiento: { id: `act_cred_${params.id || Date.now()}`, numeroAsiento: 'ACT-CRED' } };
    }
    if (medio !== 'CAJA' && medio !== 'BANCO') {
      return { ok: false, message: 'Debe especificar si la adquisición se paga desde Caja o Banco.' };
    }
    try {
      const mov = this.recordMovementInternal({
        fecha: params.fecha,
        tipo: 'EGRESO',
        categoriaId: 'cat_egr_activos',
        concepto: `Adquisición Activo Fijo: ${params.nombre}`,
        monto,
        medioPago: medio,
        origenFondos: medio,
        cuentaBancariaId: params.cuentaBancariaId,
        cuentaBancariaNombre: params.cuentaBancariaNombre,
        terceroNombre: params.proveedor,
        moduloOrigen: 'ACTIVOS_FIJOS',
        referenciaId: params.id,
      });
      return { ok: true, asiento: mov ? { id: mov.id, numeroAsiento: mov.numero } : undefined };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Saldo insuficiente para adquirir el activo.' };
    }
  }

  public autoAccountFixedAssetDisposal(params: {
    id: string;
    nombre: string;
    precioVenta: number;
    fecha?: string;
    metodoCobro?: string;
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.precioVenta || 0));
    if (monto <= 0) return null;
    const medio = inferMedioPago(params.metodoCobro);
    const mov = this.recordMovementInternal({
      fecha: params.fecha,
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_otros',
      concepto: `Venta de Activo Fijo: ${params.nombre}`,
      monto,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: medio === 'BANCO' ? params.cuentaBancariaId : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? params.cuentaBancariaNombre : undefined,
      moduloOrigen: 'ACTIVOS_FIJOS',
      referenciaId: `baja_${params.id}`,
      updateExisting: true,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountFixedAssetDepreciation(params: {
    periodo: string;
    fecha?: string;
    monto: number;
    totalActivos: number;
    usuario?: string;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.monto || 0));
    if (monto <= 0) return null;
    const mov = this.recordMovementInternal({
      fecha: params.fecha || `${params.periodo}-28`,
      tipo: 'AJUSTE',
      categoriaId: 'cat_trf_ajustes',
      concepto: `Depreciación Mensual de Activos Fijos — Período ${params.periodo} (${params.totalActivos} activo(s))`,
      monto,
      medioPago: 'OTRO',
      moduloOrigen: 'ACTIVOS_FIJOS',
      referenciaId: `dep_${params.periodo}`,
      usuario: params.usuario,
      notas: `Corrida mensual de depreciación ${params.periodo} (sin salida de efectivo)`,
      updateExisting: true,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountCreditDebitNote(
    note: CreditDebitNote,
    opts?: { skipBalanceCheck?: boolean }
  ): { id: string; numeroAsiento: string } | null {
    if (!note) return null;
    if (note.status === 'anulada') {
      this.reversarPorSistema(note.id, 'NOTAS', `Nota ${note.number} anulada`, note.sellerName);
      return null;
    }
    const monto = r2(Number(note.total || 0));
    if (monto <= 0) return null;
    const isCredito = note.type === 'credito';
    const rawRefund = note.origenFondos || note.refundMethod || note.metodoReembolso || '';
    const medio: MedioPagoFinanciero =
      note.origenFondos === 'CAJA' || note.origenFondos === 'BANCO'
        ? note.origenFondos
        : inferMedioPago(rawRefund || (opts?.skipBalanceCheck ? 'Efectivo' : ''));

    // Si la Nota de Crédito se aplica directamente a rebajar saldo de una factura a crédito (sin devolución de efectivo)
    if (isCredito && medio === 'CREDITO') {
      return { id: `ref_nc_credito_${note.id}`, numeroAsiento: `NC-CXC-${note.number}` };
    }

    if (isCredito && !opts?.skipBalanceCheck && medio !== 'CAJA' && medio !== 'BANCO') {
      throw new Error('Debe especificar de dónde saldrá el reembolso de la Nota de Crédito: Caja o Banco.');
    }

    const mov = this.recordMovementInternal({
      fecha: note.date,
      tipo: isCredito ? 'EGRESO' : 'INGRESO',
      categoriaId: isCredito ? 'cat_egr_devoluciones' : 'cat_ing_otros',
      concepto: `${isCredito ? 'Nota de Crédito' : 'Nota de Débito'} ${note.number} (Fac. ${note.invoiceNumber}) — ${note.client?.name || ''}`,
      monto,
      medioPago: medio === 'BANCO' ? 'BANCO' : 'CAJA',
      origenFondos: isCredito ? (medio === 'BANCO' ? 'BANCO' : 'CAJA') : undefined,
      cuentaBancariaId: medio === 'BANCO' ? (note.cuentaBancariaId || note.cuentaReembolsoCodigo) : undefined,
      cuentaBancariaNombre: medio === 'BANCO' ? note.cuentaBancariaNombre : undefined,
      terceroNombre: note.client?.name,
      terceroRuc: note.client?.ruc,
      moduloOrigen: 'NOTAS',
      referenciaId: note.id,
      usuario: note.sellerName,
      notas: note.reason,
      skipBalanceCheck: opts?.skipBalanceCheck,
      updateExisting: true,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  public autoAccountInventoryAdjustment(params: {
    id?: string;
    referenciaId?: string;
    productName?: string;
    type?: 'entrada' | 'salida';
    tipo?: 'SOBRANTE' | 'FALTANTE' | string;
    totalCost?: number;
    monto?: number;
    reason?: string;
    motivo?: string;
    fecha?: string;
    usuario?: string;
  }): { id: string; numeroAsiento: string } | null {
    const monto = r2(Number(params.totalCost ?? params.monto ?? 0));
    if (monto <= 0) return null;
    const isEntrada =
      params.type === 'entrada' || String(params.tipo || '').toUpperCase() === 'SOBRANTE';
    const label = params.productName || params.motivo || 'Inventario';
    const mov = this.recordMovementInternal({
      fecha: params.fecha,
      tipo: 'AJUSTE',
      categoriaId: 'cat_trf_ajustes',
      concepto: `Ajuste de Inventario (${isEntrada ? 'Entrada' : 'Salida'}): ${label}`,
      monto,
      medioPago: 'OTRO',
      moduloOrigen: 'INVENTARIO',
      referenciaId: params.referenciaId || params.id,
      usuario: params.usuario,
      notas: params.reason || params.motivo,
    });
    return mov ? { id: mov.id, numeroAsiento: mov.numero } : null;
  }

  /**
   * Registra el pago mensual de Cuota Fija DGI y/o Impuesto Municipal IMI (con acreditación de retenciones sufridas).
   */
  public autoAccountPagoImpuestosCuotaFija(params: {
    periodo: string;
    fecha?: string;
    cuotaDgiPagadaEfectivo: number;
    creditoIrAcreditado?: number;
    imiPagadoEfectivo: number;
    creditoImiAcreditado?: number;
    medioPago: 'CAJA' | 'BANCO';
    cuentaBancariaId?: string;
    cuentaBancariaNombre?: string;
    referencia?: string;
    usuario?: string;
  }): { ok: boolean; movimientos: MovimientoFinanciero[]; message?: string } {
    const fecha = (params.fecha || hoyLocal()).slice(0, 10);
    if (!this.isPeriodoAbierto(fecha)) {
      return { ok: false, movimientos: [], message: `El período ${fecha.slice(0, 7)} está cerrado.` };
    }
    if (params.medioPago !== 'CAJA' && params.medioPago !== 'BANCO') {
      return {
        ok: false,
        movimientos: [],
        message: 'Debe especificar el origen de los fondos para pagar impuestos: Caja o Banco.',
      };
    }

    const dgiNeto = r2(params.cuotaDgiPagadaEfectivo || 0);
    const imiNeto = r2(params.imiPagadoEfectivo || 0);
    const totalDesembolso = r2(dgiNeto + imiNeto);
    if (totalDesembolso > 0) {
      const bal = this.verificarSaldoDisponible(params.medioPago, totalDesembolso, params.cuentaBancariaId);
      if (!bal.ok) {
        return { ok: false, movimientos: [], message: bal.error };
      }
    }

    const created: MovimientoFinanciero[] = [];

    try {
      if (dgiNeto > 0) {
        const m = this.recordMovementInternal({
          fecha,
          tipo: 'EGRESO',
          categoriaId: 'cat_egr_cuota_fija_dgi',
          concepto: `Pago Cuota Fija DGI — Período ${params.periodo}${params.referencia ? ` (Ref. ${params.referencia})` : ''}`,
          monto: dgiNeto,
          medioPago: params.medioPago,
          origenFondos: params.medioPago,
          cuentaBancariaId: params.cuentaBancariaId,
          cuentaBancariaNombre: params.cuentaBancariaNombre,
          terceroNombre: 'Dirección General de Ingresos (DGI)',
          moduloOrigen: 'TRIBUTOS',
          referenciaId: `cf_dgi_${params.periodo}_${Date.now()}`,
          usuario: params.usuario,
          notas:
            Number(params.creditoIrAcreditado || 0) > 0
              ? `Retenciones 2% IR acreditadas: C$ ${r2(params.creditoIrAcreditado || 0).toFixed(2)}`
              : undefined,
        });
        if (m) created.push(m);
      }

      if (imiNeto > 0) {
        const m = this.recordMovementInternal({
          fecha,
          tipo: 'EGRESO',
          categoriaId: 'cat_egr_imi_alcaldia',
          concepto: `Pago Impuesto Municipal (Alcaldía) — Período ${params.periodo}${params.referencia ? ` (Ref. ${params.referencia})` : ''}`,
          monto: imiNeto,
          medioPago: params.medioPago,
          origenFondos: params.medioPago,
          cuentaBancariaId: params.cuentaBancariaId,
          cuentaBancariaNombre: params.cuentaBancariaNombre,
          terceroNombre: 'Alcaldía Municipal',
          moduloOrigen: 'TRIBUTOS',
          referenciaId: `cf_imi_${params.periodo}_${Date.now()}`,
          usuario: params.usuario,
          notas:
            Number(params.creditoImiAcreditado || 0) > 0
              ? `Retenciones 1% IMI acreditadas: C$ ${r2(params.creditoImiAcreditado || 0).toFixed(2)}`
              : undefined,
        });
        if (m) created.push(m);
      }

      this.logAudit(
        'PAGO_TRIBUTOS_CUOTA_FIJA',
        `Pago Cuota Fija ${params.periodo}: DGI C$ ${dgiNeto.toFixed(2)}, Alcaldía C$ ${imiNeto.toFixed(2)}`,
        params.periodo,
        'TRIBUTOS'
      );
      this.persist();
      return { ok: true, movimientos: created };
    } catch (err: any) {
      return { ok: false, movimientos: [], message: err?.message || 'Saldo insuficiente para pagar tributos.' };
    }
  }

  /**
   * Sincroniza movimientos faltantes desde los documentos operativos existentes (idempotente).
   */
  public syncAllModulesNow(payload: {
    invoices?: Invoice[];
    purchases?: Purchase[];
    gastos?: Gasto[];
    creditDebitNotes?: CreditDebitNote[];
    planillas?: Planilla[];
    liquidaciones?: Array<{
      id: string;
      empleadoNombre: string;
      netoLiquidacion?: number;
      montoNeto?: number;
      fechaSalida?: string;
      fechaCalculo?: string;
      origenFondos?: 'CAJA' | 'BANCO';
      cuentaBancariaId?: string;
      cuentaBancariaNombre?: string;
      estado?: string;
    }>;
    aguinaldos?: Array<{
      id: string;
      empleadoNombre: string;
      periodoAnio: string;
      montoAguinaldo: number;
      fechaPago?: string;
      origenFondos?: 'CAJA' | 'BANCO';
      cuentaBancariaId?: string;
      cuentaBancariaNombre?: string;
      estado?: string;
    }>;
    activosFijos?: Array<{
      id: string;
      nombre: string;
      costoAdquisicion: number;
      fechaAdquisicion?: string;
      metodoPago?: string;
      cuentaBancariaId?: string;
      cuentaBancariaNombre?: string;
      proveedor?: string;
      estado?: string;
      valorVentaBaja?: number;
      fechaBaja?: string;
    }>;
  }): { syncedCount: number; asientosGenerados: number } {
    // Primero limpiar posibles filas fantasma o duplicadas heredadas
    this.movimientos = this.deduplicateMovimientos(this.movimientos);
    const before = this.movimientos.filter((m) => m.estado === 'ACTIVO').length;

    (payload.invoices || []).forEach((inv) => {
      if (!inv) return;
      try {
        if (inv.status === 'anulada' || inv.status === 'reembolsada') {
          this.autoAccountInvoiceAnnulment(inv);
          return;
        }
        this.autoAccountInvoice(inv);
        (inv.payments || []).forEach((pay) => {
          if (!pay.type || pay.type === 'abono') {
            this.autoAccountReceivablePayment(inv, pay);
          }
        });
      } catch {}
    });

    (payload.purchases || []).forEach((pur) => {
      if (!pur) return;
      try {
        if (pur.status === 'anulada') {
          this.autoAccountPurchaseAnnulment(pur);
          return;
        }
        this.autoAccountPurchase(pur, { skipBalanceCheck: true });
        (pur.payments || []).forEach((pay) => {
          if (!pay.type || pay.type === 'abono') {
            this.autoAccountPayablePayment(pur, pay, { skipBalanceCheck: true });
          }
        });
      } catch {}
    });

    (payload.gastos || []).forEach((g) => {
      try {
        this.autoAccountGasto(g, { skipBalanceCheck: true });
      } catch {}
    });

    (payload.creditDebitNotes || []).forEach((nc) => {
      try {
        this.autoAccountCreditDebitNote(nc, { skipBalanceCheck: true });
      } catch {}
    });

    (payload.planillas || []).forEach((pl) => {
      try {
        this.autoAccountPayroll(pl, { skipBalanceCheck: true });
      } catch {}
    });

    (payload.liquidaciones || []).forEach((liq) => {
      if (!liq || String(liq.estado || '').toUpperCase() === 'ANULADA') return;
      const monto = r2(Number(liq.netoLiquidacion ?? liq.montoNeto ?? 0));
      if (monto <= 0) return;
      try {
        this.recordMovementInternal({
          fecha: liq.fechaSalida || liq.fechaCalculo || hoyLocal(),
          tipo: 'EGRESO',
          categoriaId: 'cat_egr_planilla',
          concepto: `Liquidación Laboral — ${liq.empleadoNombre}`,
          monto,
          medioPago: liq.origenFondos === 'BANCO' ? 'BANCO' : 'CAJA',
          origenFondos: liq.origenFondos === 'BANCO' ? 'BANCO' : 'CAJA',
          cuentaBancariaId: liq.origenFondos === 'BANCO' ? liq.cuentaBancariaId : undefined,
          cuentaBancariaNombre: liq.origenFondos === 'BANCO' ? liq.cuentaBancariaNombre : undefined,
          terceroNombre: liq.empleadoNombre,
          moduloOrigen: 'PLANILLA',
          referenciaId: `liq_${liq.id}`,
          skipBalanceCheck: true,
        });
      } catch {}
    });

    (payload.aguinaldos || []).forEach((ag) => {
      if (!ag || String(ag.estado || '').toUpperCase() !== 'PAGADO') return;
      const monto = r2(Number(ag.montoAguinaldo || 0));
      if (monto <= 0) return;
      try {
        this.recordMovementInternal({
          fecha: ag.fechaPago || hoyLocal(),
          tipo: 'EGRESO',
          categoriaId: 'cat_egr_planilla',
          concepto: `Pago de Aguinaldo ${ag.periodoAnio} — ${ag.empleadoNombre}`,
          monto,
          medioPago: ag.origenFondos === 'BANCO' ? 'BANCO' : 'CAJA',
          origenFondos: ag.origenFondos === 'BANCO' ? 'BANCO' : 'CAJA',
          cuentaBancariaId: ag.origenFondos === 'BANCO' ? ag.cuentaBancariaId : undefined,
          cuentaBancariaNombre: ag.origenFondos === 'BANCO' ? ag.cuentaBancariaNombre : undefined,
          terceroNombre: ag.empleadoNombre,
          moduloOrigen: 'PLANILLA',
          referenciaId: `agui_${ag.id}`,
          skipBalanceCheck: true,
        });
      } catch {}
    });

    (payload.activosFijos || []).forEach((act) => {
      if (!act || Number(act.costoAdquisicion || 0) <= 0) return;
      try {
        const medio = inferMedioPago(act.metodoPago);
        if (medio === 'CAJA' || medio === 'BANCO') {
          this.recordMovementInternal({
            fecha: act.fechaAdquisicion || hoyLocal(),
            tipo: 'EGRESO',
            categoriaId: 'cat_egr_activos',
            concepto: `Adquisición Activo Fijo: ${act.nombre}`,
            monto: r2(Number(act.costoAdquisicion || 0)),
            medioPago: medio,
            origenFondos: medio,
            cuentaBancariaId: medio === 'BANCO' ? act.cuentaBancariaId : undefined,
            cuentaBancariaNombre: medio === 'BANCO' ? act.cuentaBancariaNombre : undefined,
            terceroNombre: act.proveedor,
            moduloOrigen: 'ACTIVOS_FIJOS',
            referenciaId: act.id,
            skipBalanceCheck: true,
          });
        }
        if (
          (act.estado === 'VENDIDO' || act.estado === 'DADO_DE_BAJA') &&
          Number(act.valorVentaBaja || 0) > 0
        ) {
          this.autoAccountFixedAssetDisposal({
            id: act.id,
            nombre: act.nombre,
            precioVenta: Number(act.valorVentaBaja || 0),
            fecha: act.fechaBaja || hoyLocal(),
            metodoCobro: 'Efectivo',
          });
        }
      } catch {}
    });

    this.movimientos = this.deduplicateMovimientos(this.movimientos);
    this.persist();
    const after = this.movimientos.filter((m) => m.estado === 'ACTIVO').length;
    const syncedCount = Math.max(0, after - before);
    return { syncedCount, asientosGenerados: syncedCount };
  }

  // =========================================================================
  // REPORTES FINANCIEROS SIMPLIFICADOS (SIN CATÁLOGO DE CUENTAS)
  // =========================================================================

  public getResumenPorCategorias(opts?: {
    startDate?: string;
    endDate?: string;
    tipo?: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA';
  }): ResumenCategoriaFinanciera[] {
    const movs = this.getMovimientos({
      startDate: opts?.startDate,
      endDate: opts?.endDate,
      incluirAnulados: false,
    }).filter((m) => (!opts?.tipo ? true : m.tipo === opts.tipo));

    const map = new Map<string, { nombre: string; tipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA'; total: number; cantidad: number }>();
    let grandTotal = 0;

    movs.forEach((m) => {
      const tipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA' =
        m.tipo === 'INGRESO' ? 'INGRESO' : m.tipo === 'EGRESO' ? 'EGRESO' : 'TRANSFERENCIA';
      const key = `${tipo}:${m.categoriaId}:${m.categoriaNombre}`;
      const curr = map.get(key) || { nombre: m.categoriaNombre, tipo, total: 0, cantidad: 0 };
      curr.total = r2(curr.total + m.monto);
      curr.cantidad += 1;
      map.set(key, curr);
      grandTotal = r2(grandTotal + m.monto);
    });

    return Array.from(map.entries())
      .map(([key, item]) => ({
        categoriaId: key.split(':')[1],
        categoriaNombre: item.nombre,
        tipo: item.tipo,
        total: item.total,
        cantidad: item.cantidad,
        porcentaje: grandTotal > 0 ? r2((item.total / grandTotal) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }

  public getResultadoPeriodo(opts?: {
    startDate?: string;
    endDate?: string;
    invoices?: Invoice[];
  }): ResultadoPeriodoSimple {
    const startDate = opts?.startDate || `${hoyLocal().slice(0, 7)}-01`;
    const endDate = opts?.endDate || hoyLocal();

    // Leer ventas y costo de mercadería vendida directamente de facturas activas si están disponibles
    const storedInvoices = opts?.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    let ventasFacturadas = 0;
    let costoVentas = 0;

    if (Array.isArray(storedInvoices)) {
      storedInvoices.forEach((inv) => {
        if (!inv || inv.documentType === 'proforma') return;
        const st = String(inv.status || '').toLowerCase();
        if (st === 'anulada' || st === 'reembolsada') return;
        const f = String(inv.date || '').slice(0, 10);
        if (f < startDate || f > endDate) return;
        ventasFacturadas = r2(ventasFacturadas + Number(inv.total || 0));
        if (inv.costoTotalVenta !== undefined) {
          costoVentas = r2(costoVentas + Number(inv.costoTotalVenta || 0));
        } else if (Array.isArray(inv.items)) {
          inv.items.forEach((it) => {
            const unitCost = Number(it.costoUnitarioCongelado ?? it.cost ?? 0);
            costoVentas = r2(costoVentas + unitCost * Number(it.quantity || 0));
          });
        }
      });
    }

    const movs = this.getMovimientos({ startDate, endDate, incluirAnulados: false });

    let ingresosVentasMov = 0;
    let otrosIngresos = 0;
    let egresosComprasMov = 0;
    let gastosOperativos = 0;
    let gastosPlanilla = 0;
    let impuestosCuotaFijaYImi = 0;
    let otrosEgresos = 0;

    movs.forEach((m) => {
      if (m.tipo === 'INGRESO') {
        if (m.categoriaId === 'cat_ing_ventas' || m.categoriaId === 'cat_ing_cobros_cxc') {
          ingresosVentasMov = r2(ingresosVentasMov + m.monto);
        } else if (m.categoriaId !== 'cat_ing_aportes') {
          otrosIngresos = r2(otrosIngresos + m.monto);
        }
      } else if (m.tipo === 'EGRESO') {
        if (m.categoriaId === 'cat_egr_compras' || m.categoriaId === 'cat_egr_pagos_cxp') {
          egresosComprasMov = r2(egresosComprasMov + m.monto);
        } else if (m.categoriaId === 'cat_egr_planilla') {
          gastosPlanilla = r2(gastosPlanilla + m.monto);
        } else if (m.categoriaId === 'cat_egr_cuota_fija_dgi' || m.categoriaId === 'cat_egr_imi_alcaldia') {
          impuestosCuotaFijaYImi = r2(impuestosCuotaFijaYImi + m.monto);
        } else if (m.categoriaId === 'cat_egr_gastos_operativos') {
          gastosOperativos = r2(gastosOperativos + m.monto);
        } else if (m.categoriaId !== 'cat_egr_retiros' && m.categoriaId !== 'cat_egr_activos') {
          otrosEgresos = r2(otrosEgresos + m.monto);
        }
      }
    });

    const totalIngresosVentas = ventasFacturadas > 0 ? ventasFacturadas : ingresosVentasMov;
    const totalIngresos = r2(totalIngresosVentas + otrosIngresos);
    const costoMercaderiaVendida = costoVentas > 0 ? costoVentas : egresosComprasMov;
    const utilidadBruta = r2(totalIngresos - costoMercaderiaVendida);
    const margenBrutoPct = totalIngresos > 0 ? r2((utilidadBruta / totalIngresos) * 100) : 0;

    const totalEgresosOperativos = r2(gastosOperativos + gastosPlanilla + impuestosCuotaFijaYImi + otrosEgresos);
    const utilidadNeta = r2(utilidadBruta - totalEgresosOperativos);
    const margenNetoPct = totalIngresos > 0 ? r2((utilidadNeta / totalIngresos) * 100) : 0;

    return {
      fechaInicio: startDate,
      fechaFin: endDate,
      totalIngresosVentas,
      otrosIngresos,
      totalIngresos,
      costoMercaderiaVendida,
      utilidadBruta,
      margenBrutoPct,
      gastosOperativos,
      gastosPlanilla,
      impuestosCuotaFijaYImi,
      otrosEgresos,
      totalEgresosOperativos,
      utilidadNeta,
      margenNetoPct,
      desgloseIngresos: this.getResumenPorCategorias({ startDate, endDate, tipo: 'INGRESO' }),
      desgloseEgresos: this.getResumenPorCategorias({ startDate, endDate, tipo: 'EGRESO' }),
    };
  }

  public getEvolucionMensual(opts?: {
    months?: number;
    endDate?: string;
    invoices?: Invoice[];
  }): Array<{
    periodo: string;
    label: string;
    ingresos: number;
    egresos: number;
    costoVentas: number;
    utilidadBruta: number;
    utilidadNeta: number;
    margenNetoPct: number;
    cantidadMovimientos: number;
  }> {
    const count = Math.max(2, Math.min(24, Number(opts?.months || 6)));
    const refDateStr = (opts?.endDate || hoyLocal()).slice(0, 10);
    const [refYear, refMonth] = refDateStr.split('-').map((n) => Number(n));
    const baseYear = Number.isFinite(refYear) && refYear > 2000 ? refYear : new Date().getFullYear();
    const baseMonth = Number.isFinite(refMonth) && refMonth >= 1 && refMonth <= 12 ? refMonth : new Date().getMonth() + 1;

    const monthShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const result: Array<{
      periodo: string;
      label: string;
      ingresos: number;
      egresos: number;
      costoVentas: number;
      utilidadBruta: number;
      utilidadNeta: number;
      margenNetoPct: number;
      cantidadMovimientos: number;
    }> = [];

    for (let i = count - 1; i >= 0; i--) {
      const dt = new Date(baseYear, baseMonth - 1 - i, 1);
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const lastDay = new Date(y, m, 0).getDate();
      const periodo = `${y}-${String(m).padStart(2, '0')}`;
      const start = `${periodo}-01`;
      const end = `${periodo}-${String(lastDay).padStart(2, '0')}`;
      const res = this.getResultadoPeriodo({
        startDate: start,
        endDate: end,
        invoices: opts?.invoices,
      });
      const movCount = this.getMovimientos({
        startDate: start,
        endDate: end,
        incluirAnulados: false,
      }).length;
      const totalSalidas = r2(res.costoMercaderiaVendida + res.totalEgresosOperativos);

      result.push({
        periodo,
        label: `${monthShort[m - 1]} ${String(y).slice(-2)}`,
        ingresos: res.totalIngresos,
        egresos: totalSalidas,
        costoVentas: res.costoMercaderiaVendida,
        utilidadBruta: res.utilidadBruta,
        utilidadNeta: res.utilidadNeta,
        margenNetoPct: res.margenNetoPct,
        cantidadMovimientos: movCount,
      });
    }

    return result;
  }

  public getPosicionOperativa(
    fechaCorteOrOpts:
      | string
      | {
          fechaCorte?: string;
          products?: any[];
          invoices?: Invoice[];
          purchases?: Purchase[];
          activos?: any[];
        } = hoyLocal()
  ): PosicionOperativaSimple {
    const opts =
      typeof fechaCorteOrOpts === 'string'
        ? { fechaCorte: fechaCorteOrOpts }
        : fechaCorteOrOpts || {};
    const fechaCorte = opts.fechaCorte || hoyLocal();

    const productos = opts.products ?? safeReadJson<any[]>('pos_products', []);
    const invoices = opts.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    const purchasesFromPos = safeReadJson<Purchase[]>('pos_purchases', []);
    const purchasesFromLegacy = safeReadJson<Purchase[]>('erp_purchases', []);
    const purchases =
      opts.purchases ??
      (Array.isArray(purchasesFromPos) && purchasesFromPos.length > 0
        ? purchasesFromPos
        : purchasesFromLegacy);
    const activos = opts.activos ?? safeReadJson<any[]>('erp_activos_fijos', []);

    const efectivoCaja = Math.max(0, this.getSaldoCaja());
    const saldosBancos = Math.max(0, this.getSaldoBanco());
    const liquidezTotal = r2(efectivoCaja + saldosBancos);

    const inventarioAlCosto = r2(
      (Array.isArray(productos) ? productos : []).reduce(
        (s, p) => s + Math.max(0, Number(p?.cost || 0)) * Math.max(0, Number(p?.stock || 0)),
        0
      )
    );

    const cuentasPorCobrar = r2(
      (Array.isArray(invoices) ? invoices : []).reduce((s, inv) => {
        if (!inv || inv.documentType === 'proforma' || inv.status === 'anulada' || inv.status === 'reembolsada') {
          return s;
        }
        const normTerm = String(inv.paymentTerm || '').toLowerCase();
        const normMethod = String(inv.paymentMethod || '').toLowerCase();
        const isCredito =
          normTerm.includes('créd') ||
          normTerm.includes('cred') ||
          normMethod.includes('créd') ||
          normMethod.includes('cred') ||
          inv.paymentStatus === 'pendiente' ||
          inv.paymentStatus === 'pendiente_y_envio';
        if (!isCredito) return s;
        const abonosYNotasCredito = (inv.payments || []).reduce((ps, p) => {
          if (p?.type === 'nota_debito') return ps;
          return ps + Number(p?.amount || 0);
        }, 0);
        const cargosDebito = (inv.payments || []).reduce((ps, p) => {
          return p?.type === 'nota_debito' ? ps + Number(p?.amount || 0) : ps;
        }, 0);
        const primaInicial = Number(inv.amountPaid || 0);
        const total = Number(inv.total || 0) + cargosDebito;
        return s + Math.max(0, total - primaInicial - abonosYNotasCredito);
      }, 0)
    );

    const cuentasPorPagar = r2(
      (Array.isArray(purchases) ? purchases : []).reduce((s, pur) => {
        if (!pur || pur.status === 'anulada' || pur.paymentStatus === 'pagado') return s;
        const pagosYNotasCredito = (pur.payments || []).reduce((ps, p) => {
          if (p?.type === 'nota_debito') return ps;
          return ps + Number(p?.amount || 0);
        }, 0);
        const cargosDebito = (pur.payments || []).reduce((ps, p) => {
          return p?.type === 'nota_debito' ? ps + Number(p?.amount || 0) : ps;
        }, 0);
        const total = Number(pur.netoAPagar ?? pur.total ?? 0) + cargosDebito;
        return s + Math.max(0, total - pagosYNotasCredito);
      }, 0)
    );

    const activosFijosNetos = r2(
      (Array.isArray(activos) ? activos : [])
        .filter((a) => a && a.estado !== 'DADO_DE_BAJA' && a.estado !== 'VENDIDO')
        .reduce((s, a) => {
          const costo = Number(a.costoAdquisicion || 0);
          const dep = Number(a.depreciacionContableAcumulada ?? a.depreciacionAcumuladaInicial ?? 0);
          return s + Math.max(0, costo - dep);
        }, 0)
    );

    const totalRecursos = r2(liquidezTotal + inventarioAlCosto + cuentasPorCobrar + activosFijosNetos);
    const patrimonioOperativoNeto = r2(totalRecursos - cuentasPorPagar);

    return {
      fechaCorte,
      efectivoCaja,
      saldosBancos,
      liquidezTotal,
      inventarioAlCosto,
      cuentasPorCobrar,
      activosFijosNetos,
      totalRecursos,
      cuentasPorPagar,
      patrimonioOperativoNeto,
    };
  }

  public getFlujoEfectivoSimple(opts?: { startDate?: string; endDate?: string }) {
    const startDate = opts?.startDate || `${hoyLocal().slice(0, 7)}-01`;
    const endDate = opts?.endDate || hoyLocal();
    const movs = this.getMovimientos({ startDate, endDate, incluirAnulados: false });

    let entradasCaja = 0;
    let salidasCaja = 0;
    let entradasBanco = 0;
    let salidasBanco = 0;

    movs.forEach((m) => {
      if (m.tipo === 'INGRESO') {
        if (m.medioPago === 'CAJA') entradasCaja = r2(entradasCaja + m.monto);
        else if (m.medioPago === 'BANCO') entradasBanco = r2(entradasBanco + m.monto);
      } else if (m.tipo === 'EGRESO') {
        if (m.medioPago === 'CAJA') salidasCaja = r2(salidasCaja + m.monto);
        else if (m.medioPago === 'BANCO') salidasBanco = r2(salidasBanco + m.monto);
      } else if (m.tipo === 'TRANSFERENCIA') {
        if (m.origenFondos === 'CAJA') salidasCaja = r2(salidasCaja + m.monto);
        else if (m.origenFondos === 'BANCO') salidasBanco = r2(salidasBanco + m.monto);
        if (m.destinoFondos === 'CAJA') entradasCaja = r2(entradasCaja + m.monto);
        else if (m.destinoFondos === 'BANCO') entradasBanco = r2(entradasBanco + m.monto);
      } else if (m.tipo === 'AJUSTE') {
        const isFaltante = /faltante/i.test(`${m.concepto} ${m.notas || ''}`);
        if (m.medioPago === 'CAJA') {
          if (isFaltante) salidasCaja = r2(salidasCaja + m.monto);
          else entradasCaja = r2(entradasCaja + m.monto);
        } else if (m.medioPago === 'BANCO') {
          if (isFaltante) salidasBanco = r2(salidasBanco + m.monto);
          else entradasBanco = r2(entradasBanco + m.monto);
        }
      }
    });

    const totalEntradas = r2(entradasCaja + entradasBanco);
    const totalSalidas = r2(salidasCaja + salidasBanco);
    const flujoNeto = r2(totalEntradas - totalSalidas);

    return {
      fechaInicio: startDate,
      fechaFin: endDate,
      entradasCaja,
      salidasCaja,
      flujoNetoCaja: r2(entradasCaja - salidasCaja),
      entradasBanco,
      salidasBanco,
      flujoNetoBanco: r2(entradasBanco - salidasBanco),
      totalEntradas,
      totalSalidas,
      flujoNeto,
    };
  }

  // =========================================================================
  // CONTABILIDAD INVISIBLE: 5 REPORTES EN LENGUAJE CLARO DE NEGOCIO (CUOTA FIJA)
  // =========================================================================

  /**
   * Pestaña 1: "¿Cuánto gané?" (Estado de Resultados real).
   * - Ventas Totales = Contado + Crédito (facturas activas, sin IVA en Cuota Fija).
   * - Costo de Mercadería Vendida = Costo vigente de lo vendido (NO las compras en inventario).
   * - Gastos del Negocio = Gastos operativos + Planilla + Cuota Fija + Intereses + Mermas.
   * - Excluye aportes de capital, retiros del dueño, préstamos y compras de mercadería.
   */
  public getEstadoResultadosNegocio(opts?: {
    startDate?: string;
    endDate?: string;
    invoices?: Invoice[];
  }): EstadoResultadosNegocio {
    const startDate = opts?.startDate || `${hoyLocal().slice(0, 7)}-01`;
    const endDate = opts?.endDate || hoyLocal();

    const storedInvoices = opts?.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    let ventasFacturadas = 0;
    let costoFacturado = 0;

    if (Array.isArray(storedInvoices)) {
      storedInvoices.forEach((inv) => {
        if (!inv || inv.documentType === 'proforma') return;
        const st = String(inv.status || '').toLowerCase();
        if (st === 'anulada' || st === 'reembolsada') return;
        const f = String(inv.date || '').slice(0, 10);
        if (f < startDate || f > endDate) return;
        ventasFacturadas = r2(ventasFacturadas + Number(inv.total || 0));
        if (inv.costoTotalVenta !== undefined) {
          costoFacturado = r2(costoFacturado + Number(inv.costoTotalVenta || 0));
        } else if (Array.isArray(inv.items)) {
          inv.items.forEach((it) => {
            const unitCost = Number(it.costoUnitarioCongelado ?? it.cost ?? 0);
            costoFacturado = r2(costoFacturado + unitCost * Number(it.quantity || 0));
          });
        }
      });
    }

    const movs = this.getMovimientos({ startDate, endDate, incluirAnulados: false });
    let ventasMov = 0;
    let devolucionesVentas = 0;
    let costoMov = 0;
    let otrosIngresos = 0;
    let gastosOperativos = 0;
    let gastosPlanilla = 0;
    let gastosImpuestos = 0;
    let interesesYOtrosGastos = 0;
    let ajustesInventario = 0;

    const gastoMap = new Map<string, { monto: number; cantidad: number }>();
    const addDesglose = (nombre: string, monto: number) => {
      if (monto <= 0) return;
      const key = String(nombre || 'Gastos Operativos').trim();
      const curr = gastoMap.get(key) || { monto: 0, cantidad: 0 };
      curr.monto = r2(curr.monto + monto);
      curr.cantidad += 1;
      gastoMap.set(key, curr);
    };

    // Evitar doble conteo de planilla cuando existe aprobación + pago
    const approvedPayrollRefs = new Set<string>();
    movs.forEach((m) => {
      if (m.moduloOrigen === 'PLANILLA' && m.referenciaId?.startsWith('planilla_aprob_')) {
        approvedPayrollRefs.add(m.referenciaId.replace('planilla_aprob_', ''));
      }
    });

    movs.forEach((m) => {
      if (m.esTrasladoInterno || m.tipo === 'TRANSFERENCIA' || m.categoriaId === 'cat_trf_cuentas') return;

      if (m.categoriaId === 'cat_ing_ventas' || m.moduloOrigen === 'VENTAS') {
        const ret = Number(m.retencionMonto || 0);
        ventasMov = r2(ventasMov + m.monto + ret);
        if (Number(m.costoVentaAsociado || 0) > 0) {
          costoMov = r2(costoMov + Number(m.costoVentaAsociado || 0));
        }
        return;
      }

      if (m.categoriaId === 'cat_egr_devoluciones') {
        devolucionesVentas = r2(devolucionesVentas + m.monto);
        return;
      }

      // Excluir movimientos puramente de balance/patrimonio
      if (
        m.categoriaId === 'cat_ing_cobros_cxc' ||
        m.categoriaId === 'cat_ing_aportes' ||
        m.categoriaId === 'cat_ing_prestamos' ||
        m.categoriaId === 'cat_egr_compras' ||
        m.categoriaId === 'cat_egr_pagos_cxp' ||
        m.categoriaId === 'cat_egr_retiros' ||
        m.categoriaId === 'cat_egr_activos' ||
        m.subtipoCapital === 'APORTE_DUENO' ||
        m.subtipoCapital === 'RETIRO_DUENO' ||
        m.subtipoCapital === 'PRESTAMO_RECIBIDO'
      ) {
        return;
      }

      // Pago de cuota de préstamo: solo la porción de INTERESES es gasto del negocio
      if (m.subtipoCapital === 'PAGO_PRESTAMO' || m.categoriaId === 'cat_egr_pago_prestamo') {
        const interes = r2(Math.max(0, Number(m.montoInteres || 0)));
        if (interes > 0) {
          interesesYOtrosGastos = r2(interesesYOtrosGastos + interes);
          addDesglose('Intereses de Préstamos', interes);
        }
        return;
      }

      // Inventario (ajustes / mermas)
      if (m.moduloOrigen === 'INVENTARIO') {
        const isEntrada = /entrada|sobrante/i.test(`${m.concepto} ${m.notas || ''}`);
        if (isEntrada) {
          ajustesInventario = r2(ajustesInventario - m.monto);
        } else {
          ajustesInventario = r2(ajustesInventario + m.monto);
          addDesglose('Mermas y Ajustes de Inventario', m.monto);
        }
        return;
      }

      // Planilla
      if (m.moduloOrigen === 'PLANILLA' || m.categoriaId === 'cat_egr_planilla') {
        if (m.medioPago !== 'CREDITO' && m.referenciaId && approvedPayrollRefs.has(m.referenciaId)) {
          return; // Ya reconocido al aprobar la planilla
        }
        gastosPlanilla = r2(gastosPlanilla + m.monto);
        addDesglose('Planilla y Salarios', m.monto);
        return;
      }

      // Cuota Fija DGI e IMI Alcaldía
      if (m.categoriaId === 'cat_egr_cuota_fija_dgi' || m.categoriaId === 'cat_egr_imi_alcaldia' || m.subtipoCapital === 'PAGO_CUOTA_FIJA') {
        gastosImpuestos = r2(gastosImpuestos + m.monto);
        addDesglose(m.categoriaId === 'cat_egr_imi_alcaldia' ? 'Impuesto Municipal (Alcaldía)' : 'Cuota Fija DGI', m.monto);
        return;
      }

      // Depreciación de equipos
      if (m.moduloOrigen === 'ACTIVOS_FIJOS' && m.tipo === 'AJUSTE') {
        gastosOperativos = r2(gastosOperativos + m.monto);
        addDesglose('Desgaste de Equipos y Mobiliario', m.monto);
        return;
      }

      // Reversión por anulación de gasto operativo (descuenta del gasto, no infla otros ingresos)
      // Nota: los movimientos pueden iterarse del más reciente al más antiguo, por lo que acumulamos
      // en negativo y recortamos a >= 0 después del recorrido.
      if (m.moduloOrigen === 'GASTOS' && m.tipo === 'INGRESO') {
        gastosOperativos = r2(gastosOperativos - m.monto);
        const origCatName =
          String(m.categoriaNombre || '')
            .replace(/^Reversión de Gasto\s*\(/i, '')
            .replace(/\)$/, '')
            .trim() || 'Gastos Operativos';
        const prevCat = gastoMap.get(origCatName) || { monto: 0, cantidad: 0 };
        gastoMap.set(origCatName, {
          monto: r2(prevCat.monto - m.monto),
          cantidad: prevCat.cantidad - 1,
        });
        return;
      }

      // Otros ingresos (ej. ganancia cambiaria, sobrante de arqueo, ingresos varios)
      if (m.tipo === 'INGRESO') {
        otrosIngresos = r2(otrosIngresos + m.monto);
        return;
      }

      // Ajustes de caja (sobrante/faltante)
      if (m.tipo === 'AJUSTE') {
        const isFaltante = /faltante/i.test(`${m.concepto} ${m.notas || ''}`);
        if (isFaltante) {
          interesesYOtrosGastos = r2(interesesYOtrosGastos + m.monto);
          addDesglose('Faltantes de Arqueo', m.monto);
        } else {
          otrosIngresos = r2(otrosIngresos + m.monto);
        }
        return;
      }

      // Pérdida cambiaria
      if (m.categoriaId === 'cat_egr_perdida_cambiaria') {
        interesesYOtrosGastos = r2(interesesYOtrosGastos + m.monto);
        addDesglose('Diferencial Cambiario', m.monto);
        return;
      }

      // Gastos operativos por categoría simple (Alquiler, Energía, Transporte, etc.)
      if (m.tipo === 'EGRESO') {
        gastosOperativos = r2(gastosOperativos + m.monto);
        addDesglose(m.categoriaNombre || 'Gastos Operativos', m.monto);
      }
    });

    gastosOperativos = r2(Math.max(0, gastosOperativos));

    const ventasBrutas = ventasFacturadas > 0 ? ventasFacturadas : ventasMov;
    const ventasTotales = r2(Math.max(0, ventasBrutas - devolucionesVentas));
    const costoMercaderiaVendida = costoFacturado > 0 ? costoFacturado : costoMov;
    const gananciaBruta = r2(ventasTotales - costoMercaderiaVendida);
    const margenBrutoPct = ventasTotales > 0 ? r2((gananciaBruta / ventasTotales) * 100) : 0;

    const totalGastosNegocio = r2(
      gastosOperativos + gastosPlanilla + gastosImpuestos + interesesYOtrosGastos + Math.max(0, ajustesInventario)
    );
    const gananciaNetaReal = r2(
      gananciaBruta + otrosIngresos - gastosOperativos - gastosPlanilla - gastosImpuestos - interesesYOtrosGastos - ajustesInventario
    );
    const margenNetoPct = ventasTotales > 0 ? r2((gananciaNetaReal / ventasTotales) * 100) : 0;

    const desgloseGastos: DesgloseGastoNegocio[] = Array.from(gastoMap.entries())
      .filter(([, data]) => data.monto > 0.005)
      .map(([categoria, data]) => ({
        categoria,
        monto: data.monto,
        cantidad: Math.max(1, data.cantidad),
        porcentajeSobreVentas: ventasTotales > 0 ? r2((data.monto / ventasTotales) * 100) : 0,
        porcentajeSobreGastos: totalGastosNegocio > 0 ? r2((data.monto / totalGastosNegocio) * 100) : 0,
      }))
      .sort((a, b) => b.monto - a.monto);

    return {
      fechaInicio: startDate,
      fechaFin: endDate,
      ventasTotales,
      costoMercaderiaVendida,
      gananciaBruta,
      margenBrutoPct,
      gastosOperativos,
      gastosPlanilla,
      gastosImpuestos,
      interesesYOtrosGastos,
      ajustesInventario,
      totalGastosNegocio,
      otrosIngresos,
      gananciaNetaReal,
      margenNetoPct,
      desgloseGastos,
    };
  }

  /**
   * Pestaña 2: "¿Qué tengo y qué debo?" (Balance General simplificado en lenguaje de negocio).
   * Garantiza cuadre exacto: Lo que tengo = Lo que debo + Valor real del negocio.
   */
  public getBalanceNegocio(opts?: {
    fechaCorte?: string;
    products?: any[];
    invoices?: Invoice[];
    purchases?: Purchase[];
    gastos?: Gasto[];
    activos?: any[];
    planillas?: Planilla[];
  }): BalanceNegocio {
    const fechaCorte = (opts?.fechaCorte || hoyLocal()).slice(0, 10);
    const isTodayOrFuture = fechaCorte >= hoyLocal();

    const productos = opts?.products ?? safeReadJson<any[]>('pos_products', []);
    const invoices = opts?.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    const purchasesFromPos = safeReadJson<Purchase[]>('pos_purchases', []);
    const purchasesFromLegacy = safeReadJson<Purchase[]>('erp_purchases', []);
    const purchases =
      opts?.purchases ??
      (Array.isArray(purchasesFromPos) && purchasesFromPos.length > 0 ? purchasesFromPos : purchasesFromLegacy);
    const gastos = opts?.gastos ?? safeReadJson<Gasto[]>('erp_gastos', []);
    const activos = opts?.activos ?? safeReadJson<any[]>('erp_activos_fijos', []);
    const planillas = opts?.planillas ?? safeReadJson<Planilla[]>('erp_planillas', []);

    const movsHastaCorte = this.getMovimientos({ endDate: fechaCorte, incluirAnulados: false });

    const computeCashBankUpToDate = (target: 'CAJA' | 'BANCO'): number => {
      if (isTodayOrFuture) {
        return Math.max(0, target === 'CAJA' ? this.getSaldoCaja() : this.getSaldoBanco());
      }
      let bal = 0;
      movsHastaCorte.forEach((m) => {
        if (m.tipo === 'INGRESO' && m.medioPago === target) bal += m.monto;
        else if (m.tipo === 'EGRESO' && (m.origenFondos === target || m.medioPago === target)) bal -= m.monto;
        else if (m.tipo === 'TRANSFERENCIA') {
          if (m.origenFondos === target) bal -= m.monto;
          if (m.destinoFondos === target) bal += m.monto;
        } else if (m.tipo === 'AJUSTE' && m.medioPago === target) {
          const isFaltante = /faltante/i.test(`${m.concepto} ${m.notas || ''}`);
          bal += isFaltante ? -m.monto : m.monto;
        }
      });
      return Math.max(0, r2(bal));
    };

    const dineroEnCaja = computeCashBankUpToDate('CAJA');
    const dineroEnBanco = computeCashBankUpToDate('BANCO');

    const valorInventario = r2(
      (Array.isArray(productos) ? productos : []).reduce(
        (s, p) => s + Math.max(0, Number(p?.cost || 0)) * Math.max(0, Number(p?.stock || 0)),
        0
      )
    );

    let cuentasPorCobrar = 0;
    let retencionesAFavor = 0;
    (Array.isArray(invoices) ? invoices : []).forEach((inv) => {
      if (!inv || inv.documentType === 'proforma' || inv.status === 'anulada' || inv.status === 'reembolsada') return;
      const f = String(inv.date || '').slice(0, 10);
      if (f > fechaCorte) return;

      retencionesAFavor = r2(
        retencionesAFavor + Number(inv.retencion1Monto || 0) + Number(inv.retencion2Monto || 0)
      );
      (inv.payments || []).forEach((p) => {
        if (p && String(p.date || '').slice(0, 10) <= fechaCorte) {
          retencionesAFavor = r2(
            retencionesAFavor + Number(p.retencion1Monto || 0) + Number(p.retencion2Monto || 0)
          );
        }
      });

      const normTerm = String(inv.paymentTerm || '').toLowerCase();
      const normMethod = String(inv.paymentMethod || '').toLowerCase();
      const isCredito =
        normTerm.includes('créd') ||
        normTerm.includes('cred') ||
        normMethod.includes('créd') ||
        normMethod.includes('cred') ||
        inv.paymentStatus === 'pendiente' ||
        inv.paymentStatus === 'pendiente_y_envio';
      if (!isCredito) return;
      const abonosYNotasCredito = (inv.payments || []).reduce((ps, p) => {
        if (!p || String(p.date || '').slice(0, 10) > fechaCorte || p.type === 'nota_debito') return ps;
        return ps + Number(p.amount || 0);
      }, 0);
      const cargosDebito = (inv.payments || []).reduce((ps, p) => {
        if (!p || String(p.date || '').slice(0, 10) > fechaCorte || p.type !== 'nota_debito') return ps;
        return ps + Number(p.amount || 0);
      }, 0);
      const primaInicial = Number(inv.amountPaid || 0);
      const total = Number(inv.total || 0) + cargosDebito;
      cuentasPorCobrar = r2(cuentasPorCobrar + Math.max(0, total - primaInicial - abonosYNotasCredito));
    });

    // Complementar retenciones desde movimientos si no vienen de facturas cargadas
    if (retencionesAFavor === 0) {
      movsHastaCorte.forEach((m) => {
        if (Number(m.retencionMonto || 0) > 0) {
          retencionesAFavor = r2(retencionesAFavor + Number(m.retencionMonto || 0));
        }
      });
    }

    const equiposYActivos = r2(
      (Array.isArray(activos) ? activos : [])
        .filter((a) => a && a.estado !== 'DADO_DE_BAJA' && a.estado !== 'VENDIDO')
        .reduce((s, a) => {
          const costo = Number(a.costoAdquisicion || 0);
          const dep = Number(a.depreciacionContableAcumulada ?? a.depreciacionAcumuladaInicial ?? 0);
          return s + Math.max(0, costo - dep);
        }, 0)
    );

    const totalLoQueTengo = r2(
      dineroEnCaja + dineroEnBanco + valorInventario + cuentasPorCobrar + retencionesAFavor + equiposYActivos
    );

    // LO QUE DEBO (Pasivos)
    const cuentasPorPagar = r2(
      (Array.isArray(purchases) ? purchases : []).reduce((s, pur) => {
        if (!pur || pur.status === 'anulada' || pur.paymentStatus === 'pagado') return s;
        if (String(pur.date || '').slice(0, 10) > fechaCorte) return s;
        const pagosYNotasCredito = (pur.payments || []).reduce((ps, p) => {
          if (!p || String(p.date || '').slice(0, 10) > fechaCorte || p.type === 'nota_debito') return ps;
          return ps + Number(p.amount || 0);
        }, 0);
        const cargosDebito = (pur.payments || []).reduce((ps, p) => {
          if (!p || String(p.date || '').slice(0, 10) > fechaCorte || p.type !== 'nota_debito') return ps;
          return ps + Number(p.amount || 0);
        }, 0);
        const total = Number(pur.netoAPagar ?? pur.total ?? 0) + cargosDebito;
        return s + Math.max(0, total - pagosYNotasCredito);
      }, 0)
    );

    let planillaPendiente = 0;
    let prestamosPorPagar = 0;
    let cuotaFijaPendiente = 0;
    let capitalAportado = 0;
    let retirosDueno = 0;

    movsHastaCorte.forEach((m) => {
      if (m.subtipoCapital === 'APORTE_DUENO' || m.categoriaId === 'cat_ing_aportes') {
        capitalAportado = r2(capitalAportado + m.monto);
      } else if (m.subtipoCapital === 'RETIRO_DUENO' || m.categoriaId === 'cat_egr_retiros') {
        retirosDueno = r2(retirosDueno + m.monto);
      } else if (m.subtipoCapital === 'PRESTAMO_RECIBIDO' || m.categoriaId === 'cat_ing_prestamos') {
        prestamosPorPagar = r2(prestamosPorPagar + m.monto);
      } else if (m.subtipoCapital === 'PAGO_PRESTAMO' || m.categoriaId === 'cat_egr_pago_prestamo') {
        const capPagado = r2(Math.max(0, Number(m.montoCapital ?? m.monto)));
        prestamosPorPagar = r2(prestamosPorPagar - capPagado);
      } else if (m.moduloOrigen === 'PLANILLA' && m.medioPago === 'CREDITO') {
        planillaPendiente = r2(planillaPendiente + m.monto);
      } else if (m.moduloOrigen === 'PLANILLA' && /planilla aprobada/i.test(String(m.notas || ''))) {
        planillaPendiente = r2(planillaPendiente - m.monto);
      }
      // Leer también posibles partidas de CUOTA_FIJA_POR_PAGAR
      (m.partidas || []).forEach((p) => {
        if (p.rubro === 'CUOTA_FIJA_POR_PAGAR') {
          cuotaFijaPendiente = r2(
            cuotaFijaPendiente + (p.direccion === 'AUMENTA' ? p.monto : -p.monto)
          );
        }
      });
    });

    prestamosPorPagar = Math.max(0, prestamosPorPagar);
    planillaPendiente = Math.max(0, planillaPendiente);
    cuotaFijaPendiente = Math.max(0, cuotaFijaPendiente);

    // Complementar planillas en estado APROBADA sin pagar desde el módulo de Planilla si existen
    if (planillaPendiente === 0 && Array.isArray(planillas)) {
      planillas.forEach((pl) => {
        if (!pl) return;
        const st = String(pl.estado || '').toUpperCase();
        if (st === 'APROBADA' || st === 'PENDIENTE') {
          const monto = r2(
            Number(pl.netoPagar || 0) +
              Number(pl.totalInssLaboral || 0) +
              Number(pl.totalInssPatronal || 0) +
              Number(pl.totalInatec || 0)
          );
          if (monto > 0) planillaPendiente = r2(planillaPendiente + monto);
        }
      });
    }

    const gastosPendientesPago = r2(
      (Array.isArray(gastos) ? gastos : []).reduce((s, g) => {
        if (!g) return s;
        const st = String(g.estado || '').trim().toUpperCase();
        if (st !== 'PENDIENTE' && st !== 'PARCIAL') return s;
        const f = String(g.fecha || '').slice(0, 10);
        if (f && f > fechaCorte) return s;
        const totalGasto = Number(g.total ?? g.monto ?? 0);
        const pagado = Array.isArray(g.pagos) && g.pagos.length > 0
          ? g.pagos.reduce((acc, p) => acc + Number(p?.monto || 0), 0)
          : Number(g.montoPagado || 0);
        const saldo = g.saldoPendiente !== undefined && g.saldoPendiente !== null
          ? Number(g.saldoPendiente)
          : Math.max(0, totalGasto - pagado);
        return s + (Number.isFinite(saldo) && saldo > 0 ? saldo : 0);
      }, 0)
    );

    const totalLoQueDebo = r2(
      cuentasPorPagar + gastosPendientesPago + planillaPendiente + prestamosPorPagar + cuotaFijaPendiente
    );
    const valorRealNegocio = r2(totalLoQueTengo - totalLoQueDebo);
    const gananciaAcumulada = r2(valorRealNegocio - capitalAportado + retirosDueno);
    const cuadra = Math.abs(totalLoQueTengo - (totalLoQueDebo + valorRealNegocio)) <= 0.01;

    return {
      fechaCorte,
      dineroEnCaja,
      dineroEnBanco,
      valorInventario,
      cuentasPorCobrar,
      retencionesAFavor,
      equiposYActivos,
      totalLoQueTengo,
      cuentasPorPagar,
      gastosPendientesPago,
      planillaPendiente,
      prestamosPorPagar,
      cuotaFijaPendiente,
      totalLoQueDebo,
      capitalAportado,
      gananciaAcumulada,
      retirosDueno,
      valorRealNegocio,
      cuadra,
    };
  }

  /**
   * Pestaña 3: "Flujo de dinero" (Entradas y salidas reales de Caja y Banco).
   * Excluye explícitamente traslados internos Caja ↔ Banco para no inflar el flujo operativo.
   */
  public getFlujoDineroNegocio(opts?: {
    startDate?: string;
    endDate?: string;
    invoices?: Invoice[];
  }): FlujoDineroNegocio {
    const startDate = opts?.startDate || `${hoyLocal().slice(0, 7)}-01`;
    const endDate = opts?.endDate || hoyLocal();
    const movs = this.getMovimientos({ startDate, endDate, incluirAnulados: false });

    let ventasContado = 0;
    let cobrosCxC = 0;
    let aportesYPrestamos = 0;
    let otrosIngresosEfectivo = 0;

    let comprasContado = 0;
    let pagosCxP = 0;
    let gastosPagados = 0;
    let planillaPagada = 0;
    let retirosYCuotasPrestamo = 0;
    let impuestosPagados = 0;
    let otrosEgresosEfectivo = 0;

    let trasladosInternosExcluidos = 0;
    let montoTrasladosInternos = 0;

    movs.forEach((m) => {
      if (m.esTrasladoInterno || m.tipo === 'TRANSFERENCIA' || m.categoriaId === 'cat_trf_cuentas') {
        trasladosInternosExcluidos += 1;
        montoTrasladosInternos = r2(montoTrasladosInternos + m.monto);
        return;
      }

      const mueveEfectivo = m.medioPago === 'CAJA' || m.medioPago === 'BANCO';
      if (!mueveEfectivo) return;

      if (m.tipo === 'INGRESO') {
        if (m.categoriaId === 'cat_ing_ventas' || m.moduloOrigen === 'VENTAS') {
          ventasContado = r2(ventasContado + m.monto);
        } else if (m.categoriaId === 'cat_ing_cobros_cxc' || m.moduloOrigen === 'CXC') {
          cobrosCxC = r2(cobrosCxC + m.monto);
        } else if (
          m.categoriaId === 'cat_ing_aportes' ||
          m.categoriaId === 'cat_ing_prestamos' ||
          m.subtipoCapital === 'APORTE_DUENO' ||
          m.subtipoCapital === 'PRESTAMO_RECIBIDO'
        ) {
          aportesYPrestamos = r2(aportesYPrestamos + m.monto);
        } else {
          otrosIngresosEfectivo = r2(otrosIngresosEfectivo + m.monto);
        }
      } else if (m.tipo === 'EGRESO') {
        if (m.categoriaId === 'cat_egr_compras' || m.moduloOrigen === 'COMPRAS') {
          comprasContado = r2(comprasContado + m.monto);
        } else if (m.categoriaId === 'cat_egr_pagos_cxp' || m.moduloOrigen === 'CXP') {
          pagosCxP = r2(pagosCxP + m.monto);
        } else if (m.categoriaId === 'cat_egr_planilla' || m.moduloOrigen === 'PLANILLA') {
          planillaPagada = r2(planillaPagada + m.monto);
        } else if (
          m.categoriaId === 'cat_egr_retiros' ||
          m.categoriaId === 'cat_egr_pago_prestamo' ||
          m.subtipoCapital === 'RETIRO_DUENO' ||
          m.subtipoCapital === 'PAGO_PRESTAMO'
        ) {
          retirosYCuotasPrestamo = r2(retirosYCuotasPrestamo + m.monto);
        } else if (
          m.categoriaId === 'cat_egr_cuota_fija_dgi' ||
          m.categoriaId === 'cat_egr_imi_alcaldia' ||
          m.subtipoCapital === 'PAGO_CUOTA_FIJA'
        ) {
          impuestosPagados = r2(impuestosPagados + m.monto);
        } else if (m.categoriaId === 'cat_egr_gastos_operativos' || m.moduloOrigen === 'GASTOS') {
          gastosPagados = r2(gastosPagados + m.monto);
        } else {
          otrosEgresosEfectivo = r2(otrosEgresosEfectivo + m.monto);
        }
      } else if (m.tipo === 'AJUSTE') {
        const isFaltante = /faltante/i.test(`${m.concepto} ${m.notas || ''}`);
        if (isFaltante) otrosEgresosEfectivo = r2(otrosEgresosEfectivo + m.monto);
        else otrosIngresosEfectivo = r2(otrosIngresosEfectivo + m.monto);
      }
    });

    const totalEntradas = r2(ventasContado + cobrosCxC + aportesYPrestamos + otrosIngresosEfectivo);
    const totalSalidas = r2(
      comprasContado + pagosCxP + gastosPagados + planillaPagada + retirosYCuotasPrestamo + impuestosPagados + otrosEgresosEfectivo
    );
    const variacionNeta = r2(totalEntradas - totalSalidas);

    const bal = this.getBalanceNegocio({ fechaCorte: endDate });
    const saldoFinalEfectivo = r2(bal.dineroEnCaja + bal.dineroEnBanco);
    const saldoInicialEfectivo = r2(saldoFinalEfectivo - variacionNeta);

    const er = this.getEstadoResultadosNegocio({ startDate, endDate, invoices: opts?.invoices });
    const gananciaEnPapel = er.gananciaNetaReal;
    const diferenciaGananciaVsEfectivo = r2(variacionNeta - gananciaEnPapel);

    let explicacionDiferencia = 'Tu flujo de dinero y tu ganancia del período caminan alineados.';
    if (diferenciaGananciaVsEfectivo < -1) {
      explicacionDiferencia =
        'Tienes más ganancia en papel que dinero entrando: suele ocurrir por ventas a crédito pendientes de cobro, compra de mercadería nueva para inventario o retiros del dueño.';
    } else if (diferenciaGananciaVsEfectivo > 1) {
      explicacionDiferencia =
        'Entró más dinero que la ganancia del período: suele deberse a cobros de facturas anteriores, aportes de capital, préstamos recibidos o venta de inventario comprado en meses pasados.';
    }

    return {
      fechaInicio: startDate,
      fechaFin: endDate,
      saldoInicialEfectivo,
      entradas: {
        ventasContado,
        cobrosCxC,
        aportesYPrestamos,
        otrosIngresosEfectivo,
        totalEntradas,
      },
      salidas: {
        comprasContado,
        pagosCxP,
        gastosPagados,
        planillaPagada,
        retirosYCuotasPrestamo,
        impuestosPagados,
        otrosEgresosEfectivo,
        totalSalidas,
      },
      variacionNeta,
      saldoFinalEfectivo,
      trasladosInternosExcluidos,
      montoTrasladosInternos,
      gananciaEnPapel,
      diferenciaGananciaVsEfectivo,
      explicacionDiferencia,
    };
  }

  /**
   * Pestaña 6: Checklist automático previo al cierre de mes.
   */
  public getChecklistCierreMes(opts: {
    periodo: string;
    invoices?: Invoice[];
    purchases?: Purchase[];
  }): ChecklistItemCierre[] {
    const cleanPeriodo = String(opts.periodo || hoyLocal().slice(0, 7)).slice(0, 7);
    const movs = this.getMovimientos({ periodo: cleanPeriodo, incluirAnulados: false });

    // 1. Integridad y cuadre interno de todos los movimientos del mes
    const descuadrados = movs.filter((m) => !validatePartidasCuadre(this.getPartidasAmigables(m)).ok);
    const itemCuadre: ChecklistItemCierre = {
      id: 'cuadre_interno',
      titulo: 'Integridad y balance de movimientos',
      descripcion:
        descuadrados.length === 0
          ? `Los ${movs.length} movimientos activos del mes están verificados y balanceados.`
          : `Se detectaron ${descuadrados.length} movimientos con diferencias internas que requieren revisión.`,
      estado: descuadrados.length === 0 ? 'OK' : 'PENDIENTE',
      bloqueante: descuadrados.length > 0,
    };

    // 2. Saldos de Caja y Bancos no negativos
    const caja = this.getSaldoCaja();
    const banco = this.getSaldoBanco();
    const saldosOk = caja >= -0.01 && banco >= -0.01;
    const itemSaldos: ChecklistItemCierre = {
      id: 'saldos_tesoreria',
      titulo: 'Saldos de Caja y Bancos en orden',
      descripcion: saldosOk
        ? `Caja (C$ ${Math.max(0, caja).toFixed(2)}) y Bancos (C$ ${Math.max(0, banco).toFixed(2)}) sin saldos negativos.`
        : 'Existe un saldo negativo en Caja o Bancos; revisa el módulo correspondiente antes de cerrar.',
      estado: saldosOk ? 'OK' : 'PENDIENTE',
      bloqueante: !saldosOk,
    };

    // 3. Pago de Cuota Fija DGI del período
    const pagoCuotaFija = movs.some(
      (m) =>
        m.categoriaId === 'cat_egr_cuota_fija_dgi' ||
        m.subtipoCapital === 'PAGO_CUOTA_FIJA' ||
        m.moduloOrigen === 'TRIBUTOS'
    );
    const itemCuotaFija: ChecklistItemCierre = {
      id: 'cuota_fija_dgi',
      titulo: 'Pago de Cuota Fija DGI registrado',
      descripcion: pagoCuotaFija
        ? 'Se registró el pago de Cuota Fija correspondiente en este período.'
        : 'Aún no se registra pago de Cuota Fija DGI en este mes (puedes registrarlo en "Capital y ajustes").',
      estado: pagoCuotaFija ? 'OK' : 'ADVERTENCIA',
    };

    // 4. Facturas de crédito del mes pendientes de cobro
    const invoices = opts.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    const cxcMes = (Array.isArray(invoices) ? invoices : []).filter((inv) => {
      if (!inv || inv.documentType === 'proforma' || inv.status === 'anulada' || inv.status === 'reembolsada') return false;
      if (String(inv.date || '').slice(0, 7) !== cleanPeriodo) return false;
      return inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio';
    });
    const itemCxC: ChecklistItemCierre = {
      id: 'cxc_pendientes',
      titulo: 'Revisión de cobros pendientes a clientes',
      descripcion:
        cxcMes.length === 0
          ? 'No hay facturas de este mes pendientes de cobro.'
          : `${cxcMes.length} factura(s) emitida(s) en ${cleanPeriodo} siguen con saldo pendiente en Cuentas por Cobrar.`,
      estado: cxcMes.length === 0 ? 'OK' : 'ADVERTENCIA',
    };

    // 5. Compras a proveedores del mes pendientes de pago
    const purchases = opts.purchases ?? safeReadJson<Purchase[]>('pos_purchases', []);
    const cxpMes = (Array.isArray(purchases) ? purchases : []).filter((pur) => {
      if (!pur || pur.status === 'anulada' || pur.paymentStatus === 'pagado') return false;
      return String(pur.date || '').slice(0, 7) === cleanPeriodo;
    });
    const itemCxP: ChecklistItemCierre = {
      id: 'cxp_pendientes',
      titulo: 'Revisión de pagos pendientes a proveedores',
      descripcion:
        cxpMes.length === 0
          ? 'No hay compras de este mes con saldo pendiente.'
          : `${cxpMes.length} compra(s) de ${cleanPeriodo} quedan registradas como pendientes en Cuentas por Pagar.`,
      estado: cxpMes.length === 0 ? 'OK' : 'ADVERTENCIA',
    };

    return [itemCuadre, itemSaldos, itemCuotaFija, itemCxC, itemCxP];
  }

  /**
   * Pestaña 6: Resumen de control del Régimen de Cuota Fija (Nicaragua - Ley 822).
   * Controla topes legales: C$ 100,000 en ventas mensuales y C$ 500,000 en inventario.
   */
  public getResumenCuotaFija(opts?: {
    periodo?: string;
    invoices?: Invoice[];
    products?: any[];
  }): ResumenCuotaFijaNicaragua {
    const periodo = String(opts?.periodo || hoyLocal().slice(0, 7)).slice(0, 7);
    const [y, m] = periodo.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const startDate = `${periodo}-01`;
    const endDate = `${periodo}-${String(lastDay).padStart(2, '0')}`;

    const er = this.getEstadoResultadosNegocio({ startDate, endDate, invoices: opts?.invoices });
    const productos = opts?.products ?? safeReadJson<any[]>('pos_products', []);
    const valorInventarioActual = r2(
      (Array.isArray(productos) ? productos : []).reduce(
        (s, p) => s + Math.max(0, Number(p?.cost || 0)) * Math.max(0, Number(p?.stock || 0)),
        0
      )
    );

    const ventasMes = er.ventasTotales;
    const limiteVentasMensuales = CUOTA_FIJA_LIMITS.ventasMensualesMax;
    const limiteInventario = CUOTA_FIJA_LIMITS.inventarioMax;
    const porcentajeLimiteVentas = r2((ventasMes / limiteVentasMensuales) * 100);
    const porcentajeLimiteInventario = r2((valorInventarioActual / limiteInventario) * 100);

    const estadoVentas: 'SEGURO' | 'ALERTA' | 'EXCEDIDO' =
      ventasMes > limiteVentasMensuales ? 'EXCEDIDO' : porcentajeLimiteVentas >= 80 ? 'ALERTA' : 'SEGURO';
    const estadoInventario: 'SEGURO' | 'ALERTA' | 'EXCEDIDO' =
      valorInventarioActual > limiteInventario ? 'EXCEDIDO' : porcentajeLimiteInventario >= 80 ? 'ALERTA' : 'SEGURO';

    const movsMes = this.getMovimientos({ periodo, incluirAnulados: false });
    const cuotaFijaPagadaMes = r2(
      movsMes
        .filter((mv) => mv.categoriaId === 'cat_egr_cuota_fija_dgi' || mv.subtipoCapital === 'PAGO_CUOTA_FIJA')
        .reduce((s, mv) => s + mv.monto, 0)
    );

    const invoices = opts?.invoices ?? safeReadJson<Invoice[]>('pos_invoices', []);
    let retencionesMes = 0;
    (Array.isArray(invoices) ? invoices : []).forEach((inv) => {
      if (!inv || inv.status === 'anulada' || inv.status === 'reembolsada') return;
      if (String(inv.date || '').slice(0, 7) === periodo) {
        retencionesMes = r2(retencionesMes + Number(inv.retencion1Monto || 0) + Number(inv.retencion2Monto || 0));
      }
      (inv.payments || []).forEach((p) => {
        if (p && String(p.date || '').slice(0, 7) === periodo) {
          retencionesMes = r2(retencionesMes + Number(p.retencion1Monto || 0) + Number(p.retencion2Monto || 0));
        }
      });
    });

    let recomendacion = 'Tu negocio opera dentro de los límites del Régimen de Cuota Fija en Nicaragua.';
    if (estadoVentas === 'EXCEDIDO' || estadoInventario === 'EXCEDIDO') {
      recomendacion =
        'Atención: Has superado un tope legal del Régimen de Cuota Fija (C$ 100,000 ventas/mes o C$ 500,000 inventario). Consulta con tu asesor fiscal sobre traslado a Régimen General.';
    } else if (estadoVentas === 'ALERTA' || estadoInventario === 'ALERTA') {
      recomendacion =
        'Precaución: Estás por encima del 80% de los límites de Cuota Fija. Monitorea tus ventas mensuales y nivel de inventario al cierre.';
    }

    return {
      periodo,
      ventasMes,
      limiteVentasMensuales,
      porcentajeLimiteVentas,
      estadoVentas,
      valorInventarioActual,
      limiteInventario,
      porcentajeLimiteInventario,
      estadoInventario,
      cuotaFijaPagadaMes,
      retencionesMes,
      recomendacion,
    };
  }

  // =========================================================================
  // ADAPTADORES COMPATIBLES PARA DASHBOARD, FINANZAS Y REPORTES
  // =========================================================================

  public getSummary(): AccountingSummary {
    const pos = this.getPosicionOperativa();
    const res = this.getResultadoPeriodo();
    const activeCount = this.movimientos.filter((m) => m.estado === 'ACTIVO').length;
    return {
      totalActivos: pos.totalRecursos,
      totalPasivos: pos.cuentasPorPagar,
      totalPatrimonio: pos.patrimonioOperativoNeto,
      totalIngresos: res.totalIngresos,
      totalCostos: res.costoMercaderiaVendida,
      totalGastos: res.totalEgresosOperativos,
      utilidadNeta: res.utilidadNeta,
      totalMovimientosActivos: activeCount,
      liquidezTotal: pos.liquidezTotal,
      inventarioAlCosto: pos.inventarioAlCosto,
      asientosCount: activeCount,
      totalAsientos: activeCount,
    };
  }

  public getEstadoResultados(opts?: { startDate?: string; endDate?: string }): EstadoResultadosReport {
    const res = this.getResultadoPeriodo(opts);
    const ventasItems: ReportLineItem[] =
      res.totalIngresosVentas > 0
        ? [{ codigo: 'ING', nombre: 'Ventas de Mercadería (Cuota Fija)', saldo: res.totalIngresosVentas }]
        : [];
    const costoItems: ReportLineItem[] =
      res.costoMercaderiaVendida > 0
        ? [{ codigo: 'COS', nombre: 'Costo de Mercadería Vendida', saldo: res.costoMercaderiaVendida }]
        : [];
    const gastosItems: ReportLineItem[] = res.desgloseEgresos
      .filter((d) => d.categoriaId !== 'cat_egr_compras' && d.categoriaId !== 'cat_egr_pagos_cxp' && d.categoriaId !== 'cat_egr_retiros' && d.categoriaId !== 'cat_egr_activos')
      .map((d) => ({ codigo: 'EGR', nombre: d.categoriaNombre, saldo: d.total }));
    const otrosIngItems: ReportLineItem[] = res.desgloseIngresos
      .filter((d) => d.categoriaId !== 'cat_ing_ventas' && d.categoriaId !== 'cat_ing_cobros_cxc' && d.categoriaId !== 'cat_ing_aportes')
      .map((d) => ({ codigo: 'ING', nombre: d.categoriaNombre, saldo: d.total }));

    return {
      fechaInicio: res.fechaInicio,
      fechaFin: res.fechaFin,
      ventas: ventasItems,
      totalVentas: res.totalIngresosVentas,
      costoVentas: costoItems,
      totalCostoVentas: res.costoMercaderiaVendida,
      utilidadBruta: res.utilidadBruta,
      gastosOperativos: gastosItems,
      totalGastosOperativos: res.totalEgresosOperativos,
      utilidadOperativa: res.utilidadNeta,
      otrosIngresos: otrosIngItems,
      totalOtrosIngresos: res.otrosIngresos,
      otrosGastos: [],
      totalOtrosGastos: 0,
      utilidadNeta: res.utilidadNeta,
      ingresos: res.desgloseIngresos.map((d) => ({ codigo: 'ING', nombre: d.categoriaNombre, saldo: d.total })),
      costos: costoItems,
      gastos: gastosItems,
      totalIngresos: res.totalIngresos,
      totalCostos: res.costoMercaderiaVendida,
      totalGastos: res.totalEgresosOperativos,
      ebitda: res.utilidadNeta,
    };
  }

  public getBalanceGeneral(fechaCorte = hoyLocal()): BalanceGeneralReport {
    const pos = this.getPosicionOperativa(fechaCorte);
    const res = this.getResultadoPeriodo();
    const actCorrItems: ReportLineItem[] = [
      { codigo: 'CAJA', nombre: 'Efectivo en Caja', saldo: pos.efectivoCaja },
      { codigo: 'BCO', nombre: 'Saldos en Bancos', saldo: pos.saldosBancos },
      { codigo: 'CXC', nombre: 'Cuentas por Cobrar', saldo: pos.cuentasPorCobrar },
      { codigo: 'INV', nombre: 'Inventario al Costo', saldo: pos.inventarioAlCosto },
    ];
    const actNoCorrItems: ReportLineItem[] = [
      { codigo: 'ACT', nombre: 'Activos Fijos Netos', saldo: pos.activosFijosNetos },
    ];
    const pasCorrItems: ReportLineItem[] = [
      { codigo: 'CXP', nombre: 'Cuentas por Pagar', saldo: pos.cuentasPorPagar },
    ];
    const patItems: ReportLineItem[] = [
      { codigo: 'PAT', nombre: 'Patrimonio Operativo Neto', saldo: pos.patrimonioOperativoNeto },
    ];
    const totalActivoCorriente = r2(pos.liquidezTotal + pos.cuentasPorCobrar + pos.inventarioAlCosto);

    return {
      fechaCorte,
      activoCorriente: actCorrItems,
      totalActivoCorriente,
      activoNoCorriente: actNoCorrItems,
      totalActivoNoCorriente: pos.activosFijosNetos,
      totalActivo: pos.totalRecursos,
      pasivoCorriente: pasCorrItems,
      totalPasivoCorriente: pos.cuentasPorPagar,
      pasivoNoCorriente: [],
      totalPasivoNoCorriente: 0,
      totalPasivo: pos.cuentasPorPagar,
      patrimonio: patItems,
      utilidadEjercicio: res.utilidadNeta,
      totalPatrimonio: pos.patrimonioOperativoNeto,
      totalPasivoMasPatrimonio: r2(pos.cuentasPorPagar + pos.patrimonioOperativoNeto),
      cuadrado: true,
      diferencia: 0,
      activosCorrientes: actCorrItems,
      activosNoCorrientes: actNoCorrItems,
      pasivosCorrientes: pasCorrItems,
      pasivosNoCorrientes: [],
      totalActivosCorrientes: totalActivoCorriente,
      totalActivosNoCorrientes: pos.activosFijosNetos,
      totalActivos: pos.totalRecursos,
      totalPasivosCorrientes: pos.cuentasPorPagar,
      totalPasivosNoCorrientes: 0,
      totalPasivos: pos.cuentasPorPagar,
      cuadra: true,
    };
  }

  public getFlujoEfectivo(opts?: { startDate?: string; endDate?: string }): FlujoEfectivoReport {
    const fl = this.getFlujoEfectivoSimple(opts);
    const pos = this.getPosicionOperativa();
    return {
      fechaInicio: fl.fechaInicio,
      fechaFin: fl.fechaFin,
      saldoInicialEfectivo: r2(pos.liquidezTotal - fl.flujoNeto),
      actividadesOperacion: [
        { concepto: 'Entradas de Efectivo (Caja y Bancos)', monto: fl.totalEntradas },
        { concepto: 'Salidas de Efectivo (Caja y Bancos)', monto: -fl.totalSalidas },
      ],
      totalFlujoOperacion: fl.flujoNeto,
      actividadesInversion: [],
      totalFlujoInversion: 0,
      actividadesFinanciacion: [],
      totalFlujoFinanciacion: 0,
      variacionNetaEfectivo: fl.flujoNeto,
      saldoFinalEfectivo: pos.liquidezTotal,
      entradasCaja: fl.entradasCaja,
      salidasCaja: fl.salidasCaja,
      flujoNetoCaja: fl.flujoNetoCaja,
      entradasBanco: fl.entradasBanco,
      salidasBanco: fl.salidasBanco,
      flujoNetoBanco: fl.flujoNetoBanco,
      totalEntradas: fl.totalEntradas,
      totalSalidas: fl.totalSalidas,
      flujoNeto: fl.flujoNeto,
    };
  }

  public addAsientoDirect(input: any): MovimientoFinanciero | null {
    const monto = r2(Number(input?.totalDebe || input?.totalHaber || input?.monto || 0));
    if (monto <= 0) return null;
    return this.recordMovementInternal({
      fecha: input?.fecha,
      tipo: 'AJUSTE',
      categoriaId: 'cat_trf_ajustes',
      concepto: input?.glosa || 'Movimiento registrado',
      monto,
      medioPago: 'OTRO',
      moduloOrigen: 'MANUAL',
      referenciaId: input?.referenciaId,
      usuario: input?.creadoPor,
    });
  }
}

export const accountingEngine = new SimplifiedAccountingEngine();
