import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Gift, Package, RefreshCw, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';

interface DashboardSummaryResponse {
  metrics: {
    dailySales: number;
    weeklySales: number;
    monthlySales: number;
    totalRevenue: number;
    totalProfit: number;
    registeredProductsCount: number;
    availableProductsCount: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  topProducts: Array<{ productId: string; name: string; quantity: number; revenue: number }>;
  recentMovements: Array<{
    id: string;
    productName: string;
    type: string;
    quantity: number;
    previousStock: number;
    newStock: number;
    concept: string;
    date: string;
  }>;
  clubStats?: {
    totalGenerated: number;
    available: number;
    claimed: number;
    redeemed: number;
    totalPrizesAwarded: number;
  };
}

interface SiroDashboardPanelProps {
  onNavigate?: (tab: any) => void;
}

export default function SiroDashboardPanel({ onNavigate }: SiroDashboardPanelProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const url = `/api/siro/dashboard/summary${qs.toString() ? `?${qs.toString()}` : ''}`;
      const res = await siroApiFetch<DashboardSummaryResponse>(url);
      setData(res);
    } catch {
      // Keep previous summary if offline
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useSiroRealtime(['sales', 'returns', 'products', 'inventory', 'siro_club', 'dashboard'], () => {
    void loadSummary();
  });

  const m = data?.metrics;

  return (
    <section className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500">SIRO ADMIN · Datos en tiempo real desde base de datos</div>
          <h2 className="text-base font-bold text-slate-950 mt-0.5">
            Resumen Comercial SIRO Perfumes & SIRO CLUB
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 border border-slate-200 rounded-xl px-2.5 py-1.5 bg-slate-50">
            <Calendar size={13} className="text-slate-500" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="Fecha desde"
              className="bg-transparent text-xs text-slate-800 focus:outline-none"
            />
            <span className="text-slate-400">→</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="Fecha hasta"
              className="bg-transparent text-xs text-slate-800 focus:outline-none"
            />
          </div>
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-2.5 py-1.5 border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Limpiar
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Ventas del Día', value: m ? m.dailySales.toFixed(2) : '0.00', prefix: 'C$ ' },
          { label: 'Ventas Semanales', value: m ? m.weeklySales.toFixed(2) : '0.00', prefix: 'C$ ' },
          { label: 'Ventas Mensuales', value: m ? m.monthlySales.toFixed(2) : '0.00', prefix: 'C$ ' },
          { label: 'Ingresos Totales', value: m ? m.totalRevenue.toFixed(2) : '0.00', prefix: 'C$ ' },
          { label: 'Ganancia Estimada', value: m ? m.totalProfit.toFixed(2) : '0.00', prefix: 'C$ ' },
        ].map((card) => (
          <div key={card.label} className="bg-white border border-slate-200 rounded-2xl px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500">{card.label}</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-950 mt-0.5">
              {card.prefix}
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Product Stock & SIRO CLUB strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => onNavigate?.('inventario')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl px-4 py-3 cursor-pointer"
        >
          <div className="text-[11px] text-slate-500">Productos Registrados</div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-950 mt-0.5">
            {m?.registeredProductsCount ?? 0}
          </div>
        </button>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">Disponibles</div>
          <div className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
            {m?.availableProductsCount ?? 0}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">Inventario Bajo</div>
          <div className="text-base font-bold font-mono tabular-nums text-amber-700 mt-0.5">
            {m?.lowStockCount ?? 0}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500">Agotados</div>
          <div className="text-base font-bold font-mono tabular-nums text-rose-700 mt-0.5">
            {m?.outOfStockCount ?? 0}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate?.('siro_club')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl px-4 py-3 cursor-pointer"
        >
          <div className="text-[11px] text-slate-500 flex items-center justify-between">
            <span>SIRO CLUB Canjes</span>
            <Gift size={13} className="text-emerald-600" />
          </div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-950 mt-0.5">
            {data?.clubStats?.redeemed ?? 0} / {data?.clubStats?.totalGenerated ?? 0}
          </div>
        </button>
      </div>

      {/* Top Selling Perfumes + Recent Inventory Movements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
              <TrendingUp size={15} className="text-emerald-600" />
              <span>Perfumes Más Vendidos</span>
            </h3>
            <span className="text-[11px] text-slate-500 font-mono">Top 8</span>
          </div>
          {!data?.topProducts?.length ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Aún no hay ventas registradas en el rango seleccionado.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={data.topProducts.slice(0, 6)} layout="vertical" margin={{ left: 12, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip formatter={(v: any) => [`C$ ${Number(v).toFixed(2)}`, 'Ingresos']} />
                  <Bar dataKey="revenue" fill="#059669" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
              <Package size={15} className="text-slate-700" />
              <span>Movimientos Recientes de Inventario</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate?.('inventario')}
              className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
            >
              Ver inventario
            </button>
          </div>
          {!data?.recentMovements?.length ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Sin movimientos recientes registrados.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
              {data.recentMovements.map((mov) => (
                <div key={mov.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{mov.productName}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {mov.type.toUpperCase()} · {mov.concept}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold text-slate-900">{mov.quantity} uds</div>
                    <div className="text-[10px] text-slate-500">
                      {mov.previousStock} → {mov.newStock}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
