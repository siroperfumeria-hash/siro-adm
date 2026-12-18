import { Empleado, Planilla, DetallePlanilla, Liquidacion, SolicitudVacaciones, CalculoAguinaldo } from '../types';
import { accountingEngine } from './accountingEngine';
import { hoyLocal, r2, periodoDe } from '../utils/dateUtils';
import * as XLSX from 'xlsx';
import { sanitizeExportRows, sanitizeCsvCell } from '../utils/sanitizeExport';

// =========================================================================
// PARÁMETROS FISCALES Y LABORALES DE NICARAGUA (LEY 822 & CÓDIGO DEL TRABAJO)
// =========================================================================

/** Tasa de retención INSS Laboral (7.00%) */
export const INSS_LABORAL_TASA = 0.07;

/** Tasa de aporte INSS Patronal (21.50% para empresas con menos de 50 trabajadores, Decreto 06-2019) */
export const INSS_PATRONAL_TASA = 0.215;

/** Tasa de aporte INSS Patronal para empresas con 50 o más trabajadores (22.50%, Decreto 06-2019) */
export const INSS_PATRONAL_TASA_MAYOR_50 = 0.225;

/** Tasa de aporte INATEC Patronal (2.00%) */
export const INATEC_PATRONAL_TASA = 0.02;

/** Tasa mensual de provisión para prestaciones sociales (1/12 = 8.3333%) */
export const PROVISION_PRESTACIONES_TASA = 1 / 12;

/** Horas laborales legales estándar por mes en Nicaragua (30 días x 8 horas = 240 hrs) */
export const HORAS_LABORALES_MES = 240;

/** Factor de recargo por horas extras en Nicaragua (Art. 58 Código del Trabajo: 100% adicional = 2x) */
export const FACTOR_HORAS_EXTRAS = 2.0;

// =========================================================================
// TABLA PROGRESIVA DE RETENCIÓN IR SALARIAL - LEY 822 ARTÍCULO 23
// =========================================================================
export interface TramoIR {
  desde: number;
  hasta: number;
  impuestoBase: number;
  porcentaje: number;
  sobreExceso: number;
  descripcion: string;
}

export const TABLA_IR_LEY_822: TramoIR[] = [
  { desde: 0.01, hasta: 100000.00, impuestoBase: 0, porcentaje: 0.00, sobreExceso: 0, descripcion: 'Exento (0%)' },
  { desde: 100000.01, hasta: 200000.00, impuestoBase: 0, porcentaje: 0.15, sobreExceso: 100000.00, descripcion: '15% sobre exceso de C$ 100,000' },
  { desde: 200000.01, hasta: 350000.00, impuestoBase: 15000, porcentaje: 0.20, sobreExceso: 200000.00, descripcion: 'C$ 15,000 + 20% sobre exceso de C$ 200,000' },
  { desde: 350000.01, hasta: 500000.00, impuestoBase: 45000, porcentaje: 0.25, sobreExceso: 350000.00, descripcion: 'C$ 45,000 + 25% sobre exceso de C$ 350,000' },
  { desde: 500000.01, hasta: Infinity, impuestoBase: 82500, porcentaje: 0.30, sobreExceso: 500000.00, descripcion: 'C$ 82,500 + 30% sobre exceso de C$ 500,000' },
];

export type TipoPlanillaCategoria = 'SEMANAL' | 'QUINCENAL' | 'MENSUAL';

export type TipoPeriodoPlanilla =
  | 'MENSUAL'
  | 'QUINCENAL'
  | 'QUINCENA_1'
  | 'QUINCENA_2'
  | 'SEMANAL'
  | 'SEMANA_1'
  | 'SEMANA_2'
  | 'SEMANA_3'
  | 'SEMANA_4';

export interface TiposPlanillaHabilitados {
  semanal: boolean;
  quincenal: boolean;
  mensual: boolean;
}

export function getCategoriaTipoPeriodo(tipo?: string): TipoPlanillaCategoria {
  if (
    tipo === 'SEMANAL' ||
    tipo === 'SEMANA_1' ||
    tipo === 'SEMANA_2' ||
    tipo === 'SEMANA_3' ||
    tipo === 'SEMANA_4'
  ) {
    return 'SEMANAL';
  }
  if (tipo === 'QUINCENAL' || tipo === 'QUINCENA_1' || tipo === 'QUINCENA_2') {
    return 'QUINCENAL';
  }
  return 'MENSUAL';
}

export function getDefaultPeriodoPorCategoria(cat: TipoPlanillaCategoria): TipoPeriodoPlanilla {
  if (cat === 'SEMANAL') return 'SEMANA_1';
  if (cat === 'QUINCENAL') return 'QUINCENA_1';
  return 'MENSUAL';
}

export function normalizarPeriodoPagoEmpleado(periodoPago?: string): TipoPlanillaCategoria {
  const norm = String(periodoPago || '').trim().toLowerCase();
  if (norm.includes('seman')) return 'SEMANAL';
  if (norm.includes('quincen')) return 'QUINCENAL';
  return 'MENSUAL';
}

export function formatTipoPeriodoLabel(tipo?: string): string {
  switch (tipo) {
    case 'SEMANAL':
      return 'Semanal (25% Salario)';
    case 'SEMANA_1':
      return 'Semanal — Semana 1 (Días 1–7)';
    case 'SEMANA_2':
      return 'Semanal — Semana 2 (Días 8–14)';
    case 'SEMANA_3':
      return 'Semanal — Semana 3 (Días 15–21)';
    case 'SEMANA_4':
      return 'Semanal — Semana 4 (Días 22–31)';
    case 'QUINCENAL':
      return 'Quincenal (50% Salario)';
    case 'QUINCENA_1':
      return 'Quincenal — 1ra Quincena';
    case 'QUINCENA_2':
      return 'Quincenal — 2da Quincena';
    default:
      return 'Mensual Completo';
  }
}

export interface PayrollParameters {
  inscritoInss: boolean;
  inssLaboralPct: number;
  inssPatronalMenor50Pct: number;
  inssPatronalMayor50Pct: number;
  inatecPatronalPct: number;
  horasLaboralesMes: number;
  factorHorasExtras: number;
  horaEntradaEstandar: string;
  horaSalidaEstandar: string;
  toleranciaTardanzaMin: number;
  descontarAusenciasInjustificadas: boolean;
  descontarTardanzas: boolean;
  tiposPlanillaHabilitados: TiposPlanillaHabilitados;
  periodicidadDefault: TipoPeriodoPlanilla;
  calcularProvisiones: boolean;
  provisionAguinaldoPct: number;
  provisionVacacionesPct: number;
  provisionIndemnizacionPct: number;
  tablaIR: TramoIR[];
}

export const PAYROLL_PARAMS_STORAGE_KEY = 'erp_planilla_parametros';

export const DEFAULT_PAYROLL_PARAMETERS: PayrollParameters = {
  inscritoInss: true,
  inssLaboralPct: 7.0,
  inssPatronalMenor50Pct: 21.5,
  inssPatronalMayor50Pct: 22.5,
  inatecPatronalPct: 2.0,
  horasLaboralesMes: HORAS_LABORALES_MES,
  factorHorasExtras: FACTOR_HORAS_EXTRAS,
  horaEntradaEstandar: '08:00',
  horaSalidaEstandar: '17:00',
  toleranciaTardanzaMin: 10,
  descontarAusenciasInjustificadas: true,
  descontarTardanzas: false,
  tiposPlanillaHabilitados: {
    semanal: true,
    quincenal: true,
    mensual: true,
  },
  periodicidadDefault: 'MENSUAL',
  calcularProvisiones: true,
  provisionAguinaldoPct: r2(PROVISION_PRESTACIONES_TASA * 100),
  provisionVacacionesPct: r2(PROVISION_PRESTACIONES_TASA * 100),
  provisionIndemnizacionPct: r2(PROVISION_PRESTACIONES_TASA * 100),
  tablaIR: TABLA_IR_LEY_822.map(t => ({ ...t })),
};

function sanitizePayrollParameters(raw: Partial<PayrollParameters> | null | undefined): PayrollParameters {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PAYROLL_PARAMETERS,
      tiposPlanillaHabilitados: { ...DEFAULT_PAYROLL_PARAMETERS.tiposPlanillaHabilitados },
      tablaIR: DEFAULT_PAYROLL_PARAMETERS.tablaIR.map(t => ({ ...t })),
    };
  }
  const num = (v: unknown, fallback: number, min = 0, max = 1000) => {
    const parsed = Number(v);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };
  const validTime = (v: unknown, fallback: string) =>
    typeof v === 'string' && /^\d{2}:\d{2}$/.test(v.trim()) ? v.trim() : fallback;
  const rawTabla = Array.isArray(raw.tablaIR) && raw.tablaIR.length > 0 ? raw.tablaIR : DEFAULT_PAYROLL_PARAMETERS.tablaIR;
  const tablaIR: TramoIR[] = rawTabla.map((t, idx) => {
    const def = DEFAULT_PAYROLL_PARAMETERS.tablaIR[idx] || DEFAULT_PAYROLL_PARAMETERS.tablaIR[DEFAULT_PAYROLL_PARAMETERS.tablaIR.length - 1];
    const hastaRaw = t?.hasta === null || t?.hasta === undefined || t?.hasta === Infinity || Number(t?.hasta) <= 0
      ? (idx === rawTabla.length - 1 ? Infinity : def.hasta)
      : Number(t.hasta);
    return {
      desde: Number.isFinite(Number(t?.desde)) ? Math.max(0, Number(t.desde)) : def.desde,
      hasta: Number.isFinite(hastaRaw) || hastaRaw === Infinity ? hastaRaw : def.hasta,
      impuestoBase: Number.isFinite(Number(t?.impuestoBase)) ? Math.max(0, Number(t.impuestoBase)) : def.impuestoBase,
      porcentaje: Number.isFinite(Number(t?.porcentaje)) ? Math.min(1, Math.max(0, Number(t.porcentaje))) : def.porcentaje,
      sobreExceso: Number.isFinite(Number(t?.sobreExceso)) ? Math.max(0, Number(t.sobreExceso)) : def.sobreExceso,
      descripcion: typeof t?.descripcion === 'string' && t.descripcion.trim() ? t.descripcion.trim() : def.descripcion,
    };
  });

  const rawTipos = raw.tiposPlanillaHabilitados;
  const tiposPlanillaHabilitados: TiposPlanillaHabilitados = {
    semanal: typeof rawTipos?.semanal === 'boolean' ? rawTipos.semanal : DEFAULT_PAYROLL_PARAMETERS.tiposPlanillaHabilitados.semanal,
    quincenal: typeof rawTipos?.quincenal === 'boolean' ? rawTipos.quincenal : DEFAULT_PAYROLL_PARAMETERS.tiposPlanillaHabilitados.quincenal,
    mensual: typeof rawTipos?.mensual === 'boolean' ? rawTipos.mensual : DEFAULT_PAYROLL_PARAMETERS.tiposPlanillaHabilitados.mensual,
  };
  if (!tiposPlanillaHabilitados.semanal && !tiposPlanillaHabilitados.quincenal && !tiposPlanillaHabilitados.mensual) {
    tiposPlanillaHabilitados.mensual = true;
  }

  const validPeriodos: TipoPeriodoPlanilla[] = [
    'MENSUAL',
    'QUINCENAL',
    'QUINCENA_1',
    'QUINCENA_2',
    'SEMANAL',
    'SEMANA_1',
    'SEMANA_2',
    'SEMANA_3',
    'SEMANA_4',
  ];
  let periodicidad: TipoPeriodoPlanilla = validPeriodos.includes(raw.periodicidadDefault as TipoPeriodoPlanilla)
    ? (raw.periodicidadDefault as TipoPeriodoPlanilla)
    : 'MENSUAL';

  const catDefault = getCategoriaTipoPeriodo(periodicidad);
  const isCatEnabled =
    (catDefault === 'SEMANAL' && tiposPlanillaHabilitados.semanal) ||
    (catDefault === 'QUINCENAL' && tiposPlanillaHabilitados.quincenal) ||
    (catDefault === 'MENSUAL' && tiposPlanillaHabilitados.mensual);

  if (!isCatEnabled) {
    if (tiposPlanillaHabilitados.mensual) periodicidad = 'MENSUAL';
    else if (tiposPlanillaHabilitados.quincenal) periodicidad = 'QUINCENA_1';
    else periodicidad = 'SEMANA_1';
  }

  return {
    inscritoInss:
      typeof raw.inscritoInss === 'boolean'
        ? raw.inscritoInss
        : DEFAULT_PAYROLL_PARAMETERS.inscritoInss,
    inssLaboralPct: num(raw.inssLaboralPct, DEFAULT_PAYROLL_PARAMETERS.inssLaboralPct, 0, 50),
    inssPatronalMenor50Pct: num(raw.inssPatronalMenor50Pct, DEFAULT_PAYROLL_PARAMETERS.inssPatronalMenor50Pct, 0, 60),
    inssPatronalMayor50Pct: num(raw.inssPatronalMayor50Pct, DEFAULT_PAYROLL_PARAMETERS.inssPatronalMayor50Pct, 0, 60),
    inatecPatronalPct: num(raw.inatecPatronalPct, DEFAULT_PAYROLL_PARAMETERS.inatecPatronalPct, 0, 20),
    horasLaboralesMes: num(raw.horasLaboralesMes, DEFAULT_PAYROLL_PARAMETERS.horasLaboralesMes, 80, 360),
    factorHorasExtras: num(raw.factorHorasExtras, DEFAULT_PAYROLL_PARAMETERS.factorHorasExtras, 1, 4),
    horaEntradaEstandar: validTime(raw.horaEntradaEstandar, DEFAULT_PAYROLL_PARAMETERS.horaEntradaEstandar),
    horaSalidaEstandar: validTime(raw.horaSalidaEstandar, DEFAULT_PAYROLL_PARAMETERS.horaSalidaEstandar),
    toleranciaTardanzaMin: num(raw.toleranciaTardanzaMin, DEFAULT_PAYROLL_PARAMETERS.toleranciaTardanzaMin, 0, 120),
    descontarAusenciasInjustificadas:
      typeof raw.descontarAusenciasInjustificadas === 'boolean'
        ? raw.descontarAusenciasInjustificadas
        : DEFAULT_PAYROLL_PARAMETERS.descontarAusenciasInjustificadas,
    descontarTardanzas:
      typeof raw.descontarTardanzas === 'boolean'
        ? raw.descontarTardanzas
        : DEFAULT_PAYROLL_PARAMETERS.descontarTardanzas,
    tiposPlanillaHabilitados,
    periodicidadDefault: periodicidad,
    calcularProvisiones:
      typeof raw.calcularProvisiones === 'boolean'
        ? raw.calcularProvisiones
        : DEFAULT_PAYROLL_PARAMETERS.calcularProvisiones,
    provisionAguinaldoPct: num(raw.provisionAguinaldoPct, DEFAULT_PAYROLL_PARAMETERS.provisionAguinaldoPct, 0, 30),
    provisionVacacionesPct: num(raw.provisionVacacionesPct, DEFAULT_PAYROLL_PARAMETERS.provisionVacacionesPct, 0, 30),
    provisionIndemnizacionPct: num(raw.provisionIndemnizacionPct, DEFAULT_PAYROLL_PARAMETERS.provisionIndemnizacionPct, 0, 30),
    tablaIR,
  };
}

let memoryPayrollParams: PayrollParameters | null = null;

/**
 * Obtiene el estado fijo de inscripción al INSS definido en Parámetros Generales.
 * Si aún no existe en Parámetros Generales, retorna null para usar el valor local/por defecto.
 */
export function getInscritoInssFromParametrosGenerales(): boolean | null {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('erp_parametros_generales');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.inscritoInss === 'boolean') return parsed.inscritoInss;
        if (typeof parsed?.seguridadSocialConfig?.inscritoInss === 'boolean') {
          return parsed.seguridadSocialConfig.inscritoInss;
        }
      }
    }
  } catch {
    // Ignorar error de lectura
  }
  return null;
}

export function loadPayrollParameters(): PayrollParameters {
  const fixedInscritoInss = getInscritoInssFromParametrosGenerales();
  let base: PayrollParameters | null = null;
  let hadStoredLocal = false;
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(PAYROLL_PARAMS_STORAGE_KEY);
      if (stored) {
        hadStoredLocal = true;
        base = sanitizePayrollParameters(JSON.parse(stored));
      }
    }
  } catch {
    // Fallback a memoria o parámetros legales por defecto
  }
  if (!base) {
    base = memoryPayrollParams ? sanitizePayrollParameters(memoryPayrollParams) : sanitizePayrollParameters(null);
  }
  if (fixedInscritoInss !== null) {
    base = {
      ...base,
      inscritoInss: fixedInscritoInss,
      ...(!hadStoredLocal && !fixedInscritoInss ? { calcularProvisiones: false } : {}),
    };
  }
  memoryPayrollParams = base;
  return base;
}

/**
 * Calcula los minutos de tardanza comparando la hora real de entrada contra la hora estándar + tolerancia
 */
export function calcularMinutosTardanza(
  horaEntradaReal: string,
  horaEntradaEstandar = '08:00',
  toleranciaMin = 10
): number {
  const parseMin = (hhmm: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const realMin = parseMin(horaEntradaReal);
  const stdMin = parseMin(horaEntradaEstandar);
  if (realMin === null || stdMin === null) return 0;
  const diff = realMin - stdMin;
  return diff > Math.max(0, toleranciaMin) ? diff : 0;
}

/**
 * Calcula la retención del Impuesto sobre la Renta (IR) salarial según Art. 23 de Ley 822
 * 1. Ingreso gravable mensual proyectado = (Salario Bruto - INSS Laboral) * 12
 * 2. Aplicación de la tabla progresiva anual
 * 3. Deducción del período = IR Anual / 12 (Mensual), / 24 (Quincenal) o / 48 (Semanal)
 */
export function calcularIRLaboralNicaragua(
  salarioBrutoMensual: number,
  inssLaboralMensual: number,
  modalidad: 'Mensual' | 'Quincenal' | 'Semanal' = 'Mensual',
  tablaIRPersonalizada?: TramoIR[]
): {
  baseGravableMensual: number;
  baseGravableAnual: number;
  irAnual: number;
  irPeriodo: number;
  tramo: string;
  porcentajeAplicable: number;
} {
  const bruto = Math.max(0, Number(salarioBrutoMensual) || 0);
  const inss = Math.max(0, Number(inssLaboralMensual) || 0);
  const tablaActiva = tablaIRPersonalizada && tablaIRPersonalizada.length > 0
    ? tablaIRPersonalizada
    : loadPayrollParameters().tablaIR;

  // La base mensual gravable es el ingreso menos la deducción de seguridad social INSS
  const baseGravableMensual = r2(Math.max(0, bruto - inss));
  // Proyección anualizada según Ley 822
  const baseGravableAnual = r2(baseGravableMensual * 12);

  let irAnual = 0;
  let tramoDesc = 'Exento (0%)';
  let porcentaje = 0;

  for (const tramo of tablaActiva) {
    if (baseGravableAnual > tramo.desde && baseGravableAnual <= tramo.hasta) {
      const exceso = Math.max(0, baseGravableAnual - tramo.sobreExceso);
      irAnual = r2(tramo.impuestoBase + (exceso * tramo.porcentaje));
      tramoDesc = tramo.descripcion;
      porcentaje = tramo.porcentaje;
      break;
    }
  }

  // Descuento según periodicidad de pago
  const divisor = modalidad === 'Semanal' ? 48 : modalidad === 'Quincenal' ? 24 : 12;
  const irPeriodo = r2(irAnual / divisor);

  return {
    baseGravableMensual,
    baseGravableAnual,
    irAnual,
    irPeriodo,
    tramo: tramoDesc,
    porcentajeAplicable: porcentaje,
  };
}

/**
 * Calcula el pago por horas extras diurnas/nocturnas en Nicaragua
 */
export function calcularHorasExtras(
  salarioBaseMensual: number,
  horasExtras: number,
  horasLaboralesMes?: number,
  factorHorasExtras?: number
): number {
  if (!horasExtras || horasExtras <= 0) return 0;
  const params = loadPayrollParameters();
  const horasMes = Number(horasLaboralesMes || params.horasLaboralesMes || HORAS_LABORALES_MES);
  const factor = Number(factorHorasExtras || params.factorHorasExtras || FACTOR_HORAS_EXTRAS);
  const salarioHora = (Number(salarioBaseMensual) || 0) / horasMes;
  return r2(horasExtras * salarioHora * factor);
}

// =========================================================================
// SERVICIO INTEGRAL DE PLANILLA Y NÓMINA (PAYROLL SERVICE)
// =========================================================================
export class PayrollService {
  private static instance: PayrollService;

  public static getInstance(): PayrollService {
    if (!PayrollService.instance) {
      PayrollService.instance = new PayrollService();
    }
    return PayrollService.instance;
  }

  public getParametros(): PayrollParameters {
    return loadPayrollParameters();
  }

  public saveParametros(partial: Partial<PayrollParameters>): PayrollParameters {
    const merged = sanitizePayrollParameters({
      ...this.getParametros(),
      ...partial,
    });
    memoryPayrollParams = merged;
    try {
      if (typeof localStorage !== 'undefined') {
        const serializable = {
          ...merged,
          tablaIR: merged.tablaIR.map(t => ({
            ...t,
            hasta: t.hasta === Infinity ? null : t.hasta,
          })),
        };
        localStorage.setItem(PAYROLL_PARAMS_STORAGE_KEY, JSON.stringify(serializable));
      }
    } catch {
      // Ignorar si no hay localStorage
    }
    return merged;
  }

  public resetParametros(): PayrollParameters {
    memoryPayrollParams = null;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(PAYROLL_PARAMS_STORAGE_KEY);
      }
    } catch {
      // Ignorar
    }
    const fixedInscritoInss = getInscritoInssFromParametrosGenerales();
    const defaults = sanitizePayrollParameters(
      fixedInscritoInss !== null
        ? { inscritoInss: fixedInscritoInss, calcularProvisiones: fixedInscritoInss }
        : null
    );
    memoryPayrollParams = defaults;
    return defaults;
  }

  /**
   * Procesa y calcula la planilla completa para un grupo de colaboradores y un período dado
   */
  public calcularPlanilla(
    empleados: Empleado[],
    periodo: string,
    tipoPeriodo: TipoPeriodoPlanilla = 'MENSUAL',
    asistencias: { empleadoId: string | number; fecha?: string; estado?: string; horasExtras?: number; minutosTardanza?: number }[] = [],
    bonificacionesManuales: Record<string | number, number> = {},
    deduccionesOtrasManuales: Record<string | number, number> = {},
    tesoreria?: { origenFondos?: 'CAJA' | 'BANCO'; cuentaBancariaId?: string; cuentaBancariaNombre?: string }
  ): Planilla {
    if (!periodo || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) {
      throw new Error('Formato de período inválido. Debe ser YYYY-MM.');
    }

    const activeEmps = empleados.filter(e => e.estado === 'Activo' || !e.estado);
    if (activeEmps.length === 0) {
      throw new Error('No hay colaboradores activos registrados para procesar la planilla.');
    }

    const params = this.getParametros();
    const aplicaObligaciones = params.inscritoInss !== false;
    const inssLaboralTasa = aplicaObligaciones ? params.inssLaboralPct / 100 : 0;
    const inssPatronalMenor50 = aplicaObligaciones ? params.inssPatronalMenor50Pct / 100 : 0;
    const inssPatronalMayor50 = aplicaObligaciones ? params.inssPatronalMayor50Pct / 100 : 0;
    const inatecTasa = aplicaObligaciones ? params.inatecPatronalPct / 100 : 0;
    const provAguinaldoTasa = params.calcularProvisiones ? (Math.abs(params.provisionAguinaldoPct - 8.33) < 0.01 ? PROVISION_PRESTACIONES_TASA : params.provisionAguinaldoPct / 100) : 0;
    const provVacacionesTasa = params.calcularProvisiones ? (Math.abs(params.provisionVacacionesPct - 8.33) < 0.01 ? PROVISION_PRESTACIONES_TASA : params.provisionVacacionesPct / 100) : 0;
    const provIndemnizacionTasa = params.calcularProvisiones ? (Math.abs(params.provisionIndemnizacionPct - 8.33) < 0.01 ? PROVISION_PRESTACIONES_TASA : params.provisionIndemnizacionPct / 100) : 0;

    const categoriaPeriodo = getCategoriaTipoPeriodo(tipoPeriodo);
    const esSemanal = categoriaPeriodo === 'SEMANAL';
    const esQuincena = categoriaPeriodo === 'QUINCENAL';
    const factorPeriodo = esSemanal ? 0.25 : esQuincena ? 0.5 : 1.0;

    const numTrabajadores = activeEmps.length;
    // Decreto 06-2019: 22.5% para 50 o más trabajadores; 21.5% para menos de 50 (configurable en Parámetros)
    const patronalTasaCalculada = aplicaObligaciones
      ? (numTrabajadores >= 50 ? inssPatronalMayor50 : inssPatronalMenor50)
      : 0;

    // Filtrar asistencias por período (si tienen fecha); respetar semana o quincena si corresponde
    const asistenciasDelPeriodo = asistencias.filter(a => {
      if (!a.fecha) return true;
      if (!a.fecha.startsWith(periodo)) return false;
      const day = Number(a.fecha.slice(8, 10));
      if (!Number.isFinite(day)) return true;
      if (tipoPeriodo === 'SEMANA_1') return day >= 1 && day <= 7;
      if (tipoPeriodo === 'SEMANA_2') return day >= 8 && day <= 14;
      if (tipoPeriodo === 'SEMANA_3') return day >= 15 && day <= 21;
      if (tipoPeriodo === 'SEMANA_4') return day >= 22;
      if (tipoPeriodo === 'QUINCENA_1') return day <= 15;
      if (tipoPeriodo === 'QUINCENA_2') return day >= 16;
      return true;
    });

    let totalBruto = 0;
    let totalInssLaboral = 0;
    let totalRetencionIR = 0;
    let totalOtrasDeducciones = 0;
    let totalDeducciones = 0;
    let totalInssPatronal = 0;
    let totalInatec = 0;
    let totalAportes = 0;
    let totalAguinaldo = 0;
    let totalVacaciones = 0;
    let totalIndemnizacion = 0;
    let totalProvisiones = 0;
    let totalNeto = 0;

    const detalles: DetallePlanilla[] = activeEmps.map((emp) => {
      const salarioBaseFull = Number(emp.salarioBase || 0);
      const salarioBasePeriodo = r2(salarioBaseFull * factorPeriodo);

      // Horas extras, ausencias y tardanzas del período
      const empAsist = asistenciasDelPeriodo.filter(a => String(a.empleadoId) === String(emp.id));
      const horasExtrasTotal = empAsist.reduce((acc, curr) => acc + Number(curr.horasExtras || 0), 0);
      const montoHorasExtras = calcularHorasExtras(
        salarioBaseFull,
        horasExtrasTotal,
        params.horasLaboralesMes,
        params.factorHorasExtras
      );

      // Descuentos automáticos por asistencia según Parámetros
      const diasAusentes = params.descontarAusenciasInjustificadas
        ? empAsist.filter(a => a.estado === 'Falta' || a.estado === 'Ausente').length
        : 0;
      const descuentoAusencias = diasAusentes > 0 ? r2((salarioBaseFull / 30) * diasAusentes) : 0;

      const minutosTardanzaTotal = params.descontarTardanzas
        ? empAsist.reduce((acc, curr) => acc + Number(curr.minutosTardanza || 0), 0)
        : 0;
      const descuentoTardanzas = minutosTardanzaTotal > 0
        ? r2(((salarioBaseFull / params.horasLaboralesMes) / 60) * minutosTardanzaTotal)
        : 0;

      // Bonos y comisiones
      const bonosManual = Number(bonificacionesManuales[emp.id] || 0);
      const totalBonificaciones = r2(montoHorasExtras + bonosManual);

      // Total Devengado / Salario Bruto
      const totalDevengado = r2(salarioBasePeriodo + totalBonificaciones);

      // INSS Laboral sobre total devengado (solo si la empresa está inscrita en el INSS)
      const inssLaboral = aplicaObligaciones ? r2(totalDevengado * inssLaboralTasa) : 0;

      // Retención IR Salarial (Ley 822 Art. 23) — solo aplica si está inscrita con obligaciones sociales y tributarias
      let impuestoRenta = 0;
      if (aplicaObligaciones) {
        const multiplicadorMensual = esSemanal ? 4 : esQuincena ? 2 : 1;
        const brutoMensualEquiv = totalDevengado * multiplicadorMensual;
        const inssMensualEquiv = inssLaboral * multiplicadorMensual;
        const modalidadIR: 'Mensual' | 'Quincenal' | 'Semanal' = esSemanal ? 'Semanal' : esQuincena ? 'Quincenal' : 'Mensual';
        const irCalc = calcularIRLaboralNicaragua(
          brutoMensualEquiv,
          inssMensualEquiv,
          modalidadIR,
          params.tablaIR
        );
        impuestoRenta = r2(irCalc.irPeriodo);
      }

      // Otras deducciones (judiciales, préstamos, anticipos + ausencias/tardanzas configuradas)
      const otrasDeducciones = r2(Number(deduccionesOtrasManuales[emp.id] || 0) + descuentoAusencias + descuentoTardanzas);
      const totalDeduccionesEmp = r2(inssLaboral + impuestoRenta + otrasDeducciones);

      // Salario Neto a pagar
      const neto = r2(Math.max(0, totalDevengado - totalDeduccionesEmp));

      // Aportes Patronales de Ley (solo si la empresa está inscrita en el INSS)
      const inssPatronalTasaAplicable = aplicaObligaciones
        ? Number((emp as any).tasaInssPatronal || patronalTasaCalculada)
        : 0;
      const inssPatronal = aplicaObligaciones ? r2(totalDevengado * inssPatronalTasaAplicable) : 0;
      const inatec = aplicaObligaciones ? r2(totalDevengado * inatecTasa) : 0;

      // Provisiones Sociales Patronales sobre salario ordinario
      const provAguinaldo = r2(salarioBasePeriodo * provAguinaldoTasa);
      const provVacaciones = r2(salarioBasePeriodo * provVacacionesTasa);
      const provIndemnizacion = r2(salarioBasePeriodo * provIndemnizacionTasa);

      // Sumatorias acumuladas
      totalBruto += totalDevengado;
      totalInssLaboral += inssLaboral;
      totalRetencionIR += impuestoRenta;
      totalOtrasDeducciones += otrasDeducciones;
      totalDeducciones += totalDeduccionesEmp;
      totalInssPatronal += inssPatronal;
      totalInatec += inatec;
      totalAportes += r2(inssPatronal + inatec);
      totalAguinaldo += provAguinaldo;
      totalVacaciones += provVacaciones;
      totalIndemnizacion += provIndemnizacion;
      totalProvisiones += r2(provAguinaldo + provVacaciones + provIndemnizacion);
      totalNeto += neto;

      return {
        id: `det_${Date.now()}_${emp.id}`,
        empleadoId: emp.id,
        empleadoNombre: `${emp.nombres} ${emp.apellidos}`,
        cargo: emp.cargo || 'Colaborador',
        departamento: emp.departamento || 'General',
        cedula: emp.dni || '',
        numeroInss: (emp as any).numeroInss || '',
        salarioBase: salarioBasePeriodo,
        bonificaciones: bonosManual,
        horasExtras: horasExtrasTotal,
        montoHorasExtras: montoHorasExtras,
        totalDevengado: totalDevengado,
        inssLaboral: inssLaboral,
        inssPatronal: inssPatronal,
        inatec: inatec,
        impuestoRenta: impuestoRenta,
        otrasDeducciones: otrasDeducciones,
        totalDeducciones: totalDeduccionesEmp,
        provAguinaldo: provAguinaldo,
        provVacaciones: provVacaciones,
        provIndemnizacion: provIndemnizacion,
        neto: neto,
      };
    });

    const totalDesembolsoEst = r2(
      totalNeto + totalInssLaboral + totalInssPatronal + totalInatec
    );
    const resolvedOrigenFondos: 'CAJA' | 'BANCO' =
      tesoreria?.origenFondos === 'CAJA' || tesoreria?.origenFondos === 'BANCO'
        ? tesoreria.origenFondos
        : accountingEngine.getSaldoBanco() >= totalDesembolsoEst && accountingEngine.getSaldoBanco() > 0
        ? 'BANCO'
        : accountingEngine.getSaldoCaja() >= totalDesembolsoEst && accountingEngine.getSaldoCaja() > 0
        ? 'CAJA'
        : 'BANCO';

    const newPlanilla: Planilla = {
      id: `pli_${Date.now()}`,
      periodo: periodo,
      tipoPeriodo: tipoPeriodo,
      fechaProceso: hoyLocal(),
      totalRemuneraciones: r2(totalBruto),
      totalBruto: r2(totalBruto),
      totalInssLaboral: r2(totalInssLaboral),
      totalInssPatronal: r2(totalInssPatronal),
      totalInatec: r2(totalInatec),
      totalRetencionIR: r2(totalRetencionIR),
      retencionIR: r2(totalRetencionIR),
      irLaboral: r2(totalRetencionIR),
      totalDeducciones: r2(totalDeducciones),
      totalAportes: r2(totalAportes),
      totalProvisiones: r2(totalProvisiones),
      netoPagar: r2(totalNeto),
      estado: 'PROCESADO',
      asientoId: `AS-${Date.now().toString().slice(-6)}`,
      contabilizado: false,
      origenFondos: resolvedOrigenFondos,
      cuentaBancariaId: resolvedOrigenFondos === 'BANCO' ? tesoreria?.cuentaBancariaId : undefined,
      cuentaBancariaNombre: resolvedOrigenFondos === 'BANCO' ? tesoreria?.cuentaBancariaNombre : undefined,
      detalles: detalles,
    };

    return newPlanilla;
  }

  /**
   * Contabiliza automáticamente una planilla al Libro Diario
   * Valida estrictamente el estado del período contable y balancea la partida doble
   */
  public contabilizarPlanilla(planilla: Planilla): { success: boolean; asientoId?: string; error?: string } {
    if (!planilla || !planilla.periodo) {
      return { success: false, error: 'Datos de planilla inválidos' };
    }

    if (planilla.origenFondos !== 'CAJA' && planilla.origenFondos !== 'BANCO') {
      return {
        success: false,
        error: 'Debe especificar el origen de los fondos para pagar la planilla: Caja o Banco.'
      };
    }

    const fechaProceso = planilla.fechaProceso ? (planilla.fechaProceso.includes('T') ? planilla.fechaProceso.split('T')[0] : planilla.fechaProceso) : hoyLocal();
    const periodoCode = periodoDe(fechaProceso);

    if (!accountingEngine.isPeriodoAbierto(fechaProceso)) {
      return {
        success: false,
        error: `No se puede contabilizar la Nómina: El período contable ${periodoCode} se encuentra CERRADO.`
      };
    }

    try {
      const asiento = accountingEngine.autoAccountPayroll(planilla);
      if (asiento) {
        planilla.asientoId = asiento.numeroAsiento;
        planilla.contabilizado = true;
        return { success: true, asientoId: asiento.numeroAsiento };
      }
      return { success: false, error: 'No se pudo generar el movimiento de nómina' };
    } catch (e: any) {
      return { success: false, error: e.message || 'Error durante la contabilización' };
    }
  }

  /**
   * Genera el libro Excel (.xlsx) con hojas oficiales (DGI/INSS solo si la empresa está inscrita en INSS)
   */
  public exportarPlanillaExcel(planilla: Planilla, nombreEmpresa = 'Sigma ERP S.A.'): void {
    const wb = XLSX.utils.book_new();
    const params = this.getParametros();
    const inscrito = params.inscritoInss !== false;

    // 1. Hoja General de Planilla
    const generalData = (planilla.detalles || []).map((det, idx) =>
      inscrito
        ? {
            'N°': idx + 1,
            'Cédula': det.cedula || '---',
            'Colaborador': det.empleadoNombre,
            'Cargo': det.cargo || 'General',
            'Departamento': det.departamento || 'General',
            'Salario Base (C$)': Number(det.salarioBase || 0),
            'Bonos (C$)': Number(det.bonificaciones || 0),
            'Total Devengado (C$)': Number(det.totalDevengado || det.salarioBase || 0),
            [`INSS Laboral ${params.inssLaboralPct}% (C$)`]: Number(det.inssLaboral || 0),
            'IR DGI Ley 822 (C$)': Number(det.impuestoRenta || 0),
            'Otras Deduc. (C$)': Number(det.otrasDeducciones || 0),
            'Total Deducciones (C$)': Number(det.totalDeducciones ?? det.inssLaboral ?? 0),
            'Neto a Recibir (C$)': Number(det.neto || 0),
            [`INSS Patronal ${params.inssPatronalMenor50Pct}% (C$)`]: Number(det.inssPatronal || 0),
            [`INATEC ${params.inatecPatronalPct}% (C$)`]: Number(det.inatec || 0),
            'Prov. Aguinaldo (C$)': Number(det.provAguinaldo || 0),
            'Prov. Vacaciones (C$)': Number(det.provVacaciones || 0),
            'Prov. Indemnización (C$)': Number(det.provIndemnizacion || 0),
          }
        : {
            'N°': idx + 1,
            'Cédula': det.cedula || '---',
            'Colaborador': det.empleadoNombre,
            'Cargo': det.cargo || 'General',
            'Departamento': det.departamento || 'General',
            'Salario Base (C$)': Number(det.salarioBase || 0),
            'Bonos (C$)': Number(det.bonificaciones || 0),
            'Total Devengado (C$)': Number(det.totalDevengado || det.salarioBase || 0),
            'Deducciones (C$)': Number(det.otrasDeducciones || 0),
            'Neto a Recibir (C$)': Number(det.neto || 0),
          }
    );

    const wsGeneral = XLSX.utils.json_to_sheet(sanitizeExportRows(generalData));
    XLSX.utils.book_append_sheet(wb, wsGeneral, 'Planilla General');

    if (inscrito) {
      // 2. Hoja DGI Retenciones Salariales
      const dgiData = (planilla.detalles || []).map((det, idx) => ({
        'Línea': idx + 1,
        'No. Cédula': det.cedula || '001-000000-0000A',
        'Nombre y Apellidos': det.empleadoNombre,
        'Salario Bruto': Number(det.totalDevengado || det.salarioBase || 0),
        'Deducción INSS': Number(det.inssLaboral || 0),
        'Renta Neta Gravable': r2(Number(det.totalDevengado || 0) - Number(det.inssLaboral || 0)),
        'Retención IR Art. 23': Number(det.impuestoRenta || 0),
        'Período Fiscal': planilla.periodo,
      }));
      const wsDgi = XLSX.utils.json_to_sheet(sanitizeExportRows(dgiData));
      XLSX.utils.book_append_sheet(wb, wsDgi, 'Cédula Retenciones DGI');

      // 3. Hoja Aportes INSS & INATEC
      const inssData = (planilla.detalles || []).map((det, idx) => ({
        'Item': idx + 1,
        'Colaborador': det.empleadoNombre,
        'Cédula': det.cedula || '---',
        'Salario Cotizable': Number(det.totalDevengado || det.salarioBase || 0),
        [`INSS Laboral (${params.inssLaboralPct}%)`]: Number(det.inssLaboral || 0),
        [`INSS Patronal (${params.inssPatronalMenor50Pct}%)`]: Number(det.inssPatronal || 0),
        'Total Factura INSS': r2(Number(det.inssLaboral || 0) + Number(det.inssPatronal || 0)),
        [`Aporte INATEC (${params.inatecPatronalPct}%)`]: Number(det.inatec || 0),
      }));
      const wsInss = XLSX.utils.json_to_sheet(sanitizeExportRows(inssData));
      XLSX.utils.book_append_sheet(wb, wsInss, 'Aportes INSS e INATEC');
    }

    // Dispersión Bancaria (BAC / Banpro / Lafise)
    const bancoData = (planilla.detalles || []).map((det, idx) => ({
      'Referencia': `${planilla.periodo}-${idx + 1}`,
      'Beneficiario': det.empleadoNombre,
      'Identificación': det.cedula || '---',
      'Monto Neto (C$)': Number(det.neto || 0),
      'Concepto': `Pago Nómina ${planilla.periodo} - ${nombreEmpresa}`,
    }));
    const wsBanco = XLSX.utils.json_to_sheet(sanitizeExportRows(bancoData));
    XLSX.utils.book_append_sheet(wb, wsBanco, 'Dispersión Bancaria');

    // Descargar archivo
    XLSX.writeFile(wb, `Planilla_Nomina_${planilla.periodo}_Nicaragua.xlsx`);
  }

  /**
   * Genera CSV compatible con formato DGI / Banco
   */
  public exportarPlanillaCSV(planilla: Planilla): string {
    const inscrito = this.getParametros().inscritoInss !== false;
    if (!inscrito) {
      const headers = [
        'Periodo', 'Cedula', 'Empleado', 'Cargo', 'SalarioBase',
        'Bonificaciones', 'TotalDevengado', 'Deducciones', 'NetoPagar'
      ];
      const rows = (planilla.detalles || []).map(d => [
        sanitizeCsvCell(planilla.periodo, true),
        sanitizeCsvCell(d.cedula || '', true),
        sanitizeCsvCell(d.empleadoNombre, true),
        sanitizeCsvCell(d.cargo || '', true),
        Number(d.salarioBase || 0).toFixed(2),
        Number(d.bonificaciones || 0).toFixed(2),
        Number(d.totalDevengado || d.salarioBase || 0).toFixed(2),
        Number(d.otrasDeducciones || 0).toFixed(2),
        Number(d.neto || 0).toFixed(2)
      ]);
      return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    }

    const headers = [
      'Periodo', 'Cedula', 'Empleado', 'Cargo', 'SalarioBase', 'HorasExtras', 
      'Bonificaciones', 'TotalDevengado', 'INSS_Laboral', 'IR_Ley822', 'OtrasDeducciones', 
      'TotalDeducciones', 'NetoPagar', 'INSS_Patronal', 'INATEC_Patronal'
    ];

    const rows = (planilla.detalles || []).map(d => [
      sanitizeCsvCell(planilla.periodo, true),
      sanitizeCsvCell(d.cedula || '', true),
      sanitizeCsvCell(d.empleadoNombre, true),
      sanitizeCsvCell(d.cargo || '', true),
      Number(d.salarioBase || 0).toFixed(2),
      Number(d.montoHorasExtras || 0).toFixed(2),
      Number(d.bonificaciones || 0).toFixed(2),
      Number(d.totalDevengado || d.salarioBase || 0).toFixed(2),
      Number(d.inssLaboral || 0).toFixed(2),
      Number(d.impuestoRenta || 0).toFixed(2),
      Number(d.otrasDeducciones || 0).toFixed(2),
      Number(d.totalDeducciones ?? d.inssLaboral ?? 0).toFixed(2),
      Number(d.neto || 0).toFixed(2),
      Number(d.inssPatronal || 0).toFixed(2),
      Number(d.inatec || 0).toFixed(2)
    ]);

    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  }

  /**
   * Calcula finiquito de liquidación laboral según la legislación de Nicaragua
   */
  public calcularLiquidacion(
    empleado: Empleado,
    fechaSalida: string,
    motivoSalida: 'Renuncia Voluntaria' | 'Despido Injustificado' | 'Fin de Contrato' | 'Mutuo Acuerdo' | 'Jubilación',
    diasVacacionesPendientes = 0,
    salarioPendiente = 0,
    deducciones = 0
  ): Liquidacion {
    const parseFechaCalendario = (f: string): Date => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '').trim());
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return new Date(f);
    };
    const fechaIng = parseFechaCalendario(empleado.fechaIngreso || '2023-01-01');
    const fechaSal = parseFechaCalendario(fechaSalida || hoyLocal());
    const diffTime = Math.max(0, fechaSal.getTime() - fechaIng.getTime());
    const diasTrabajados = Math.floor(diffTime / (1000 * 3600 * 24));
    
    // Cálculo preciso de años y fracción según calendario laboral
    let aniosCompletos = fechaSal.getFullYear() - fechaIng.getFullYear();
    let mesesRestantes = fechaSal.getMonth() - fechaIng.getMonth();
    let diasRestantes = fechaSal.getDate() - fechaIng.getDate();
    if (diasRestantes < 0) {
      mesesRestantes -= 1;
      diasRestantes += 30;
    }
    if (mesesRestantes < 0) {
      aniosCompletos -= 1;
      mesesRestantes += 12;
    }
    const aniosTrabajados = Math.max(0, aniosCompletos + (mesesRestantes / 12) + (diasRestantes / 360));

    const salMensual = Number(empleado.salarioBase || 0);
    const salDiario = salMensual / 30;

    // Indemnización por años de servicio (Código del Trabajo Art. 45):
    // 1 mes por cada uno de los primeros 3 años; 20 días por año a partir del 4to año; hasta un tope máximo de 5 meses.
    // Si es Despido Injustificado se paga de ley. En Renuncia Voluntaria con preaviso también se suele acordar o liquidar.
    let indemnizacion = 0;
    if (motivoSalida === 'Despido Injustificado' || motivoSalida === 'Renuncia Voluntaria' || motivoSalida === 'Mutuo Acuerdo') {
      if (aniosTrabajados <= 3) {
        indemnizacion = salMensual * Math.min(aniosTrabajados, 3);
      } else {
        const primerosTres = salMensual * 3;
        const aniosRestantes = Math.min(aniosTrabajados - 3, 3); // Hasta 5 meses total
        const restantesMonto = (salMensual * (20 / 30)) * aniosRestantes;
        indemnizacion = Math.min(salMensual * 5, primerosTres + restantesMonto);
      }
    }
    indemnizacion = r2(indemnizacion);

    // Vacaciones truncas (2.5 días por mes trabajado pendiente)
    const vacacionesTruncas = r2(Number(diasVacacionesPendientes || 0) * salDiario);

    // Aguinaldo trunco (proporcional al ciclo del 1 de diciembre al 30 de noviembre)
    // Si el colaborador sale en diciembre (mes === 11), el ciclo nuevo inicia el 1 de diciembre del mismo año.
    const anioSalida = fechaSal.getFullYear();
    const inicioCiclo = fechaSal.getMonth() === 11
      ? new Date(anioSalida, 11, 1)
      : new Date(anioSalida - 1, 11, 1);
    const inicioReal = fechaIng > inicioCiclo ? fechaIng : inicioCiclo;
    const diffMesesAguinaldo = Math.max(0, (fechaSal.getTime() - inicioReal.getTime()) / (1000 * 3600 * 24 * 30.416));
    const mesesAguinaldo = Math.min(12, Math.max(0.1, diffMesesAguinaldo));
    const aguinaldoTrunco = r2((salMensual / 12) * mesesAguinaldo);

    // Retenciones de ley en liquidación final (Ley 822 Art. 23 y Ley Seguridad Social):
    // - Salario pendiente + vacaciones truncas: gravados con INSS e IR Salarial solo si está inscrito en INSS
    // - Indemnización (Art. 45 hasta 5 meses) y Aguinaldo (hasta 1 mes): 100% exentos
    const params = this.getParametros();
    const aplicaObligaciones = params.inscritoInss !== false;
    const salPendiente = r2(Number(salarioPendiente || 0));
    const baseGravableLiquidacion = r2(salPendiente + vacacionesTruncas);
    const inssRetenido = aplicaObligaciones && baseGravableLiquidacion > 0
      ? r2(baseGravableLiquidacion * (params.inssLaboralPct / 100))
      : 0;
    const irRetenido = aplicaObligaciones && baseGravableLiquidacion > 0
      ? r2(calcularIRLaboralNicaragua(baseGravableLiquidacion, inssRetenido, 'Mensual', params.tablaIR).irPeriodo)
      : 0;

    const subtotalBruto = r2(indemnizacion + vacacionesTruncas + aguinaldoTrunco + salPendiente);
    const deduccionesTotal = r2(Number(deducciones || 0) + inssRetenido + irRetenido);
    const montoNeto = r2(Math.max(0, subtotalBruto - deduccionesTotal));

    return {
      id: `liq_${Date.now()}`,
      empleadoId: empleado.id,
      empleadoNombre: `${empleado.nombres} ${empleado.apellidos}`,
      cargo: empleado.cargo || 'Colaborador',
      departamento: empleado.departamento || 'General',
      fechaIngreso: empleado.fechaIngreso || '2023-01-01',
      fechaSalida: fechaSalida,
      motivoSalida: motivoSalida,
      salarioMensual: salMensual,
      tiempoServicioDias: diasTrabajados,
      indemnizacion: indemnizacion,
      vacacionesTruncas: vacacionesTruncas,
      diasVacacionesPendientes: diasVacacionesPendientes,
      aguinaldoTrunco: aguinaldoTrunco,
      salarioPendiente: salPendiente,
      baseGravableLiquidacion,
      inssRetenido,
      irRetenido,
      montoTotal: subtotalBruto,
      deducciones: deduccionesTotal,
      montoNeto: montoNeto,
      fechaCalculo: new Date().toISOString(),
      estado: 'Aprobado',
    };
  }

  /**
   * Calcula el Décimo Tercer Mes (Aguinaldo) legal anual en Nicaragua
   * Período de cómputo: 1 de diciembre del año anterior al 30 de noviembre del año corriente
   * Está 100% EXENTO de deducciones de INSS e IR (Ley 822 y Código del Trabajo)
   */
  public calcularAguinaldoAnual(empleados: Empleado[], anio: string): CalculoAguinaldo[] {
    const activeEmps = empleados.filter(e => e.estado === 'Activo' || !e.estado);
    const numAnio = parseInt(anio, 10) || new Date().getFullYear();
    const finCiclo = new Date(numAnio, 10, 30); // 30 de Noviembre

    return activeEmps.map(emp => {
      const salMensual = Number(emp.salarioBase || 0);
      const fechaIng = new Date(emp.fechaIngreso || `${numAnio}-01-01`);
      const inicioCiclo = new Date(numAnio - 1, 11, 1); // 1 de Diciembre año anterior

      let mesesTrabajados = 12;
      if (fechaIng > inicioCiclo) {
        const diffDays = Math.max(0, (finCiclo.getTime() - fechaIng.getTime()) / (1000 * 3600 * 24));
        mesesTrabajados = Math.max(0.5, Math.min(12, r2(diffDays / 30.416)));
      }

      const montoAguinaldo = r2((salMensual / 12) * mesesTrabajados);

      return {
        id: `agui_${anio}_${emp.id}`,
        periodoAnio: anio,
        empleadoId: emp.id,
        empleadoNombre: `${emp.nombres} ${emp.apellidos}`,
        fechaIngreso: emp.fechaIngreso || `${numAnio}-01-01`,
        mesesTrabajados: mesesTrabajados,
        salarioPromedio: salMensual,
        montoAguinaldo: montoAguinaldo,
        estado: 'Calculado',
        fechaPago: `${anio}-12-05`,
      };
    });
  }
}

export const payrollService = PayrollService.getInstance();
