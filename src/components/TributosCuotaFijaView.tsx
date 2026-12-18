import React, { useMemo, useState, useEffect } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileCheck2,
  Plus,
  Receipt,
  Wallet,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  BorradorLiquidacionFiscal,
  CreditDebitNote,
  Empleado,
  Invoice,
  PerfilContribuyente,
  Planilla,
  Purchase,
  RetencionFiscal,
} from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { taxCalculationEngine } from '../services/taxCalculationEngine';
import {
  calculateFiscalObligations,
  generateFiscalCSV,
  normalizeFiscalConfig,
  TOPES_LEGALES_CUOTA_FIJA,
} from '../lib/fiscalConfig';
import { getOperationalBankAccounts } from '../utils/systemOptions';
import { hoyLocal } from '../utils/dateUtils';
import { formatMoney } from '../utils/formatters';

interface TributosCuotaFijaViewProps {
  periodoInput: string;
  onChangePeriodo: (periodo: string) => void;
  invoices: Invoice[];
  purchases: Purchase[];
  retenciones: RetencionFiscal[];
  notasCredito: CreditDebitNote[];
  planillas: Planilla[];
  empleados: Empleado[];
  perfil: PerfilContribuyente;
  canDeclarar: boolean;
  canExport: boolean;
  onAddRetencionSufrida?: (ret: RetencionFiscal) => void;
  onUpdatePerfil?: (patch: Partial<PerfilContribuyente>) => void;
}

function getInventoryValuationAtCost(): number {
  try {
    const raw = localStorage.getItem('pos_products');
    if (raw) {
      const prods = JSON.parse(raw);
      if (Array.isArray(prods)) {
        const sum = prods.reduce(
          (acc: number, p: any) => acc + Math.max(0, Number(p?.cost || 0)) * Math.max(0, Number(p?.stock || 0)),
          0
        );
        return Number(sum.toFixed(2));
      }
    }
  } catch {}
  return 0;
}

export default function TributosCuotaFijaView({
  periodoInput,
  onChangePeriodo,
  invoices,
  purchases,
  retenciones,
  notasCredito,
  planillas,
  empleados,
  perfil,
  canDeclarar,
  canExport,
  onAddRetencionSufrida,
}: TributosCuotaFijaViewProps) {
  const [tick, setTick] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showPagoModal, setShowPagoModal] = useState(false);
  const [showRetModal, setShowRetModal] = useState(false);

  // Modal de Pago de Impuestos
  const [pagoCuotaDgi, setPagoCuotaDgi] = useState('0');
  const [pagoCreditoIr, setPagoCreditoIr] = useState('0');
  const [pagoImi, setPagoImi] = useState('0');
  const [pagoCreditoImi, setPagoCreditoImi] = useState('0');
  const [pagoMedio, setPagoMedio] = useState<'CAJA' | 'BANCO'>('CAJA');
  const [pagoBancoId, setPagoBancoId] = useState('');
  const [pagoFecha, setPagoFecha] = useState(() => hoyLocal());
  const [pagoReferencia, setPagoReferencia] = useState('');

  // Modal de Nueva Retención Sufrida en Ventas
  const [retFecha, setRetFecha] = useState(() => hoyLocal());
  const [retComprobante, setRetComprobante] = useState('');
  const [retClienteNombre, setRetClienteNombre] = useState('');
  const [retClienteRuc, setRetClienteRuc] = useState('');
  const [retBase, setRetBase] = useState('');
  const [retAplicaIr2, setRetAplicaIr2] = useState(true);
  const [retAplicaImi1, setRetAplicaImi1] = useState(false);
  const [retNotas, setRetNotas] = useState('');

  useEffect(() => {
    return accountingEngine.subscribe(() => setTick((t) => t + 1));
  }, []);

  const showMsg = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => setFeedback((prev) => (prev?.message === message ? null : prev)), 6000);
  };

  const bankAccounts = useMemo(() => getOperationalBankAccounts(), [tick]);

  useEffect(() => {
    if (!pagoBancoId && bankAccounts.length > 0) {
      setPagoBancoId(bankAccounts[0].id);
    }
  }, [bankAccounts, pagoBancoId]);

  const inventarioAlCosto = useMemo(() => getInventoryValuationAtCost(), [tick]);

  const perfilCuotaFija = useMemo<PerfilContribuyente>(() => {
    let pg: any = {};
    try {
      const raw = localStorage.getItem('erp_parametros_generales');
      if (raw) pg = JSON.parse(raw);
    } catch {}
    return {
      ...perfil,
      regimen: 'CUOTA_FIJA',
      cuotaFijaMensualDGI:
        pg?.cuotaFijaMensualDGI !== undefined
          ? Number(pg.cuotaFijaMensualDGI)
          : Number(perfil.cuotaFijaMensualDGI || 0),
      regimenMunicipal: pg?.regimenMunicipal || perfil.regimenMunicipal || 'IMI_1_PORCIENTO',
      cuotaFijaMunicipal:
        pg?.cuotaFijaMunicipal !== undefined
          ? Number(pg.cuotaFijaMunicipal)
          : Number(perfil.cuotaFijaMunicipal || 0),
      municipio: pg?.municipioFiscal || perfil.municipio || 'Managua',
      tipoPersona: 'PERSONA_NATURAL',
    };
  }, [perfil, tick]);

  const borrador: BorradorLiquidacionFiscal = useMemo(() => {
    return taxCalculationEngine.calcularBorradorLiquidacion({
      periodo: periodoInput,
      ventas: invoices,
      compras: purchases,
      retenciones,
      notasCreditoDebito: notasCredito,
      planillas,
      empleados,
      perfilOverride: perfilCuotaFija,
      inventarioAlCosto,
    });
  }, [periodoInput, invoices, purchases, retenciones, notasCredito, planillas, empleados, perfilCuotaFija, inventarioAlCosto]);

  const oblDgi = borrador.obligaciones.find((o) => o.codigo === 'DGI-CUOTA-FIJA');
  const oblImi = borrador.obligaciones.find((o) => o.codigo === 'ALC-IMI-PROPIO');
  const oblLaborales = borrador.obligaciones.filter((o) => o.entidad === 'INSS' || o.entidad === 'INATEC');

  const retencionesSufridasPeriodo = useMemo(() => {
    return retenciones.filter(
      (r) =>
        r &&
        String(r.fecha || '').startsWith(periodoInput) &&
        r.estado !== 'anulada' &&
        r.tipoRetencion !== 'EMITIDA_A_PROVEEDOR'
    );
  }, [retenciones, periodoInput]);

  const openPagoModal = () => {
    setPagoCuotaDgi(String((oblDgi?.saldoNetoAPagar || 0).toFixed(2)));
    setPagoCreditoIr(String((oblDgi?.creditoRetencionAplicada || 0).toFixed(2)));
    setPagoImi(String((oblImi?.saldoNetoAPagar || 0).toFixed(2)));
    setPagoCreditoImi(String((oblImi?.creditoRetencionAplicada || 0).toFixed(2)));
    setPagoFecha(hoyLocal());
    setPagoReferencia('');
    setShowPagoModal(true);
  };

  const handleConfirmPago = (e: React.FormEvent) => {
    e.preventDefault();
    const dgiEfectivo = Number(pagoCuotaDgi || 0);
    const imiEfectivo = Number(pagoImi || 0);
    if (dgiEfectivo <= 0 && imiEfectivo <= 0) {
      showMsg('error', 'Ingresa un monto mayor a cero en DGI o Alcaldía para registrar el pago.');
      return;
    }

    const selectedBank = bankAccounts.find((b) => b.id === pagoBancoId);
    const res = accountingEngine.autoAccountPagoImpuestosCuotaFija({
      periodo: periodoInput,
      fecha: pagoFecha,
      cuotaDgiPagadaEfectivo: dgiEfectivo,
      creditoIrAcreditado: Number(pagoCreditoIr || 0),
      imiPagadoEfectivo: imiEfectivo,
      creditoImiAcreditado: Number(pagoCreditoImi || 0),
      medioPago: pagoMedio,
      cuentaBancariaId: pagoMedio === 'BANCO' ? selectedBank?.id : undefined,
      cuentaBancariaNombre: pagoMedio === 'BANCO' ? selectedBank?.nombre : undefined,
      referencia: pagoReferencia.trim() || undefined,
    });

    if (!res.ok) {
      showMsg('error', res.message || 'No se pudo registrar el pago tributario.');
      return;
    }

    setShowPagoModal(false);
    showMsg('success', `Pago de tributos del período ${periodoInput} registrado en el Libro de Movimientos.`);
  };

  const handleGuardarRetencionSufrida = (e: React.FormEvent) => {
    e.preventDefault();
    const base = Number(retBase || 0);
    if (base <= 0) {
      showMsg('error', 'Ingresa el monto base de la factura retenida.');
      return;
    }
    if (!retAplicaIr2 && !retAplicaImi1) {
      showMsg('error', 'Selecciona al menos 2% IR o 1% IMI.');
      return;
    }
    const mIr2 = retAplicaIr2 ? Number((base * 0.02).toFixed(2)) : 0;
    const mImi1 = retAplicaImi1 ? Number((base * 0.01).toFixed(2)) : 0;
    const nueva: RetencionFiscal = {
      id: `ret_cf_${Date.now()}`,
      comprobanteNumero: retComprobante.trim() || `CONST-${Date.now().toString().slice(-6)}`,
      fecha: retFecha,
      tipoRetencion: 'SUFRIDA_POR_CLIENTE',
      clienteNombre: retClienteNombre.trim() || 'Cliente Régimen General',
      clienteRuc: retClienteRuc.trim() || undefined,
      subtotalBase: base,
      aplica1Porciento: retAplicaImi1,
      monto1Porciento: mImi1,
      aplica2Porciento: retAplicaIr2,
      monto2Porciento: mIr2,
      totalRetenido: Number((mIr2 + mImi1).toFixed(2)),
      periodo: retFecha.slice(0, 7),
      estado: 'aplicada',
      notas: retNotas.trim() || undefined,
    };
    onAddRetencionSufrida?.(nueva);
    setShowRetModal(false);
    setRetComprobante('');
    setRetClienteNombre('');
    setRetClienteRuc('');
    setRetBase('');
    setRetNotas('');
    showMsg('success', `Constancia de retención sufrida ${nueva.comprobanteNumero} registrada y acreditada.`);
  };

  const handleExportCsv = () => {
    const cfg = normalizeFiscalConfig({
      cuotaFijaMensualDGI: perfilCuotaFija.cuotaFijaMensualDGI,
      regimenMunicipal: perfilCuotaFija.regimenMunicipal,
      cuotaFijaMunicipal: perfilCuotaFija.cuotaFijaMunicipal,
      municipioFiscal: perfilCuotaFija.municipio,
    });
    const calc = calculateFiscalObligations({
      periodo: periodoInput,
      ventas: invoices,
      compras: purchases,
      retenciones,
      notasCredito,
      config: cfg,
      saldoFavorIrAnterior: perfilCuotaFija.saldoAFavorIrAnterior,
      saldoFavorImiAnterior: perfilCuotaFija.saldoAFavorImiAnterior,
    });
    const csv = generateFiscalCSV(calc, {
      razonSocial: perfilCuotaFija.razonSocial,
      ruc: perfilCuotaFija.ruc,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Tributos_CuotaFija_${periodoInput}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col gap-5 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
      {/* Encabezado */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Tributos — Régimen Cuota Fija
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cuota Fija Mensual DGI · Impuesto Municipal (Alcaldía de {perfilCuotaFija.municipio}) · Acreditación de Retenciones Sufridas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="month"
              value={periodoInput}
              onChange={(e) => onChangePeriodo(e.target.value)}
              className="font-mono text-slate-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowRetModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Registrar retención sufrida
          </button>

          {canExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
          )}

          {canDeclarar && (
            <button
              type="button"
              onClick={openPagoModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              Registrar pago
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPIs Tributarios */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Ingresos brutos del mes (Sin IVA)</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(borrador.conciliacion.totalVentasBrutas)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {borrador.conciliacion.documentosValidosVentasCount} ventas · Ref. ley {formatMoney(TOPES_LEGALES_CUOTA_FIJA.VENTAS_MENSUALES_MAX)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Cuota Fija DGI neta a pagar</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(oblDgi?.saldoNetoAPagar || 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Cuota {formatMoney(oblDgi?.impuestoBruto || 0)} · Acreditado {formatMoney(oblDgi?.creditoRetencionAplicada || 0)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Impuesto Municipal neto</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(oblImi?.saldoNetoAPagar || 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {perfilCuotaFija.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL' ? 'Cuota Fija Municipal' : 'IMI 1%'} · Acreditado{' '}
            {formatMoney(oblImi?.creditoRetencionAplicada || 0)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Total neto a desembolsar</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {formatMoney(borrador.granTotalNetoAPagar)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Saldos a favor arrastrables: {formatMoney(borrador.totalSaldosAFavorGenerados)}
          </p>
        </div>
      </div>

      {/* Tabla de Liquidación Mensual */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Detalle de obligaciones del período {periodoInput}</h2>
            <p className="text-xs text-slate-500">
              Vencimiento estándar DGI y Alcaldía: dentro de los primeros 15 días del mes siguiente
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono">
            Inventario al costo: {formatMoney(inventarioAlCosto)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                <th className="py-2.5 px-4">Obligación</th>
                <th className="py-2.5 px-4">Entidad</th>
                <th className="py-2.5 px-4 text-right">Bruto</th>
                <th className="py-2.5 px-4 text-right">Ret. Sufridas Acred.</th>
                <th className="py-2.5 px-4 text-right">Saldo Favor Ant.</th>
                <th className="py-2.5 px-4 text-right">Neto a Pagar</th>
                <th className="py-2.5 px-4 text-right">Arrastre Sig. Mes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {borrador.obligaciones.map((o) => (
                <tr key={o.codigo} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{o.nombre}</div>
                    <div className="text-[11px] text-slate-500">{o.baseLegal}</div>
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-700">{o.entidad}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{formatMoney(o.impuestoBruto)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                    -{formatMoney(o.creditoRetencionAplicada)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                    -{formatMoney(o.saldoFavorAnteriorAplicado)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                    {formatMoney(o.saldoNetoAPagar)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                    {formatMoney(o.saldoFavorResultante)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Auxiliar de Retenciones Sufridas en Ventas (2% IR y 1% IMI) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Constancias de retenciones sufridas en ventas ({periodoInput})</h2>
            <p className="text-xs text-slate-500">
              Retenciones practicadas por clientes de Régimen General · Total IR 2%: {formatMoney(borrador.conciliacion.retencionesIrSufridasVentas)} · Total IMI 1%: {formatMoney(borrador.conciliacion.retencionesImiSufridasVentas)}
            </p>
          </div>
          <FileCheck2 className="w-4 h-4 text-slate-400" />
        </div>

        {retencionesSufridasPeriodo.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No hay constancias de retenciones sufridas registradas manualmente en {periodoInput}. Las retenciones marcadas directamente en Ventas POS o Cobros de Clientes también se acreditan automáticamente en el cálculo superior.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Fecha</th>
                  <th className="py-2.5 px-4">Constancia N°</th>
                  <th className="py-2.5 px-4">Cliente Retenedor</th>
                  <th className="py-2.5 px-4 text-right">Base Factura</th>
                  <th className="py-2.5 px-4 text-right">IR 2% (DGI)</th>
                  <th className="py-2.5 px-4 text-right">IMI 1% (Alcaldía)</th>
                  <th className="py-2.5 px-4 text-right">Total Acreditable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {retencionesSufridasPeriodo.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{r.fecha}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{r.comprobanteNumero}</td>
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-slate-900">{r.clienteNombre || 'Cliente'}</span>
                      {r.clienteRuc ? <span className="text-slate-500"> · {r.clienteRuc}</span> : null}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatMoney(r.subtotalBase)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{formatMoney(r.monto2Porciento)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{formatMoney(r.monto1Porciento)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatMoney(r.totalRetenido)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {oblLaborales.length > 0 && (
        <p className="text-xs text-slate-500">
          Obligaciones laborales activas detectadas en planilla del período: {formatMoney(borrador.totalNominaSeguridadSocial)} (INSS + INATEC).
        </p>
      )}

      {/* MODAL: REGISTRAR PAGO DE TRIBUTOS CUOTA FIJA */}
      {showPagoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Registrar pago de tributos ({periodoInput})</h3>
              <button type="button" onClick={() => setShowPagoModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmPago} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pago neto Cuota Fija DGI (C$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pagoCuotaDgi}
                    onChange={(e) => setPagoCuotaDgi(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-right"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Crédito 2% IR acreditado (C$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pagoCreditoIr}
                    onChange={(e) => setPagoCreditoIr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-right bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pago neto Alcaldía / IMI (C$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pagoImi}
                    onChange={(e) => setPagoImi(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-right"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Crédito 1% IMI acreditado (C$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pagoCreditoImi}
                    onChange={(e) => setPagoCreditoImi(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-right bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fecha de pago</label>
                  <input
                    type="date"
                    required
                    value={pagoFecha}
                    onChange={(e) => setPagoFecha(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Medio de pago</label>
                  <select
                    value={pagoMedio}
                    onChange={(e) => setPagoMedio(e.target.value as 'CAJA' | 'BANCO')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="CAJA">Caja (Efectivo)</option>
                    <option value="BANCO">Banco / Transferencia</option>
                  </select>
                </div>
              </div>

              {pagoMedio === 'BANCO' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Cuenta bancaria</label>
                  <select
                    value={pagoBancoId}
                    onChange={(e) => setPagoBancoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {bankAccounts.length === 0 && <option value="">Cuenta bancaria general</option>}
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">N° de BIT / Recibo oficial (opcional)</label>
                <input
                  type="text"
                  value={pagoReferencia}
                  onChange={(e) => setPagoReferencia(e.target.value)}
                  placeholder="Ej. BIT-2026-009182"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPagoModal(false)}
                  className="px-4 py-2 font-semibold text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Confirmar pago
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NUEVA CONSTANCIA DE RETENCIÓN SUFRIDA EN VENTAS */}
      {showRetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">Nueva retención sufrida en ventas</h3>
              </div>
              <button type="button" onClick={() => setShowRetModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGuardarRetencionSufrida} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fecha constancia</label>
                  <input
                    type="date"
                    required
                    value={retFecha}
                    onChange={(e) => setRetFecha(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">N° Constancia</label>
                  <input
                    type="text"
                    required
                    value={retComprobante}
                    onChange={(e) => setRetComprobante(e.target.value)}
                    placeholder="Ej. RET-00145"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Cliente retenedor</label>
                <input
                  type="text"
                  required
                  value={retClienteNombre}
                  onChange={(e) => setRetClienteNombre(e.target.value)}
                  placeholder="Nombre o razón social del cliente"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">RUC cliente (opcional)</label>
                  <input
                    type="text"
                    value={retClienteRuc}
                    onChange={(e) => setRetClienteRuc(e.target.value)}
                    placeholder="J031..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Monto factura (C$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={retBase}
                    onChange={(e) => setRetBase(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-right"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <label className="inline-flex items-center justify-between cursor-pointer">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                    <input type="checkbox" checked={retAplicaIr2} onChange={(e) => setRetAplicaIr2(e.target.checked)} />
                    Retención 2% IR DGI
                  </span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {formatMoney(retAplicaIr2 ? Number(retBase || 0) * 0.02 : 0)}
                  </span>
                </label>
                <label className="inline-flex items-center justify-between cursor-pointer">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                    <input type="checkbox" checked={retAplicaImi1} onChange={(e) => setRetAplicaImi1(e.target.checked)} />
                    Retención 1% IMI Alcaldía
                  </span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {formatMoney(retAplicaImi1 ? Number(retBase || 0) * 0.01 : 0)}
                  </span>
                </label>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notas (opcional)</label>
                <input
                  type="text"
                  value={retNotas}
                  onChange={(e) => setRetNotas(e.target.value)}
                  placeholder="Factura asociada u observación"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRetModal(false)}
                  className="px-4 py-2 font-semibold text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Guardar constancia
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
