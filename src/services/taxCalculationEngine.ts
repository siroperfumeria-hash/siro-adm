/**
 * MOTOR DE CÁLCULO TRIBUTARIO EXCLUSIVO — RÉGIMEN SIMPLIFICADO DE CUOTA FIJA (NICARAGUA)
 * Marco Legal: Ley N.° 822 (Arts. 245–259), Plan de Arbitrios Municipal (Decreto N.° 455),
 * Decreto N.° 974 (INSS) y Ley de INATEC.
 *
 * Reglas operativas activas en esta Versión 1:
 * - Régimen exclusivo: CUOTA_FIJA (cero IVA débito/crédito, cero PMD/Anticipo IR, cero retenciones emitidas en compras).
 * - Calcula Cuota Fija Mensual DGI con acreditación de Retenciones 2% IR sufridas en ventas y arrastre de saldo a favor.
 * - Calcula Impuesto Municipal (IMI 1% sobre ingresos brutos o Cuota Fija Municipal) con acreditación de Retenciones 1% IMI sufridas.
 * - Calcula obligaciones laborales (INSS Laboral/Patronal e INATEC) cuando existan planillas activas.
 */

import {
  AlertaExclusionCuotaFija,
  BorradorLiquidacionFiscal,
  ConciliacionTributariaPeriodo,
  CreditDebitNote,
  DetalleObligacionFiscal,
  Empleado,
  Gasto,
  Invoice,
  ParametroFiscalOficial,
  PerfilContribuyente,
  Planilla,
  Purchase,
  RetencionFiscal,
} from '../types';
import { TOPES_LEGALES_CUOTA_FIJA, validarPersonaJuridicaCuotaFija } from '../lib/fiscalConfig';

export const CATALOGO_PARAMETROS_OFICIALES_NICARAGUA: ParametroFiscalOficial[] = [
  {
    id: 'dgi_cuota_fija_ley',
    codigo: 'DGI_CUOTA_FIJA',
    nombre: 'Régimen Simplificado de Cuota Fija (DGI)',
    entidad: 'DGI',
    fuenteOficial: 'Ley N.° 822 Arts. 245–259 (Ley de Concertación Tributaria)',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '2013-01-01',
    valor: 'Tarifa según Constancia DGI',
    unidad: 'TEXTO',
    descripcion: 'Cuota mensual única que consolida IVA e IR para Personas Naturales con ingresos dentro de los topes de ley.',
    aplicaA: 'Contribuyentes de Cuota Fija',
    esEditable: false,
  },
  {
    id: 'dgi_ret_sufrida_ir_2',
    codigo: 'DGI_RET_IR_SUFRIDA_2',
    nombre: 'Retención 2% IR Sufrida en Ventas a Régimen General',
    entidad: 'DGI',
    fuenteOficial: 'Ley N.° 822 Art. 255 y Art. 44 RLCT',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '2013-01-01',
    valor: 2.0,
    unidad: 'PORCENTAJE',
    descripcion: 'Crédito fiscal acreditable contra la Cuota Fija Mensual DGI con respaldo de constancia oficial.',
    aplicaA: 'Ventas >= C$ 1,000 a clientes de Régimen General',
    esEditable: false,
  },
  {
    id: 'alc_imi_1',
    codigo: 'ALC_IMI_1',
    nombre: 'Impuesto Municipal sobre Ingresos (IMI)',
    entidad: 'ALCALDIA',
    fuenteOficial: 'Decreto N.° 455 Art. 11 / Plan de Arbitrios Municipal',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '1989-07-05',
    valor: 1.0,
    unidad: 'PORCENTAJE',
    descripcion: '1% mensual sobre ingresos brutos o cuota fija municipal según alcaldía.',
    aplicaA: 'Ingresos brutos mensuales del municipio',
    esEditable: true,
  },
  {
    id: 'alc_ret_sufrida_imi_1',
    codigo: 'ALC_RET_IMI_SUFRIDA_1',
    nombre: 'Retención 1% IMI Sufrida en Ventas',
    entidad: 'ALCALDIA',
    fuenteOficial: 'Plan de Arbitrios Municipal',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '1989-07-05',
    valor: 1.0,
    unidad: 'PORCENTAJE',
    descripcion: 'Crédito acreditable contra el IMI mensual a pagar a la Alcaldía.',
    aplicaA: 'Ventas a clientes retenedores municipales',
    esEditable: false,
  },
  {
    id: 'inss_laboral',
    codigo: 'INSS_LABORAL',
    nombre: 'Aporte Laboral INSS',
    entidad: 'INSS',
    fuenteOficial: 'Decreto N.° 974 y Reforma 06-2019',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '2019-02-01',
    valor: 7.0,
    unidad: 'PORCENTAJE',
    descripcion: 'Retención laboral obligatoria sobre salario ordinario mensual.',
    aplicaA: 'Planilla activa (si tiene empleados)',
    esEditable: false,
  },
  {
    id: 'inss_patronal',
    codigo: 'INSS_PATRONAL_PYME',
    nombre: 'Aporte Patronal INSS (< 50 trabajadores)',
    entidad: 'INSS',
    fuenteOficial: 'Decreto N.° 06-2019',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '2019-02-01',
    valor: 21.5,
    unidad: 'PORCENTAJE',
    descripcion: 'Aporte patronal de seguridad social para negocios con menos de 50 trabajadores.',
    aplicaA: 'Planilla activa (si tiene empleados)',
    esEditable: false,
  },
  {
    id: 'inatec_patronal',
    codigo: 'INATEC_PATRONAL',
    nombre: 'Aporte Patronal INATEC',
    entidad: 'INATEC',
    fuenteOficial: 'Ley Orgánica de INATEC',
    fechaConsulta: '2026-01-01',
    fechaVigenciaInicio: '1991-01-01',
    valor: 2.0,
    unidad: 'PORCENTAJE',
    descripcion: 'Contribución patronal del 2% sobre planilla bruta mensual.',
    aplicaA: 'Planilla activa (si tiene empleados)',
    esEditable: false,
  },
];

export const DEFAULT_PERFIL_CONTRIBUYENTE: PerfilContribuyente = {
  razonSocial: 'MI NEGOCIO CUOTA FIJA',
  nombreComercial: 'MI NEGOCIO',
  ruc: '',
  regimen: 'CUOTA_FIJA',
  tipoContribuyente: 'PEQUENO_MEDIANO',
  sectorEconomico: 'COMERCIO',
  actividadEconomica: 'Comercio al por menor — Régimen Simplificado de Cuota Fija',
  municipio: 'Managua',
  departamento: 'Managua',
  esAgenteRetencionDgi: false,
  esAgenteRetencionAlcaldia: false,
  sujetoAPagoMinimoDefinitivo: false,
  tasaAnticipoPropioIr: 0,
  tasaImiPropia: 0.01,
  sujetoAIsc: false,
  tasaIsc: 0,
  categoriaEmpresaInss: 'HASTA_50_TRABAJADORES',
  tasaInssPatronal: 0.215,
  saldoAFavorIvaAnterior: 0,
  saldoAFavorIrAnterior: 0,
  saldoAFavorImiAnterior: 0,
  cuotaFijaMensualDGI: 0,
  regimenMunicipal: 'IMI_1_PORCIENTO',
  cuotaFijaMunicipal: 0,
  tipoPersona: 'PERSONA_NATURAL',
  ultimaActualizacion: new Date().toISOString(),
  actualizadoPor: 'Administrador',
};

function r2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export class TaxCalculationEngine {
  private perfil: PerfilContribuyente;
  private parametros: ParametroFiscalOficial[];
  private borradores: BorradorLiquidacionFiscal[] = [];

  constructor() {
    this.perfil = { ...DEFAULT_PERFIL_CONTRIBUYENTE };
    this.parametros = [...CATALOGO_PARAMETROS_OFICIALES_NICARAGUA];
    this.loadFromStorage();
  }

  private loadFromStorage() {
    try {
      if (typeof localStorage === 'undefined') return;
      const savedPerfil = localStorage.getItem('erp_perfil_contribuyente');
      if (savedPerfil) {
        this.perfil = {
          ...this.perfil,
          ...JSON.parse(savedPerfil),
          regimen: 'CUOTA_FIJA',
          esAgenteRetencionDgi: false,
          esAgenteRetencionAlcaldia: false,
          sujetoAPagoMinimoDefinitivo: false,
          tasaAnticipoPropioIr: 0,
        };
      }
      const savedBorradores = localStorage.getItem('erp_borradores_fiscales');
      if (savedBorradores) {
        const parsedB = JSON.parse(savedBorradores);
        if (Array.isArray(parsedB)) this.borradores = parsedB;
      }
    } catch {}
  }

  private saveToStorage() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem('erp_perfil_contribuyente', JSON.stringify(this.perfil));
      localStorage.setItem('erp_borradores_fiscales', JSON.stringify(this.borradores));
    } catch {}
  }

  public getPerfil(): PerfilContribuyente {
    return { ...this.perfil, regimen: 'CUOTA_FIJA' };
  }

  public setPerfil(nuevoPerfil: Partial<PerfilContribuyente>): PerfilContribuyente {
    const catInss = nuevoPerfil.categoriaEmpresaInss ?? this.perfil.categoriaEmpresaInss;
    const tasaInssPatronal = catInss === 'MAS_50_TRABAJADORES' ? 0.225 : 0.215;

    this.perfil = {
      ...this.perfil,
      ...nuevoPerfil,
      regimen: 'CUOTA_FIJA',
      tipoContribuyente: 'PEQUENO_MEDIANO',
      esAgenteRetencionDgi: false,
      esAgenteRetencionAlcaldia: false,
      sujetoAPagoMinimoDefinitivo: false,
      tasaAnticipoPropioIr: 0,
      tasaInssPatronal,
      ultimaActualizacion: new Date().toISOString(),
    };
    this.saveToStorage();
    return this.getPerfil();
  }

  public getParametros(): ParametroFiscalOficial[] {
    return this.parametros.map((p) => ({ ...p }));
  }

  public getBorradores(): BorradorLiquidacionFiscal[] {
    return [...this.borradores];
  }

  public guardarBorrador(borrador: BorradorLiquidacionFiscal): void {
    const idx = this.borradores.findIndex((b) => b.periodo === borrador.periodo);
    if (idx >= 0) {
      this.borradores[idx] = borrador;
    } else {
      this.borradores.unshift(borrador);
    }
    this.saveToStorage();
  }

  /**
   * Evaluación discreta de referencia de topes legales de Cuota Fija (Ley N.° 822 Art. 245 y Art. 253).
   */
  public evaluarTopesCuotaFija(params: {
    periodo: string;
    ventasPeriodo: number;
    ventasTodas?: Invoice[];
    inventarioAlCosto?: number;
    perfil?: PerfilContribuyente;
  }): AlertaExclusionCuotaFija[] {
    const alertas: AlertaExclusionCuotaFija[] = [];
    const ventasMes = r2(params.ventasPeriodo || 0);
    const invCosto = r2(params.inventarioAlCosto || 0);

    if (ventasMes > TOPES_LEGALES_CUOTA_FIJA.VENTAS_MENSUALES_MAX) {
      const tope = TOPES_LEGALES_CUOTA_FIJA.VENTAS_MENSUALES_MAX;
      alertas.push({
        codigo: 'TOPE_VENTAS_MENSUAL',
        severidad: 'CRITICA',
        criterio: 'VENTAS_MES',
        valorActual: ventasMes,
        topeLegal: tope,
        porcentajeUso: r2((ventasMes / tope) * 100),
        mensaje: `Ingresos del mes (C$ ${ventasMes.toLocaleString('es-NI', { minimumFractionDigits: 2 })}) superan la referencia mensual de C$ 100,000.00.`,
        baseLegal: 'Ley N.° 822 Art. 245',
      });
    }

    if (invCosto > TOPES_LEGALES_CUOTA_FIJA.INVENTARIO_MAX) {
      const tope = TOPES_LEGALES_CUOTA_FIJA.INVENTARIO_MAX;
      alertas.push({
        codigo: 'TOPE_INVENTARIO_CRITICO',
        severidad: 'CRITICA',
        criterio: 'INVENTARIO',
        valorActual: invCosto,
        topeLegal: tope,
        porcentajeUso: r2((invCosto / tope) * 100),
        mensaje: `Inventario al costo (C$ ${invCosto.toLocaleString('es-NI', { minimumFractionDigits: 2 })}) supera la referencia legal de C$ 500,000.00.`,
        baseLegal: 'Ley N.° 822 Art. 245',
      });
    }

    if (params.perfil) {
      const checkPJ = validarPersonaJuridicaCuotaFija(params.perfil);
      if (checkPJ.esIncompatible && checkPJ.advertencia) {
        alertas.push({
          codigo: 'PERSONA_JURIDICA_NO_ELEGIBLE',
          severidad: 'PREVENTIVA',
          criterio: 'PERSONA_JURIDICA',
          valorActual: 1,
          topeLegal: 0,
          porcentajeUso: 100,
          mensaje: checkPJ.advertencia,
          baseLegal: 'Ley N.° 822 Art. 249',
        });
      }
    }

    return alertas;
  }

  /**
   * Calcula el borrador mensual de obligaciones fiscales para Cuota Fija.
   */
  public calcularBorradorLiquidacion(params: {
    periodo: string;
    ventas: Invoice[];
    compras: Purchase[];
    gastos?: Gasto[];
    retenciones?: RetencionFiscal[];
    notasCreditoDebito?: CreditDebitNote[];
    planillas?: Planilla[];
    empleados?: Empleado[];
    perfilOverride?: PerfilContribuyente;
    inventarioAlCosto?: number;
    generadoPor?: string;
  }): BorradorLiquidacionFiscal {
    const {
      periodo,
      ventas = [],
      compras = [],
      gastos = [],
      retenciones = [],
      notasCreditoDebito = [],
      planillas = [],
      perfilOverride,
      inventarioAlCosto = 0,
      generadoPor = 'Sistema',
    } = params;

    const perfilActivo: PerfilContribuyente = {
      ...this.perfil,
      ...(perfilOverride || {}),
      regimen: 'CUOTA_FIJA',
      esAgenteRetencionDgi: false,
      esAgenteRetencionAlcaldia: false,
      sujetoAPagoMinimoDefinitivo: false,
      tasaAnticipoPropioIr: 0,
    };

    // Sincronizar cuotaFijaMensualDGI y regimenMunicipal desde Parámetros Generales si existen
    if (typeof localStorage !== 'undefined') {
      try {
        const pgRaw = localStorage.getItem('erp_parametros_generales');
        if (pgRaw) {
          const pg = JSON.parse(pgRaw);
          if (perfilOverride?.cuotaFijaMensualDGI === undefined && pg?.cuotaFijaMensualDGI !== undefined) {
            perfilActivo.cuotaFijaMensualDGI = Number(pg.cuotaFijaMensualDGI || 0);
          }
          if (perfilOverride?.regimenMunicipal === undefined && pg?.regimenMunicipal) {
            perfilActivo.regimenMunicipal = pg.regimenMunicipal;
          }
          if (perfilOverride?.cuotaFijaMunicipal === undefined && pg?.cuotaFijaMunicipal !== undefined) {
            perfilActivo.cuotaFijaMunicipal = Number(pg.cuotaFijaMunicipal || 0);
          }
          if (pg?.municipioFiscal && !perfilOverride?.municipio) {
            perfilActivo.municipio = pg.municipioFiscal;
          }
        }
      } catch {}
    }

    // 1. Ventas válidas del período (siempre sin IVA en Cuota Fija)
    let documentosExcluidosCount = 0;
    const ventasValidas = ventas.filter((v) => {
      if (!v || !String(v.date || '').startsWith(periodo)) return false;
      if (v.documentType === 'proforma') {
        documentosExcluidosCount += 1;
        return false;
      }
      const st = String(v.status || '').toLowerCase();
      if (['anulada', 'anulado', 'reembolsada', 'reembolsado', 'borrador'].includes(st)) {
        documentosExcluidosCount += 1;
        return false;
      }
      return true;
    });

    let totalVentasBrutas = r2(
      ventasValidas.reduce((sum, v) => sum + Number(v.total !== undefined ? v.total : v.subtotal || 0), 0)
    );

    // Ajustes por Notas de Crédito / Débito del período
    let ajusteNcVentas = 0;
    let ajusteNdVentas = 0;
    notasCreditoDebito.forEach((nc) => {
      if (!nc || !String(nc.date || '').startsWith(periodo) || nc.status === 'anulada') return;
      const monto = r2(Number(nc.total || nc.subtotal || 0));
      if (nc.type === 'credito') {
        ajusteNcVentas = r2(ajusteNcVentas + monto);
      } else if (nc.type === 'debito') {
        ajusteNdVentas = r2(ajusteNdVentas + monto);
      }
    });
    totalVentasBrutas = r2(Math.max(0, totalVentasBrutas - ajusteNcVentas + ajusteNdVentas));

    // 2. Compras válidas del período (100% IVA absorbido al costo)
    const comprasValidas = compras.filter((c) => {
      if (!c || !String(c.date || '').startsWith(periodo)) return false;
      const st = String((c as any).status || '').toLowerCase();
      return !['anulada', 'anulado', 'borrador'].includes(st);
    });
    const totalComprasBrutas = r2(
      comprasValidas.reduce((sum, c) => sum + Number(c.total !== undefined ? c.total : c.subtotal || 0), 0)
    );

    // 3. Retenciones SUFRIDAS en ventas (2% IR DGI y 1% IMI Alcaldía) sin duplicar
    let retencionesIrSufridasVentas = 0;
    let retencionesImiSufridasVentas = 0;
    const facturaIdsConRet = new Set<string>();

    retenciones.forEach((r) => {
      if (!r || !String(r.fecha || '').startsWith(periodo) || r.estado === 'anulada') return;
      const esEmitida =
        r.tipoRetencion === 'EMITIDA_A_PROVEEDOR' || (Boolean(r.compraId) && !r.facturaId && !r.clienteId);
      if (esEmitida) return;
      if (r.facturaId) facturaIdsConRet.add(String(r.facturaId));
      retencionesIrSufridasVentas = r2(retencionesIrSufridasVentas + Number(r.monto2Porciento || 0));
      retencionesImiSufridasVentas = r2(retencionesImiSufridasVentas + Number(r.monto1Porciento || 0));
    });

    ventasValidas.forEach((v) => {
      if (v.id && facturaIdsConRet.has(String(v.id))) return;
      const vTotal = Number(v.total !== undefined ? v.total : v.subtotal || 0);
      if (Number(v.retencion2Monto || 0) > 0) {
        retencionesIrSufridasVentas = r2(retencionesIrSufridasVentas + Number(v.retencion2Monto));
      } else if (v.applyRetencion2 && vTotal > 0) {
        retencionesIrSufridasVentas = r2(retencionesIrSufridasVentas + vTotal * 0.02);
      }
      if (Number(v.retencion1Monto || 0) > 0) {
        retencionesImiSufridasVentas = r2(retencionesImiSufridasVentas + Number(v.retencion1Monto));
      } else if (v.applyRetencion1 && vTotal > 0) {
        retencionesImiSufridasVentas = r2(retencionesImiSufridasVentas + vTotal * 0.01);
      }
    });

    // 4. Nómina / Seguridad Social del período (si existen planillas)
    const planillasPeriodo = planillas.filter(
      (p) => p && String(p.periodo || '').startsWith(periodo) && String(p.estado || '').toLowerCase() !== 'anulada'
    );
    const totalSalariosNomina = r2(
      planillasPeriodo.reduce((s, p) => s + Number(p.totalBruto ?? p.totalRemuneraciones ?? 0), 0)
    );
    const inssLaboralNomina = r2(planillasPeriodo.reduce((s, p) => s + Number(p.totalInssLaboral || 0), 0));
    const inssPatronalNomina = r2(planillasPeriodo.reduce((s, p) => s + Number(p.totalInssPatronal || 0), 0));
    const inatecNomina = r2(planillasPeriodo.reduce((s, p) => s + Number(p.totalInatec || 0), 0));
    const irSalarialNomina = r2(
      planillasPeriodo.reduce((s, p) => s + Number(p.totalRetencionIR ?? p.retencionIR ?? p.irLaboral ?? 0), 0)
    );

    // 5. Obligaciones exclusivas de Cuota Fija
    const obligaciones: DetalleObligacionFiscal[] = [];

    // 5.1. Cuota Fija Mensual DGI
    const cuotaDgi = r2(Math.max(0, Number(perfilActivo.cuotaFijaMensualDGI ?? 0)));
    const saldoFavorIrAnt = r2(Math.max(0, Number(perfilActivo.saldoAFavorIrAnterior || 0)));
    const creditoIrAplicado = r2(Math.min(cuotaDgi, retencionesIrSufridasVentas));
    const remanenteDgiTrasRet = r2(Math.max(0, cuotaDgi - creditoIrAplicado));
    const saldoFavorIrAplicado = r2(Math.min(remanenteDgiTrasRet, saldoFavorIrAnt));
    const cuotaDgiNeta = r2(Math.max(0, remanenteDgiTrasRet - saldoFavorIrAplicado));
    const saldoFavorIrResultante = r2(
      Math.max(0, retencionesIrSufridasVentas - creditoIrAplicado + (saldoFavorIrAnt - saldoFavorIrAplicado))
    );

    obligaciones.push({
      codigo: 'DGI-CUOTA-FIJA',
      nombre: 'Cuota Fija Mensual Unificada (DGI)',
      entidad: 'DGI',
      baseImponible: totalVentasBrutas,
      tasaAplicada: 0,
      tasaPorcentajeTexto: 'Tarifa Constancia DGI',
      impuestoBruto: cuotaDgi,
      creditoRetencionAplicada: creditoIrAplicado,
      saldoFavorAnteriorAplicado: saldoFavorIrAplicado,
      saldoNetoAPagar: cuotaDgiNeta,
      saldoFavorResultante: saldoFavorIrResultante,
      formulaExplicativa: `Cuota Fija DGI C$ ${cuotaDgi.toFixed(2)} - Retenciones 2% IR acreditadas C$ ${creditoIrAplicado.toFixed(2)} - Saldo a Favor Ant. C$ ${saldoFavorIrAplicado.toFixed(2)} = Neto a pagar C$ ${cuotaDgiNeta.toFixed(2)}.`,
      baseLegal: 'Ley N.° 822 Arts. 245–258',
      cuentaContablePorPagar: '',
      esRetencionTerceros: false,
    });

    // 5.2. Impuesto Municipal (IMI 1% o Cuota Fija Municipal)
    const esCuotaMunicipal = perfilActivo.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL';
    const tasaImi = esCuotaMunicipal ? 0 : perfilActivo.tasaImiPropia || 0.01;
    const imiBruto = esCuotaMunicipal
      ? r2(Math.max(0, Number(perfilActivo.cuotaFijaMunicipal ?? 0)))
      : r2(totalVentasBrutas * tasaImi);
    const saldoFavorImiAnt = r2(Math.max(0, Number(perfilActivo.saldoAFavorImiAnterior || 0)));
    const creditoImiAplicado = r2(Math.min(imiBruto, retencionesImiSufridasVentas));
    const remanenteImiTrasRet = r2(Math.max(0, imiBruto - creditoImiAplicado));
    const saldoFavorImiAplicado = r2(Math.min(remanenteImiTrasRet, saldoFavorImiAnt));
    const imiNeto = r2(Math.max(0, remanenteImiTrasRet - saldoFavorImiAplicado));
    const saldoFavorImiResultante = r2(
      Math.max(0, retencionesImiSufridasVentas - creditoImiAplicado + (saldoFavorImiAnt - saldoFavorImiAplicado))
    );

    obligaciones.push({
      codigo: 'ALC-IMI-PROPIO',
      nombre: esCuotaMunicipal
        ? `Cuota Fija Municipal (Alcaldía de ${perfilActivo.municipio})`
        : `Impuesto Municipal sobre Ingresos (IMI ${(tasaImi * 100).toFixed(1)}% - Alcaldía de ${perfilActivo.municipio})`,
      entidad: 'ALCALDIA',
      baseImponible: totalVentasBrutas,
      tasaAplicada: tasaImi,
      tasaPorcentajeTexto: esCuotaMunicipal ? 'Cuota Fija Municipal' : `${(tasaImi * 100).toFixed(1)}%`,
      impuestoBruto: imiBruto,
      creditoRetencionAplicada: creditoImiAplicado,
      saldoFavorAnteriorAplicado: saldoFavorImiAplicado,
      saldoNetoAPagar: imiNeto,
      saldoFavorResultante: saldoFavorImiResultante,
      formulaExplicativa: esCuotaMunicipal
        ? `Cuota Fija Municipal C$ ${imiBruto.toFixed(2)} - Retenciones 1% IMI acreditadas C$ ${creditoImiAplicado.toFixed(2)} = Neto C$ ${imiNeto.toFixed(2)}.`
        : `Ingresos Brutos C$ ${totalVentasBrutas.toFixed(2)} × ${(tasaImi * 100).toFixed(1)}% = C$ ${imiBruto.toFixed(2)} - Retenciones 1% IMI acreditadas C$ ${creditoImiAplicado.toFixed(2)} = Neto C$ ${imiNeto.toFixed(2)}.`,
      baseLegal: 'Decreto N.° 455 Art. 11 / Plan de Arbitrios Municipal',
      cuentaContablePorPagar: '',
      esRetencionTerceros: false,
    });

    // 5.3. Obligaciones Laborales (solo si hay planillas en el período)
    if (inssLaboralNomina + inssPatronalNomina > 0) {
      const totalInss = r2(inssLaboralNomina + inssPatronalNomina);
      obligaciones.push({
        codigo: 'INSS-APORTES',
        nombre: 'Aportes INSS (Laboral 7% + Patronal)',
        entidad: 'INSS',
        baseImponible: totalSalariosNomina,
        tasaAplicada: r2(0.07 + perfilActivo.tasaInssPatronal),
        tasaPorcentajeTexto: `7.0% + ${(perfilActivo.tasaInssPatronal * 100).toFixed(1)}%`,
        impuestoBruto: totalInss,
        creditoRetencionAplicada: 0,
        saldoFavorAnteriorAplicado: 0,
        saldoNetoAPagar: totalInss,
        saldoFavorResultante: 0,
        formulaExplicativa: `INSS Laboral C$ ${inssLaboralNomina.toFixed(2)} + INSS Patronal C$ ${inssPatronalNomina.toFixed(2)}.`,
        baseLegal: 'Decreto N.° 974 y Decreto N.° 06-2019',
        cuentaContablePorPagar: '',
        esRetencionTerceros: false,
      });
    }

    if (inatecNomina > 0) {
      obligaciones.push({
        codigo: 'INATEC-2',
        nombre: 'Aporte Patronal INATEC (2%)',
        entidad: 'INATEC',
        baseImponible: totalSalariosNomina,
        tasaAplicada: 0.02,
        tasaPorcentajeTexto: '2.0%',
        impuestoBruto: inatecNomina,
        creditoRetencionAplicada: 0,
        saldoFavorAnteriorAplicado: 0,
        saldoNetoAPagar: inatecNomina,
        saldoFavorResultante: 0,
        formulaExplicativa: `Planilla Bruta C$ ${totalSalariosNomina.toFixed(2)} × 2% = C$ ${inatecNomina.toFixed(2)}.`,
        baseLegal: 'Ley Orgánica de INATEC',
        cuentaContablePorPagar: '',
        esRetencionTerceros: false,
      });
    }

    const totalBrutoDGI = cuotaDgi;
    const totalNetoDGI = cuotaDgiNeta;
    const totalBrutoAlcaldia = imiBruto;
    const totalNetoAlcaldia = imiNeto;
    const totalNominaSeguridadSocial = r2(inssLaboralNomina + inssPatronalNomina + inatecNomina);
    const granTotalNetoAPagar = r2(totalNetoDGI + totalNetoAlcaldia + totalNominaSeguridadSocial);
    const totalSaldosAFavorGenerados = r2(saldoFavorIrResultante + saldoFavorImiResultante);

    const conciliacion: ConciliacionTributariaPeriodo = {
      totalVentasBrutas,
      ventasGravadasIva: 0,
      ventasExentasIva: totalVentasBrutas,
      debitoFiscalIva: 0,
      ajusteNcVentas,
      ajusteNdVentas,
      totalComprasBrutas,
      comprasGravadasIva: 0,
      comprasExentasIva: totalComprasBrutas,
      creditoFiscalIvaCompras: 0,
      factorProrrateoIva: 0,
      creditoFiscalIvaAcreditable: 0,
      ajusteNcCompras: 0,
      ajusteNdCompras: 0,
      retencionesIrEmitidasCompras: 0,
      retencionesImiEmitidasCompras: 0,
      retencionesIrSufridasVentas,
      retencionesImiSufridasVentas,
      totalSalariosNomina,
      inssLaboralNomina,
      inssPatronalNomina,
      inatecNomina,
      irSalarialNomina,
      documentosValidosVentasCount: ventasValidas.length,
      documentosValidosComprasCount: comprasValidas.length,
      documentosValidosGastosCount: gastos.filter((g) => String(g.fecha || '').startsWith(periodo)).length,
      documentosExcluidosCount,
    };

    const alertasExclusionCuotaFija = this.evaluarTopesCuotaFija({
      periodo,
      ventasPeriodo: totalVentasBrutas,
      ventasTodas: ventas,
      inventarioAlCosto,
      perfil: perfilActivo,
    });

    return {
      id: `borrador_cf_${periodo}`,
      periodo,
      fechaGeneracion: new Date().toISOString(),
      generadoPor,
      perfilAplicado: perfilActivo,
      esBorradorPreliminar: true,
      advertenciaLegal:
        'Régimen Simplificado de Cuota Fija (Ley N.° 822 Arts. 245–259): Cálculo preliminar para control y entero mensual en DGI y Alcaldía.',
      obligaciones,
      totalBrutoDGI,
      totalNetoDGI,
      totalBrutoAlcaldia,
      totalNetoAlcaldia,
      totalNominaSeguridadSocial,
      granTotalNetoAPagar,
      totalSaldosAFavorGenerados,
      conciliacion,
      alertasExclusionCuotaFija,
    };
  }
}

export const taxCalculationEngine = new TaxCalculationEngine();
