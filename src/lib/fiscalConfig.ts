/**
 * Configuración Fiscal Exclusiva — Régimen Simplificado de Cuota Fija (Nicaragua)
 * Ley N.° 822 (Ley de Concertación Tributaria, Arts. 245–259) y Plan de Arbitrios Municipal.
 *
 * Reglas operativas de esta Versión 1:
 * - No traslada IVA en ventas (IVA = 0% siempre) e incluye leyenda legal de Cuota Fija.
 * - Absorbe el 100% del IVA pagado en compras y gastos directamente en el costo.
 * - No actúa como agente retenedor en compras a proveedores (retenciones emitidas = 0).
 * - Registra y acredita retenciones sufridas en ventas (2% IR DGI y 1% IMI Alcaldía)
 *   contra la Cuota Fija Mensual DGI y el impuesto municipal, con arrastre de saldo a favor.
 * - Opera sin catálogo de cuentas ni mapeo de códigos contables.
 */

import { sanitizeCsvCell } from '../utils/sanitizeExport';
import type { RegimenFiscalERP, RegimenMunicipalCuotaFija } from '../types';

export type { RegimenFiscalERP, RegimenMunicipalCuotaFija };

export const CUOTA_FIJA_LEYENDA_LEGAL =
  'Contribuyente del Régimen Simplificado de Cuota Fija — No traslada IVA';

export const TOPES_LEGALES_CUOTA_FIJA = {
  VENTAS_MENSUALES_PREVENTIVO_80: 80000,
  VENTAS_MENSUALES_MAX: 100000,
  VENTAS_ANUALES_MAX: 1200000,
  INVENTARIO_MAX: 500000,
  INVENTARIO_PREVENTIVO_85: 425000,
} as const;

export function toRegimenFiscalERP(_raw?: unknown): RegimenFiscalERP {
  return 'CUOTA_FIJA';
}

export function validarPersonaJuridicaCuotaFija(raw: any): {
  esIncompatible: boolean;
  advertencia: string | null;
} {
  if (!raw || typeof raw !== 'object') {
    return { esIncompatible: false, advertencia: null };
  }
  const tipoPersonaNorm = String(raw?.tipoPersona || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const tipoContribNorm = String(raw?.tipoContribuyente || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const razon = String(raw?.razonSocial || raw?.nombreComercial || '').toUpperCase();
  const ruc = String(raw?.ruc || '').trim().toUpperCase();
  const isJuridica =
    tipoPersonaNorm.includes('juridica') ||
    tipoPersonaNorm === 'persona_juridica' ||
    tipoContribNorm.includes('juridica') ||
    /(?:^|\s)(S\.A\.|S\.\s*A\.|SOCIEDAD\s+ANONIMA|LTDA\.?|C\.I\.A\.|CIA\.?)(?:\s|$)/.test(razon) ||
    /^J\d{9,}/.test(ruc);

  if (isJuridica) {
    return {
      esIncompatible: true,
      advertencia:
        'Advertencia Legal (Ley N.° 822 Art. 249): El negocio aparece como Persona Jurídica (S.A.). El Régimen Simplificado de Cuota Fija en Nicaragua está reservado para Personas Naturales.',
    };
  }
  return { esIncompatible: false, advertencia: null };
}

export interface UnifiedFiscalConfig {
  jurisdiccion: 'Nicaragua';
  monedaPrincipal: 'NIO' | 'USD';
  regimenFiscal: 'CUOTA_FIJA';
  cuotaFijaMensualDGI: number;
  regimenMunicipal: RegimenMunicipalCuotaFija;
  cuotaFijaMunicipal: number;
  esAgenteRetenedorIR: false;
  desglosarIvaCompras: false;
  iva: {
    aplicar: false;
    tasa: 0;
    tasaPorcentaje: 0;
    nombre: 'IVA';
  };
  retenciones: {
    anticipoIrVentas: 0;
    retencionIrCompras: 0;
    retencionHonorarios: 0;
    tasaSufridaIrVentas: number; // 0.02 (2% IR sufrido en ventas a RG)
    tasaSufridaImiVentas: number; // 0.01 (1% IMI sufrido en ventas a RG)
    montoMinimoCompras: number;
  };
  alcaldia: {
    tasaImi: number; // 0.01 si IMI_1_PORCIENTO, 0 si CUOTA_FIJA_MUNICIPAL
    retencionImiCompras: 0;
    retencionImiVentas: number;
    montoMinimo: number;
    municipio: string;
  };
  nomina: {
    inssLaboral: number; // 0.07
    inssPatronal: number; // 0.215
    inatecPatronal: number; // 0.02
  };
  confirmacionLegalRequerida: boolean;
  notaFiscal: string;
}

export const DEFAULT_FISCAL_CONFIG: UnifiedFiscalConfig = {
  jurisdiccion: 'Nicaragua',
  monedaPrincipal: 'NIO',
  regimenFiscal: 'CUOTA_FIJA',
  cuotaFijaMensualDGI: 0,
  regimenMunicipal: 'IMI_1_PORCIENTO',
  cuotaFijaMunicipal: 0,
  esAgenteRetenedorIR: false,
  desglosarIvaCompras: false,
  iva: {
    aplicar: false,
    tasa: 0,
    tasaPorcentaje: 0,
    nombre: 'IVA',
  },
  retenciones: {
    anticipoIrVentas: 0,
    retencionIrCompras: 0,
    retencionHonorarios: 0,
    tasaSufridaIrVentas: 0.02,
    tasaSufridaImiVentas: 0.01,
    montoMinimoCompras: 1000,
  },
  alcaldia: {
    tasaImi: 0.01,
    retencionImiCompras: 0,
    retencionImiVentas: 0.01,
    montoMinimo: 1000,
    municipio: 'Managua',
  },
  nomina: {
    inssLaboral: 0.07,
    inssPatronal: 0.215,
    inatecPatronal: 0.02,
  },
  confirmacionLegalRequerida: true,
  notaFiscal:
    'Régimen Simplificado de Cuota Fija (Ley N.° 822 Arts. 245–259): No traslada IVA, absorbe IVA de compras al costo, no retiene en compras y acredita retenciones sufridas (2% IR y 1% IMI) contra Cuota Fija DGI e IMI Municipal.',
};

/**
 * Normaliza los parámetros generales hacia la configuración unificada de Cuota Fija.
 */
export function normalizeFiscalConfig(raw: any): UnifiedFiscalConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_FISCAL_CONFIG,
      iva: { ...DEFAULT_FISCAL_CONFIG.iva },
      retenciones: { ...DEFAULT_FISCAL_CONFIG.retenciones },
      alcaldia: { ...DEFAULT_FISCAL_CONFIG.alcaldia },
      nomina: { ...DEFAULT_FISCAL_CONFIG.nomina },
    };
  }

  let imiTasa = 0.01;
  if (raw.alcaldia && raw.alcaldia.tasaImi !== undefined) {
    const v = Number(raw.alcaldia.tasaImi);
    imiTasa = v >= 0.5 ? v / 100 : v;
  } else if (raw.tasaImiAlcaldia !== undefined) {
    const v = Number(raw.tasaImiAlcaldia);
    imiTasa = v >= 0.5 ? v / 100 : v;
  }
  if (isNaN(imiTasa) || imiTasa < 0 || imiTasa > 0.5) {
    imiTasa = 0.01;
  }

  const cuotaFijaMensualDGI = Math.max(
    0,
    Number(raw.cuotaFijaMensualDGI ?? raw.dgiContribuyente?.cuotaFijaMensualDGI ?? 0)
  );
  const regimenMunicipal: RegimenMunicipalCuotaFija =
    raw.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL' ||
    raw.municipalesConfig?.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL'
      ? 'CUOTA_FIJA_MUNICIPAL'
      : 'IMI_1_PORCIENTO';
  const cuotaFijaMunicipal = Math.max(
    0,
    Number(raw.cuotaFijaMunicipal ?? raw.municipalesConfig?.cuotaFijaMunicipal ?? 0)
  );

  const inssLabRaw = raw.inssLaboral !== undefined ? Number(raw.inssLaboral) : 7;
  const inssPatRaw = raw.inssPatronal !== undefined ? Number(raw.inssPatronal) : 21.5;
  const inatecRaw = raw.inatecPatronal !== undefined ? Number(raw.inatecPatronal) : 2;

  return {
    jurisdiccion: 'Nicaragua',
    monedaPrincipal: raw.monedaPrincipal === 'USD' ? 'USD' : 'NIO',
    regimenFiscal: 'CUOTA_FIJA',
    cuotaFijaMensualDGI,
    regimenMunicipal,
    cuotaFijaMunicipal,
    esAgenteRetenedorIR: false,
    desglosarIvaCompras: false,
    iva: {
      aplicar: false,
      tasa: 0,
      tasaPorcentaje: 0,
      nombre: 'IVA',
    },
    retenciones: {
      anticipoIrVentas: 0,
      retencionIrCompras: 0,
      retencionHonorarios: 0,
      tasaSufridaIrVentas: 0.02,
      tasaSufridaImiVentas: 0.01,
      montoMinimoCompras: Number(raw.montoMinimoRetencionCompras || 1000),
    },
    alcaldia: {
      tasaImi: regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL' ? 0 : imiTasa > 0 ? imiTasa : 0.01,
      retencionImiCompras: 0,
      retencionImiVentas: 0.01,
      montoMinimo: Number(raw.montoMinimoRetencionCompras || 1000),
      municipio: raw.alcaldiaMunicipio || raw.municipioFiscal || 'Managua',
    },
    nomina: {
      inssLaboral: inssLabRaw > 1 ? inssLabRaw / 100 : inssLabRaw,
      inssPatronal: inssPatRaw > 1 ? inssPatRaw / 100 : inssPatRaw,
      inatecPatronal: inatecRaw > 1 ? inatecRaw / 100 : inatecRaw,
    },
    confirmacionLegalRequerida: true,
    notaFiscal: DEFAULT_FISCAL_CONFIG.notaFiscal,
  };
}

export interface CalculationResult {
  periodo: string;
  fechaCalculo: string;
  moneda: string;
  estado: string;
  regimenFiscal: 'CUOTA_FIJA';
  baseImponibleVentas: number;
  ventasExentas: number;
  totalIngresosBrutos: number;
  ivaVentas: number;
  anticipoIr: number; // Cuota Fija DGI Bruta
  anticipoIrNeto: number; // Cuota Fija DGI Neta tras acreditar retenciones 2% IR sufridas
  cuotaDgiAcreditada: number;
  saldoFavorIrSiguienteMes: number;
  imiAlcaldia: number; // IMI 1% o Cuota Fija Municipal Bruta
  imiAlcaldiaNeto: number; // Alcaldía Neto tras acreditar retenciones 1% IMI sufridas
  imiAcreditado: number;
  saldoFavorImiSiguienteMes: number;
  baseImponibleCompras: number;
  comprasExentas: number;
  ivaCompras: number;
  ivaComprasAcreditable: number;
  factorProrrateoIva: number;
  ivaAPagar: number;
  saldoFavorIva: number;
  retencionesIrRecibidas: number;
  retencionesImiRecibidas: number;
  totalTributosAPagar: number;
  totalTributosNetoAPagar: number;
  confirmacionLegalRequerida: boolean;
  notaFiscal: string;
  BORRADOR_CALCULO: boolean;
}

/**
 * Motor unificado de cálculo tributario exclusivo para Cuota Fija (Nicaragua).
 */
export function calculateFiscalObligations(params: {
  periodo: string;
  ventas: any[];
  compras: any[];
  retenciones?: any[];
  notasCredito?: any[];
  config: UnifiedFiscalConfig;
  saldoFavorIrAnterior?: number;
  saldoFavorImiAnterior?: number;
}): CalculationResult {
  const {
    periodo,
    ventas,
    compras,
    retenciones = [],
    notasCredito = [],
    config,
    saldoFavorIrAnterior = 0,
    saldoFavorImiAnterior = 0,
  } = params;

  const facturasValidas = ventas.filter((v) => {
    const vDate = v.date || v.fecha;
    if (!vDate || !String(vDate).startsWith(periodo)) return false;
    if (v.documentType === 'proforma') return false;
    const stDoc = String(v.status || v.estado || '').toLowerCase();
    const stPay = String(v.paymentStatus || '').toLowerCase();
    const excluidos = ['anulada', 'anulado', 'reembolsada', 'reembolsado', 'cancelada_anulacion', 'borrador'];
    return !excluidos.includes(stDoc) && !excluidos.includes(stPay);
  });

  const comprasValidas = compras.filter((c) => {
    const cDate = c.date || c.fecha;
    if (!cDate || !String(cDate).startsWith(periodo)) return false;
    const stDoc = String(c.status || c.estado || '').toLowerCase();
    const stPay = String(c.paymentStatus || '').toLowerCase();
    const excluidos = ['anulada', 'anulado', 'reembolsada', 'reembolsado', 'cancelada_anulacion', 'borrador'];
    return !excluidos.includes(stDoc) && !excluidos.includes(stPay);
  });

  let ingresosBrutosCF = 0;
  facturasValidas.forEach((v) => {
    ingresosBrutosCF += Number(v.total !== undefined ? v.total : v.subtotal || 0);
  });

  let comprasTotalesCF = 0;
  comprasValidas.forEach((c) => {
    comprasTotalesCF += Number(c.total !== undefined ? c.total : c.subtotal || 0);
  });

  if (Array.isArray(notasCredito)) {
    notasCredito.forEach((nc) => {
      const ncDate = nc.fecha || nc.date;
      if (ncDate && String(ncDate).startsWith(periodo) && nc.estado !== 'ANULADO' && nc.status !== 'anulada') {
        const monto = Number(nc.total ?? nc.subtotal ?? nc.monto ?? 0);
        if (nc.tipo === 'NOTA_CREDITO' || nc.type === 'credito') {
          if (nc.modulo === 'VENTAS' || nc.tipoDocumento === 'VENTA' || !nc.modulo) {
            ingresosBrutosCF = Math.max(0, ingresosBrutosCF - monto);
          }
        } else if (nc.tipo === 'NOTA_DEBITO' || nc.type === 'debito') {
          if (nc.modulo === 'VENTAS' || nc.tipoDocumento === 'VENTA' || !nc.modulo) {
            ingresosBrutosCF += monto;
          }
        }
      }
    });
  }

  // Retenciones sufridas en ventas del período (sin duplicar constancias y facturas)
  let retIrSufridasCF = 0;
  let retImiSufridasCF = 0;
  const facturaIdsConRetRegistrada = new Set<string>();

  retenciones.forEach((r) => {
    const rDate = r.fecha || r.date;
    if (!rDate || !String(rDate).startsWith(periodo)) return;
    if (String(r.estado || '').toLowerCase() === 'anulada') return;
    const esEmitidaCompra =
      r.tipoRetencion === 'EMITIDA_A_PROVEEDOR' || (Boolean(r.compraId) && !r.facturaId && !r.clienteId);
    if (esEmitidaCompra) return;

    if (r.facturaId) facturaIdsConRetRegistrada.add(String(r.facturaId));
    const base = Number(r.subtotalBase ?? r.montoBase ?? 0);
    if (r.tipo === 'IR_2' || r.tipo === 'ANTICIPO_IR' || r.aplica2Porciento || Number(r.monto2Porciento || 0) > 0) {
      retIrSufridasCF += Number(r.monto2Porciento ?? (r.aplica2Porciento ? base * 0.02 : r.monto || 0));
    }
    if (r.tipo === 'ALCALDIA_1' || r.tipo === 'IMI' || r.aplica1Porciento || Number(r.monto1Porciento || 0) > 0) {
      retImiSufridasCF += Number(r.monto1Porciento ?? (r.aplica1Porciento ? base * 0.01 : r.monto || 0));
    }
  });

  facturasValidas.forEach((v) => {
    if (v.id && facturaIdsConRetRegistrada.has(String(v.id))) return;
    const vTotal = Number(v.total !== undefined ? v.total : v.subtotal || 0);
    if (Number(v.retencion2Monto || 0) > 0) {
      retIrSufridasCF += Number(v.retencion2Monto);
    } else if (v.applyRetencion2 && vTotal > 0) {
      retIrSufridasCF += Number((vTotal * 0.02).toFixed(2));
    }
    if (Number(v.retencion1Monto || 0) > 0) {
      retImiSufridasCF += Number(v.retencion1Monto);
    } else if (v.applyRetencion1 && vTotal > 0) {
      retImiSufridasCF += Number((vTotal * 0.01).toFixed(2));
    }
  });

  ingresosBrutosCF = Number(ingresosBrutosCF.toFixed(2));
  comprasTotalesCF = Number(comprasTotalesCF.toFixed(2));
  retIrSufridasCF = Number(retIrSufridasCF.toFixed(2));
  retImiSufridasCF = Number(retImiSufridasCF.toFixed(2));

  const cuotaDgi = Number((config.cuotaFijaMensualDGI || 0).toFixed(2));
  const totalCreditoIrDisponible = Number((retIrSufridasCF + Math.max(0, Number(saldoFavorIrAnterior || 0))).toFixed(2));
  const cuotaDgiAcreditada = Number(Math.min(cuotaDgi, totalCreditoIrDisponible).toFixed(2));
  const netoAPagarDgi = Number(Math.max(0, cuotaDgi - totalCreditoIrDisponible).toFixed(2));
  const saldoFavorIrSiguienteMes = Number(Math.max(0, totalCreditoIrDisponible - cuotaDgi).toFixed(2));

  const imiAlcaldiaCF =
    config.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL'
      ? Number((config.cuotaFijaMunicipal || 0).toFixed(2))
      : Number((ingresosBrutosCF * (config.alcaldia?.tasaImi || 0.01)).toFixed(2));
  const totalCreditoImiDisponible = Number(
    (retImiSufridasCF + Math.max(0, Number(saldoFavorImiAnterior || 0))).toFixed(2)
  );
  const imiAcreditado = Number(Math.min(imiAlcaldiaCF, totalCreditoImiDisponible).toFixed(2));
  const netoAPagarImi = Number(Math.max(0, imiAlcaldiaCF - totalCreditoImiDisponible).toFixed(2));
  const saldoFavorImiSiguienteMes = Number(Math.max(0, totalCreditoImiDisponible - imiAlcaldiaCF).toFixed(2));

  const totalTributosBrutoCF = Number((cuotaDgi + imiAlcaldiaCF).toFixed(2));
  const totalTributosNetoCF = Number((netoAPagarDgi + netoAPagarImi).toFixed(2));

  return {
    periodo,
    fechaCalculo: new Date().toISOString(),
    moneda: config.monedaPrincipal || 'NIO',
    estado: 'BORRADOR_CALCULO',
    regimenFiscal: 'CUOTA_FIJA',
    baseImponibleVentas: 0,
    ventasExentas: ingresosBrutosCF,
    totalIngresosBrutos: ingresosBrutosCF,
    ivaVentas: 0,
    anticipoIr: cuotaDgi,
    anticipoIrNeto: netoAPagarDgi,
    cuotaDgiAcreditada,
    saldoFavorIrSiguienteMes,
    imiAlcaldia: imiAlcaldiaCF,
    imiAlcaldiaNeto: netoAPagarImi,
    imiAcreditado,
    saldoFavorImiSiguienteMes,
    baseImponibleCompras: 0,
    comprasExentas: comprasTotalesCF,
    ivaCompras: 0,
    ivaComprasAcreditable: 0,
    factorProrrateoIva: 0,
    ivaAPagar: 0,
    saldoFavorIva: 0,
    retencionesIrRecibidas: retIrSufridasCF,
    retencionesImiRecibidas: retImiSufridasCF,
    totalTributosAPagar: totalTributosBrutoCF,
    totalTributosNetoAPagar: totalTributosNetoCF,
    confirmacionLegalRequerida: true,
    notaFiscal: config.notaFiscal || DEFAULT_FISCAL_CONFIG.notaFiscal,
    BORRADOR_CALCULO: true,
  };
}

/**
 * Genera el CSV oficial del resumen tributario mensual de Cuota Fija.
 */
export function generateFiscalCSV(calc: CalculationResult, empresa?: { razonSocial?: string; ruc?: string }): string {
  const rows: (string | number)[][] = [
    ['RESUMEN TRIBUTARIO MENSUAL — RÉGIMEN SIMPLIFICADO DE CUOTA FIJA (NICARAGUA)'],
    ['Negocio', empresa?.razonSocial || 'Mi Negocio'],
    ['RUC / Cédula', empresa?.ruc || 'N/D'],
    ['Período', calc.periodo],
    ['Moneda', calc.moneda],
    ['Estado', calc.estado],
    [],
    ['Concepto', 'Monto'],
    ['Ingresos Brutos del Período (Sin IVA)', calc.ventasExentas.toFixed(2)],
    ['Compras Totales del Período (IVA absorbido al costo)', calc.comprasExentas.toFixed(2)],
    ['Cuota Fija Mensual DGI (Bruta)', calc.anticipoIr.toFixed(2)],
    ['Retenciones 2% IR Sufridas en Ventas', calc.retencionesIrRecibidas.toFixed(2)],
    ['Crédito 2% IR Acreditado contra DGI', calc.cuotaDgiAcreditada.toFixed(2)],
    ['Neto a Pagar DGI', calc.anticipoIrNeto.toFixed(2)],
    ['Saldo a Favor IR para Siguiente Mes', calc.saldoFavorIrSiguienteMes.toFixed(2)],
    ['Impuesto Municipal (IMI 1% / Cuota Municipal Bruta)', calc.imiAlcaldia.toFixed(2)],
    ['Retenciones 1% IMI Sufridas en Ventas', calc.retencionesImiRecibidas.toFixed(2)],
    ['Crédito 1% IMI Acreditado contra Alcaldía', calc.imiAcreditado.toFixed(2)],
    ['Neto a Pagar Alcaldía', calc.imiAlcaldiaNeto.toFixed(2)],
    ['Saldo a Favor IMI para Siguiente Mes', calc.saldoFavorImiSiguienteMes.toFixed(2)],
    ['Total Tributos Brutos del Período', calc.totalTributosAPagar.toFixed(2)],
    ['Total Neto a Desembolsar (DGI + Alcaldía)', calc.totalTributosNetoAPagar.toFixed(2)],
    [],
    ['Nota Legal', calc.notaFiscal],
  ];

  return rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(',')).join('\n');
}
