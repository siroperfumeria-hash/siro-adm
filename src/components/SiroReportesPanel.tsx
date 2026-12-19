import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Award,
  Download,
  FileText,
  Gift,
  Package,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import type { InventoryMovement, Product, SiroClubStats } from '../types';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { sanitizeCsvCell } from '../utils/sanitizeExport';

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
  recentMovements: InventoryMovement[];
  clubStats: SiroClubStats;
}

interface SiroReportesPanelProps {
  currency?: string;
  companyName?: string;
  canExport?: boolean;
}

export default function SiroReportesPanel({
  currency = 'C$',
  companyName = 'SIRO ADMIN',
  canExport = true,
}: SiroReportesPanelProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSubView, setActiveSubView] = useState<'comercial' | 'inventario' | 'siro_club'>('comercial');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const [sumRes, prodRes] = await Promise.all([
        siroApiFetch<DashboardSummaryResponse>(`/api/siro/dashboard/summary${qs.toString() ? `?${qs.toString()}` : ''}`),
        siroApiFetch<{ products: Product[] }>('/api/siro/products?includeArchived=true'),
      ]);
      setSummary(sumRes);
      setProducts(Array.isArray(prodRes?.products) ? prodRes.products : []);
    } catch {
      // Keep previous data on transient failures
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useSiroRealtime(['products', 'inventory', 'sales', 'returns', 'siro_club', 'dashboard'], () => {
    void loadData();
  });

  const fmt = (n: number) =>
    `${currency} ${Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const stockAlerts = useMemo(() => {
    return products
      .filter((p) => (p.productStatus || 'activo') !== 'archivado' && Number(p.stock || 0) <= Number(p.minStock ?? 5))
      .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0));
  }, [products]);

  const handleExportCsv = () => {
    if (!summary || !canExport) return;
    const lines: string[] = [];

    if (activeSubView === 'comercial') {
      lines.push(['Perfume / Producto', 'Unidades Vendidas', 'Ingresos'].map((h) => sanitizeCsvCell(h, true)).join(','));
      summary.topProducts.forEach((p) => {
        lines.push([sanitizeCsvCell(p.name, true), Number(p.quantity || 0), Number(p.revenue || 0).toFixed(2)].join(','));
      });
    } else if (activeSubView === 'inventario') {
      lines.push(['Código', 'Perfume', 'Marca', 'Categoría', 'Stock Actual', 'Mínimo', 'Estado'].map((h) => sanitizeCsvCell(h, true)).join(','));
      stockAlerts.forEach((p) => {
        lines.push(
          [
            sanitizeCsvCell(p.code || '', true),
            sanitizeCsvCell(p.name, true),
            sanitizeCsvCell(p.brand || 'SIRO', true),
            sanitizeCsvCell(p.category || '', true),
            Number(p.stock || 0),
            Number(p.minStock ?? 5),
            sanitizeCsvCell(Number(p.stock || 0) <= 0 ? 'AGOTADO' : 'INVENTARIO BAJO', true),
          ].join(',')
        );
      });
    } else {
      lines.push(['Premio SIRO CLUB', 'Reclamados', 'Canjeados'].map((h) => sanitizeCsvCell(h, true)).join(','));
      (summary.clubStats?.topPrizes || []).forEach((pr) => {
        lines.push(
          [
            sanitizeCsvCell(pr.prizeName, true),
            Number(pr.count || 0),
            Number(pr.redeemedCount || 0),
          ].join(',')
        );
      });
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SIRO_Reporte_${activeSubView}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    if (!summary || !canExport) return;
    const doc = new jsPDF();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(`${companyName} — Reporte Ejecutivo SIRO`, 14, 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Generado: ${new Date().toLocaleString('es-NI')}${fromDate || toDate ? ` | Rango: ${fromDate || 'Inicio'} a ${toDate || 'Hoy'}` : ''}`,
      14,
      25
    );

    let y = 35;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('1. Indicadores Comerciales y Rentabilidad', 14, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const m = summary.metrics;
    const kpis = [
      `Ventas Hoy: ${fmt(m.dailySales)}   |   Semana: ${fmt(m.weeklySales)}   |   Mes: ${fmt(m.monthlySales)}`,
      `Ingresos del Rango: ${fmt(m.totalRevenue)}   |   Ganancia Estimada: ${fmt(m.totalProfit)}`,
      `Productos Activos: ${m.registeredProductsCount}   |   Disponibles: ${m.availableProductsCount}   |   Bajo: ${m.lowStockCount}   |   Agotados: ${m.outOfStockCount}`,
    ];
    kpis.forEach((line) => {
      doc.text(line, 14, y);
      y += 6;
    });

    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('2. Top Perfumes Más Vendidos', 14, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    summary.topProducts.slice(0, 8).forEach((p, idx) => {
      doc.text(`${idx + 1}. ${p.name} — ${p.quantity} uds — ${fmt(p.revenue)}`, 16, y);
      y += 5.5;
    });

    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('3. Analítica SIRO CLUB', 14, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const cs = summary.clubStats;
    doc.text(
      `Códigos: ${cs.totalGenerated} | Disponibles: ${cs.available} | Reclamados: ${cs.claimed} | Utilizados: ${cs.redeemed} | Tasa Canje: ${cs.redemptionRate}%`,
      14,
      y
    );
    y += 6;
    (cs.topPrizes || []).slice(0, 5).forEach((pr) => {
      doc.text(`• ${pr.prizeName}: ${pr.count} reclamados (${pr.redeemedCount} canjeados)`, 16, y);
      y += 5.5;
    });

    doc.save(`SIRO_Reporte_Ejecutivo_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <section className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <TrendingUp size={16} className="text-emerald-600" />
            <span>Analítica Comercial SIRO & SIRO CLUB (Base de Datos)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ventas por período, rentabilidad de perfumes, alertas de inventario y canjes promocionales en vivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-slate-50"
            title="Desde"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-slate-50"
            title="Hasta"
          />
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Actualizar</span>
          </button>
          {canExport && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Download size={13} />
                <span>CSV SIRO</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <FileText size={13} />
                <span>PDF Ejecutivo</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
        {[
          { id: 'comercial', label: 'Perfumes & Ganancias', icon: TrendingUp },
          { id: 'inventario', label: 'Stock Bajo / Agotados & Kardex', icon: Package },
          { id: 'siro_club', label: 'Rendimiento SIRO CLUB', icon: Gift },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSubView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubView(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon size={13} className={active ? 'text-emerald-600' : 'text-slate-400'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {!summary ? (
        <div className="py-8 text-center text-xs text-slate-500">Cargando métricas desde la base de datos...</div>
      ) : activeSubView === 'comercial' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-semibold text-slate-500">Ventas Hoy</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 mt-1">{fmt(summary.metrics.dailySales)}</div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-semibold text-slate-500">Ventas Semana</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 mt-1">{fmt(summary.metrics.weeklySales)}</div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-semibold text-slate-500">Ventas Mes</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900 mt-1">{fmt(summary.metrics.monthlySales)}</div>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-semibold text-slate-500">Ingresos Rango</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-blue-700 mt-1">{fmt(summary.metrics.totalRevenue)}</div>
            </div>
            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60">
              <div className="text-[11px] font-semibold text-emerald-700">Ganancia Estimada</div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-emerald-800 mt-1">{fmt(summary.metrics.totalProfit)}</div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 text-[11px] font-bold uppercase font-mono border-b border-slate-200">
                  <th className="py-2.5 px-3">Top Perfumes Más Vendidos</th>
                  <th className="py-2.5 px-3 text-right">Unidades</th>
                  <th className="py-2.5 px-3 text-right">Ingresos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.topProducts.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-slate-400">
                      Sin ventas registradas en este rango.
                    </td>
                  </tr>
                ) : (
                  summary.topProducts.map((item) => (
                    <tr key={item.productId} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-semibold text-slate-800">{item.name}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-700">{item.quantity}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">{fmt(item.revenue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeSubView === 'inventario' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Productos Agotados o con Stock Bajo ({stockAlerts.length})
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {stockAlerts.length === 0 ? (
                <div className="py-6 text-center text-slate-400">Todos los perfumes tienen existencias saludables.</div>
              ) : (
                stockAlerts.map((p) => (
                  <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">{p.code} · Mín: {p.minStock ?? 5}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] shrink-0 ${
                        Number(p.stock || 0) <= 0 ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {Number(p.stock || 0)} uds
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
              Movimientos Recientes de Inventario ({summary.recentMovements.length})
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
              {summary.recentMovements.length === 0 ? (
                <div className="py-6 text-center text-slate-400">Sin movimientos registrados aún.</div>
              ) : (
                summary.recentMovements.map((m) => (
                  <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">{m.productName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{m.concept || m.reference}</div>
                    </div>
                    <span
                      className={`font-mono font-bold text-xs shrink-0 ${
                        m.type === 'entrada' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.type === 'entrada' ? '+' : '-'}{m.quantity}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {[
              { label: 'Total Códigos', val: summary.clubStats.totalGenerated },
              { label: 'Disponibles', val: summary.clubStats.available },
              { label: 'Habilitados', val: summary.clubStats.enabled ?? 0 },
              { label: 'Reclamados', val: summary.clubStats.claimed },
              { label: 'Canjeados', val: summary.clubStats.redeemed },
              { label: 'Vencidos', val: summary.clubStats.expired },
              { label: 'Tasa Canje', val: `${summary.clubStats.redemptionRate}%` },
            ].map((card) => (
              <div key={card.label} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-[11px] font-semibold text-slate-500">{card.label}</div>
                <div className="text-base font-extrabold font-mono tabular-nums text-slate-900 mt-1">{card.val}</div>
              </div>
            ))}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Award size={14} className="text-emerald-600" />
              <span>Premios Más Entregados en Ruleta SIRO CLUB</span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {(summary.clubStats.topPrizes || []).length === 0 ? (
                <div className="py-6 text-center text-slate-400">Aún no hay premios configurados o reclamados.</div>
              ) : (
                summary.clubStats.topPrizes.map((pr) => (
                  <div key={pr.prizeId} className="px-3 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{pr.prizeName}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-slate-500">{pr.redeemedCount} canjeados</span>
                      <span className="font-bold text-emerald-700">{pr.count} reclamos</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
