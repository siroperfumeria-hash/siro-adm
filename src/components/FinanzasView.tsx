import React, { useState, useEffect, useMemo } from 'react';
import { 
  TrendingUp, 
  TrendingDown, 
  Scale, 
  DollarSign, 
  Calendar, 
  Printer, 
  Download, 
  RefreshCw, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Landmark, 
  PieChart as PieChartIcon, 
  Activity, 
  FileText, 
  BarChart3, 
  ChevronDown, 
  ChevronUp, 
  Briefcase, 
  Calculator,
  ArrowRight
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  PieChart, 
  Pie, 
  Cell, 
  CartesianGrid, 
  Legend 
} from 'recharts';
import { Invoice, Purchase, CreditDebitNote, Gasto } from '../types';
import { sanitizeCsvCell } from '../utils/sanitizeExport';
import { 
  accountingEngine, 
  AccountingSummary, 
  BalanceGeneralReport, 
  EstadoResultadosReport, 
  FlujoEfectivoReport 
} from '../services/accountingEngine';
import { formatMoney, formatCurrency } from '../utils/formatters';
import { useUserPermissions } from '../hooks/useUserPermissions';

interface FinanzasViewProps {
  invoices?: Invoice[];
  purchases?: Purchase[];
  creditDebitNotes?: CreditDebitNote[];
  onNavigateToTab?: (tab: string) => void;
}

type PeriodFilter = 'TODO' | 'ESTE_MES' | 'MES_ANTERIOR' | 'ANIO_ACTUAL' | 'PERSONALIZADO';
type FinanceTab = 'resumen' | 'balance' | 'resultados' | 'flujo' | 'ratios';

export default function FinanzasView({
  invoices = [],
  purchases = [],
  creditDebitNotes = [],
  onNavigateToTab
}: FinanzasViewProps) {
  const { can, canAny } = useUserPermissions();
  const canRecalcular = can('finanzas.recalcular');
  const canExportar = canAny(['reportes.exportar', 'finanzas.recalcular']);

  // Sub-pestaña activa
  const [activeTab, setActiveTab] = useState<FinanceTab>('resumen');

  // Filtro de Período
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('TODO');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [fechaCorte, setFechaCorte] = useState<string>(() => new Date().toISOString().slice(0, 10));

  // Estados de cálculo y carga
  const [loading, setLoading] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcSuccessMsg, setRecalcSuccessMsg] = useState<string | null>(null);

  // Moneda del sistema
  const [systemCurrency, setSystemCurrency] = useState<string>(() => {
    try {
      const savedParams = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
      if (savedParams) {
        const parsed = JSON.parse(savedParams);
        if (parsed.monedaPrincipal === 'USD') return '$';
        if (parsed.monedaPrincipal === 'PEN') return 'S/';
        if (parsed.monedaPrincipal === 'NIO') return 'C$';
        if (parsed.monedaPrincipal) return parsed.monedaPrincipal;
      }
    } catch {}
    return 'C$';
  });

  // Estado del motor contable
  const [summary, setSummary] = useState<AccountingSummary>(() => accountingEngine.getSummary());

  // Inicializar o ajustar fechas según el período seleccionado
  useEffect(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');

    if (periodFilter === 'TODO') {
      setStartDate('');
      setEndDate('');
    } else if (periodFilter === 'ESTE_MES') {
      setStartDate(`${yyyy}-${mm}-01`);
      setEndDate(today.toISOString().slice(0, 10));
    } else if (periodFilter === 'MES_ANTERIOR') {
      const prevMonth = today.getMonth() === 0 ? 11 : today.getMonth() - 1;
      const prevYear = today.getMonth() === 0 ? yyyy - 1 : yyyy;
      const prevMm = String(prevMonth + 1).padStart(2, '0');
      const lastDayPrev = new Date(prevYear, prevMonth + 1, 0).getDate();
      setStartDate(`${prevYear}-${prevMm}-01`);
      setEndDate(`${prevYear}-${prevMm}-${String(lastDayPrev).padStart(2, '0')}`);
    } else if (periodFilter === 'ANIO_ACTUAL') {
      setStartDate(`${yyyy}-01-01`);
      setEndDate(`${yyyy}-12-31`);
    }
  }, [periodFilter]);

  // Suscripción reactiva a cambios en el accountingEngine
  useEffect(() => {
    const unsubscribe = accountingEngine.subscribe((newSummary) => {
      setSummary(newSummary);
    });

    // Carga inicial
    setSummary(accountingEngine.getSummary());

    const updateCurrency = () => {
      try {
        const savedParams = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
        if (savedParams) {
          const parsed = JSON.parse(savedParams);
          if (parsed.monedaPrincipal === 'USD') setSystemCurrency('$');
          else if (parsed.monedaPrincipal === 'PEN') setSystemCurrency('S/');
          else if (parsed.monedaPrincipal === 'NIO') setSystemCurrency('C$');
          else if (parsed.monedaPrincipal) setSystemCurrency(parsed.monedaPrincipal);
          else setSystemCurrency('C$');
        }
      } catch {}
    };

    window.addEventListener('storage', updateCurrency);
    window.addEventListener('erp_settings_updated', updateCurrency);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', updateCurrency);
      window.removeEventListener('erp_settings_updated', updateCurrency);
    };
  }, []);

  // Generar Balance General según fecha de corte
  const balanceGeneral: BalanceGeneralReport = useMemo(() => {
    try {
      return accountingEngine.getBalanceGeneral(fechaCorte);
    } catch {
      return {
        fechaCorte,
        activoCorriente: [],
        totalActivoCorriente: 0,
        activoNoCorriente: [],
        totalActivoNoCorriente: 0,
        totalActivo: 0,
        pasivoCorriente: [],
        totalPasivoCorriente: 0,
        pasivoNoCorriente: [],
        totalPasivoNoCorriente: 0,
        totalPasivo: 0,
        patrimonio: [],
        utilidadEjercicio: 0,
        totalPatrimonio: 0,
        totalPasivoMasPatrimonio: 0,
        cuadrado: true,
        diferencia: 0
      };
    }
  }, [fechaCorte, summary]);

  // Generar Estado de Resultados según rango de fechas
  const estadoResultados: EstadoResultadosReport = useMemo(() => {
    try {
      return accountingEngine.getEstadoResultados({
        startDate: startDate || undefined,
        endDate: endDate || undefined
      });
    } catch {
      return {
        fechaInicio: startDate,
        fechaFin: endDate,
        ventas: [],
        totalVentas: 0,
        costoVentas: [],
        totalCostoVentas: 0,
        utilidadBruta: 0,
        gastosOperativos: [],
        totalGastosOperativos: 0,
        utilidadOperativa: 0,
        otrosIngresos: [],
        totalOtrosIngresos: 0,
        otrosGastos: [],
        totalOtrosGastos: 0,
        utilidadNeta: 0
      };
    }
  }, [startDate, endDate, summary]);

  // Generar Flujo de Efectivo
  const flujoEfectivo: FlujoEfectivoReport = useMemo(() => {
    try {
      return accountingEngine.getFlujoEfectivo({
        startDate: startDate || undefined,
        endDate: endDate || undefined
      });
    } catch {
      return {
        fechaInicio: startDate,
        fechaFin: endDate,
        saldoInicialEfectivo: 0,
        actividadesOperacion: [],
        totalFlujoOperacion: 0,
        actividadesInversion: [],
        totalFlujoInversion: 0,
        actividadesFinanciacion: [],
        totalFlujoFinanciacion: 0,
        variacionNetaEfectivo: 0,
        saldoFinalEfectivo: 0
      };
    }
  }, [startDate, endDate, summary]);

  // Ratios e Indicadores Financieros
  const financialRatios = useMemo(() => {
    const actCorr = balanceGeneral.totalActivoCorriente;
    const pasCorr = balanceGeneral.totalPasivoCorriente;
    const actTot = balanceGeneral.totalActivo;
    const pasTot = balanceGeneral.totalPasivo;
    const patrTot = balanceGeneral.totalPatrimonio;
    const ventas = estadoResultados.totalVentas;
    const utBruta = estadoResultados.utilidadBruta;
    const utOper = estadoResultados.utilidadOperativa;
    const utNeta = estadoResultados.utilidadNeta;

    // Estimación de inventarios del activo corriente
    const invItem = balanceGeneral.activoCorriente.find(c => c.codigo.startsWith('1104') || c.nombre.toLowerCase().includes('inventario') || c.nombre.toLowerCase().includes('mercanc'));
    const inventario = invItem ? invItem.saldo : 0;

    // Razón Corriente (Liquidez)
    const razonCorriente = pasCorr > 0 ? actCorr / pasCorr : actCorr > 0 ? 99.9 : 0;
    // Prueba Ácida
    const pruebaAcida = pasCorr > 0 ? (actCorr - inventario) / pasCorr : actCorr - inventario > 0 ? 99.9 : 0;
    // Capital de Trabajo Neto
    const capitalTrabajo = actCorr - pasCorr;
    // Margen Bruto
    const margenBruto = ventas > 0 ? (utBruta / ventas) * 100 : 0;
    // Margen Operativo
    const margenOperativo = ventas > 0 ? (utOper / ventas) * 100 : 0;
    // Margen Neto
    const margenNeto = ventas > 0 ? (utNeta / ventas) * 100 : 0;
    // Endeudamiento (Pasivo / Activo)
    const endeudamiento = actTot > 0 ? (pasTot / actTot) * 100 : 0;
    // Autonomía Financiera (Patrimonio / Activo)
    const autonomia = actTot > 0 ? (patrTot / actTot) * 100 : 0;

    return {
      razonCorriente: Number(razonCorriente.toFixed(2)),
      pruebaAcida: Number(pruebaAcida.toFixed(2)),
      capitalTrabajo: Number(capitalTrabajo.toFixed(2)),
      margenBruto: Number(margenBruto.toFixed(1)),
      margenOperativo: Number(margenOperativo.toFixed(1)),
      margenNeto: Number(margenNeto.toFixed(1)),
      endeudamiento: Number(endeudamiento.toFixed(1)),
      autonomia: Number(autonomia.toFixed(1))
    };
  }, [balanceGeneral, estadoResultados]);

  // Datos para Gráfico de Cascada P&L
  const dataChartPL = useMemo(() => {
    return [
      { name: 'Ventas Netas', monto: estadoResultados.totalVentas, fill: '#10b981' },
      { name: 'Costo Ventas', monto: estadoResultados.totalCostoVentas, fill: '#f59e0b' },
      { name: 'Utilidad Bruta', monto: estadoResultados.utilidadBruta, fill: '#3b82f6' },
      { name: 'Gastos Operativos', monto: estadoResultados.totalGastosOperativos, fill: '#f43f5e' },
      { name: 'Utilidad Neta', monto: estadoResultados.utilidadNeta, fill: '#6366f1' },
    ];
  }, [estadoResultados]);

  // Datos para Gráfico de Estructura Patrimonial
  const dataStructure = useMemo(() => {
    return [
      { name: 'Activo Corriente', valor: balanceGeneral.totalActivoCorriente, fill: '#3b82f6' },
      { name: 'Activo No Corriente', valor: balanceGeneral.totalActivoNoCorriente, fill: '#06b6d4' },
      { name: 'Pasivo Corriente', valor: balanceGeneral.totalPasivoCorriente, fill: '#f59e0b' },
      { name: 'Pasivo No Corriente', valor: balanceGeneral.totalPasivoNoCorriente, fill: '#ea580c' },
      { name: 'Patrimonio Neto', valor: balanceGeneral.totalPatrimonio, fill: '#10b981' },
    ].filter(item => item.valor > 0);
  }, [balanceGeneral]);

  // Acción: Recalcular Estados Financieros con Sincronización Total
  const handleRecalcularEstados = async () => {
    if (!canRecalcular) return;
    setRecalculating(true);
    setRecalcSuccessMsg(null);

    try {
      // 1. Obtener gastos registrados de localStorage / API
      let gastosList: Gasto[] = [];
      try {
        const localG = localStorage.getItem('erp_gastos');
        if (localG) gastosList = JSON.parse(localG);
      } catch {}

      // 2. Obtener planillas si existen
      let planillasList: any[] = [];
      try {
        const localP = localStorage.getItem('erp_planillas_data');
        if (localP) planillasList = JSON.parse(localP);
      } catch {}

      // 3. Forzar auto-contabilización de todas las transacciones pendientes
      const resSync = accountingEngine.syncAllModulesNow({
        invoices,
        purchases,
        gastos: gastosList,
        creditDebitNotes,
        planillas: planillasList
      });

      // 4. Recalcular saldos de balance
      accountingEngine.recalculateBalances();

      // 5. Actualizar estados locales
      const updatedSummary = accountingEngine.getSummary();
      setSummary(updatedSummary);

      const msg = resSync.asientosGenerados > 0
        ? `Se generaron ${resSync.asientosGenerados} asientos y se recalcularon los estados financieros con éxito.`
        : `Estados financieros recalculados y sincronizados al 100%. Total asientos: ${updatedSummary.totalAsientos}.`;
      setRecalcSuccessMsg(msg);

      setTimeout(() => {
        setRecalcSuccessMsg(null);
      }, 5000);
    } catch (e: any) {
      console.error('Error recalculando finanzas:', e);
    } finally {
      setRecalculating(false);
    }
  };

  // Exportar reporte consolidado a CSV
  const handleExportCSV = () => {
    const lines = [
      `"ESTADOS FINANCIEROS Y BALANCE CLASIFICADO"`,
      `"Fecha de Generación: ${new Date().toLocaleString('es-NI')}"`,
      `"Moneda Oficial: ${systemCurrency}"`,
      `""`,
      `"=== RESUMEN EJECUTIVO ==="`,
      `"Total Activos",${formatMoney(balanceGeneral.totalActivo)}`,
      `"Total Pasivos",${formatMoney(balanceGeneral.totalPasivo)}`,
      `"Total Patrimonio",${formatMoney(balanceGeneral.totalPatrimonio)}`,
      `"Ventas Netas",${formatMoney(estadoResultados.totalVentas)}`,
      `"Costo de Ventas",${formatMoney(estadoResultados.totalCostoVentas)}`,
      `"Utilidad Bruta",${formatMoney(estadoResultados.utilidadBruta)}`,
      `"Gastos Operativos",${formatMoney(estadoResultados.totalGastosOperativos)}`,
      `"Utilidad Neta del Ejercicio",${formatMoney(estadoResultados.utilidadNeta)}`,
      `""`,
      `"=== INDICADORES Y RATIOS FINANCIEROS ==="`,
      `"Razón Corriente (Liquidez)",${financialRatios.razonCorriente}`,
      `"Prueba Ácida",${financialRatios.pruebaAcida}`,
      `"Capital de Trabajo",${formatMoney(financialRatios.capitalTrabajo)}`,
      `"Margen Bruto (%)",${financialRatios.margenBruto}%`,
      `"Margen Neto (%)",${financialRatios.margenNeto}%`,
      `"Nivel de Endeudamiento (%)",${financialRatios.endeudamiento}%`,
      `""`,
      `"=== BALANCE GENERAL CLASIFICADO ==="`,
      `"ACTIVO CORRIENTE"`,
      ...balanceGeneral.activoCorriente.map(c => `${sanitizeCsvCell(`${c.codigo} - ${c.nombre}`, true)},${formatMoney(c.saldo)}`),
      `"TOTAL ACTIVO CORRIENTE",${formatMoney(balanceGeneral.totalActivoCorriente)}`,
      `"ACTIVO NO CORRIENTE"`,
      ...balanceGeneral.activoNoCorriente.map(c => `${sanitizeCsvCell(`${c.codigo} - ${c.nombre}`, true)},${formatMoney(c.saldo)}`),
      `"TOTAL ACTIVO NO CORRIENTE",${formatMoney(balanceGeneral.totalActivoNoCorriente)}`,
      `"TOTAL ACTIVOS",${formatMoney(balanceGeneral.totalActivo)}`,
      `""`,
      `"PASIVO CORRIENTE"`,
      ...balanceGeneral.pasivoCorriente.map(c => `${sanitizeCsvCell(`${c.codigo} - ${c.nombre}`, true)},${formatMoney(c.saldo)}`),
      `"TOTAL PASIVO CORRIENTE",${formatMoney(balanceGeneral.totalPasivoCorriente)}`,
      `"PASIVO NO CORRIENTE"`,
      ...balanceGeneral.pasivoNoCorriente.map(c => `${sanitizeCsvCell(`${c.codigo} - ${c.nombre}`, true)},${formatMoney(c.saldo)}`),
      `"TOTAL PASIVO NO CORRIENTE",${formatMoney(balanceGeneral.totalPasivoNoCorriente)}`,
      `"TOTAL PASIVOS",${formatMoney(balanceGeneral.totalPasivo)}`,
      `""`,
      `"PATRIMONIO NETO"`,
      ...balanceGeneral.patrimonio.map(c => `${sanitizeCsvCell(`${c.codigo} - ${c.nombre}`, true)},${formatMoney(c.saldo)}`),
      `"Utilidad del Ejercicio",${formatMoney(balanceGeneral.utilidadEjercicio)}`,
      `"TOTAL PATRIMONIO",${formatMoney(balanceGeneral.totalPatrimonio)}`,
      `"TOTAL PASIVO + PATRIMONIO",${formatMoney(balanceGeneral.totalPasivoMasPatrimonio)}`,
      `"Cuadrado",${balanceGeneral.cuadrado ? 'SI' : 'NO'}`
    ];

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `estados_financieros_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* =========================================================================
          CABECERA PRINCIPAL: TÍTULO, SELECTOR DE PERÍODO Y ACCIONES
          ========================================================================= */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Finanzas y Estados Financieros
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Normas Internacionales NIIF • Balance General, P&L, Flujo de Efectivo y Razones Financieras
              </p>
            </div>
          </div>
        </div>

        {/* Acciones y Filtros */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Selector de Período */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setPeriodFilter('TODO')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                periodFilter === 'TODO' ? 'bg-white text-blue-700 shadow-3xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Histórico Total
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('ESTE_MES')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                periodFilter === 'ESTE_MES' ? 'bg-white text-blue-700 shadow-3xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Este Mes
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('ANIO_ACTUAL')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                periodFilter === 'ANIO_ACTUAL' ? 'bg-white text-blue-700 shadow-3xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Año Actual
            </button>
          </div>

          {/* Botón Imprimir */}
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer border border-slate-200"
            title="Imprimir informe formal de estados financieros"
          >
            <Printer className="w-4 h-4 text-slate-600" />
            <span>Imprimir</span>
          </button>

          {/* Botón Exportar CSV */}
          {canExportar && (
            <button
              type="button"
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs px-3.5 py-2 rounded-xl transition cursor-pointer border border-slate-200"
              title="Exportar estados financieros consolidados en formato CSV"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>CSV</span>
            </button>
          )}

          {/* Botón Recalcular Estados */}
          {canRecalcular && (
            <button
              type="button"
              onClick={handleRecalcularEstados}
              disabled={recalculating}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
              title="Sincronizar ventas, compras, gastos y recalcular estados financieros"
            >
              <RefreshCw className={`w-4 h-4 ${recalculating ? 'animate-spin' : ''}`} />
              <span>{recalculating ? 'Recalculando...' : 'Recalcular Estados'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Banner de Feedback de Recálculo Exitoso */}
      {recalcSuccessMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs p-3.5 rounded-2xl flex items-center justify-between shadow-xs animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{recalcSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setRecalcSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold text-xs"
          >
            ✕
          </button>
        </div>
      )}

      {/* =========================================================================
          SUB-PESTAÑAS DE NAVEGACIÓN FINANCIERA
          ========================================================================= */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('resumen')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'resumen'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <BarChart3 size={15} />
          <span>Resumen Ejecutivo & KPIs</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('balance')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'balance'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Scale size={15} />
          <span>Balance General Clasificado</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('resultados')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'resultados'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <TrendingUp size={15} />
          <span>Estado de Resultados (P&L)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('flujo')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'flujo'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Activity size={15} />
          <span>Flujo de Efectivo (NIC 7)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ratios')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'ratios'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Calculator size={15} />
          <span>Ratios y Salud Financiera</span>
        </button>
      </div>

      {/* =========================================================================
          CONTENIDO: PESTAÑA 1 - RESUMEN EJECUTIVO & KPIS
          ========================================================================= */}
      {activeTab === 'resumen' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Tarjetas KPI Superiores (Formato 10,000.00) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Activos Totales */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Total Activos (Efectivo/CxC/Inv)
                </span>
                <span className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                  <Landmark size={14} />
                </span>
              </div>
              <p className="text-2xl font-extrabold text-blue-900 mt-2 font-mono">
                {systemCurrency} {formatMoney(balanceGeneral.totalActivo)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
                <span>Corriente: {systemCurrency} {formatMoney(balanceGeneral.totalActivoCorriente)}</span>
                <span>Fijo: {systemCurrency} {formatMoney(balanceGeneral.totalActivoNoCorriente)}</span>
              </div>
            </div>

            {/* Pasivos Totales */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Total Pasivos (Obligaciones/CxP)
                </span>
                <span className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                  <ArrowDownLeft size={14} />
                </span>
              </div>
              <p className="text-2xl font-extrabold text-amber-700 mt-2 font-mono">
                {systemCurrency} {formatMoney(balanceGeneral.totalPasivo)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
                <span>Comercial CxP: {systemCurrency} {formatMoney(balanceGeneral.totalPasivoCorriente)}</span>
                <span>Endeudamiento: {financialRatios.endeudamiento}%</span>
              </div>
            </div>

            {/* Ingresos Operativos Totales */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Ingresos Operativos Totales
                </span>
                <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                  <ArrowUpRight size={14} />
                </span>
              </div>
              <p className="text-2xl font-extrabold text-emerald-700 mt-2 font-mono">
                {systemCurrency} {formatMoney(estadoResultados.totalVentas)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
                <span>Costo Ventas: -{systemCurrency} {formatMoney(estadoResultados.totalCostoVentas)}</span>
                <span className="font-bold text-emerald-700">MB: {financialRatios.margenBruto}%</span>
              </div>
            </div>

            {/* Utilidad Neta del Período */}
            <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 text-white p-5 rounded-2xl shadow-md relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-200">
                  Utilidad Neta del Período
                </span>
                <span className="p-1.5 rounded-lg bg-indigo-500/40 text-indigo-100">
                  <TrendingUp size={14} />
                </span>
              </div>
              <p className="text-2xl font-extrabold mt-2 font-mono">
                {systemCurrency} {formatMoney(estadoResultados.utilidadNeta)}
              </p>
              <div className="flex items-center justify-between text-[11px] text-indigo-200 mt-2 pt-2 border-t border-indigo-500/40">
                <span>Margen Neto: {financialRatios.margenNeto}%</span>
                <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                  estadoResultados.utilidadNeta >= 0 ? 'bg-emerald-400/20 text-emerald-300' : 'bg-rose-400/20 text-rose-300'
                }`}>
                  {estadoResultados.utilidadNeta >= 0 ? 'Ganancia' : 'Pérdida'}
                </span>
              </div>
            </div>
          </div>

          {/* Gráficos y Ecuación Fundamental Contable */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gráfico de Cascada: P&L */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider">
                  Estructura del Estado de Resultados (P&L)
                </h3>
                <span className="text-[11px] text-slate-400 font-mono">
                  {periodFilter === 'TODO' ? 'Histórico General' : periodFilter}
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dataChartPL} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="name" stroke="#64748b" fontSize={10} interval={0} angle={-15} textAnchor="end" />
                    <YAxis stroke="#64748b" fontSize={10} tickFormatter={(v) => `${formatMoney(v)}`} />
                    <Tooltip
                      formatter={(val: any) => [`${systemCurrency} ${formatMoney(val)}`, 'Monto']}
                      contentStyle={{ backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '11px' }}
                    />
                    <Bar dataKey="monto" radius={[6, 6, 0, 0]}>
                      {dataChartPL.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Ecuación Fundamental Contable y Comprobación NIIF */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider">
                    Ecuación Fundamental Contable
                  </h3>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                    balanceGeneral.cuadrado ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {balanceGeneral.cuadrado ? '✓ Cuadrado' : '⚠️ Descuadre'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Comprobación estricta de Activo = Pasivo + Patrimonio bajo normas contables NIIF / PCGE.
                </p>
              </div>

              <div className="space-y-3.5 my-auto">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-center sm:text-left">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                      Activo Total
                    </span>
                    <p className="text-lg font-black text-blue-700 font-mono mt-0.5">
                      {systemCurrency} {formatMoney(balanceGeneral.totalActivo)}
                    </p>
                  </div>

                  <span className="text-base font-black text-slate-400">=</span>

                  <div className="text-center">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                      Pasivo
                    </span>
                    <p className="text-lg font-black text-amber-600 font-mono mt-0.5">
                      {systemCurrency} {formatMoney(balanceGeneral.totalPasivo)}
                    </p>
                  </div>

                  <span className="text-base font-black text-slate-400">+</span>

                  <div className="text-center sm:text-right">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                      Patrimonio
                    </span>
                    <p className="text-lg font-black text-emerald-600 font-mono mt-0.5">
                      {systemCurrency} {formatMoney(balanceGeneral.totalPatrimonio)}
                    </p>
                  </div>
                </div>

                {/* Banner de Conformidad */}
                <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
                  balanceGeneral.cuadrado
                    ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
                    : 'bg-rose-50 text-rose-950 border-rose-200'
                }`}>
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                    balanceGeneral.cuadrado ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                  }`}>
                    <Scale size={16} />
                  </div>
                  <div className="text-xs">
                    <p className="font-extrabold">
                      {balanceGeneral.cuadrado ? 'Balance General Cuadrado al 100%' : 'Diferencia de Cuadratura Patrimonial'}
                    </p>
                    <p className={balanceGeneral.cuadrado ? 'text-emerald-700' : 'text-rose-700'}>
                      {balanceGeneral.cuadrado
                        ? 'La estructura patrimonial cumple la partida doble estricta (Diferencia: 0.00).'
                        : `Existe una diferencia de ${systemCurrency} ${formatMoney(balanceGeneral.diferencia)}. Haga clic en Recalcular Estados para sincronizar.`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Ratios Rápidos Inferiores */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Liquidez Corriente</span>
                  <span className="text-xs font-mono font-bold text-slate-900">{financialRatios.razonCorriente}x</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Capital de Trabajo</span>
                  <span className="text-xs font-mono font-bold text-blue-700">{systemCurrency} {formatMoney(financialRatios.capitalTrabajo)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Margen Neto</span>
                  <span className="text-xs font-mono font-bold text-emerald-700">{financialRatios.margenNeto}%</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONTENIDO: PESTAÑA 2 - BALANCE GENERAL CLASIFICADO
          ========================================================================= */}
      {activeTab === 'balance' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Barra de Filtro de Fecha de Corte */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center gap-2">
              <Calendar size={16} className="text-blue-600" />
              <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                Fecha de Corte del Balance:
              </span>
              <input
                type="date"
                value={fechaCorte}
                onChange={(e) => setFechaCorte(e.target.value)}
                className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div className="flex items-center gap-2 text-xs font-mono font-bold">
              <span className="text-slate-500">Comprobación:</span>
              <span className={`px-2.5 py-1 rounded-lg border ${
                balanceGeneral.cuadrado ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}>
                Activo: {systemCurrency} {formatMoney(balanceGeneral.totalActivo)} = Pasivo+Patrimonio: {systemCurrency} {formatMoney(balanceGeneral.totalPasivoMasPatrimonio)}
              </span>
            </div>
          </div>

          {/* Bloques Clasificados: Activos vs Pasivos y Patrimonio */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* COLUMNA 1: ACTIVOS */}
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-3.5 bg-blue-50/80 border-b border-blue-100 flex items-center justify-between">
                  <h3 className="text-xs font-black text-blue-900 uppercase tracking-wider">
                    1. Activos Corrientes (Circulante)
                  </h3>
                  <span className="font-mono font-bold text-xs text-blue-900">
                    {systemCurrency} {formatMoney(balanceGeneral.totalActivoCorriente)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceGeneral.activoCorriente.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 italic">No hay cuentas de activo corriente con saldo</div>
                  ) : (
                    balanceGeneral.activoCorriente.map(c => (
                      <div key={c.codigo} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div>
                          <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] border border-slate-200 mr-2">
                            {c.codigo}
                          </span>
                          <span className="font-semibold text-slate-900">{c.nombre}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {systemCurrency} {formatMoney(c.saldo)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-3.5 bg-cyan-50/80 border-b border-cyan-100 flex items-center justify-between">
                  <h3 className="text-xs font-black text-cyan-900 uppercase tracking-wider">
                    2. Activos No Corrientes (Fijos e Intangibles)
                  </h3>
                  <span className="font-mono font-bold text-xs text-cyan-900">
                    {systemCurrency} {formatMoney(balanceGeneral.totalActivoNoCorriente)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceGeneral.activoNoCorriente.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 italic">No hay cuentas de activo fijo registradas</div>
                  ) : (
                    balanceGeneral.activoNoCorriente.map(c => (
                      <div key={c.codigo} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div>
                          <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] border border-slate-200 mr-2">
                            {c.codigo}
                          </span>
                          <span className="font-semibold text-slate-900">{c.nombre}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {systemCurrency} {formatMoney(c.saldo)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Total Activos */}
              <div className="p-4 bg-blue-900 text-white rounded-2xl shadow-xs flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider">TOTAL ACTIVOS</span>
                <span className="text-lg font-mono font-black">{systemCurrency} {formatMoney(balanceGeneral.totalActivo)}</span>
              </div>
            </div>

            {/* COLUMNA 2: PASIVOS Y PATRIMONIO */}
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-3.5 bg-amber-50/80 border-b border-amber-100 flex items-center justify-between">
                  <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider">
                    3. Pasivos Corrientes (Corto Plazo)
                  </h3>
                  <span className="font-mono font-bold text-xs text-amber-900">
                    {systemCurrency} {formatMoney(balanceGeneral.totalPasivoCorriente)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceGeneral.pasivoCorriente.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 italic">No hay obligaciones a corto plazo</div>
                  ) : (
                    balanceGeneral.pasivoCorriente.map(c => (
                      <div key={c.codigo} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div>
                          <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] border border-slate-200 mr-2">
                            {c.codigo}
                          </span>
                          <span className="font-semibold text-slate-900">{c.nombre}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {systemCurrency} {formatMoney(c.saldo)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-3.5 bg-rose-50/80 border-b border-rose-100 flex items-center justify-between">
                  <h3 className="text-xs font-black text-rose-900 uppercase tracking-wider">
                    4. Pasivos No Corrientes (Largo Plazo)
                  </h3>
                  <span className="font-mono font-bold text-xs text-rose-900">
                    {systemCurrency} {formatMoney(balanceGeneral.totalPasivoNoCorriente)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceGeneral.pasivoNoCorriente.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 italic">No hay obligaciones de largo plazo</div>
                  ) : (
                    balanceGeneral.pasivoNoCorriente.map(c => (
                      <div key={c.codigo} className="p-3 flex items-center justify-between hover:bg-slate-50">
                        <div>
                          <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] border border-slate-200 mr-2">
                            {c.codigo}
                          </span>
                          <span className="font-semibold text-slate-900">{c.nombre}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {systemCurrency} {formatMoney(c.saldo)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Patrimonio Neto */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="p-3.5 bg-emerald-50/80 border-b border-emerald-100 flex items-center justify-between">
                  <h3 className="text-xs font-black text-emerald-900 uppercase tracking-wider">
                    5. Patrimonio Neto
                  </h3>
                  <span className="font-mono font-bold text-xs text-emerald-900">
                    {systemCurrency} {formatMoney(balanceGeneral.totalPatrimonio)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceGeneral.patrimonio.map(c => (
                    <div key={c.codigo} className="p-3 flex items-center justify-between hover:bg-slate-50">
                      <div>
                        <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] border border-slate-200 mr-2">
                          {c.codigo}
                        </span>
                        <span className="font-semibold text-slate-900">{c.nombre}</span>
                      </div>
                      <span className="font-mono font-bold text-slate-900">
                        {systemCurrency} {formatMoney(c.saldo)}
                      </span>
                    </div>
                  ))}
                  <div className="p-3 flex items-center justify-between bg-indigo-50/40">
                    <span className="font-bold text-indigo-950">Utilidad / (Pérdida) del Ejercicio</span>
                    <span className="font-mono font-bold text-indigo-900">
                      {systemCurrency} {formatMoney(balanceGeneral.utilidadEjercicio)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Total Pasivos + Patrimonio */}
              <div className="p-4 bg-slate-900 text-white rounded-2xl shadow-xs flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider">TOTAL PASIVOS Y PATRIMONIO</span>
                <span className="text-lg font-mono font-black">{systemCurrency} {formatMoney(balanceGeneral.totalPasivoMasPatrimonio)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONTENIDO: PESTAÑA 3 - ESTADO DE RESULTADOS (P&L EN CASCADA)
          ========================================================================= */}
      {activeTab === 'resultados' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Header del P&L */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
            <div className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase tracking-wider">
                  Estado de Rendimiento Financiero y Resultados
                </h3>
                <p className="text-xs text-slate-500">
                  Desglose de ingresos operacionales, costo comercial de ventas, gastos administrativos y utilidad neta.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">Período:</span>
                <span className="text-xs font-mono font-bold bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                  {startDate || 'Inicio'} — {endDate || 'Cierre'}
                </span>
              </div>
            </div>

            {/* Estructura en Cascada */}
            <div className="space-y-3 text-xs">
              {/* 1. Ingresos Operacionales / Ventas */}
              <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-emerald-950 uppercase text-[11px] block">
                    (+) Ingresos Operacionales (Ventas Netas)
                  </span>
                  <span className="text-[10.5px] text-emerald-700">Facturación comercial y ventas POS al contado y crédito</span>
                </div>
                <span className="font-mono font-black text-sm text-emerald-900">
                  +{systemCurrency} {formatMoney(estadoResultados.totalVentas)}
                </span>
              </div>

              {/* 2. Costo de Ventas */}
              <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-amber-950 uppercase text-[11px] block">
                    (-) Costo de Mercancía Vendida (Costo de Ventas)
                  </span>
                  <span className="text-[10.5px] text-amber-700">Costeo de inventario salido y compras de mercadería</span>
                </div>
                <span className="font-mono font-black text-sm text-amber-900">
                  -{systemCurrency} {formatMoney(estadoResultados.totalCostoVentas)}
                </span>
              </div>

              {/* 3. UTILIDAD BRUTA */}
              <div className="p-4 rounded-xl bg-blue-100/60 border border-blue-300 flex items-center justify-between">
                <div>
                  <span className="font-black text-blue-950 uppercase text-xs block">
                    (=) UTILIDAD BRUTA EN VENTAS
                  </span>
                  <span className="text-[10.5px] text-blue-700">
                    Margen Comercial Bruto: <strong className="font-mono">{financialRatios.margenBruto}%</strong>
                  </span>
                </div>
                <span className="font-mono font-black text-base text-blue-950">
                  {systemCurrency} {formatMoney(estadoResultados.utilidadBruta)}
                </span>
              </div>

              {/* 4. Gastos Operacionales */}
              <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-rose-950 uppercase text-[11px] block">
                    (-) Gastos Operacionales de Administración y Ventas
                  </span>
                  <span className="text-[10.5px] text-rose-700">Alquileres, nómina, servicios básicos y gastos generales</span>
                </div>
                <span className="font-mono font-black text-sm text-rose-900">
                  -{systemCurrency} {formatMoney(estadoResultados.totalGastosOperativos)}
                </span>
              </div>

              {/* 5. UTILIDAD OPERACIONAL (EBITDA) */}
              <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-between">
                <div>
                  <span className="font-black text-slate-900 uppercase text-xs block">
                    (=) UTILIDAD OPERATIVA (EBIT)
                  </span>
                  <span className="text-[10.5px] text-slate-600">
                    Margen Operacional: <strong className="font-mono">{financialRatios.margenOperativo}%</strong>
                  </span>
                </div>
                <span className="font-mono font-black text-base text-slate-900">
                  {systemCurrency} {formatMoney(estadoResultados.utilidadOperativa)}
                </span>
              </div>

              {/* 6. Otros Ingresos y Gastos */}
              {(estadoResultados.totalOtrosIngresos > 0 || estadoResultados.totalOtrosGastos > 0) && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-slate-700">
                  <span>(+/-) Rendimientos y Gastos Financieros Netos</span>
                  <span className="font-mono font-bold">
                    {systemCurrency} {formatMoney(estadoResultados.totalOtrosIngresos - estadoResultados.totalOtrosGastos)}
                  </span>
                </div>
              )}

              {/* 7. UTILIDAD NETA FINAL */}
              <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-700 to-indigo-900 text-white shadow-md flex items-center justify-between">
                <div>
                  <span className="font-black uppercase tracking-wider text-sm block">
                    (=) UTILIDAD NETA DEL EJERCICIO
                  </span>
                  <span className="text-xs text-indigo-200">
                    Rentabilidad Neta sobre Ventas: <strong className="font-mono text-white">{financialRatios.margenNeto}%</strong>
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-mono font-black block">
                    {systemCurrency} {formatMoney(estadoResultados.utilidadNeta)}
                  </span>
                  <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                    estadoResultados.utilidadNeta >= 0 ? 'bg-emerald-500/30 text-emerald-200' : 'bg-rose-500/30 text-rose-200'
                  }`}>
                    {estadoResultados.utilidadNeta >= 0 ? 'Resultado Favorable' : 'Déficit / Pérdida'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONTENIDO: PESTAÑA 4 - FLUJO DE EFECTIVO (NIC 7)
          ========================================================================= */}
      {activeTab === 'flujo' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
            <div className="border-b border-slate-100 pb-4">
              <h3 className="text-base font-black text-slate-900 uppercase tracking-wider">
                Estado de Flujos de Efectivo (Método Directo - NIC 7)
              </h3>
              <p className="text-xs text-slate-500">
                Movimientos reales de tesorería clasificados en actividades operativas, de inversión y financiamiento.
              </p>
            </div>

            <div className="space-y-4">
              {/* Actividades de Operación */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between font-bold text-xs text-slate-800">
                  <span className="uppercase tracking-wider">1. Flujos de Actividades de Operación</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {systemCurrency} {formatMoney(flujoEfectivo.totalFlujoOperacion)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 space-y-1 pt-1">
                  <div className="flex justify-between">
                    <span>Cobros procedentes de las ventas de bienes y servicios (Clientes CxC)</span>
                    <span className="font-mono text-slate-800">+{systemCurrency} {formatMoney(estadoResultados.totalVentas)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pagos a proveedores por el suministro de bienes y servicios (CxP)</span>
                    <span className="font-mono text-slate-800">-{systemCurrency} {formatMoney(estadoResultados.totalCostoVentas)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pagos por gastos operativos, nómina y servicios</span>
                    <span className="font-mono text-slate-800">-{systemCurrency} {formatMoney(estadoResultados.totalGastosOperativos)}</span>
                  </div>
                </div>
              </div>

              {/* Actividades de Inversión */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between font-bold text-xs text-slate-800">
                  <span className="uppercase tracking-wider">2. Flujos de Actividades de Inversión</span>
                  <span className="font-mono font-bold text-slate-700">
                    {systemCurrency} {formatMoney(flujoEfectivo.totalFlujoInversion)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Adquisición de activos fijos, propiedades, planta y equipo.
                </p>
              </div>

              {/* Actividades de Financiamiento */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between font-bold text-xs text-slate-800">
                  <span className="uppercase tracking-wider">3. Flujos de Actividades de Financiación</span>
                  <span className="font-mono font-bold text-slate-700">
                    {systemCurrency} {formatMoney(flujoEfectivo.totalFlujoFinanciacion)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Préstamos bancarios obtenidos o amortizados y aportaciones de capital.
                </p>
              </div>

              {/* Flujo Neto */}
              <div className="p-4 rounded-2xl bg-blue-900 text-white flex items-center justify-between">
                <div>
                  <span className="font-bold text-xs uppercase tracking-wider block">
                    Variación Neta de Efectivo del Período
                  </span>
                  <span className="text-[11px] text-blue-200">
                    Saldo Inicial: {systemCurrency} {formatMoney(flujoEfectivo.saldoInicialEfectivo)} → Saldo Final: {systemCurrency} {formatMoney(flujoEfectivo.saldoFinalEfectivo)}
                  </span>
                </div>
                <span className="text-xl font-mono font-black">
                  {systemCurrency} {formatMoney(flujoEfectivo.variacionNetaEfectivo || estadoResultados.utilidadNeta)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CONTENIDO: PESTAÑA 5 - RATIOS Y SALUD FINANCIERA
          ========================================================================= */}
      {activeTab === 'ratios' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Grid de Ratios Financieros Clave */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Liquidez Corriente */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Liquidez Corriente
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  financialRatios.razonCorriente >= 1.5 ? 'bg-emerald-100 text-emerald-800' :
                  financialRatios.razonCorriente >= 1.0 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                }`}>
                  {financialRatios.razonCorriente >= 1.5 ? 'Óptimo' : financialRatios.razonCorriente >= 1.0 ? 'Aceptable' : 'Riesgo'}
                </span>
              </div>
              <div>
                <p className="text-2xl font-black font-mono text-slate-900">{financialRatios.razonCorriente}x</p>
                <p className="text-[10.5px] text-slate-500 mt-1">Activo Corriente / Pasivo Corriente</p>
              </div>
              <p className="text-[10.5px] text-slate-400 border-t border-slate-100 pt-2">
                Capacidad de la empresa para cubrir sus deudas a corto plazo con activos líquidos.
              </p>
            </div>

            {/* Prueba Ácida */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Prueba Ácida (Quick Ratio)
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  financialRatios.pruebaAcida >= 1.0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {financialRatios.pruebaAcida >= 1.0 ? 'Sólido' : 'Precaución'}
                </span>
              </div>
              <div>
                <p className="text-2xl font-black font-mono text-slate-900">{financialRatios.pruebaAcida}x</p>
                <p className="text-[10.5px] text-slate-500 mt-1">(Activo Corr. - Inventario) / Pasivo</p>
              </div>
              <p className="text-[10.5px] text-slate-400 border-t border-slate-100 pt-2">
                Capacidad inmediata de pago sin depender de la venta previa de inventario físico.
              </p>
            </div>

            {/* Margen Bruto */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Margen Comercial Bruto
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                  Comercial
                </span>
              </div>
              <div>
                <p className="text-2xl font-black font-mono text-blue-700">{financialRatios.margenBruto}%</p>
                <p className="text-[10.5px] text-slate-500 mt-1">Utilidad Bruta / Ventas Netas</p>
              </div>
              <p className="text-[10.5px] text-slate-400 border-t border-slate-100 pt-2">
                Porcentaje de cada córdoba vendido que queda tras cubrir el costo directo del producto.
              </p>
            </div>

            {/* Endeudamiento Patrimonial */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Nivel de Endeudamiento
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  financialRatios.endeudamiento <= 50 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {financialRatios.endeudamiento <= 50 ? 'Saludable' : 'Alto'}
                </span>
              </div>
              <div>
                <p className="text-2xl font-black font-mono text-slate-900">{financialRatios.endeudamiento}%</p>
                <p className="text-[10.5px] text-slate-500 mt-1">Pasivo Total / Activo Total</p>
              </div>
              <p className="text-[10.5px] text-slate-400 border-t border-slate-100 pt-2">
                Proporción de los activos de la empresa financiada con deuda y cuentas por pagar.
              </p>
            </div>
          </div>

          {/* Diagnóstico Ejecutivo de Salud Financiera */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider">
              Diagnóstico Ejecutivo y Recomendaciones
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <span className="font-bold text-slate-900 block flex items-center gap-1.5">
                  <CheckCircle2 size={15} className="text-emerald-600" /> Posición de Liquidez
                </span>
                <p className="text-slate-600">
                  {financialRatios.capitalTrabajo >= 0
                    ? `Cuenta con un capital de trabajo neto positivo de ${systemCurrency} ${formatMoney(financialRatios.capitalTrabajo)}, permitiendo operar sin asfixia de caja.`
                    : `El capital de trabajo es negativo (${systemCurrency} ${formatMoney(financialRatios.capitalTrabajo)}). Conviene acelerar el cobro a clientes.`}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <span className="font-bold text-slate-900 block flex items-center gap-1.5">
                  <Briefcase size={15} className="text-blue-600" /> Eficiencia en Margen
                </span>
                <p className="text-slate-600">
                  {financialRatios.margenNeto > 15
                    ? `Margen neto excelente (${financialRatios.margenNeto}%). La estructura de costos y gastos operativos se encuentra bajo control.`
                    : financialRatios.margenNeto >= 5
                    ? `Margen neto moderado (${financialRatios.margenNeto}%). Mantenga monitoreo continuo sobre gastos administrativos.`
                    : `Margen bajo (${financialRatios.margenNeto}%). Revise precios de venta y reduzca costos operativos.`}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <span className="font-bold text-slate-900 block flex items-center gap-1.5">
                  <Scale size={15} className="text-indigo-600" /> Solvencia Contable
                </span>
                <p className="text-slate-600">
                  {balanceGeneral.cuadrado
                    ? 'La ecuación contable se encuentra al 100% de conformidad con las normativas NIIF, garantizando estados financieros confiables para auditoría.'
                    : 'Discrepancia temporal detectada en el balance. Pulse «Recalcular Estados» para reasentar transacciones pendientes.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
