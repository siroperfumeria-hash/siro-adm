import React, { useMemo, useState } from 'react';
import {
  X,
  Printer,
  Search,
  History,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  BalanceNegocio,
  EstadoResultadosNegocio,
  FlujoDineroNegocio,
  LogAuditoriaContable,
  MovimientoFinanciero,
  ResumenCuotaFijaNicaragua,
} from '../../types';
import { formatMoney } from '../../utils/formatters';

export interface MonthlyEvolutionRow {
  periodo: string;
  label: string;
  ingresos: number;
  egresos: number;
  costoVentas: number;
  utilidadBruta: number;
  utilidadNeta: number;
  margenNetoPct: number;
  cantidadMovimientos: number;
}

/* ============================================================================
   1. COMPONENTE: EVOLUCIÓN MENSUAL (MES VS. MES)
   ============================================================================ */
interface MonthlyEvolutionTabProps {
  data: MonthlyEvolutionRow[];
  monthsRange: 6 | 12;
  onChangeMonthsRange: (months: 6 | 12) => void;
  onSelectMonth: (periodo: string) => void;
}

export function AccountingMonthlyEvolutionTab({
  data,
  monthsRange,
  onChangeMonthsRange,
  onSelectMonth,
}: MonthlyEvolutionTabProps) {
  const totals = useMemo(() => {
    const ingresos = data.reduce((s, r) => s + r.ingresos, 0);
    const egresos = data.reduce((s, r) => s + r.egresos, 0);
    const utilidad = data.reduce((s, r) => s + r.utilidadNeta, 0);
    const promedioUtilidad = data.length > 0 ? utilidad / data.length : 0;
    return { ingresos, egresos, utilidad, promedioUtilidad };
  }, [data]);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Evolución mensual de ganancias</h2>
            <p className="text-xs text-slate-500">
              Compara tus ventas, costos y gastos, y ganancia neta mes a mes. Haz clic en cualquier mes para inspeccionarlo.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeMonthsRange(m)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  monthsRange === m
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Últimos {m} meses
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="border border-slate-200/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Ventas acumuladas ({monthsRange}m)</div>
            <div className="text-base font-black font-mono tabular-nums text-emerald-700 mt-0.5">
              C$ {formatMoney(totals.ingresos)}
            </div>
          </div>
          <div className="border border-slate-200/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Costos y gastos ({monthsRange}m)</div>
            <div className="text-base font-black font-mono tabular-nums text-red-700 mt-0.5">
              C$ {formatMoney(totals.egresos)}
            </div>
          </div>
          <div className="border border-slate-200/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Ganancia neta acumulada</div>
            <div
              className={`text-base font-black font-mono tabular-nums mt-0.5 ${
                totals.utilidad >= 0 ? 'text-slate-900' : 'text-red-700'
              }`}
            >
              C$ {formatMoney(totals.utilidad)}
            </div>
          </div>
          <div className="border border-slate-200/80 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Ganancia promedio mensual</div>
            <div
              className={`text-base font-black font-mono tabular-nums mt-0.5 ${
                totals.promedioUtilidad >= 0 ? 'text-slate-900' : 'text-red-700'
              }`}
            >
              C$ {formatMoney(totals.promedioUtilidad)}
            </div>
          </div>
        </div>

        <div className="h-[240px] w-full pt-1">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) =>
                  Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                }
                width={52}
              />
              <Tooltip
                cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                contentStyle={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                }}
                formatter={(value: any, name: any) => [
                  `C$ ${formatMoney(Number(value || 0))}`,
                  name === 'ingresos'
                    ? 'Ventas'
                    : name === 'egresos'
                    ? 'Costos y gastos'
                    : 'Ganancia neta',
                ]}
              />
              <Bar dataKey="ingresos" name="ingresos" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={26} />
              <Bar dataKey="egresos" name="egresos" fill="#dc2626" radius={[4, 4, 0, 0]} maxBarSize={26} />
              <Line
                type="monotone"
                dataKey="utilidadNeta"
                name="utilidadNeta"
                stroke="#0f172a"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#0f172a' }}
                activeDot={{ r: 5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-[11px] text-slate-600 pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
            Ventas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
            Costos y gastos
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-900 inline-block" />
            Ganancia neta
          </span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Mes</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Movimientos</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Ventas</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Costos y Gastos</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Ganancia Neta</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Margen</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">vs. Mes Anterior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data
                .slice()
                .reverse()
                .map((row, idx, arr) => {
                  const prevMonth = arr[idx + 1];
                  const delta = prevMonth ? row.utilidadNeta - prevMonth.utilidadNeta : null;
                  const pct =
                    prevMonth && Math.abs(prevMonth.utilidadNeta) >= 0.01
                      ? ((row.utilidadNeta - prevMonth.utilidadNeta) / Math.abs(prevMonth.utilidadNeta)) * 100
                      : null;

                  return (
                    <tr
                      key={row.periodo}
                      onClick={() => onSelectMonth(row.periodo)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                      title={`Ver movimientos de ${row.periodo}`}
                    >
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className="font-bold text-slate-900">{row.label}</span>
                        <span className="text-slate-400 font-mono ml-1.5">{row.periodo}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.cantidadMovimientos}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        C$ {formatMoney(row.ingresos)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-red-700 whitespace-nowrap">
                        C$ {formatMoney(row.egresos)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          row.utilidadNeta >= 0 ? 'text-slate-900' : 'text-red-700'
                        }`}
                      >
                        C$ {formatMoney(row.utilidadNeta)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {row.margenNetoPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {delta === null ? (
                          <span className="text-slate-400">—</span>
                        ) : Math.abs(delta) < 0.01 ? (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Minus className="w-3 h-3" /> Sin cambio
                          </span>
                        ) : delta > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <TrendingUp className="w-3 h-3" />
                            +{formatMoney(delta)}
                            {pct !== null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(0)}%)` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                            <TrendingDown className="w-3 h-3" />
                            -{formatMoney(Math.abs(delta))}
                            {pct !== null ? ` (${pct.toFixed(0)}%)` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   2. MODAL: INFORME FORMAL IMPRIMIBLE / PDF EN LENGUAJE CLARO DE NEGOCIO
   ============================================================================ */
interface PrintReportModalProps {
  open: boolean;
  startDate: string;
  endDate: string;
  estadoResultados: EstadoResultadosNegocio;
  balance: BalanceNegocio;
  flujoDinero: FlujoDineroNegocio;
  resumenCuotaFija: ResumenCuotaFijaNicaragua;
  movimientos: MovimientoFinanciero[];
  usuarioNombre: string;
  initialSection?: 'COMPLETO' | 'GANANCIAS' | 'BALANCE' | 'FLUJO' | 'LIBRO';
  onClose: () => void;
}

function readCompanyProfile() {
  try {
    const raw =
      localStorage.getItem('erp_parametros_empresa') ||
      localStorage.getItem('erp_company_info');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        nombre: parsed.nombreComercial || parsed.razonSocial || parsed.nombre || 'Mi Negocio',
        ruc: parsed.ruc || parsed.numeroRuc || '',
        direccion: parsed.direccion || '',
        telefono: parsed.telefono || '',
        regimen: parsed.regimenFiscal || 'Régimen de Cuota Fija · Nicaragua',
      };
    }
  } catch {}
  return {
    nombre: 'Mi Negocio',
    ruc: '',
    direccion: '',
    telefono: '',
    regimen: 'Régimen de Cuota Fija · Nicaragua',
  };
}

export function AccountingPrintReportModal({
  open,
  startDate,
  endDate,
  estadoResultados,
  balance,
  flujoDinero,
  resumenCuotaFija,
  movimientos,
  usuarioNombre,
  initialSection = 'COMPLETO',
  onClose,
}: PrintReportModalProps) {
  const [section, setSection] = useState<'COMPLETO' | 'GANANCIAS' | 'BALANCE' | 'FLUJO' | 'LIBRO'>(initialSection);
  const company = useMemo(() => readCompanyProfile(), [open]);

  if (!open) return null;

  const activeMovs = movimientos.filter((m) => m.estado === 'ACTIVO');
  const showGanancias = section === 'COMPLETO' || section === 'GANANCIAS';
  const showBalance = section === 'COMPLETO' || section === 'BALANCE';
  const showFlujo = section === 'COMPLETO' || section === 'FLUJO';
  const showLibro = section === 'COMPLETO' || section === 'LIBRO';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2 sm:p-4 print:static print:bg-white print:p-0 print:block">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden print:max-w-none print:max-h-none print:border-none print:shadow-none print:rounded-none">
        {/* Barra de controles */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50 shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
            {[
              { id: 'COMPLETO', label: 'Paquete completo' },
              { id: 'GANANCIAS', label: '¿Cuánto gané?' },
              { id: 'BALANCE', label: 'Qué tengo y debo' },
              { id: 'FLUJO', label: 'Flujo de dinero' },
              { id: 'LIBRO', label: 'Libro general' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSection(opt.id as any)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  section === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir / Guardar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-200/60 cursor-pointer"
              aria-label="Cerrar vista previa"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Documento formal imprimible */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 text-slate-900 print:overflow-visible print:p-0">
          {/* Membrete */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b-2 border-slate-900 pb-4">
            <div>
              <h1 className="text-lg font-black tracking-tight text-slate-900">{company.nombre}</h1>
              <div className="text-xs text-slate-600 space-y-0.5 mt-1">
                {company.ruc && <div>RUC: {company.ruc}</div>}
                {company.direccion && <div>{company.direccion}</div>}
                {company.telefono && <div>Tel: {company.telefono}</div>}
                <div className="font-medium text-slate-700">{company.regimen}</div>
              </div>
            </div>
            <div className="text-left sm:text-right text-xs">
              <div className="font-bold uppercase tracking-wider text-slate-900">
                Resumen Financiero del Negocio
              </div>
              <div className="text-slate-600 mt-1 font-mono tabular-nums">
                Período: {startDate} al {endDate}
              </div>
              <div className="text-slate-500 mt-0.5">
                Moneda: Córdobas (C$) · Emitido el {new Date().toLocaleDateString('es-NI')}
              </div>
            </div>
          </div>

          {/* 1. ¿Cuánto gané? */}
          {showGanancias && (
            <section className="space-y-2">
              <div className="flex items-center justify-between border-b border-slate-300 pb-1">
                <h2 className="text-sm font-bold text-slate-900">1. ¿Cuánto gané? (Resultados del período)</h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  Margen bruto {estadoResultados.margenBrutoPct.toFixed(1)}% · Margen neto {estadoResultados.margenNetoPct.toFixed(1)}%
                </span>
              </div>
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-1.5 text-slate-700">Ventas Totales (sin IVA)</td>
                    <td className="py-1.5 text-right font-mono tabular-nums font-semibold">
                      C$ {formatMoney(estadoResultados.ventasTotales)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-700">(-) Costo de Mercadería Vendida</td>
                    <td className="py-1.5 text-right font-mono tabular-nums">
                      -C$ {formatMoney(estadoResultados.costoMercaderiaVendida)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-bold">
                    <td className="py-2 px-2">Ganancia Bruta</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      C$ {formatMoney(estadoResultados.gananciaBruta)}
                    </td>
                  </tr>
                  {estadoResultados.desgloseGastos.map((g) => (
                    <tr key={g.categoria}>
                      <td className="py-1.5 text-slate-700 pl-3">
                        (-) {g.categoria} ({g.porcentajeSobreVentas.toFixed(1)}% de ventas)
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums">
                        -C$ {formatMoney(g.monto)}
                      </td>
                    </tr>
                  ))}
                  {estadoResultados.otrosIngresos > 0 && (
                    <tr>
                      <td className="py-1.5 text-slate-700">(+) Otros ingresos</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">
                        +C$ {formatMoney(estadoResultados.otrosIngresos)}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-2.5 px-2.5">Ganancia Neta Real</td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                      C$ {formatMoney(estadoResultados.gananciaNetaReal)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          )}

          {/* 2. ¿Qué tengo y qué debo? */}
          {showBalance && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-300 pb-1">
                2. ¿Qué tengo y qué debo? (Al {balance.fechaCorte})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-1.5">Lo que tengo</th>
                      <th className="py-1.5 text-right">Monto (C$)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-1.5">Dinero en Caja</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.dineroEnCaja)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Dinero en Banco</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.dineroEnBanco)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Valor del Inventario</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.valorInventario)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Cuentas por Cobrar</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.cuentasPorCobrar)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Retenciones a Favor</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.retencionesAFavor)}</td>
                    </tr>
                    {balance.equiposYActivos > 0 && (
                      <tr>
                        <td className="py-1.5">Equipos y Mobiliario</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.equiposYActivos)}</td>
                      </tr>
                    )}
                    <tr className="bg-slate-50 font-bold">
                      <td className="py-2 px-2">Total lo que tengo</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">C$ {formatMoney(balance.totalLoQueTengo)}</td>
                    </tr>
                  </tbody>
                </table>

                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 text-left font-bold text-slate-700">
                      <th className="py-1.5">Lo que debo y valor del negocio</th>
                      <th className="py-1.5 text-right">Monto (C$)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-1.5">Cuentas por Pagar (Proveedores)</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.cuentasPorPagar)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Gastos pendientes de pago</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.gastosPendientesPago || 0)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5">Planilla pendiente</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.planillaPendiente)}</td>
                    </tr>
                    {balance.prestamosPorPagar > 0 && (
                      <tr>
                        <td className="py-1.5">Otras obligaciones por pagar</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.prestamosPorPagar)}</td>
                      </tr>
                    )}
                    <tr>
                      <td className="py-1.5">Cuota Fija pendiente</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">C$ {formatMoney(balance.cuotaFijaPendiente)}</td>
                    </tr>
                    <tr className="bg-slate-50 font-bold">
                      <td className="py-1.5 px-2">Total lo que debo</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">C$ {formatMoney(balance.totalLoQueDebo)}</td>
                    </tr>
                    <tr className="bg-slate-900 text-white font-bold">
                      <td className="py-2 px-2">Valor real del negocio</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">C$ {formatMoney(balance.valorRealNegocio)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                Valor real del negocio = Capital Aportado (C$ {formatMoney(balance.capitalAportado)}) + Ganancia Acumulada (C${' '}
                {formatMoney(balance.gananciaAcumulada)}) − Retiros del Dueño (C$ {formatMoney(balance.retirosDueno)})
              </div>
            </section>
          )}

          {/* 3. Flujo de dinero */}
          {showFlujo && (
            <section className="space-y-2">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-300 pb-1">
                3. Flujo real de dinero ({startDate} al {endDate})
              </h2>
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-1.5 text-slate-700">Saldo inicial de efectivo (Caja + Bancos)</td>
                    <td className="py-1.5 text-right font-mono tabular-nums font-semibold">
                      C$ {formatMoney(flujoDinero.saldoInicialEfectivo)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-700">(+) Total entradas reales de efectivo</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      +C$ {formatMoney(flujoDinero.entradas.totalEntradas)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 text-slate-700">(-) Total salidas reales de efectivo</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-red-700 font-semibold">
                      -C$ {formatMoney(flujoDinero.salidas.totalSalidas)}
                    </td>
                  </tr>
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-2 px-2">Saldo final real de efectivo disponible</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      C$ {formatMoney(flujoDinero.saldoFinalEfectivo)}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="text-[11px] text-slate-500">
                Traslados internos entre Caja y Bancos excluidos del flujo operativo: {flujoDinero.trasladosInternosExcluidos} movimiento(s).
                Control Cuota Fija ({resumenCuotaFija.periodo}): Ventas C$ {formatMoney(resumenCuotaFija.ventasMes)} / C$ 100,000 · Inventario C$ {formatMoney(resumenCuotaFija.valorInventarioActual)} / C$ 500,000.
              </p>
            </section>
          )}

          {/* 4. Libro general */}
          {showLibro && (
            <section className="space-y-2">
              <div className="flex items-center justify-between border-b border-slate-300 pb-1">
                <h2 className="text-sm font-bold text-slate-900">
                  4. Libro general de movimientos ({activeMovs.length} registros activos)
                </h2>
              </div>
              {activeMovs.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">Sin movimientos activos en el rango seleccionado.</p>
              ) : (
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 text-left font-bold text-slate-600">
                      <th className="py-1.5 px-2">Fecha · N°</th>
                      <th className="py-1.5 px-2">Categoría</th>
                      <th className="py-1.5 px-2">Descripción</th>
                      <th className="py-1.5 px-2">Origen</th>
                      <th className="py-1.5 px-2 text-right">Monto (C$)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeMovs.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                          {m.fecha} · {m.numero}
                        </td>
                        <td className="py-1.5 px-2">{m.categoriaNombre}</td>
                        <td className="py-1.5 px-2">{m.concepto}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap">{m.moduloOrigen}</td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                          {m.tipo === 'INGRESO' ? '+' : m.tipo === 'EGRESO' ? '-' : ''}C$ {formatMoney(m.monto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Bloque de firmas */}
          <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
            <div className="border-t border-slate-400 pt-2">
              <div className="font-bold text-slate-900">Elaborado por</div>
              <div className="text-slate-500 mt-0.5">{usuarioNombre}</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div className="font-bold text-slate-900">Revisado por</div>
              <div className="text-slate-500 mt-0.5">Administración</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div className="font-bold text-slate-900">Autorizado por</div>
              <div className="text-slate-500 mt-0.5">Propietario / Gerencia</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   3. MODAL: BITÁCORA DE HISTORIAL Y AUDITORÍA
   ============================================================================ */
interface AuditModalProps {
  open: boolean;
  logs: LogAuditoriaContable[];
  onClose: () => void;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CERRAR_PERIODO: 'Cierre de mes',
  REABRIR_PERIODO: 'Reapertura de mes',
  CREAR_PERIODO: 'Apertura de mes',
  CAPITAL_APORTE_DUENO: 'Aporte del dueño',
  CAPITAL_RETIRO_DUENO: 'Retiro del dueño',
  CAPITAL_PRESTAMO_RECIBIDO: 'Préstamo recibido',
  CAPITAL_PAGO_PRESTAMO: 'Pago cuota de préstamo',
  CAPITAL_PAGO_CUOTA_FIJA: 'Pago Cuota Fija DGI',
  ANULAR_MOVIMIENTO: 'Anulación',
  REVERSAR_SISTEMA: 'Reversión automática',
  ACTUALIZAR_MOVIMIENTO: 'Actualización',
};

export function AccountingAuditModal({ open, logs, onClose }: AuditModalProps) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<'TODOS' | 'PERIODOS' | 'CAPITAL' | 'ANULACIONES'>('TODOS');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (logs || []).filter((l) => {
      const acc = String(l.accion || '').toUpperCase();
      if (group === 'PERIODOS' && !acc.includes('PERIODO')) return false;
      if (group === 'CAPITAL' && !acc.includes('CAPITAL')) return false;
      if (group === 'ANULACIONES' && !acc.includes('ANULAR') && !acc.includes('REVERS')) return false;
      if (q) {
        const hay = `${l.accion} ${l.detalle} ${l.usuario} ${l.fecha}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, query, group]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 print:hidden">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[86vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Historial de cambios y cierres</h3>
            <p className="text-xs text-slate-500">
              Registro cronológico de cierres de mes, reaperturas, movimientos de capital y anulaciones
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Cerrar historial"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por usuario, mes o detalle..."
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
            {[
              { id: 'TODOS', label: 'Todos' },
              { id: 'PERIODOS', label: 'Cierres de mes' },
              { id: 'CAPITAL', label: 'Capital' },
              { id: 'ANULACIONES', label: 'Anulaciones' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setGroup(item.id as any)}
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  group === item.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 text-xs">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-slate-500 space-y-1">
              <History className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="font-semibold text-slate-700">Sin eventos registrados para este filtro</p>
              <p className="text-[11px] text-slate-400">
                Cada cierre de mes, reapertura, aporte/retiro de capital o anulación quedará documentado aquí.
              </p>
            </div>
          ) : (
            filtered.slice(0, 200).map((log) => {
              const dt = log.fecha
                ? new Date(log.fecha).toLocaleString('es-NI', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                  })
                : '—';
              const actionLabel = AUDIT_ACTION_LABELS[log.accion] || log.accion;
              return (
                <div key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-900">{actionLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{log.usuario || 'Sistema'}</span>
                    </div>
                    <div className="text-slate-700 leading-relaxed">{log.detalle}</div>
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                    {dt}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
