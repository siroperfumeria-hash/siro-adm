import React, { useMemo, useState, useEffect } from 'react';
import { 
  ShoppingBag, 
  Truck, 
  DollarSign, 
  ArrowUpRight, 
  ArrowDownLeft, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowRight,
  Receipt,
  Scale,
  LockOpen
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, CartesianGrid, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from 'recharts';
import { Invoice, Product, Client, Supplier, Purchase, CreditDebitNote } from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { hoyLocal } from '../utils/dateUtils';
import { formatMoney, formatCurrency } from '../utils/formatters';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { isCreditPurchase } from '../utils/supplierCreditValidation';
import SiroDashboardPanel from './SiroDashboardPanel';

interface DashboardViewProps {
  invoices: Invoice[];
  products: Product[];
  clients: Client[];
  suppliers: Supplier[];
  purchases: Purchase[];
  creditDebitNotes?: CreditDebitNote[];
  onNavigate: (tab: any) => void;
}

const COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#64748b'];

function formatPeriodoName(periodoCode: string): string {
  if (!periodoCode || !periodoCode.includes('-')) return periodoCode || 'Período Activo';
  const [y, m] = periodoCode.split('-');
  const meses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const mesIndex = parseInt(m, 10) - 1;
  const mesName = meses[mesIndex] || m;
  return `${mesName} ${y}`;
}

export default function DashboardView({
  invoices,
  products,
  clients,
  suppliers,
  purchases,
  creditDebitNotes = [],
  onNavigate
}: DashboardViewProps) {
  const { can, canAny } = useUserPermissions();
  const canVerSaldos = can('dashboard.ver_saldos');
  const canVerCostosInv = can('inventario.costos');
  const [chartsReady, setChartsReady] = useState(false);
  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  useEffect(() => {
    let rafId2 = 0;
    const rafId1 = requestAnimationFrame(() => {
      rafId2 = requestAnimationFrame(() => {
        setChartsReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(rafId1);
      if (rafId2) cancelAnimationFrame(rafId2);
    };
  }, []);
  const canNav = (tab: string): boolean => {
    switch (tab) {
      case 'ventas': return canAny(['ventas.ver', 'ventas.crear', 'ventas.notas', 'ventas.anular']);
      case 'compras': return canAny(['compras.ver', 'compras.crear', 'compras.ordenes', 'compras.anular']);
      case 'contabilidad': return canAny(['contabilidad.ver', 'contabilidad.asientos_manuales', 'contabilidad.importar_cuentas', 'contabilidad.periodos']);
      case 'finanzas': return canAny(['finanzas.ver', 'finanzas.recalcular']);
      case 'cuentas_por_cobrar': return canAny(['cuentas_por_cobrar.ver', 'cuentas_por_cobrar.cobrar']);
      case 'cuentas_por_pagar': return canAny(['cuentas_por_pagar.ver', 'cuentas_por_pagar.pagar']);
      case 'inventario': return canAny(['inventario.ver', 'inventario.crear', 'inventario.ajustes', 'inventario.costos', 'inventario.importar']);
      case 'planilla': return canAny(['planilla.ver', 'planilla.calcular', 'planilla.pagar']);
      case 'respaldos': return canAny(['sistema.respaldos', 'sistema.restaurar']);
      default: return true;
    }
  };
  const navigateIfAllowed = (tab: string) => {
    if (canNav(tab)) onNavigate(tab);
  };
  const tipoCambio = 36.50;

  // 1. GESTIÓN DE PERÍODOS CONTABLES (PRIORIZANDO EL PERÍODO ACTUAL ABIERTO)
  const periodos = useMemo(() => {
    try {
      return accountingEngine.getPeriodos();
    } catch {
      return [];
    }
  }, []);

  const openPeriods = useMemo(() => {
    return periodos.filter(p => p.estado === 'ABIERTO');
  }, [periodos]);

  // Selección inicial: el período abierto del mes actual o el período abierto más reciente
  const selectedPeriod = useMemo<string>(() => {
    try {
      const list = accountingEngine.getPeriodos();
      const hoyPeriod = hoyLocal().slice(0, 7);
      const curr = list.find(p => p.periodo === hoyPeriod && p.estado === 'ABIERTO');
      if (curr) return curr.periodo;
      const openList = list.filter(p => p.estado === 'ABIERTO');
      if (openList.length > 0) return openList[openList.length - 1].periodo;
      return hoyPeriod;
    } catch {
      return hoyLocal().slice(0, 7);
    }
  }, []);

  const selectedPeriodObj = useMemo(() => {
    return periodos.find(p => p.periodo === selectedPeriod);
  }, [periodos, selectedPeriod]);

  const isPeriodoAbierto = selectedPeriodObj ? selectedPeriodObj.estado === 'ABIERTO' : true;

  // 2. FILTRADO ESTRICTO DE OPERACIONES POR EL PERÍODO CONTABLE SELECCIONADO (ABIERTO)
  const periodInvoices = useMemo(() => {
    return invoices.filter(inv => {
      if (inv.status === 'reembolsada' || inv.documentType === 'proforma') return false;
      const fecha = (inv.date || '').slice(0, 7);
      return fecha === selectedPeriod;
    });
  }, [invoices, selectedPeriod]);

  const periodPurchases = useMemo(() => {
    return purchases.filter(p => {
      if (p.status === 'anulada') return false;
      const fecha = (p.date || '').slice(0, 7);
      return fecha === selectedPeriod;
    });
  }, [purchases, selectedPeriod]);

  // Métricas de Ventas del Período
  const totalVentasNIO = useMemo(() => {
    return periodInvoices.reduce((sum, inv) => sum + (inv.total || 0), 0);
  }, [periodInvoices]);

  const totalVentasUSD = totalVentasNIO / tipoCambio;

  const ventasContadoNIO = useMemo(() => {
    return periodInvoices
      .filter(inv => inv.paymentTerm !== 'Crédito')
      .reduce((sum, inv) => sum + (inv.total || 0), 0);
  }, [periodInvoices]);

  const ventasCreditoNIO = useMemo(() => {
    return periodInvoices
      .filter(inv => inv.paymentTerm === 'Crédito')
      .reduce((sum, inv) => sum + (inv.total || 0), 0);
  }, [periodInvoices]);

  // Cuentas por Cobrar generadas en el Período
  const cuentasPorCobrarPeriodoNIO = useMemo(() => {
    return periodInvoices
      .filter(inv => inv.paymentTerm === 'Crédito' && inv.paymentStatus !== 'cancelada')
      .reduce((sum, inv) => {
        const paymentsNet = (inv.payments || []).reduce((ps, p) => {
          if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') return ps - Number(p.amount || 0);
          return ps + Number(p.amount || 0);
        }, 0);
        const saldo = (inv.total || 0) - (inv.amountPaid || 0) - paymentsNet;
        return sum + Math.max(0, saldo);
      }, 0);
  }, [periodInvoices]);

  // Cuentas por Pagar generadas en el Período
  const cuentasPorPagarPeriodoNIO = useMemo(() => {
    return periodPurchases
      .filter(p => isCreditPurchase(p))
      .reduce((sum, p) => {
        const paymentsNet = (p.payments || []).reduce((ps, pay) => {
          if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return ps - Number(pay.amount || 0);
          return ps + Number(pay.amount || 0);
        }, 0);
        const saldo = (p.netoAPagar ?? p.total ?? 0) - paymentsNet;
        return sum + Math.max(0, saldo);
      }, 0);
  }, [periodPurchases]);

  // Compras Totales del Período
  const totalComprasPeriodoNIO = useMemo(() => {
    return periodPurchases.reduce((sum, p) => sum + (p.total || 0), 0);
  }, [periodPurchases]);

  // 3. ESTADO DE RESULTADOS (P&G) DEL PERÍODO DESDE EL MOTOR CONTABLE
  const estadoResultados = useMemo(() => {
    try {
      const startDate = `${selectedPeriod}-01`;
      const endDate = `${selectedPeriod}-31`;
      return accountingEngine.getEstadoResultados({ startDate, endDate });
    } catch {
      return null;
    }
  }, [selectedPeriod]);

  // 4. INTEGRIDAD DE PARTIDA DOBLE DEL PERÍODO ABIERTO
  const partidaDobleStatus = useMemo(() => {
    try {
      const asientos = accountingEngine.getAsientos();
      const periodAsientos = asientos.filter(a => 
        a.estado !== 'ANULADO' && (a.fecha || '').slice(0, 7) === selectedPeriod
      );
      let totalDebe = 0;
      let totalHaber = 0;
      periodAsientos.forEach(a => {
        totalDebe += Number(a.totalDebe || 0);
        totalHaber += Number(a.totalHaber || 0);
      });
      const diff = Math.abs(totalDebe - totalHaber);
      return {
        totalDebe,
        totalHaber,
        diff,
        isBalanced: diff < 0.05,
        totalAsientos: periodAsientos.length
      };
    } catch {
      return { totalDebe: 0, totalHaber: 0, diff: 0, isBalanced: true, totalAsientos: 0 };
    }
  }, [selectedPeriod]);

  // 5. INVENTARIO FÍSICO VALORIZADO (VALOR PATRIMONIAL ACTUAL)
  const valorInventarioNIO = useMemo(() => {
    return products.reduce((sum, p) => sum + (p.cost || 0) * (p.stock || 0), 0);
  }, [products]);

  const productosStockBajo = useMemo(() => {
    return products.filter(p => (p.stock || 0) <= (p.minStock || 5));
  }, [products]);

  // 6. EVOLUCIÓN DIARIA DEL PERÍODO SELECCIONADO (GRÁFICO DE OPERACIONES)
  const chartDataDias = useMemo(() => {
    const diasMap: Record<string, { fecha: string; dayNum: number; ventas: number; compras: number }> = {};

    periodInvoices.forEach(inv => {
      const f = (inv.date || '').slice(0, 10);
      if (f.startsWith(selectedPeriod)) {
        const day = parseInt(f.slice(8, 10), 10);
        if (!diasMap[f]) {
          diasMap[f] = { fecha: `Día ${day}`, dayNum: day, ventas: 0, compras: 0 };
        }
        diasMap[f].ventas += Number(inv.total || 0);
      }
    });

    periodPurchases.forEach(pur => {
      const f = (pur.date || '').slice(0, 10);
      if (f.startsWith(selectedPeriod)) {
        const day = parseInt(f.slice(8, 10), 10);
        if (!diasMap[f]) {
          diasMap[f] = { fecha: `Día ${day}`, dayNum: day, ventas: 0, compras: 0 };
        }
        diasMap[f].compras += Number(pur.total || 0);
      }
    });

    const entries = Object.entries(diasMap)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([_, val]) => ({ fecha: val.fecha, ventas: val.ventas, compras: val.compras }));

    if (entries.length === 0) {
      return [
        { fecha: 'Día 1', ventas: 0, compras: 0 },
        { fecha: 'Día 5', ventas: 0, compras: 0 },
        { fecha: 'Día 10', ventas: 0, compras: 0 },
        { fecha: 'Día 15', ventas: 0, compras: 0 },
        { fecha: 'Día 20', ventas: 0, compras: 0 },
        { fecha: 'Día 28', ventas: 0, compras: 0 }
      ];
    }
    return entries;
  }, [periodInvoices, periodPurchases, selectedPeriod]);

  // 7. MÉTODOS DE COBRO DEL PERÍODO (PIE CHART)
  const metodosPagoData = useMemo(() => {
    const metodos: Record<string, number> = {
      'Efectivo': 0,
      'Transferencia': 0,
      'Tarjeta': 0,
      'Cheque': 0,
      'Crédito': 0
    };

    periodInvoices.forEach(inv => {
      if (inv.paymentTerm === 'Crédito') {
        metodos['Crédito'] += Number(inv.total || 0);
      } else {
        const m = inv.paymentMethod || 'Efectivo';
        if (metodos[m] !== undefined) {
          metodos[m] += Number(inv.total || 0);
        } else {
          metodos['Efectivo'] += Number(inv.total || 0);
        }
      }
    });

    return Object.entries(metodos)
      .filter(([_, val]) => val > 0)
      .map(([name, value]) => ({ name, value }));
  }, [periodInvoices]);

  // 8. ÚLTIMAS FACTURAS DEL PERÍODO
  const ultimasFacturas = useMemo(() => {
    return [...periodInvoices]
      .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
      .slice(0, 5);
  }, [periodInvoices]);

  return (
    <div className="w-full max-w-full min-w-0 space-y-3 pb-2">
      
      {/* 1. HEADER EJECUTIVO COMPACTO */}
      <div className="bg-slate-900 text-white rounded-2xl p-3.5 sm:p-4 border border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-400 mb-1 flex-wrap">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="font-semibold text-slate-300">Sistema ERP Sigma</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-300">C$ (NIO)</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-300">T.C.: C$ {formatMoney(tipoCambio)}</span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
              Panel Principal de Control
            </h1>
            <div className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              isPeriodoAbierto 
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' 
                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
            }`}>
              <LockOpen size={12} className={isPeriodoAbierto ? 'text-emerald-400' : 'text-amber-400'} />
              <span>{isPeriodoAbierto ? 'Período Abierto' : 'Período Cerrado'}: {formatPeriodoName(selectedPeriod)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-start md:self-auto px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/80 text-[11px] font-semibold text-slate-300 shrink-0 flex-wrap">
          <span><strong className="text-white font-mono">{periodInvoices.length}</strong> ventas</span>
          <span className="text-slate-600">·</span>
          <span><strong className="text-white font-mono">{periodPurchases.length}</strong> compras</span>
          <span className="text-slate-600">·</span>
          <span><strong className="text-emerald-400 font-mono">{partidaDobleStatus.totalAsientos}</strong> movimientos</span>
        </div>
      </div>

      {/* PANEL SIRO PERFUMES & SIRO CLUB DESDE BASE DE DATOS */}
      <SiroDashboardPanel onNavigate={navigateIfAllowed} />

      {/* 2. TARJETAS DE KPIS FINANCIEROS Y OPERATIVOS DEL PERÍODO */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
        
        {/* KPI 1: Ventas Facturadas del Período */}
        <div 
          onClick={() => navigateIfAllowed('ventas')}
          className={`min-w-0 bg-white p-2.5 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs transition ${canNav('ventas') ? 'hover:border-emerald-300 cursor-pointer group' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between gap-1 text-slate-500 text-[10.5px] sm:text-[11px] font-bold mb-1.5">
            <span className="truncate">Ventas del Período</span>
            <div className="p-1 rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition shrink-0">
              <ShoppingBag size={13} />
            </div>
          </div>
          <div className="font-mono text-sm sm:text-lg font-black text-slate-900 tracking-tight truncate">
            {canVerSaldos ? `C$ ${formatMoney(totalVentasNIO)}` : '••••••'}
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            <span className="font-mono text-emerald-700 font-bold truncate">{canVerSaldos ? `$${formatMoney(totalVentasUSD)} USD` : 'Oculto'}</span>
            <span>·</span>
            <span className="shrink-0">{periodInvoices.length} fact.</span>
          </div>
        </div>

        {/* KPI 2: Compras del Período */}
        <div 
          onClick={() => navigateIfAllowed('compras')}
          className={`min-w-0 bg-white p-2.5 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs transition ${canNav('compras') ? 'hover:border-blue-300 cursor-pointer group' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between gap-1 text-slate-500 text-[10.5px] sm:text-[11px] font-bold mb-1.5">
            <span className="truncate">Compras del Período</span>
            <div className="p-1 rounded-lg bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition shrink-0">
              <Truck size={13} />
            </div>
          </div>
          <div className="font-mono text-sm sm:text-lg font-black text-slate-900 tracking-tight truncate">
            {canVerSaldos ? `C$ ${formatMoney(totalComprasPeriodoNIO)}` : '••••••'}
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            <span className="shrink-0">{periodPurchases.length} comp.</span>
            <span>·</span>
            <span className="font-mono font-semibold truncate">{canVerSaldos ? `$${formatMoney(totalComprasPeriodoNIO / tipoCambio)} USD` : 'Oculto'}</span>
          </div>
        </div>

        {/* KPI 3: Cuentas por Cobrar generadas en el Período */}
        <div 
          onClick={() => navigateIfAllowed('cuentas_por_cobrar')}
          className={`min-w-0 bg-white p-2.5 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs transition ${canNav('cuentas_por_cobrar') ? 'hover:border-blue-300 cursor-pointer group' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between gap-1 text-slate-500 text-[10.5px] sm:text-[11px] font-bold mb-1.5">
            <span className="truncate">Cobros del Período</span>
            <div className="p-1 rounded-lg bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition shrink-0">
              <ArrowUpRight size={13} />
            </div>
          </div>
          <div className="font-mono text-sm sm:text-lg font-black text-blue-700 tracking-tight truncate">
            {canVerSaldos ? `C$ ${formatMoney(cuentasPorCobrarPeriodoNIO)}` : '••••••'}
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            <span>Créditos</span>
            <span>·</span>
            <span className="font-mono font-semibold truncate">{canVerSaldos ? `$${formatMoney(cuentasPorCobrarPeriodoNIO / tipoCambio)} USD` : 'Oculto'}</span>
          </div>
        </div>

        {/* KPI 5: Cuentas por Pagar generadas en el Período */}
        <div 
          onClick={() => navigateIfAllowed('cuentas_por_pagar')}
          className={`min-w-0 bg-white p-2.5 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs transition ${canNav('cuentas_por_pagar') ? 'hover:border-purple-300 cursor-pointer group' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between gap-1 text-slate-500 text-[10.5px] sm:text-[11px] font-bold mb-1.5">
            <span className="truncate">Pagos del Período</span>
            <div className="p-1 rounded-lg bg-purple-50 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition shrink-0">
              <ArrowDownLeft size={13} />
            </div>
          </div>
          <div className="font-mono text-sm sm:text-lg font-black text-purple-700 tracking-tight truncate">
            {canVerSaldos ? `C$ ${formatMoney(cuentasPorPagarPeriodoNIO)}` : '••••••'}
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            <span>Deuda comercial</span>
          </div>
        </div>

        {/* KPI 6: Salud Contable y Partida Doble del Período */}
        <div 
          onClick={() => navigateIfAllowed('contabilidad')}
          className={`min-w-0 bg-white p-2.5 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-2xs transition ${canNav('contabilidad') ? 'hover:border-emerald-300 cursor-pointer group' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between gap-1 text-slate-500 text-[10.5px] sm:text-[11px] font-bold mb-1.5">
            <span className="truncate">Partida Doble NIIF</span>
            <div className={`p-1 rounded-lg transition shrink-0 ${
              partidaDobleStatus.isBalanced 
                ? 'bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white' 
                : 'bg-rose-50 text-rose-600'
            }`}>
              <Scale size={13} />
            </div>
          </div>
          <div className={`font-mono text-sm sm:text-lg font-black tracking-tight truncate ${
            partidaDobleStatus.isBalanced ? 'text-emerald-700' : 'text-rose-600'
          }`}>
            {partidaDobleStatus.isBalanced ? 'Balanceado 100%' : 'Descuadre'}
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] sm:text-[11px] text-slate-500 truncate">
            <span>{partidaDobleStatus.totalAsientos} asient.</span>
            <span>·</span>
            <span className="truncate">Dif: {canVerSaldos ? `C$ ${formatMoney(partidaDobleStatus.diff)}` : '••••'}</span>
          </div>
        </div>

      </div>

      {/* 3. GRÁFICOS INTERACTIVOS (2 COLUMNAS) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 min-w-0">
        
        {/* Gráfico 1: Ventas vs Compras en el Período */}
        <div className="lg:col-span-2 min-w-0 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs chart-smooth-enter">
          <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-slate-900">
                Flujo Operativo en {formatPeriodoName(selectedPeriod)}
              </h2>
              <p className="text-[11px] text-slate-400">
                Ingresos facturados y egresos por compras del período
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium">
              <span className="flex items-center gap-1.5 text-emerald-700 font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Ventas
              </span>
              <span className="flex items-center gap-1.5 text-blue-700 font-bold">
                <span className="w-2 h-2 rounded-full bg-blue-500" /> Compras
              </span>
            </div>
          </div>

          <div
            className={`h-44 sm:h-48 xl:h-52 w-full transition-opacity duration-300 ease-out ${
              chartsReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {!canVerSaldos ? (
              <div className="h-full flex items-center justify-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500 font-semibold">
                Cifras financieras ocultas por política de permisos (dashboard.ver_saldos).
              </div>
            ) : !chartsReady ? (
              <div className="h-full w-full rounded-xl bg-slate-50/70" aria-hidden="true" />
            ) : (
              <ResponsiveContainer key={`area-${selectedPeriod}`} width="100%" height="100%" minWidth={0} debounce={120}>
                <AreaChart data={chartDataDias} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="ventasGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="comprasGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="fecha" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                  <YAxis
                    width={62}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `C$ ${v >= 1000 ? `${(Number(v) / 1000).toFixed(1)}k` : v}`}
                  />
                  <Tooltip
                    formatter={(val: any) => [`C$ ${formatMoney(val)}`, '']}
                    cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '4 4' }}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={180}
                    animationEasing="ease-out"
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      color: '#fff',
                      fontSize: '12px',
                      boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.25)'
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="ventas"
                    name="Ventas"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#ventasGrad)"
                    isAnimationActive={!prefersReducedMotion}
                    animationBegin={60}
                    animationDuration={680}
                    animationEasing="ease-out"
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff', fill: '#10b981' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="compras"
                    name="Compras"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#comprasGrad)"
                    isAnimationActive={!prefersReducedMotion}
                    animationBegin={140}
                    animationDuration={720}
                    animationEasing="ease-out"
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff', fill: '#3b82f6' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Gráfico 2: Métodos de Cobro del Período */}
        <div className="min-w-0 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col justify-between chart-smooth-enter-delay">
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-slate-900">Modalidad de Cobros del Período</h2>
            <p className="text-[11px] text-slate-400">Distribución de ingresos por modalidad de pago</p>
          </div>

          <div
            className={`h-36 sm:h-40 w-full my-auto flex items-center justify-center transition-opacity duration-300 ease-out ${
              chartsReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {!canVerSaldos ? (
              <div className="text-xs text-slate-400 text-center px-4">
                Montos restringidos (dashboard.ver_saldos).
              </div>
            ) : metodosPagoData.length === 0 ? (
              <div className="text-xs text-slate-400 text-center px-4">
                Sin movimientos de cobranza registrados en {formatPeriodoName(selectedPeriod)}
              </div>
            ) : !chartsReady ? (
              <div className="w-28 h-28 rounded-full border-[14px] border-slate-100" aria-hidden="true" />
            ) : (
              <ResponsiveContainer key={`pie-${selectedPeriod}`} width="100%" height="100%" minWidth={0} debounce={120}>
                <PieChart>
                  <Pie
                    data={metodosPagoData}
                    cx="50%"
                    cy="50%"
                    startAngle={90}
                    endAngle={-270}
                    innerRadius={38}
                    outerRadius={58}
                    paddingAngle={3}
                    cornerRadius={5}
                    stroke="#ffffff"
                    strokeWidth={2}
                    dataKey="value"
                    isAnimationActive={!prefersReducedMotion}
                    animationBegin={100}
                    animationDuration={650}
                    animationEasing="ease-out"
                  >
                    {metodosPagoData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: any) => [`C$ ${formatMoney(val)}`, '']}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={180}
                    animationEasing="ease-out"
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '12px',
                      color: '#fff',
                      fontSize: '11px',
                      boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.25)'
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
            {metodosPagoData.slice(0, 4).map((m, idx) => (
              <div key={m.name} className="flex items-center gap-1.5 truncate">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                <span className="text-slate-600 truncate">{m.name}:</span>
                <span className="font-mono font-bold text-slate-900">{canVerSaldos ? `C$ ${formatMoney(m.value)}` : '••••'}</span>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* 4. BLOQUE OPERATIVO: FACTURAS DEL PERÍODO Y STOCK CRÍTICO */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 min-w-0">
        
        {/* Panel Izquierdo: Facturas Emitidas en el Período */}
        <div className="min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Receipt size={15} className="text-emerald-600 shrink-0" />
              <h3 className="font-bold text-xs sm:text-sm text-slate-900 truncate">
                Facturas en {formatPeriodoName(selectedPeriod)}
              </h3>
            </div>
            {canNav('ventas') && (
              <button
                type="button"
                onClick={() => navigateIfAllowed('ventas')}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 transition flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Ver todas</span>
                <ArrowRight size={12} />
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                  <th className="py-2 px-2.5">Comprobante</th>
                  <th className="py-2 px-2.5 hidden sm:table-cell">Fecha</th>
                  <th className="py-2 px-2.5">Cliente</th>
                  <th className="py-2 px-2.5 hidden sm:table-cell">Término</th>
                  <th className="py-2 px-2.5 text-right">Total</th>
                  <th className="py-2 px-2.5 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {ultimasFacturas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400 font-sans text-xs">
                      No hay facturas emitidas en el período {formatPeriodoName(selectedPeriod)}.
                    </td>
                  </tr>
                ) : (
                  ultimasFacturas.map(inv => (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-1.5 px-2.5 font-bold text-blue-700 whitespace-nowrap">{inv.number}</td>
                      <td className="py-1.5 px-2.5 font-sans text-slate-500 hidden sm:table-cell whitespace-nowrap">{(inv.date || '').slice(0, 10)}</td>
                      <td className="py-1.5 px-2.5 font-sans text-slate-800 truncate max-w-[120px]" title={inv.client?.name}>
                        {inv.client?.name || 'Cliente Varios'}
                      </td>
                      <td className="py-1.5 px-2.5 font-sans text-slate-600 hidden sm:table-cell whitespace-nowrap">
                        {inv.paymentTerm === 'Crédito' ? (
                          <span className="text-purple-700 font-semibold">Crédito</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Contado</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                        {canVerSaldos ? `C$ ${formatMoney(inv.total)}` : '••••••'}
                      </td>
                      <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                          inv.status === 'completada' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {inv.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Panel Derecho: Alertas de Stock Bajo & Valoración de Inventario */}
        <div className="min-w-0 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle size={15} className="text-amber-500 shrink-0" />
              <h3 className="font-bold text-xs sm:text-sm text-slate-900 truncate">Alertas de Stock & Reabastecimiento</h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {canVerSaldos && canVerCostosInv && (
                <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
                  Valor: C$ {valorInventarioNIO.toLocaleString('es-NI', { maximumFractionDigits: 0 })}
                </span>
              )}
              {canNav('inventario') && (
                <button
                  type="button"
                  onClick={() => navigateIfAllowed('inventario')}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 transition flex items-center gap-1 cursor-pointer"
                >
                  <span>Inventario</span>
                  <ArrowRight size={12} />
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                  <th className="py-2 px-2.5 hidden sm:table-cell">Código</th>
                  <th className="py-2 px-2.5">Producto</th>
                  <th className="py-2 px-2.5 text-center">Stock</th>
                  <th className="py-2 px-2.5 text-center">Mínimo</th>
                  <th className="py-2 px-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {productosStockBajo.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400 font-sans text-xs">
                      <div className="flex items-center justify-center gap-2 text-emerald-600 font-bold">
                        <CheckCircle2 size={15} />
                        <span>Inventario óptimo: todos los productos tienen stock suficiente.</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  productosStockBajo.slice(0, 5).map(prod => (
                    <tr key={prod.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-1.5 px-2.5 font-bold text-slate-600 hidden sm:table-cell whitespace-nowrap">{prod.code}</td>
                      <td className="py-1.5 px-2.5 font-sans text-slate-800 truncate max-w-[140px]" title={prod.name}>
                        {prod.name}
                      </td>
                      <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          prod.stock <= 0 ? 'bg-rose-100 text-rose-800 font-black' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {prod.stock} {prod.unit || 'uds'}
                        </span>
                      </td>
                      <td className="py-1.5 px-2.5 text-center text-slate-500 whitespace-nowrap">
                        {prod.minStock || 5}
                      </td>
                      <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                        {canNav('compras') && (
                          <button
                            type="button"
                            onClick={() => navigateIfAllowed('compras')}
                            className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold rounded text-[10px] transition cursor-pointer"
                          >
                            Comprar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>

    </div>
  );
}
