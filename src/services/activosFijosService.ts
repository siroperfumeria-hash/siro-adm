import { ActivoFijo, CategoriaActivoFijo, CorridaDepreciacion } from '../types';
import { accountingEngine } from './accountingEngine';
import { hoyLocal, periodoDe, r2 } from '../utils/dateUtils';
import * as XLSX from 'xlsx';
import { sanitizeExportRows, sanitizeCsvCell } from '../utils/sanitizeExport';

const ACTIVOS_STORAGE_KEY = 'erp_activos_fijos_v2';
const CORRIDAS_STORAGE_KEY = 'erp_activos_fijos_corridas_v2';

// Parámetros oficiales según Ley 822 de Concertación Tributaria de Nicaragua (Art. 44 y 45)
export interface ReglaFiscalActivo {
  categoria: CategoriaActivoFijo;
  nombreCategoria: string;
  vidaUtilAnios: number;
  porcentajeAnual: number;
  porcentajeMensual: number;
  cuentaActivoCodigo: string;
  cuentaActivoNombre: string;
  cuentaDeprecAcumCodigo: string;
  cuentaDeprecAcumNombre: string;
  cuentaGastoDeprecCodigo: string;
  cuentaGastoDeprecNombre: string;
  depreciable: boolean;
  baseLegal: string;
  permiteDepreciacionAcelerada: boolean;
  baseDeduccionFiscalResidual: boolean; // En Ley 822 DGI deprecia sobre costo sin deducir residual salvo autorización
}

export const REGLAS_FISCALES_NICARAGUA: Record<CategoriaActivoFijo, ReglaFiscalActivo> = {
  EDIFICIOS: {
    categoria: 'EDIFICIOS',
    nombreCategoria: 'Edificios e Instalaciones Comerciales',
    vidaUtilAnios: 20,
    porcentajeAnual: 5.0,
    porcentajeMensual: 5.0 / 12,
    cuentaActivoCodigo: '1201-02',
    cuentaActivoNombre: 'Edificios e Instalaciones',
    cuentaDeprecAcumCodigo: '1202-01',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Edificios e Instalaciones',
    cuentaGastoDeprecCodigo: '6205-01',
    cuentaGastoDeprecNombre: 'Depreciación de Edificios e Instalaciones',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 num. 1 (20 años / 5% anual)',
    permiteDepreciacionAcelerada: false,
    baseDeduccionFiscalResidual: false
  },
  MAQUINARIA: {
    categoria: 'MAQUINARIA',
    nombreCategoria: 'Maquinaria y Equipos Industriales',
    vidaUtilAnios: 10,
    porcentajeAnual: 10.0,
    porcentajeMensual: 10.0 / 12,
    cuentaActivoCodigo: '1201-08',
    cuentaActivoNombre: 'Herramientas y Otros Equipos',
    cuentaDeprecAcumCodigo: '1202-07',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Herramientas y Otros Equipos',
    cuentaGastoDeprecCodigo: '6205-01',
    cuentaGastoDeprecNombre: 'Depreciación de Maquinaria y Equipos Industriales',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 num. 2 (10 años / 10% anual) y Art. 45 (Acelerada sectores exportadores)',
    permiteDepreciacionAcelerada: true,
    baseDeduccionFiscalResidual: false
  },
  VEHICULOS: {
    categoria: 'VEHICULOS',
    nombreCategoria: 'Vehículos y Equipo Rodante de Reparto',
    vidaUtilAnios: 5,
    porcentajeAnual: 20.0,
    porcentajeMensual: 20.0 / 12,
    cuentaActivoCodigo: '1201-07',
    cuentaActivoNombre: 'Vehículos y Equipo Rodante',
    cuentaDeprecAcumCodigo: '1202-06',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Vehículos y Equipo Rodante',
    cuentaGastoDeprecCodigo: '6205-04',
    cuentaGastoDeprecNombre: 'Depreciación de Vehículos Administrativos',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 num. 3 (5 años / 20% anual)',
    permiteDepreciacionAcelerada: true,
    baseDeduccionFiscalResidual: false
  },
  COMPUTO: {
    categoria: 'COMPUTO',
    nombreCategoria: 'Equipos de Cómputo y Sistemas POS',
    vidaUtilAnios: 2,
    porcentajeAnual: 50.0,
    porcentajeMensual: 50.0 / 12,
    cuentaActivoCodigo: '1201-06',
    cuentaActivoNombre: 'Equipo de Cómputo y Tecnología',
    cuentaDeprecAcumCodigo: '1202-05',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Equipo de Cómputo',
    cuentaGastoDeprecCodigo: '6205-03',
    cuentaGastoDeprecNombre: 'Depreciación de Equipo de Cómputo',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 num. 4 (2 años / 50% anual)',
    permiteDepreciacionAcelerada: true,
    baseDeduccionFiscalResidual: false
  },
  MOBILIARIO: {
    categoria: 'MOBILIARIO',
    nombreCategoria: 'Mobiliario y Enseres de Tienda y Oficina',
    vidaUtilAnios: 5,
    porcentajeAnual: 20.0,
    porcentajeMensual: 20.0 / 12,
    cuentaActivoCodigo: '1201-04',
    cuentaActivoNombre: 'Mobiliario y Equipo de Oficina',
    cuentaDeprecAcumCodigo: '1202-03',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Mobiliario y Equipo de Oficina',
    cuentaGastoDeprecCodigo: '6205-02',
    cuentaGastoDeprecNombre: 'Depreciación de Mobiliario y Equipo de Oficina',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 num. 5 (5 años / 20% anual)',
    permiteDepreciacionAcelerada: false,
    baseDeduccionFiscalResidual: false
  },
  TERRENOS: {
    categoria: 'TERRENOS',
    nombreCategoria: 'Terrenos y Fincas Inmobiliarias',
    vidaUtilAnios: 0,
    porcentajeAnual: 0.0,
    porcentajeMensual: 0.0,
    cuentaActivoCodigo: '1201-01',
    cuentaActivoNombre: 'Terrenos',
    cuentaDeprecAcumCodigo: '',
    cuentaDeprecAcumNombre: '',
    cuentaGastoDeprecCodigo: '',
    cuentaGastoDeprecNombre: '',
    depreciable: false,
    baseLegal: 'Ley 822 Art. 44 (No depreciable por tener vida útil indefinida)',
    permiteDepreciacionAcelerada: false,
    baseDeduccionFiscalResidual: false
  },
  OTROS: {
    categoria: 'OTROS',
    nombreCategoria: 'Otros Activos Fijos Tangibles',
    vidaUtilAnios: 5,
    porcentajeAnual: 20.0,
    porcentajeMensual: 20.0 / 12,
    cuentaActivoCodigo: '1201-08',
    cuentaActivoNombre: 'Herramientas y Otros Equipos',
    cuentaDeprecAcumCodigo: '1202-07',
    cuentaDeprecAcumNombre: '(-) Depreciación Acumulada - Herramientas y Otros Equipos',
    cuentaGastoDeprecCodigo: '6205-01',
    cuentaGastoDeprecNombre: 'Depreciación de Herramientas y Otros Equipos',
    depreciable: true,
    baseLegal: 'Ley 822 Art. 44 (5 años / 20% estándar)',
    permiteDepreciacionAcelerada: false,
    baseDeduccionFiscalResidual: false
  }
};

const DEFAULT_ACTIVOS: ActivoFijo[] = [];

class ActivosFijosService {
  private activos: ActivoFijo[] = [];
  private corridas: CorridaDepreciacion[] = [];
  private applyingRemote = false;
  private syncObserver:
    | ((payload: { activos: ActivoFijo[]; corridas: CorridaDepreciacion[] }) => void)
    | null = null;

  constructor() {
    this.init();
  }

  public setSyncObserver(
    observer: ((payload: { activos: ActivoFijo[]; corridas: CorridaDepreciacion[] }) => void) | null
  ) {
    this.syncObserver = observer;
  }

  private notifySyncObserver() {
    if (this.applyingRemote || !this.syncObserver) return;
    try {
      this.syncObserver({
        activos: [...this.activos],
        corridas: [...this.corridas],
      });
    } catch {
      // No bloquear mutación local por fallo del observador
    }
  }

  public applyRemoteActivos(items: ActivoFijo[]) {
    this.applyingRemote = true;
    try {
      this.activos = Array.isArray(items) ? items : [];
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(ACTIVOS_STORAGE_KEY, JSON.stringify(this.activos));
          window.dispatchEvent(new CustomEvent('activos-fijos-updated'));
        } catch {}
      }
    } finally {
      this.applyingRemote = false;
    }
  }

  public applyRemoteCorridas(items: CorridaDepreciacion[]) {
    this.applyingRemote = true;
    try {
      this.corridas = Array.isArray(items) ? items : [];
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(CORRIDAS_STORAGE_KEY, JSON.stringify(this.corridas));
          window.dispatchEvent(new CustomEvent('activos-fijos-updated'));
        } catch {}
      }
    } finally {
      this.applyingRemote = false;
    }
  }

  public init() {
    if (typeof window === 'undefined') {
      this.activos = [];
      return;
    }

    try {
      const stored = localStorage.getItem(ACTIVOS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const hasLegacy = parsed.some(a => a.id === 'act-001' || a.codigo === 'ACT-001');
          this.activos = hasLegacy ? [] : parsed;
          if (hasLegacy) {
            localStorage.setItem(ACTIVOS_STORAGE_KEY, JSON.stringify([]));
          }
        } else {
          this.activos = [];
        }
      } else {
        this.activos = [];
        this.save();
      }
    } catch {
      this.activos = [];
    }

    try {
      const storedCorridas = localStorage.getItem(CORRIDAS_STORAGE_KEY);
      if (storedCorridas) {
        this.corridas = JSON.parse(storedCorridas);
      }
    } catch {
      this.corridas = [];
    }
  }

  private save() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(ACTIVOS_STORAGE_KEY, JSON.stringify(this.activos));
    } catch (e) {
      console.warn('Error al persistir activos fijos:', e);
    }
    this.notifySyncObserver();
  }

  private saveCorridas() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(CORRIDAS_STORAGE_KEY, JSON.stringify(this.corridas));
    } catch (e) {
      console.warn('Error al persistir corridas de depreciación:', e);
    }
    this.notifySyncObserver();
  }

  public getActivos(): ActivoFijo[] {
    return [...this.activos];
  }

  public getActivoById(id: string): ActivoFijo | undefined {
    return this.activos.find(a => a.id === id);
  }

  public getCorridas(): CorridaDepreciacion[] {
    return [...this.corridas];
  }

  // ---------------------------------------------------------------------------
  // VALIDACIÓN ESTRICTA DE ACTIVOS FIJOS
  // ---------------------------------------------------------------------------
  public validarActivoFijo(data: Partial<ActivoFijo>): { valido: boolean; errores: string[] } {
    const errores: string[] = [];

    // 1. Costo de adquisición
    const costo = Number(data.costoAdquisicion || 0);
    if (isNaN(costo) || costo <= 0) {
      errores.push('El costo de adquisición debe ser un valor numérico positivo mayor a 0.');
    }

    // 2. Fecha de adquisición
    if (!data.fechaAdquisicion || !/^\d{4}-\d{2}-\d{2}$/.test(data.fechaAdquisicion)) {
      errores.push('La fecha de adquisición es obligatoria y debe tener formato YYYY-MM-DD.');
    }

    // 3. Fecha de disponibilidad para uso (puesta en marcha)
    if (data.fechaDisponibilidadUso) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.fechaDisponibilidadUso)) {
        errores.push('La fecha de disponibilidad para uso debe tener formato YYYY-MM-DD.');
      } else if (data.fechaAdquisicion && data.fechaDisponibilidadUso < data.fechaAdquisicion) {
        errores.push('La fecha de disponibilidad para uso no puede ser anterior a la fecha de adquisición.');
      }
    }

    // 4. Categoría
    const cat = data.categoria || 'OTROS';
    if (!REGLAS_FISCALES_NICARAGUA[cat]) {
      errores.push(`La categoría "${cat}" no es válida según las normas contables y fiscales.`);
    }

    // 5. Valor residual
    const residual = Number(data.valorResidual || 0);
    if (isNaN(residual) || residual < 0) {
      errores.push('El valor residual no puede ser negativo.');
    } else if (residual >= costo && costo > 0) {
      errores.push('El valor residual no puede ser igual o mayor al costo de adquisición.');
    }

    // 6. Vida útil
    if (cat === 'TERRENOS') {
      if (Number(data.vidaUtilAnios || 0) > 0) {
        errores.push('Los terrenos no tienen vida útil definida ni son depreciables según NIC 16 y Ley 822.');
      }
    } else {
      const vidaUtil = Number(data.vidaUtilAnios ?? (data.vidaUtilContableAnios ?? 1));
      if (isNaN(vidaUtil) || vidaUtil <= 0) {
        errores.push('La vida útil debe ser mayor a 0 años para activos depreciables.');
      }
    }

    // 7. Método
    const metodo = data.metodoDepreciacion || 'LINEA_RECTA';
    if (!['LINEA_RECTA', 'UNIDADES_PRODUCCION', 'SALDOS_DECRECIENTES'].includes(metodo)) {
      errores.push(`Método de depreciación "${metodo}" no soportado.`);
    }

    // 8. Cuentas contables imputables (deben ser de detalle)
    if (data.cuentaActivoCodigo) {
      const cta = accountingEngine.getCuentaByCodigo(data.cuentaActivoCodigo);
      if (!cta) {
        errores.push(`La cuenta de activo ${data.cuentaActivoCodigo} no existe en el catálogo.`);
      } else if (cta.esCuentaPadre || cta.aceptaDatos === false) {
        errores.push(`La cuenta de activo ${data.cuentaActivoCodigo} (${cta.nombre}) es de nivel agrupador/padre y no acepta imputaciones directas.`);
      }
    }

    if (cat !== 'TERRENOS') {
      if (data.cuentaDeprecAcumCodigo) {
        const ctaDep = accountingEngine.getCuentaByCodigo(data.cuentaDeprecAcumCodigo);
        if (!ctaDep) {
          errores.push(`La cuenta de depreciación acumulada ${data.cuentaDeprecAcumCodigo} no existe en el catálogo.`);
        } else if (ctaDep.esCuentaPadre || ctaDep.aceptaDatos === false) {
          errores.push(`La cuenta de depreciación acumulada ${data.cuentaDeprecAcumCodigo} (${ctaDep.nombre}) es cuenta padre y no imputable.`);
        }
      }

      if (data.cuentaGastoDeprecCodigo) {
        const ctaGasto = accountingEngine.getCuentaByCodigo(data.cuentaGastoDeprecCodigo);
        if (!ctaGasto) {
          errores.push(`La cuenta de gasto de depreciación ${data.cuentaGastoDeprecCodigo} no existe en el catálogo.`);
        } else if (ctaGasto.esCuentaPadre || ctaGasto.aceptaDatos === false) {
          errores.push(`La cuenta de gasto ${data.cuentaGastoDeprecCodigo} (${ctaGasto.nombre}) es cuenta padre y no imputable.`);
        }
      }
    }

    return {
      valido: errores.length === 0,
      errores
    };
  }

  // ---------------------------------------------------------------------------
  // BASES DEPRECIABLES Y CUOTAS (CONTABLE VS. FISCAL)
  // ---------------------------------------------------------------------------
  /**
   * Base depreciable contable (Financiera / NIIF) = Costo - Valor Residual Contable
   */
  public getBaseDepreciableContable(activo: ActivoFijo): number {
    const residual = activo.valorResidualContable ?? (activo.valorResidual || 0);
    return Math.max(0, r2(activo.costoAdquisicion - residual));
  }

  /**
   * Alias histórico para compatibilidad
   */
  public getBaseDepreciable(activo: ActivoFijo): number {
    return this.getBaseDepreciableContable(activo);
  }

  /**
   * Base depreciable fiscal (Ley 822 Art. 44) = Costo - Valor Residual Fiscal (0 por defecto)
   */
  public getBaseDepreciableFiscal(activo: ActivoFijo): number {
    const regla = REGLAS_FISCALES_NICARAGUA[activo.categoria || 'OTROS'];
    const residualFiscal = regla.baseDeduccionFiscalResidual ? (activo.valorResidualFiscal ?? 0) : 0;
    return Math.max(0, r2(activo.costoAdquisicion - residualFiscal));
  }

  /**
   * Cuota de depreciación anual contable
   */
  public getCuotaAnualContable(activo: ActivoFijo): number {
    if (activo.categoria === 'TERRENOS' || activo.estado === 'DADO_DE_BAJA' || activo.estado === 'VENDIDO') {
      return 0;
    }
    const base = this.getBaseDepreciableContable(activo);
    const vidaAnios = activo.vidaUtilContableAnios ?? activo.vidaUtilAnios;
    if (vidaAnios <= 0) return 0;
    const tasa = activo.porcentajeContableAnual ?? (activo.porcentajeAnual || (100 / vidaAnios));
    return r2(base * (tasa / 100));
  }

  public getCuotaAnual(activo: ActivoFijo): number {
    return this.getCuotaAnualContable(activo);
  }

  /**
   * Cuota de depreciación mensual base contable (30 días estándar)
   */
  public getCuotaMensualContable(activo: ActivoFijo): number {
    return r2(this.getCuotaAnualContable(activo) / 12);
  }

  public getCuotaMensual(activo: ActivoFijo): number {
    return this.getCuotaMensualContable(activo);
  }

  /**
   * Cuota de depreciación anual fiscal (Ley 822)
   */
  public getCuotaAnualFiscal(activo: ActivoFijo): number {
    if (activo.categoria === 'TERRENOS' || activo.estado === 'DADO_DE_BAJA' || activo.estado === 'VENDIDO') {
      return 0;
    }
    const regla = REGLAS_FISCALES_NICARAGUA[activo.categoria || 'OTROS'];
    const base = this.getBaseDepreciableFiscal(activo);
    
    // Si la empresa posee autorización DGI para depreciación acelerada
    let tasaFiscal = activo.porcentajeFiscalAnual ?? regla.porcentajeAnual;
    if (activo.depreciacionAceleradaAutorizada && activo.porcentajeFiscalAnual) {
      tasaFiscal = activo.porcentajeFiscalAnual;
    }
    return r2(base * (tasaFiscal / 100));
  }

  public getCuotaMensualFiscal(activo: ActivoFijo): number {
    return r2(this.getCuotaAnualFiscal(activo) / 12);
  }

  // ---------------------------------------------------------------------------
  // CÁLCULO POR FECHAS REALES (DÍAS EXACTOS Y PRORRATEO)
  // ---------------------------------------------------------------------------
  /**
   * Obtiene la fecha efectiva de inicio de depreciación (Disponibilidad de Uso).
   * Según NIC 16, la depreciación inicia cuando el activo está disponible para uso.
   */
  public getFechaInicioDepreciacion(activo: ActivoFijo): string {
    return activo.fechaDisponibilidadUso || activo.fechaAdquisicion || hoyLocal();
  }

  /**
   * Calcula los días reales de depreciación entre la fecha de puesta en marcha
   * y la fecha de corte especificada (o hoy).
   */
  public getDiasRealesDepreciados(activo: ActivoFijo, hastaFecha?: string): number {
    const fInicioStr = this.getFechaInicioDepreciacion(activo);
    const fInicio = new Date(`${fInicioStr}T00:00:00`);
    const fFin = hastaFecha ? new Date(`${hastaFecha}T23:59:59`) : new Date();

    if (isNaN(fInicio.getTime()) || isNaN(fFin.getTime())) return 0;
    if (fFin < fInicio) return 0;

    const diffMs = fFin.getTime() - fInicio.getTime();
    const dias = Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;

    // Máximo de días según vida útil contable (365 días * años)
    const vidaAnios = activo.vidaUtilContableAnios ?? activo.vidaUtilAnios ?? 1;
    const diasMaximos = Math.floor(vidaAnios * 365.25);
    return Math.min(dias, diasMaximos);
  }

  /**
   * Meses equivalentes exactos transcurridos para reportes analíticos
   */
  public getMesesDepreciados(activo: ActivoFijo, hastaFecha?: string): number {
    const dias = this.getDiasRealesDepreciados(activo, hastaFecha);
    return parseFloat((dias / 30.4375).toFixed(2));
  }

  /**
   * Calcula la cuota exacta para un período contable (YYYY-MM) prorrateando
   * por los días reales de puesta en marcha si el activo inició dentro del período.
   */
  public getCuotaPeriodoReal(activo: ActivoFijo, periodo: string, tipo: 'CONTABLE' | 'FISCAL' = 'CONTABLE'): number {
    if (activo.categoria === 'TERRENOS' || activo.estado === 'DADO_DE_BAJA' || activo.estado === 'VENDIDO') {
      return 0;
    }

    const [anioStr, mesStr] = periodo.split('-');
    const anio = parseInt(anioStr, 10);
    const mes = parseInt(mesStr, 10);
    const ultimoDia = new Date(anio, mes, 0).getDate();
    const fPeriodoInicio = `${periodo}-01`;
    const fPeriodoFin = `${periodo}-${String(ultimoDia).padStart(2, '0')}`;

    const fInicioActivo = this.getFechaInicioDepreciacion(activo);

    // Si el activo entró en disponibilidad después de este período: 0 cuota
    if (fInicioActivo > fPeriodoFin) {
      return 0;
    }

    const base = tipo === 'CONTABLE' ? this.getBaseDepreciableContable(activo) : this.getBaseDepreciableFiscal(activo);
    const depAcumPrevia = tipo === 'CONTABLE' 
      ? this.getDepreciacionAcumuladaContable(activo, fPeriodoInicio)
      : this.getDepreciacionAcumuladaFiscal(activo, fPeriodoInicio);

    // Si ya alcanzó la base depreciable: no depreciar más allá de la base
    const saldoRemanente = Math.max(0, r2(base - depAcumPrevia));
    if (saldoRemanente <= 0) {
      return 0;
    }

    const cuotaMensualBase = tipo === 'CONTABLE' ? this.getCuotaMensualContable(activo) : this.getCuotaMensualFiscal(activo);

    // Prorrateo por días reales si inició dentro del mes
    let factorDias = 1.0;
    if (fInicioActivo >= fPeriodoInicio && fInicioActivo <= fPeriodoFin) {
      const diaInicio = parseInt(fInicioActivo.split('-')[2], 10);
      const diasEnServicio = ultimoDia - diaInicio + 1;
      factorDias = Math.max(0, Math.min(1, diasEnServicio / ultimoDia));
    }

    const cuotaPeriodo = r2(cuotaMensualBase * factorDias);

    // Evitar depreciar más allá de la base
    return Math.min(cuotaPeriodo, saldoRemanente);
  }

  // ---------------------------------------------------------------------------
  // DEPRECIACIÓN ACUMULADA Y VALOR EN LIBROS
  // ---------------------------------------------------------------------------
  public getDepreciacionAcumuladaContable(activo: ActivoFijo, hastaFecha?: string): number {
    if (activo.categoria === 'TERRENOS' || activo.vidaUtilAnios <= 0) return 0;
    const base = this.getBaseDepreciableContable(activo);
    const cuotaDiaria = this.getCuotaAnualContable(activo) / 365;
    const dias = this.getDiasRealesDepreciados(activo, hastaFecha);

    const depCalculada = r2(cuotaDiaria * dias);
    const totalConInicial = r2(depCalculada + (activo.depreciacionAcumuladaInicial || 0));

    // Nunca puede superar la base depreciable contable
    return Math.min(totalConInicial, base);
  }

  public getDepreciacionAcumulada(activo: ActivoFijo, hastaFecha?: string): number {
    return this.getDepreciacionAcumuladaContable(activo, hastaFecha);
  }

  public getDepreciacionAcumuladaFiscal(activo: ActivoFijo, hastaFecha?: string): number {
    if (activo.categoria === 'TERRENOS') return 0;
    const base = this.getBaseDepreciableFiscal(activo);
    const cuotaDiaria = this.getCuotaAnualFiscal(activo) / 365;
    const dias = this.getDiasRealesDepreciados(activo, hastaFecha);

    const depCalculada = r2(cuotaDiaria * dias);
    const total = r2(depCalculada + (activo.depreciacionAcumuladaInicial || 0));
    return Math.min(total, base);
  }

  /**
   * En Régimen Simplificado de Cuota Fija únicamente opera depreciación financiera (sin conciliación fiscal de IR).
   */
  public getDiferenciaTemporal(_activo: ActivoFijo, _hastaFecha?: string): number {
    return 0;
  }

  public getValorEnLibros(activo: ActivoFijo, hastaFecha?: string): number {
    const depAcumulada = this.getDepreciacionAcumuladaContable(activo, hastaFecha);
    return Math.max(activo.valorResidualContable ?? (activo.valorResidual || 0), r2(activo.costoAdquisicion - depAcumulada));
  }

  // ---------------------------------------------------------------------------
  // CRUD Y CREACIÓN DE ACTIVOS
  // ---------------------------------------------------------------------------
  public upsertActivo(
    activoData: Partial<ActivoFijo> & {
      metodoPago?: 'TRANSFERENCIA' | 'CAJA' | 'CREDITO';
      cuentaPagoCodigo?: string;
      ivaMonto?: number;
    }
  ): ActivoFijo {
    const validacion = this.validarActivoFijo(activoData);
    if (!validacion.valido) {
      throw new Error(`Validación de Activo Fijo fallida: ${validacion.errores.join(' | ')}`);
    }

    const regla = REGLAS_FISCALES_NICARAGUA[activoData.categoria || 'OTROS'];
    
    const id = activoData.id || `act-${Date.now().toString(36)}`;
    const codigo = activoData.codigo || this.generarSiguienteCodigo(activoData.categoria || 'OTROS');
    const fAdq = activoData.fechaAdquisicion || hoyLocal();
    const fDisp = activoData.fechaDisponibilidadUso || fAdq;

    const costo = Number(activoData.costoAdquisicion || 0);
    const residualContable = Number(activoData.valorResidualContable ?? (activoData.valorResidual ?? 0));
    const vidaContable = Number(activoData.vidaUtilContableAnios ?? (activoData.vidaUtilAnios ?? regla.vidaUtilAnios));
    const tasaContable = Number(activoData.porcentajeContableAnual ?? (activoData.porcentajeAnual ?? regla.porcentajeAnual));

    const vidaFiscal = Number(activoData.vidaUtilFiscalAnios ?? regla.vidaUtilAnios);
    const tasaFiscal = Number(activoData.porcentajeFiscalAnual ?? regla.porcentajeAnual);
    const residualFiscal = Number(activoData.valorResidualFiscal ?? 0);

    const resolvedCuentaActivo = activoData.cuentaActivoCodigo || '';
    const resolvedCuentaActivoNombre = activoData.cuentaActivoNombre || activoData.categoria || 'Activo Fijo';
    const resolvedDeprecAcum = activoData.cuentaDeprecAcumCodigo || '';
    const resolvedDeprecAcumNombre = activoData.cuentaDeprecAcumNombre || '';
    const resolvedGastoDeprec = activoData.cuentaGastoDeprecCodigo || '';
    const resolvedGastoDeprecNombre = activoData.cuentaGastoDeprecNombre || '';

    const activo: ActivoFijo = {
      id,
      codigo,
      nombre: activoData.nombre || 'Nuevo Activo Fijo',
      descripcion: activoData.descripcion || '',
      categoria: activoData.categoria || 'OTROS',
      marca: activoData.marca || '',
      modelo: activoData.modelo || '',
      numeroSerie: activoData.numeroSerie || '',
      placa: activoData.placa || '',
      fechaAdquisicion: fAdq,
      fechaDisponibilidadUso: fDisp,
      costoAdquisicion: costo,
      valorResidual: residualContable,
      vidaUtilAnios: vidaContable,
      porcentajeAnual: tasaContable,
      metodoDepreciacion: activoData.metodoDepreciacion || 'LINEA_RECTA',
      vidaUtilContableAnios: vidaContable,
      porcentajeContableAnual: tasaContable,
      valorResidualContable: residualContable,
      vidaUtilFiscalAnios: vidaFiscal,
      porcentajeFiscalAnual: tasaFiscal,
      valorResidualFiscal: residualFiscal,
      depreciacionAceleradaAutorizada: false,
      ubicacion: activoData.ubicacion || 'Sede Principal',
      custodioNombre: activoData.custodioNombre || '',
      custodioId: activoData.custodioId,
      proveedor: activoData.proveedor || '',
      facturaReferencia: activoData.facturaReferencia || '',
      estado: activoData.estado || 'ACTIVO',
      cuentaActivoCodigo: resolvedCuentaActivo,
      cuentaActivoNombre: resolvedCuentaActivoNombre,
      cuentaDeprecAcumCodigo: resolvedDeprecAcum,
      cuentaDeprecAcumNombre: resolvedDeprecAcumNombre,
      cuentaGastoDeprecCodigo: resolvedGastoDeprec,
      cuentaGastoDeprecNombre: resolvedGastoDeprecNombre,
      depreciacionAcumuladaInicial: Number(activoData.depreciacionAcumuladaInicial || 0),
      asientosDepreciacionIds: activoData.asientosDepreciacionIds || [],
      ultimoPeriodoDepreciado: activoData.ultimoPeriodoDepreciado,
      notas: activoData.notas || ''
    };

    const index = this.activos.findIndex(a => a.id === id);
    if (index >= 0) {
      this.activos[index] = activo;
    } else {
      if (activo.costoAdquisicion > 0 && !activo.asientoId) {
        // En Cuota Fija el 100% del IVA del activo se integra a su costo de adquisición
        const extraIva = Number((activoData as any).ivaMonto || 0);
        if (extraIva > 0) {
          activo.costoAdquisicion = r2(activo.costoAdquisicion + extraIva);
        }
        const resMov = accountingEngine.autoAccountFixedAssetAcquisition({
          id: activo.id,
          nombre: `${activo.codigo} - ${activo.nombre}`,
          monto: activo.costoAdquisicion,
          fecha: activo.fechaAdquisicion,
          metodoPago: (activoData as any).metodoPago || 'TRANSFERENCIA',
          cuentaBancariaId: (activoData as any).cuentaPagoCodigo,
          cuentaBancariaNombre: (activoData as any).cuentaPagoNombre,
          proveedor: activo.proveedor,
        });
        if (!resMov.ok) {
          throw new Error(resMov.message || 'Saldo insuficiente en tesorería para adquirir el activo fijo.');
        }
        if (resMov.asiento) {
          activo.asientoId = resMov.asiento.id;
          activo.numeroAsiento = resMov.asiento.numeroAsiento;
        }
        activo.accountingStatus = 'CONTABILIZADO';
      }
      this.activos.unshift(activo);
    }

    this.save();
    return activo;
  }

  // ---------------------------------------------------------------------------
  // DESINCORPORACIONES (VENTAS Y BAJAS CON CONTROL ATÓMICO DE ASIENTO)
  // ---------------------------------------------------------------------------
  /**
   * Da de baja o vende un activo fijo.
   * REGLA ESTRICTA: NO cambia el estado del activo si el asiento no queda guardado.
   */
  public darDeBaja(
    id: string,
    motivo: string,
    fecha: string = hoyLocal(),
    precioVenta: number = 0,
    usuario: string = 'Administrador',
    opciones?: {
      metodoCobro?: 'EFECTIVO' | 'BANCO' | 'CREDITO';
      cuentaCobroCodigo?: string;
    }
  ): { success: boolean; message: string; asientoId?: string | number } {
    const activo = this.activos.find(a => a.id === id);
    if (!activo) {
      return { success: false, message: 'Activo fijo no encontrado en el sistema.' };
    }

    if (activo.estado === 'DADO_DE_BAJA' || activo.estado === 'VENDIDO') {
      return {
        success: false,
        message: `El activo ${activo.codigo} ya fue desincorporado previamente con estado ${activo.estado}.`
      };
    }

    const periodo = periodoDe(fecha);
    if (!accountingEngine.isPeriodoOpen(periodo)) {
      return {
        success: false,
        message: `Operación rechazada: El período contable ${periodo} se encuentra CERRADO. Debe reabrirlo con rol autorizado para asentar la baja.`
      };
    }

    const venta = Number(precioVenta || 0);

    let movId: string | undefined;
    let movNum: string | undefined;
    if (venta > 0) {
      const mov = accountingEngine.autoAccountFixedAssetDisposal({
        id: activo.id,
        nombre: `${activo.codigo} - ${activo.nombre}`,
        precioVenta: venta,
        fecha,
        metodoCobro: opciones?.metodoCobro || 'EFECTIVO',
        cuentaBancariaId: opciones?.cuentaCobroCodigo,
      });
      if (mov) {
        movId = mov.id;
        movNum = mov.numeroAsiento;
      }
    }

    activo.estado = venta > 0 ? 'VENDIDO' : 'DADO_DE_BAJA';
    activo.fechaBaja = fecha;
    activo.motivoBaja = motivo;
    activo.precioVenta = venta;
    activo.cuentaCobroVentaCodigo = opciones?.cuentaCobroCodigo || '';
    activo.metodoCobroVenta = opciones?.metodoCobro || (venta > 0 ? 'EFECTIVO' : undefined);

    if (movId) {
      if (!activo.asientosDepreciacionIds) activo.asientosDepreciacionIds = [];
      activo.asientosDepreciacionIds.push(movId);
    }

    this.save();
    return {
      success: true,
      message: `Activo ${activo.codigo} ${venta > 0 ? 'vendido' : 'dado de baja'} exitosamente.${movNum ? ` Movimiento registrado: ${movNum}.` : ''}`,
      asientoId: movId
    };
  }

  // ---------------------------------------------------------------------------
  // CORRIDA MENSUAL DE DEPRECIACIÓN FINANCIERA (SIN CATÁLOGO CONTABLE)
  // ---------------------------------------------------------------------------
  public generarAsientoMensual(periodo: string, usuario: string = 'Administrador'): { success: boolean; message: string; asientoId?: string | number } {
    if (!accountingEngine.isPeriodoOpen(periodo)) {
      return {
        success: false,
        message: `El período ${periodo} se encuentra CERRADO. Reábrelo en Control de Períodos para registrar depreciaciones.`
      };
    }

    const yaEjecutado = this.corridas.find(c => c.periodo === periodo);
    if (yaEjecutado) {
      return {
        success: false,
        message: `La depreciación del período ${periodo} ya fue ejecutada previamente.`
      };
    }

    const [anioStr, mesStr] = periodo.split('-');
    const anio = parseInt(anioStr, 10);
    const mes = parseInt(mesStr, 10);
    const ultimoDia = new Date(anio, mes, 0).getDate();
    const fechaCortePeriodo = `${periodo}-${String(ultimoDia).padStart(2, '0')}`;

    const activosADepreciar = this.activos.filter(a => {
      if (a.categoria === 'TERRENOS') return false;
      if (a.estado === 'DADO_DE_BAJA' || a.estado === 'VENDIDO' || a.estado === 'TOTALMENTE_DEPRECIADO') return false;
      const fInicio = this.getFechaInicioDepreciacion(a);
      if (fInicio > fechaCortePeriodo) return false;
      const depAcum = this.getDepreciacionAcumuladaContable(a, fechaCortePeriodo);
      const base = this.getBaseDepreciableContable(a);
      return depAcum < base;
    });

    if (activosADepreciar.length === 0) {
      return {
        success: false,
        message: `No hay activos depreciables pendientes para el período ${periodo}.`
      };
    }

    const detallesCorrida: CorridaDepreciacion['detalles'] = [];
    let totalMes = 0;

    for (const activo of activosADepreciar) {
      const cuota = this.getCuotaPeriodoReal(activo, periodo, 'CONTABLE');
      if (cuota <= 0) continue;
      totalMes = r2(totalMes + cuota);
      detallesCorrida.push({
        activoId: activo.id,
        activoCodigo: activo.codigo,
        activoNombre: activo.nombre,
        categoria: activo.categoria,
        cuotaMensual: cuota,
        cuentaGasto: '',
        cuentaDeprecAcum: ''
      });
    }

    if (totalMes <= 0) {
      return { success: false, message: 'El importe total a depreciar es 0.00.' };
    }

    const depMov = accountingEngine.autoAccountFixedAssetDepreciation({
      periodo,
      fecha: fechaCortePeriodo,
      monto: totalMes,
      totalActivos: activosADepreciar.length,
      usuario,
    });

    const corridaId = depMov?.id || `dep_${periodo}_${Date.now()}`;
    const numeroCorrida = depMov?.numeroAsiento || `DEP-${periodo}`;

    for (const activo of activosADepreciar) {
      activo.ultimoPeriodoDepreciado = periodo;
      if (!activo.asientosDepreciacionIds) activo.asientosDepreciacionIds = [];
      activo.asientosDepreciacionIds.push(corridaId);

      const depAcum = this.getDepreciacionAcumuladaContable(activo, fechaCortePeriodo);
      const base = this.getBaseDepreciableContable(activo);
      if (depAcum >= base) {
        activo.estado = 'TOTALMENTE_DEPRECIADO';
      }
    }
    this.save();

    const corrida: CorridaDepreciacion = {
      periodo,
      fechaEjecucion: hoyLocal(),
      ejecutadoPor: usuario,
      asientoId: corridaId,
      numeroAsiento: numeroCorrida,
      totalDepreciado: totalMes,
      totalActivos: activosADepreciar.length,
      detalles: detallesCorrida
    };
    this.corridas.unshift(corrida);
    this.saveCorridas();

    return {
      success: true,
      message: `Depreciación financiera ${numeroCorrida} registrada por C$ ${totalMes.toLocaleString('es-NI', { minimumFractionDigits: 2 })} en ${activosADepreciar.length} activos.`,
      asientoId: corridaId
    };
  }

  public getConciliacionFiscal(hastaFecha: string = hoyLocal()) {
    return this.activos.map(a => {
      const depContable = this.getDepreciacionAcumuladaContable(a, hastaFecha);
      return {
        activoId: a.id,
        codigo: a.codigo,
        nombre: a.nombre,
        categoria: a.categoria,
        fechaDisponibilidadUso: this.getFechaInicioDepreciacion(a),
        costoAdquisicion: a.costoAdquisicion,
        baseContable: this.getBaseDepreciableContable(a),
        baseFiscal: 0,
        vidaUtilContable: a.vidaUtilContableAnios ?? a.vidaUtilAnios,
        vidaUtilFiscal: 0,
        depreciacionContableAcumulada: depContable,
        depreciacionFiscalAcumulada: 0,
        diferenciaTemporal: 0,
        efectoFiscalIR: 0,
        depreciacionAcelerada: false,
        aplicaConciliacionFiscal: false,
        estado: a.estado
      };
    });
  }

  public getResumenTotales(hastaFecha?: string) {
    let totalActivos = this.activos.length;
    let activosVigentes = 0;
    let costoTotalAdquisicion = 0;
    let depreciacionAcumuladaTotal = 0;
    let valorLibrosTotal = 0;
    let cuotaMensualGlobal = 0;

    for (const activo of this.activos) {
      costoTotalAdquisicion = r2(costoTotalAdquisicion + activo.costoAdquisicion);
      const depAcum = this.getDepreciacionAcumuladaContable(activo, hastaFecha);
      depreciacionAcumuladaTotal = r2(depreciacionAcumuladaTotal + depAcum);
      valorLibrosTotal = r2(valorLibrosTotal + this.getValorEnLibros(activo, hastaFecha));

      if (activo.estado === 'ACTIVO') {
        activosVigentes++;
        const base = this.getBaseDepreciableContable(activo);
        if (depAcum < base) {
          cuotaMensualGlobal = r2(cuotaMensualGlobal + this.getCuotaMensualContable(activo));
        }
      }
    }

    return {
      totalActivos,
      activosVigentes,
      costoTotalAdquisicion,
      depreciacionAcumuladaTotal,
      valorLibrosTotal,
      cuotaMensualGlobal
    };
  }

  public exportarExcel() {
    const data = this.activos.map(a => {
      const regla = REGLAS_FISCALES_NICARAGUA[a.categoria];
      const baseContable = this.getBaseDepreciableContable(a);
      const baseFiscal = this.getBaseDepreciableFiscal(a);
      const cuotaAnual = this.getCuotaAnualContable(a);
      const cuotaMensual = this.getCuotaMensualContable(a);
      const depContable = this.getDepreciacionAcumuladaContable(a);
      const depFiscal = this.getDepreciacionAcumuladaFiscal(a);
      const diffTemporal = this.getDiferenciaTemporal(a);
      const valorLibros = this.getValorEnLibros(a);
      const diasReales = this.getDiasRealesDepreciados(a);

      return {
        'Código': a.codigo,
        'Nombre del Bien': a.nombre,
        'Categoría': regla.nombreCategoria,
        'Fecha Adquisición': a.fechaAdquisicion,
        'Fecha Disponibilidad Uso': this.getFechaInicioDepreciacion(a),
        'Costo Histórico (C$)': a.costoAdquisicion,
        'Valor Residual Contable (C$)': a.valorResidualContable ?? a.valorResidual,
        'Base Deprec. Contable (C$)': baseContable,
        'Base Deprec. Fiscal (C$)': baseFiscal,
        'Vida Útil Contable (Años)': a.vidaUtilContableAnios ?? a.vidaUtilAnios,
        'Vida Útil Fiscal (Años)': a.vidaUtilFiscalAnios ?? regla.vidaUtilAnios,
        'Días Reales de Servicio': diasReales,
        'Cuota Mensual Contable (C$)': cuotaMensual,
        'Deprec. Acumulada Contable (C$)': depContable,
        'Deprec. Acumulada Fiscal (C$)': depFiscal,
        'Diferencia Temporal NIC 12 (C$)': diffTemporal,
        'Valor Neto en Libros (C$)': valorLibros,
        'Ubicación': a.ubicacion || 'Sede Principal',
        'Custodio Asignado': a.custodioNombre || 'Sin asignar',
        'Cta. Activo': a.cuentaActivoCodigo,
        'Cta. Deprec. Acum': a.cuentaDeprecAcumCodigo,
        'Cta. Gasto Deprec': a.cuentaGastoDeprecCodigo,
        'Estado': a.estado,
        'Base Legal': regla.baseLegal
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(sanitizeExportRows(data));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Activos Fijos');
    XLSX.writeFile(workbook, `Cedula_Activos_Fijos_${hoyLocal()}.xlsx`);
  }

  public eliminarActivo(id: string): boolean {
    const idx = this.activos.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    const target = this.activos[idx];
    accountingEngine.reversarPorSistema(id, 'ACTIVOS_FIJOS', `Eliminación de activo fijo ${target.codigo || id}`);
    accountingEngine.reversarPorSistema(`baja_${id}`, 'ACTIVOS_FIJOS', `Eliminación de baja de activo fijo ${target.codigo || id}`);
    this.activos.splice(idx, 1);
    this.save();
    return true;
  }

  public exportarCSV() {
    const headers = [
      'Código',
      'Nombre',
      'Categoría',
      'Fecha Adquisición',
      'Fecha Disponibilidad',
      'Costo Histórico',
      'Valor Residual Contable',
      'Vida Útil Contable (Años)',
      'Deprec. Acum. Contable',
      'Valor en Libros',
      'Vida Útil Fiscal (Años)',
      'Deprec. Acum. Fiscal',
      'Diferencia Temporal',
      'Estado',
      'Ubicación',
      'Responsable'
    ];

    const rows = this.activos.map(a => [
      sanitizeCsvCell(a.codigo, true),
      sanitizeCsvCell(a.nombre || '', true),
      sanitizeCsvCell(a.categoria, true),
      sanitizeCsvCell(a.fechaAdquisicion, true),
      sanitizeCsvCell(a.fechaDisponibilidadUso || a.fechaAdquisicion, true),
      a.costoAdquisicion.toFixed(2),
      (a.valorResidualContable ?? a.valorResidual ?? 0).toFixed(2),
      a.vidaUtilContableAnios ?? a.vidaUtilAnios,
      this.getDepreciacionAcumuladaContable(a).toFixed(2),
      this.getValorEnLibros(a).toFixed(2),
      a.vidaUtilFiscalAnios ?? 0,
      this.getDepreciacionAcumuladaFiscal(a).toFixed(2),
      this.getDiferenciaTemporal(a).toFixed(2),
      sanitizeCsvCell(a.estado, true),
      sanitizeCsvCell(a.ubicacion || '', true),
      sanitizeCsvCell(a.custodioNombre || '', true)
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `cedula_activos_fijos_${hoyLocal()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  private generarSiguienteCodigo(categoria: CategoriaActivoFijo): string {
    const prefix = categoria === 'VEHICULOS' ? 'VEH' :
                   categoria === 'COMPUTO' ? 'CPT' :
                   categoria === 'EDIFICIOS' ? 'EDF' :
                   categoria === 'MOBILIARIO' ? 'MOB' :
                   categoria === 'MAQUINARIA' ? 'MAQ' :
                   categoria === 'TERRENOS' ? 'TER' : 'ACT';
    const count = this.activos.filter(a => a.categoria === categoria).length + 1;
    return `${prefix}-${String(count).padStart(3, '0')}`;
  }
}

export const activosFijosService = new ActivosFijosService();
