import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  BarChart3,
  Download,
  Printer,
  Calendar,
  ArrowUpRight,
  ArrowDownLeft,
  TrendingUp,
  Package,
  Receipt,
  Search,
  FileSpreadsheet,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Product } from '../types';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { sanitizeCsvCell } from '../utils/sanitizeExport';
import { isRegimenSimplificado } from '../utils/systemOptions';
import SiroReportesPanel from './SiroReportesPanel';

type ReportTab = 'ventas' | 'compras' | 'inventario' | 'gastos' | 'financiero' | 'tributario';
type PeriodKey = 'hoy' | 'esta_semana' | 'este_mes' | 'trimestre' | 'anio' | 'todo' | 'personalizado';

interface ReportesViewProps {
  invoices?: any[];
  purchases?: any[];
  products?: Product[];
}

function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateSafe(raw: string | undefined): Date | null {
  if (!raw) return null;
  // Support YYYY-MM-DD cleanly without UTC shift
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw).trim());
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12, 0, 0);
  }
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

export default function ReportesView({ invoices = [], purchases = [], products: productsProp = [] }: ReportesViewProps) {
  const { can } = useUserPermissions();
  const canVer = can('reportes.ver');
  const canExport = can('reportes.exportar');

  const [reportType, setReportType] = useState<ReportTab>('ventas');
  const [period, setPeriod] = useState<PeriodKey>('este_mes');
  const [customStart, setCustomStart] = useState<string>(() => {
    const now = new Date();
    return toIsoDateLocal(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toIsoDateLocal(new Date()));

  const [systemCurrency, setSystemCurrency] = useState<string>('C$');
  const [companyName, setCompanyName] = useState<string>('Sigma ERP');
  const [ivaRate, setIvaRate] = useState<number>(0.15);
  const [anticipoIrRate, setAnticipoIrRate] = useState<number>(0.02);
  const [isSimplifiedRegime, setIsSimplifiedRegime] = useState<boolean>(() => isRegimenSimplificado());

  const [gastos, setGastos] = useState<any[]>([]);
  const [fetchedProducts, setFetchedProducts] = useState<Product[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Per-tab quick filters
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [ventasTermFilter, setVentasTermFilter] = useState<'todos' | 'contado' | 'credito'>('todos');
  const [comprasStatusFilter, setComprasStatusFilter] = useState<'todos' | 'pagado' | 'pendiente'>('todos');
  const [invCategoryFilter, setInvCategoryFilter] = useState<string>('todas');
  const [invStockFilter, setInvStockFilter] = useState<'todos' | 'disponible' | 'bajo' | 'agotado'>('todos');
  const [gastosCategoryFilter, setGastosCategoryFilter] = useState<string>('todas');

  const products = useMemo<Product[]>(() => {
    return productsProp.length > 0 ? productsProp : fetchedProducts;
  }, [productsProp, fetchedProducts]);

  useEffect(() => {
    const syncRegime = () => {
      const simplified = isRegimenSimplificado();
      setIsSimplifiedRegime(simplified);
      if (simplified) {
        setIvaRate(0);
        setAnticipoIrRate(0);
        setReportType(prev => (prev === 'tributario' ? 'ventas' : prev));
      }
    };
    window.addEventListener('erp_settings_updated', syncRegime);
    window.addEventListener('storage', syncRegime);
    return () => {
      window.removeEventListener('erp_settings_updated', syncRegime);
      window.removeEventListener('storage', syncRegime);
    };
  }, []);

  const loadAuxData = async () => {
    if (!canVer) return;
    setIsRefreshing(true);
    try {
      // 1. System parameters
      try {
        const data = await safeFetchJson<any>('/api/parametros-generales');
        if (data) {
          if (data.nombreComercial || data.razonSocial) {
            setCompanyName(data.nombreComercial || data.razonSocial);
          }
          if (data.monedaPrincipal === 'USD') setSystemCurrency('$');
          else if (data.monedaPrincipal === 'NIO') setSystemCurrency('C$');
          else setSystemCurrency(data.monedaPrincipal || 'C$');

          const simplified = isRegimenSimplificado(data);
          setIsSimplifiedRegime(simplified);
          if (simplified) {
            setIvaRate(0);
            setAnticipoIrRate(0);
            setReportType(prev => (prev === 'tributario' ? 'ventas' : prev));
          } else {
            if (data.impuestos?.ivaPorcentaje !== undefined) {
              setIvaRate(Number(data.impuestos.ivaPorcentaje));
            }
            if (data.impuestos?.retencionIrPorcentaje !== undefined) {
              setAnticipoIrRate(Number(data.impuestos.retencionIrPorcentaje));
            }
          }
        }
      } catch {
        try {
          const savedParams = localStorage.getItem('erp_parametros_generales');
          if (savedParams) {
            const parsed = JSON.parse(savedParams);
            if (parsed.nombreComercial || parsed.razonSocial) {
              setCompanyName(parsed.nombreComercial || parsed.razonSocial);
            }
            if (parsed.monedaPrincipal === 'USD') setSystemCurrency('$');
            else setSystemCurrency('C$');
            const simplified = isRegimenSimplificado(parsed);
            setIsSimplifiedRegime(simplified);
            if (simplified) {
              setIvaRate(0);
              setAnticipoIrRate(0);
              setReportType(prev => (prev === 'tributario' ? 'ventas' : prev));
            } else {
              if (parsed.impuestos?.ivaPorcentaje) setIvaRate(Number(parsed.impuestos.ivaPorcentaje));
              if (parsed.impuestos?.retencionIrPorcentaje) setAnticipoIrRate(Number(parsed.impuestos.retencionIrPorcentaje));
            }
          }
        } catch {}
      }

      // 2. Gastos (API + localStorage fallback matching GastosView)
      try {
        const res = await fetch('/api/gastos', { headers: authHeaders(), cache: 'no-store' });
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            setGastos(list);
          } else {
            const localG = localStorage.getItem('erp_gastos');
            setGastos(localG ? JSON.parse(localG) : []);
          }
        } else {
          const localG = localStorage.getItem('erp_gastos');
          if (localG) setGastos(JSON.parse(localG));
        }
      } catch {
        try {
          const localG = localStorage.getItem('erp_gastos');
          if (localG) setGastos(JSON.parse(localG));
        } catch {}
      }

      // 3. Fallback products fetch if prop was empty
      if (productsProp.length === 0) {
        try {
          const listP = await safeFetchJson<Product[]>('/api/products');
          if (Array.isArray(listP)) setFetchedProducts(listP);
        } catch {}
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadAuxData();
  }, [canVer]);

  // Reset search when switching tab
  const handleSelectTab = (tab: ReportTab) => {
    setReportType(tab);
    setSearchTerm('');
  };

  // Date filter helper
  const filterByPeriod = (itemDateStr: string | undefined): boolean => {
    if (period === 'todo') return true;
    const date = parseDateSafe(itemDateStr);
    if (!date) return false;

    const now = new Date();
    const itemYear = date.getFullYear();
    const itemMonth = date.getMonth();
    const itemDay = date.getDate();

    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth();
    const nowDay = now.getDate();

    switch (period) {
      case 'hoy':
        return itemYear === nowYear && itemMonth === nowMonth && itemDay === nowDay;
      case 'esta_semana': {
        const currentDayOfWeek = now.getDay() || 7;
        const monday = new Date(nowYear, nowMonth, nowDay - currentDayOfWeek + 1, 0, 0, 0, 0);
        const endToday = new Date(nowYear, nowMonth, nowDay, 23, 59, 59, 999);
        return date >= monday && date <= endToday;
      }
      case 'este_mes':
        return itemYear === nowYear && itemMonth === nowMonth;
      case 'trimestre': {
        const currentQuarter = Math.floor(nowMonth / 3);
        const itemQuarter = Math.floor(itemMonth / 3);
        return itemYear === nowYear && currentQuarter === itemQuarter;
      }
      case 'anio':
        return itemYear === nowYear;
      case 'personalizado': {
        const start = parseDateSafe(customStart);
        const end = parseDateSafe(customEnd);
        if (start) {
          start.setHours(0, 0, 0, 0);
          if (date < start) return false;
        }
        if (end) {
          end.setHours(23, 59, 59, 999);
          if (date > end) return false;
        }
        return true;
      }
      default:
        return true;
    }
  };

  // Base valid period datasets
  const periodInvoices = useMemo(() => {
    return invoices.filter(inv => {
      if (inv.status === 'reembolsada' || inv.status === 'anulada' || inv.estado === 'ANULADO') return false;
      if (inv.documentType === 'proforma') return false;
      return filterByPeriod(inv.date || inv.fecha);
    });
  }, [invoices, period, customStart, customEnd]);

  const periodPurchases = useMemo(() => {
    return purchases.filter(pur => {
      if (pur.status === 'anulada' || pur.estado === 'ANULADO') return false;
      return filterByPeriod(pur.date || pur.fecha);
    });
  }, [purchases, period, customStart, customEnd]);

  const periodGastos = useMemo(() => {
    return gastos.filter(g => {
      const st = String(g.estado || '').toUpperCase();
      if (st === 'ANULADO' || st === 'ANULADA') return false;
      return filterByPeriod(g.fecha || g.date);
    });
  }, [gastos, period, customStart, customEnd]);

  // Filtered views for tables
  const visibleInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return periodInvoices.filter(inv => {
      if (ventasTermFilter !== 'todos') {
        const term = String(inv.paymentTerm || 'Contado').toLowerCase();
        const isCredit = term.includes('créd') || term.includes('cred');
        if (ventasTermFilter === 'credito' && !isCredit) return false;
        if (ventasTermFilter === 'contado' && isCredit) return false;
      }
      if (!q) return true;
      const num = String(inv.number || inv.id || '').toLowerCase();
      const cli = String(inv.client?.name || inv.clientName || '').toLowerCase();
      const pay = String(inv.paymentMethod || '').toLowerCase();
      return num.includes(q) || cli.includes(q) || pay.includes(q);
    });
  }, [periodInvoices, searchTerm, ventasTermFilter]);

  const visiblePurchases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return periodPurchases.filter(pur => {
      if (comprasStatusFilter !== 'todos') {
        const st = String(pur.paymentStatus || '').toLowerCase();
        if (comprasStatusFilter === 'pagado' && st !== 'pagado') return false;
        if (comprasStatusFilter === 'pendiente' && st !== 'pendiente') return false;
      }
      if (!q) return true;
      const num = String(pur.number || pur.id || '').toLowerCase();
      const supp = String(pur.supplier?.name || pur.supplierName || '').toLowerCase();
      const bod = String(pur.bodega || '').toLowerCase();
      return num.includes(q) || supp.includes(q) || bod.includes(q);
    });
  }, [periodPurchases, searchTerm, comprasStatusFilter]);

  const inventoryCategories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const visibleProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter(p => {
      const stock = Number(p.stock || 0);
      const minStock = Number(p.minStock || 0);
      if (invCategoryFilter !== 'todas' && p.category !== invCategoryFilter) return false;
      if (invStockFilter === 'agotado' && stock > 0) return false;
      if (invStockFilter === 'bajo' && !(stock > 0 && stock <= minStock)) return false;
      if (invStockFilter === 'disponible' && stock <= minStock) return false;
      if (!q) return true;
      return (
        String(p.code || '').toLowerCase().includes(q) ||
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.brand || '').toLowerCase().includes(q) ||
        String(p.bodega || '').toLowerCase().includes(q)
      );
    });
  }, [products, searchTerm, invCategoryFilter, invStockFilter]);

  const gastosCategories = useMemo(() => {
    const set = new Set<string>();
    periodGastos.forEach(g => {
      if (g.categoria) set.add(String(g.categoria));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [periodGastos]);

  const visibleGastos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return periodGastos.filter(g => {
      if (gastosCategoryFilter !== 'todas' && String(g.categoria || '') !== gastosCategoryFilter) return false;
      if (!q) return true;
      return (
        String(g.codigo || g.id || '').toLowerCase().includes(q) ||
        String(g.concepto || '').toLowerCase().includes(q) ||
        String(g.categoria || '').toLowerCase().includes(q) ||
        String(g.proveedor || '').toLowerCase().includes(q) ||
        String(g.metodoPago || '').toLowerCase().includes(q)
      );
    });
  }, [periodGastos, searchTerm, gastosCategoryFilter]);

  // Aggregate KPI metrics
  const totalVentas = useMemo(
    () => periodInvoices.reduce((acc, inv) => acc + Number(inv.total || 0), 0),
    [periodInvoices]
  );
  const totalVentasNetas = useMemo(
    () =>
      periodInvoices.reduce((acc, inv) => {
        const sub = inv.subtotal !== undefined ? Number(inv.subtotal) : Number(inv.total || 0) / (1 + ivaRate);
        return acc + (Number.isFinite(sub) ? sub : 0);
      }, 0),
    [periodInvoices, ivaRate]
  );
  const totalIvaVentas = useMemo(
    () =>
      periodInvoices.reduce((acc, inv) => {
        const tax =
          inv.taxTotal !== undefined
            ? Number(inv.taxTotal)
            : Number(inv.total || 0) - Number(inv.total || 0) / (1 + ivaRate);
        return acc + (Number.isFinite(tax) ? tax : 0);
      }, 0),
    [periodInvoices, ivaRate]
  );

  const totalCompras = useMemo(
    () => periodPurchases.reduce((acc, pur) => acc + Number(pur.total || 0), 0),
    [periodPurchases]
  );
  const totalComprasNetas = useMemo(
    () =>
      periodPurchases.reduce((acc, pur) => {
        const sub = pur.subtotal !== undefined ? Number(pur.subtotal) : Number(pur.total || 0) / (1 + ivaRate);
        return acc + (Number.isFinite(sub) ? sub : 0);
      }, 0),
    [periodPurchases, ivaRate]
  );
  const totalIvaCompras = useMemo(
    () =>
      periodPurchases.reduce((acc, pur) => {
        const tax =
          pur.taxTotal !== undefined
            ? Number(pur.taxTotal)
            : Number(pur.total || 0) - Number(pur.total || 0) / (1 + ivaRate);
        return acc + (Number.isFinite(tax) ? tax : 0);
      }, 0),
    [periodPurchases, ivaRate]
  );

  const totalGastosMonto = useMemo(
    () => periodGastos.reduce((acc, g) => acc + Number(g.total ?? g.monto ?? 0), 0),
    [periodGastos]
  );

  const inventoryStats = useMemo(() => {
    let totalUnits = 0;
    let valorCosto = 0;
    let valorVenta = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    products.forEach(p => {
      const stock = Number(p.stock || 0);
      const cost = Number(p.cost || 0);
      const price = Number(p.price || 0);
      const min = Number(p.minStock || 0);
      totalUnits += stock;
      valorCosto += stock * cost;
      valorVenta += stock * price;
      if (stock <= 0) outOfStockCount += 1;
      else if (stock <= min) lowStockCount += 1;
    });
    return { totalUnits, valorCosto, valorVenta, lowStockCount, outOfStockCount };
  }, [products]);

  // Filtered table totals
  const visibleVentasTotals = useMemo(() => {
    return visibleInvoices.reduce(
      (acc, inv) => {
        const total = Number(inv.total || 0);
        const sub = inv.subtotal !== undefined ? Number(inv.subtotal) : total / (1 + ivaRate);
        const tax = inv.taxTotal !== undefined ? Number(inv.taxTotal) : total - sub;
        return { sub: acc.sub + sub, tax: acc.tax + tax, total: acc.total + total };
      },
      { sub: 0, tax: 0, total: 0 }
    );
  }, [visibleInvoices, ivaRate]);

  const visibleComprasTotals = useMemo(() => {
    return visiblePurchases.reduce(
      (acc, pur) => {
        const total = Number(pur.total || 0);
        const sub = pur.subtotal !== undefined ? Number(pur.subtotal) : total / (1 + ivaRate);
        const tax = pur.taxTotal !== undefined ? Number(pur.taxTotal) : total - sub;
        return { sub: acc.sub + sub, tax: acc.tax + tax, total: acc.total + total };
      },
      { sub: 0, tax: 0, total: 0 }
    );
  }, [visiblePurchases, ivaRate]);

  const visibleInventoryTotals = useMemo(() => {
    return visibleProducts.reduce(
      (acc, p) => {
        const stock = Number(p.stock || 0);
        const cost = Number(p.cost || 0);
        const price = Number(p.price || 0);
        return {
          units: acc.units + stock,
          valorCosto: acc.valorCosto + stock * cost,
          valorVenta: acc.valorVenta + stock * price,
        };
      },
      { units: 0, valorCosto: 0, valorVenta: 0 }
    );
  }, [visibleProducts]);

  const visibleGastosTotal = useMemo(
    () => visibleGastos.reduce((acc, g) => acc + Number(g.total ?? g.monto ?? 0), 0),
    [visibleGastos]
  );

  const gastosByCategory = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    periodGastos.forEach(g => {
      const cat = String(g.categoria || 'Sin categoría');
      const prev = map.get(cat) || { count: 0, total: 0 };
      prev.count += 1;
      prev.total += Number(g.total ?? g.monto ?? 0);
      map.set(cat, prev);
    });
    return Array.from(map.entries())
      .map(([categoria, data]) => ({ categoria, ...data }))
      .sort((a, b) => b.total - a.total);
  }, [periodGastos]);

  const margenBruto = totalVentasNetas - totalComprasNetas;
  const utilidadNeta = margenBruto - totalGastosMonto;

  const ivaNetoAPagar = Math.max(0, totalIvaVentas - totalIvaCompras);
  const saldoIvaAFavor = Math.max(0, totalIvaCompras - totalIvaVentas);
  const anticipoIrMonto = Number((totalVentasNetas * anticipoIrRate).toFixed(2));
  const totalTributoEstimado = Number((ivaNetoAPagar + anticipoIrMonto).toFixed(2));

  const periodLabel = useMemo(() => {
    const now = new Date();
    const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    switch (period) {
      case 'hoy':
        return `Hoy (${now.toLocaleDateString('es-NI')})`;
      case 'esta_semana':
        return 'Esta Semana';
      case 'este_mes':
        return `${months[now.getMonth()]} ${now.getFullYear()}`;
      case 'trimestre':
        return `Trimestre ${Math.floor(now.getMonth() / 3) + 1} (${now.getFullYear()})`;
      case 'anio':
        return `Año ${now.getFullYear()}`;
      case 'todo':
        return 'Histórico Completo';
      case 'personalizado':
        return `${customStart} al ${customEnd}`;
      default:
        return 'Período Seleccionado';
    }
  }, [period, customStart, customEnd]);

  const fmt = (n: number) =>
    `${systemCurrency} ${Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const reportTitles: Record<ReportTab, string> = {
    ventas: 'Reporte de Ventas',
    compras: 'Reporte de Compras',
    inventario: 'Reporte de Inventario',
    gastos: 'Reporte de Gastos',
    financiero: 'Estado Financiero',
    tributario: 'Resumen Tributario DGI',
  };

  // Build tabular export rows for CSV & Excel
  const buildExportData = (): { headers: string[]; rows: (string | number)[][]; sheetName: string } => {
    if (reportType === 'ventas') {
      const headers = isSimplifiedRegime
        ? ['N° Doc', 'Fecha', 'Cliente', 'Condición', 'Método Pago', 'Artículos', 'Total', 'Estado']
        : ['N° Doc', 'Fecha', 'Cliente', 'Condición', 'Método Pago', 'Subtotal Neto', 'IVA', 'Total', 'Estado'];
      const rows = visibleInvoices.map(inv => {
        const total = Number(inv.total || 0);
        const sub = inv.subtotal !== undefined ? Number(inv.subtotal) : total / (1 + ivaRate);
        const tax = inv.taxTotal !== undefined ? Number(inv.taxTotal) : total - sub;
        const itemsCount = Array.isArray(inv.items)
          ? inv.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0)
          : 0;
        return isSimplifiedRegime
          ? [
              inv.number || inv.id || '',
              inv.date || inv.fecha || '',
              inv.client?.name || inv.clientName || 'Cliente General',
              inv.paymentTerm || 'Contado',
              inv.paymentMethod || 'Efectivo',
              itemsCount,
              Number(total.toFixed(2)),
              inv.status || 'Completada',
            ]
          : [
              inv.number || inv.id || '',
              inv.date || inv.fecha || '',
              inv.client?.name || inv.clientName || 'Cliente General',
              inv.paymentTerm || 'Contado',
              inv.paymentMethod || 'Efectivo',
              Number(sub.toFixed(2)),
              Number(tax.toFixed(2)),
              Number(total.toFixed(2)),
              inv.status || 'Completada',
            ];
      });
      return { headers, rows, sheetName: 'Ventas' };
    }

    if (reportType === 'compras') {
      const headers = isSimplifiedRegime
        ? ['N° Compra', 'Fecha', 'Proveedor', 'Bodega', 'Condición / Método', 'Estado Pago', 'Total']
        : ['N° Compra', 'Fecha', 'Proveedor', 'Bodega', 'Estado Pago', 'Subtotal Neto', 'IVA Crédito', 'Total'];
      const rows = visiblePurchases.map(pur => {
        const total = Number(pur.total || 0);
        const sub = pur.subtotal !== undefined ? Number(pur.subtotal) : total / (1 + ivaRate);
        const tax = pur.taxTotal !== undefined ? Number(pur.taxTotal) : total - sub;
        const estadoPago = pur.paymentStatus === 'pagado' ? 'Pagada' : 'Pendiente (CxP)';
        return isSimplifiedRegime
          ? [
              pur.number || pur.id || '',
              pur.date || pur.fecha || '',
              pur.supplier?.name || pur.supplierName || 'Proveedor General',
              pur.bodega || 'Bodega Principal',
              pur.paymentMethod || 'Contado',
              estadoPago,
              Number(total.toFixed(2)),
            ]
          : [
              pur.number || pur.id || '',
              pur.date || pur.fecha || '',
              pur.supplier?.name || pur.supplierName || 'Proveedor General',
              pur.bodega || 'Bodega Principal',
              estadoPago,
              Number(sub.toFixed(2)),
              Number(tax.toFixed(2)),
              Number(total.toFixed(2)),
            ];
      });
      return { headers, rows, sheetName: 'Compras' };
    }

    if (reportType === 'inventario') {
      const headers = [
        'Código',
        'Producto',
        'Categoría',
        'Bodega',
        'Unidad',
        'Stock Actual',
        'Stock Mínimo',
        'Costo Unit.',
        'Precio Venta',
        'Valor al Costo',
        'Valor a Venta',
        'Estado',
      ];
      const rows = visibleProducts.map(p => {
        const stock = Number(p.stock || 0);
        const min = Number(p.minStock || 0);
        const cost = Number(p.cost || 0);
        const price = Number(p.price || 0);
        const status = stock <= 0 ? 'Agotado' : stock <= min ? 'Stock Bajo' : 'Disponible';
        return [
          p.code || '',
          p.name || '',
          p.category || 'General',
          p.bodega || 'Bodega Principal',
          p.unit || 'Und',
          stock,
          min,
          Number(cost.toFixed(2)),
          Number(price.toFixed(2)),
          Number((stock * cost).toFixed(2)),
          Number((stock * price).toFixed(2)),
          status,
        ];
      });
      return { headers, rows, sheetName: 'Inventario' };
    }

    if (reportType === 'gastos') {
      const headers = ['Código', 'Fecha', 'Concepto', 'Categoría', 'Proveedor', 'Comprobante', 'Método Pago', 'Monto', 'Estado'];
      const rows = visibleGastos.map(g => [
        g.codigo || String(g.id || ''),
        g.fecha || g.date || '',
        g.concepto || '',
        g.categoria || 'General',
        g.proveedor || '-',
        g.numeroComprobante || g.comprobante || '-',
        g.metodoPago || 'Efectivo',
        Number(Number(g.total ?? g.monto ?? 0).toFixed(2)),
        g.estado || 'Pagado',
      ]);
      return { headers, rows, sheetName: 'Gastos' };
    }

    if (reportType === 'financiero') {
      return {
        headers: ['Concepto', 'Importe', 'Moneda'],
        rows: [
          ['Ingresos Operativos por Ventas (Neto)', Number(totalVentasNetas.toFixed(2)), systemCurrency],
          ['Costo de Mercancía / Compras (Neto)', Number(totalComprasNetas.toFixed(2)), systemCurrency],
          ['Margen Bruto Operativo', Number(margenBruto.toFixed(2)), systemCurrency],
          ['Gastos Operativos y Administrativos', Number(totalGastosMonto.toFixed(2)), systemCurrency],
          ['Utilidad Neta del Período', Number(utilidadNeta.toFixed(2)), systemCurrency],
          ['Valoración Actual de Inventario (Costo)', Number(inventoryStats.valorCosto.toFixed(2)), systemCurrency],
        ],
        sheetName: 'Estado_Financiero',
      };
    }

    return {
      headers: ['Concepto Fiscal DGI', 'Base Imponible', 'Tasa', 'Impuesto Estimado', 'Moneda'],
      rows: [
        ['IVA Débito Fiscal (Ventas)', Number(totalVentasNetas.toFixed(2)), '15%', Number(totalIvaVentas.toFixed(2)), systemCurrency],
        ['IVA Crédito Fiscal (Compras)', Number(totalComprasNetas.toFixed(2)), '15%', Number(totalIvaCompras.toFixed(2)), systemCurrency],
        ['IVA Neto a Pagar', '-', '-', Number(ivaNetoAPagar.toFixed(2)), systemCurrency],
        ['Saldo IVA Crédito a Favor', '-', '-', Number(saldoIvaAFavor.toFixed(2)), systemCurrency],
        ['Anticipo Pago a Cuenta IR', Number(totalVentasNetas.toFixed(2)), '2%', Number(anticipoIrMonto.toFixed(2)), systemCurrency],
        ['Total Estimado Declaración DGI', '-', '-', Number(totalTributoEstimado.toFixed(2)), systemCurrency],
      ],
      sheetName: 'Tributario_DGI',
    };
  };

  const handleExportCSV = () => {
    if (!canExport) return;
    const { headers, rows } = buildExportData();
    const filename = `reporte_${reportType}_${period}_${toIsoDateLocal(new Date())}.csv`;
    const csvLines = [
      headers.map(h => sanitizeCsvCell(h, true)).join(','),
      ...rows.map(r => r.map(v => (typeof v === 'number' ? v.toFixed(2) : sanitizeCsvCell(String(v), true))).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    if (!canExport) return;
    const { headers, rows, sheetName } = buildExportData();
    const aoa: (string | number)[][] = [
      [companyName, `${reportTitles[reportType]} — ${reportType === 'inventario' ? 'Existencias actuales' : periodLabel}`],
      [`Generado: ${new Date().toLocaleString('es-NI')}`, `Moneda: ${systemCurrency}`],
      [],
      headers,
      ...rows,
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, `Reporte_${sheetName}_${toIsoDateLocal(new Date())}.xlsx`);
  };

  if (!canVer) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">Acceso Restringido a Reportes</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Su usuario no tiene habilitado el permiso de consulta de reportes gerenciales y tributarios.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-2.5 w-full">
      {/* Compact Header + Tabs + Period Selector */}
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-xs space-y-2 print:border-0 print:shadow-none print:p-0">
        {/* Top Row: Title + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="text-blue-600 shrink-0" size={19} />
            <h1 className="text-base font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
              Reportes de Administración
            </h1>
            <span className="hidden sm:inline text-xs text-slate-400">·</span>
            <span className="hidden sm:inline text-xs text-slate-500 truncate">
              {reportType === 'inventario' ? 'Existencias y valoración actual' : periodLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 print:hidden">
            <button
              type="button"
              onClick={loadAuxData}
              title="Actualizar datos"
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer size={13} />
                  <span>Imprimir</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet size={13} />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download size={13} />
                  <span>CSV</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Second Row: Report Tabs + Period Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 print:hidden">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg max-w-full">
            {(
              [
                { id: 'ventas', label: 'Ventas', count: periodInvoices.length },
                { id: 'compras', label: 'Compras', count: periodPurchases.length },
                { id: 'inventario', label: 'Inventario', count: products.length },
                { id: 'gastos', label: 'Gastos', count: periodGastos.length },
                { id: 'financiero', label: 'Estado Financiero' },
                ...(!isSimplifiedRegime ? [{ id: 'tributario' as ReportTab, label: 'Tributario DGI' }] : []),
              ] as { id: ReportTab; label: string; count?: number }[]
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  reportType === tab.id
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className={`font-mono tabular-nums text-[11px] ${reportType === tab.id ? 'text-blue-500' : 'text-slate-400'}`}>
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {reportType !== 'inventario' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar size={14} className="text-slate-400 shrink-0" />
              <select
                value={period}
                onChange={e => setPeriod(e.target.value as PeriodKey)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="hoy">Hoy</option>
                <option value="esta_semana">Esta Semana</option>
                <option value="este_mes">Este Mes</option>
                <option value="trimestre">Este Trimestre</option>
                <option value="anio">Este Año</option>
                <option value="todo">Todo el Histórico</option>
                <option value="personalizado">Rango Personalizado</option>
              </select>

              {period === 'personalizado' && (
                <div className="flex flex-wrap items-center gap-1">
                  <input
                    type="date"
                    value={customStart}
                    onChange={e => setCustomStart(e.target.value)}
                    className="px-2 py-1 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-xs text-slate-400">a</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={e => setCustomEnd(e.target.value)}
                    className="px-2 py-1 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Analítica Comercial SIRO Perfumes & SIRO CLUB desde Base de Datos */}
      <SiroReportesPanel
        currency={systemCurrency}
        companyName={companyName}
        canExport={canExport}
      />

      {/* Compact 4-Card Summary Strip (click to switch report) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 print:grid-cols-4">
        <button
          type="button"
          onClick={() => handleSelectTab('ventas')}
          className={`text-left bg-white px-3 py-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
            reportType === 'ventas' ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Ventas · {periodInvoices.length} doc.</div>
            <div className="text-base font-extrabold text-slate-900 font-mono tabular-nums leading-tight mt-0.5 truncate">
              {fmt(totalVentas)}
            </div>
          </div>
          <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
            <ArrowUpRight size={15} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('compras')}
          className={`text-left bg-white px-3 py-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
            reportType === 'compras' ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Compras · {periodPurchases.length} reg.</div>
            <div className="text-base font-extrabold text-slate-900 font-mono tabular-nums leading-tight mt-0.5 truncate">
              {fmt(totalCompras)}
            </div>
          </div>
          <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
            <ArrowDownLeft size={15} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('inventario')}
          className={`text-left bg-white px-3 py-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
            reportType === 'inventario' ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 truncate">
              Inventario · {products.length} prod.
              {inventoryStats.lowStockCount + inventoryStats.outOfStockCount > 0 && (
                <span className="text-amber-600"> · {inventoryStats.lowStockCount + inventoryStats.outOfStockCount} alerta</span>
              )}
            </div>
            <div className="text-base font-extrabold text-slate-900 font-mono tabular-nums leading-tight mt-0.5 truncate">
              {fmt(inventoryStats.valorCosto)}
            </div>
          </div>
          <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600 shrink-0">
            <Package size={15} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('gastos')}
          className={`text-left bg-white px-3 py-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
            reportType === 'gastos' ? 'border-rose-400 ring-1 ring-rose-200' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 truncate">Gastos · {periodGastos.length} reg.</div>
            <div className="text-base font-extrabold text-slate-900 font-mono tabular-nums leading-tight mt-0.5 truncate">
              {fmt(totalGastosMonto)}
            </div>
          </div>
          <div className="p-1.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
            <Receipt size={15} />
          </div>
        </button>
      </div>

      {/* Main Report Card (Expanded for Maximum Row Visibility) */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs flex-1 flex flex-col overflow-hidden print:border-0 print:shadow-none">
        {/* Contextual Toolbar inside table card */}
        {(reportType === 'ventas' || reportType === 'compras' || reportType === 'inventario' || reportType === 'gastos') && (
          <div className="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
              <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[180px]">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder={
                    reportType === 'ventas'
                      ? 'Buscar N° doc, cliente o pago...'
                      : reportType === 'compras'
                      ? 'Buscar N° compra, proveedor o bodega...'
                      : reportType === 'inventario'
                      ? 'Buscar código, producto, categoría...'
                      : 'Buscar código, concepto, proveedor...'
                  }
                  className="w-full pl-8 pr-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {reportType === 'ventas' && (
                <select
                  value={ventasTermFilter}
                  onChange={e => setVentasTermFilter(e.target.value as 'todos' | 'contado' | 'credito')}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="todos">Todas las condiciones</option>
                  <option value="contado">Solo Contado</option>
                  <option value="credito">Solo Crédito</option>
                </select>
              )}

              {reportType === 'compras' && (
                <select
                  value={comprasStatusFilter}
                  onChange={e => setComprasStatusFilter(e.target.value as 'todos' | 'pagado' | 'pendiente')}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="todos">Todos los estados</option>
                  <option value="pagado">Pagadas</option>
                  <option value="pendiente">Pendientes (CxP)</option>
                </select>
              )}

              {reportType === 'inventario' && (
                <>
                  <select
                    value={invCategoryFilter}
                    onChange={e => setInvCategoryFilter(e.target.value)}
                    className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="todas">Todas las categorías</option>
                    {inventoryCategories.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <select
                    value={invStockFilter}
                    onChange={e => setInvStockFilter(e.target.value as 'todos' | 'disponible' | 'bajo' | 'agotado')}
                    className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="todos">Todo el stock</option>
                    <option value="disponible">Disponible</option>
                    <option value="bajo">Stock Bajo</option>
                    <option value="agotado">Agotado</option>
                  </select>
                </>
              )}

              {reportType === 'gastos' && (
                <select
                  value={gastosCategoryFilter}
                  onChange={e => setGastosCategoryFilter(e.target.value)}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="todas">Todas las categorías</option>
                  {gastosCategories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Inline live summary */}
            <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
              {reportType === 'ventas' && (
                <>
                  <span>{visibleInvoices.length} reg.</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-emerald-700">Total: {fmt(visibleVentasTotals.total)}</span>
                </>
              )}
              {reportType === 'compras' && (
                <>
                  <span>{visiblePurchases.length} reg.</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-amber-700">Total: {fmt(visibleComprasTotals.total)}</span>
                </>
              )}
              {reportType === 'inventario' && (
                <>
                  <span>{visibleProducts.length} prod.</span>
                  <span className="text-slate-300">|</span>
                  <span>Und: {visibleInventoryTotals.units.toLocaleString('es-NI')}</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-blue-700">Costo: {fmt(visibleInventoryTotals.valorCosto)}</span>
                </>
              )}
              {reportType === 'gastos' && (
                <>
                  <span>{visibleGastos.length} reg.</span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-rose-700">Total: {fmt(visibleGastosTotal)}</span>
                </>
              )}
            </div>
          </div>
        )}

        {/* 1. REPORTE DE VENTAS */}
        {reportType === 'ventas' && (
          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-275px)] min-h-[260px] md:min-h-[400px] flex-1 print:max-h-none print:overflow-visible">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold">
                <tr>
                  <th className="py-2 px-3">N° Documento</th>
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Cliente</th>
                  <th className="py-2 px-3">Condición / Pago</th>
                  <th className="py-2 px-3 text-right">Artículos</th>
                  {!isSimplifiedRegime && <th className="py-2 px-3 text-right">Subtotal Neto</th>}
                  {!isSimplifiedRegime && <th className="py-2 px-3 text-right">IVA</th>}
                  <th className="py-2 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={isSimplifiedRegime ? 6 : 8} className="py-12 text-center text-slate-400">
                      No hay comprobantes de venta registrados en {periodLabel.toLowerCase()}.
                    </td>
                  </tr>
                ) : (
                  visibleInvoices.map(inv => {
                    const total = Number(inv.total || 0);
                    const sub = inv.subtotal !== undefined ? Number(inv.subtotal) : total / (1 + ivaRate);
                    const tax = inv.taxTotal !== undefined ? Number(inv.taxTotal) : total - sub;
                    const clientName = inv.client?.name || inv.clientName || 'Cliente General';
                    const docDate = inv.date || inv.fecha || '-';
                    const itemsCount = Array.isArray(inv.items)
                      ? inv.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0)
                      : 0;

                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">{inv.number || inv.id}</td>
                        <td className="py-2 px-3 text-slate-500 font-mono tabular-nums whitespace-nowrap">{docDate}</td>
                        <td className="py-2 px-3 text-slate-800 font-medium">{clientName}</td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {inv.paymentTerm || 'Contado'} · {inv.paymentMethod || 'Efectivo'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{itemsCount}</td>
                        {!isSimplifiedRegime && (
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{fmt(sub)}</td>
                        )}
                        {!isSimplifiedRegime && (
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">{fmt(tax)}</td>
                        )}
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                          {fmt(total)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {visibleInvoices.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200 font-bold text-slate-800">
                  <tr>
                    <td colSpan={4} className="py-2 px-3">
                      Total Ventas ({visibleInvoices.length} comprobantes)
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {visibleInvoices.reduce(
                        (acc, inv) =>
                          acc + (Array.isArray(inv.items) ? inv.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0) : 0),
                        0
                      )}
                    </td>
                    {!isSimplifiedRegime && (
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{fmt(visibleVentasTotals.sub)}</td>
                    )}
                    {!isSimplifiedRegime && (
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{fmt(visibleVentasTotals.tax)}</td>
                    )}
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                      {fmt(visibleVentasTotals.total)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* 2. REPORTE DE COMPRAS */}
        {reportType === 'compras' && (
          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-275px)] min-h-[260px] md:min-h-[400px] flex-1 print:max-h-none print:overflow-visible">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold">
                <tr>
                  <th className="py-2 px-3">N° Compra / Fac</th>
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Proveedor</th>
                  <th className="py-2 px-3">Bodega · Pago</th>
                  <th className="py-2 px-3">Estado</th>
                  {!isSimplifiedRegime && <th className="py-2 px-3 text-right">Subtotal Neto</th>}
                  {!isSimplifiedRegime && <th className="py-2 px-3 text-right">IVA Crédito</th>}
                  <th className="py-2 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visiblePurchases.length === 0 ? (
                  <tr>
                    <td colSpan={isSimplifiedRegime ? 6 : 8} className="py-12 text-center text-slate-400">
                      No hay compras registradas en {periodLabel.toLowerCase()}.
                    </td>
                  </tr>
                ) : (
                  visiblePurchases.map(pur => {
                    const total = Number(pur.total || 0);
                    const sub = pur.subtotal !== undefined ? Number(pur.subtotal) : total / (1 + ivaRate);
                    const tax = pur.taxTotal !== undefined ? Number(pur.taxTotal) : total - sub;
                    const suppName = pur.supplier?.name || pur.supplierName || 'Proveedor General';
                    const docDate = pur.date || pur.fecha || '-';
                    const isPaid = pur.paymentStatus === 'pagado';

                    return (
                      <tr key={pur.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                          {pur.number || pur.id}
                          {pur.invoiceSeries && <span className="block text-[10px] font-normal text-slate-400">Fac: {pur.invoiceSeries}</span>}
                        </td>
                        <td className="py-2 px-3 text-slate-500 font-mono tabular-nums whitespace-nowrap">{docDate}</td>
                        <td className="py-2 px-3 text-slate-800 font-medium">{suppName}</td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {pur.bodega || 'Bodega Principal'} · {pur.paymentMethod || 'Contado'}
                        </td>
                        <td className={`py-2 px-3 font-semibold whitespace-nowrap ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {isPaid ? 'Pagada' : 'Pendiente CxP'}
                        </td>
                        {!isSimplifiedRegime && (
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{fmt(sub)}</td>
                        )}
                        {!isSimplifiedRegime && (
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">{fmt(tax)}</td>
                        )}
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-amber-700 whitespace-nowrap">
                          {fmt(total)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {visiblePurchases.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200 font-bold text-slate-800">
                  <tr>
                    <td colSpan={5} className="py-2 px-3">
                      Total Compras ({visiblePurchases.length} documentos)
                    </td>
                    {!isSimplifiedRegime && (
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{fmt(visibleComprasTotals.sub)}</td>
                    )}
                    {!isSimplifiedRegime && (
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{fmt(visibleComprasTotals.tax)}</td>
                    )}
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                      {fmt(visibleComprasTotals.total)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* 3. REPORTE DE INVENTARIO */}
        {reportType === 'inventario' && (
          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-275px)] min-h-[260px] md:min-h-[400px] flex-1 print:max-h-none print:overflow-visible">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold">
                <tr>
                  <th className="py-2 px-3">Código</th>
                  <th className="py-2 px-3">Producto</th>
                  <th className="py-2 px-3">Categoría · Bodega</th>
                  <th className="py-2 px-3 text-right">Stock</th>
                  <th className="py-2 px-3 text-right">Mín.</th>
                  <th className="py-2 px-3 text-right">Costo Unit.</th>
                  <th className="py-2 px-3 text-right">Precio Venta</th>
                  <th className="py-2 px-3 text-right">Valor Costo</th>
                  <th className="py-2 px-3 text-right">Valor Venta</th>
                  <th className="py-2 px-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleProducts.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-slate-400">
                      No hay productos que coincidan con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  visibleProducts.map(p => {
                    const stock = Number(p.stock || 0);
                    const min = Number(p.minStock || 0);
                    const cost = Number(p.cost || 0);
                    const price = Number(p.price || 0);
                    const valorCosto = stock * cost;
                    const valorVenta = stock * price;
                    const estado = stock <= 0 ? 'Agotado' : stock <= min ? 'Stock Bajo' : 'Disponible';
                    const estadoColor =
                      stock <= 0 ? 'text-rose-600' : stock <= min ? 'text-amber-600' : 'text-emerald-700';

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">{p.code}</td>
                        <td className="py-2 px-3 text-slate-900 font-medium">
                          {p.name}
                          {p.brand && <span className="text-slate-400 font-normal"> · {p.brand}</span>}
                        </td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {p.category || 'General'} · {p.bodega || 'Principal'}
                        </td>
                        <td className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${estadoColor}`}>
                          {stock.toLocaleString('es-NI')} {p.unit || ''}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">{min}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">{fmt(cost)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{fmt(price)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-blue-700 whitespace-nowrap">
                          {fmt(valorCosto)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                          {fmt(valorVenta)}
                        </td>
                        <td className={`py-2 px-3 font-semibold whitespace-nowrap ${estadoColor}`}>{estado}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {visibleProducts.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200 font-bold text-slate-800">
                  <tr>
                    <td colSpan={3} className="py-2 px-3">
                      Total Inventario ({visibleProducts.length} productos)
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {visibleInventoryTotals.units.toLocaleString('es-NI')}
                    </td>
                    <td colSpan={3} className="py-2 px-3 text-right text-slate-500 font-normal">
                      Utilidad potencial: {fmt(visibleInventoryTotals.valorVenta - visibleInventoryTotals.valorCosto)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-blue-700 whitespace-nowrap">
                      {fmt(visibleInventoryTotals.valorCosto)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {fmt(visibleInventoryTotals.valorVenta)}
                    </td>
                    <td className="py-2 px-3"></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* 4. REPORTE DE GASTOS */}
        {reportType === 'gastos' && (
          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-275px)] min-h-[260px] md:min-h-[400px] flex-1 print:max-h-none print:overflow-visible">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold">
                <tr>
                  <th className="py-2 px-3">Código</th>
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Concepto</th>
                  <th className="py-2 px-3">Categoría</th>
                  <th className="py-2 px-3">Proveedor · Doc</th>
                  <th className="py-2 px-3">Método Pago</th>
                  <th className="py-2 px-3 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleGastos.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      No hay gastos registrados en {periodLabel.toLowerCase()}.
                    </td>
                  </tr>
                ) : (
                  visibleGastos.map((g, idx) => {
                    const monto = Number(g.total ?? g.monto ?? 0);
                    return (
                      <tr key={g.id ?? idx} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                          {g.codigo || `GAS-${g.id}`}
                        </td>
                        <td className="py-2 px-3 text-slate-500 font-mono tabular-nums whitespace-nowrap">
                          {g.fecha || g.date || '-'}
                        </td>
                        <td className="py-2 px-3 text-slate-900 font-medium">{g.concepto || '-'}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                          {g.categoria || 'General'}
                          {g.subcategoria && <span className="text-slate-400"> · {g.subcategoria}</span>}
                        </td>
                        <td className="py-2 px-3 text-slate-500">
                          {g.proveedor || '—'}
                          {(g.numeroComprobante || g.comprobante) && (
                            <span className="text-slate-400"> · {g.numeroComprobante || g.comprobante}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{g.metodoPago || 'Efectivo'}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-600 whitespace-nowrap">
                          {fmt(monto)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {visibleGastos.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200 font-bold text-slate-800">
                  <tr>
                    <td colSpan={6} className="py-2 px-3">
                      Total Gastos ({visibleGastos.length} registros)
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                      {fmt(visibleGastosTotal)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* 5. ESTADO FINANCIERO */}
        {reportType === 'financiero' && (
          <div className="p-3 sm:p-4 overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-240px)] flex-1">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <TrendingUp size={14} className="text-blue-600" />
                    Estado Preliminar de Resultados ({periodLabel})
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">{systemCurrency}</span>
                </div>
                <div className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                  <div className="flex justify-between items-center px-4 py-2.5 font-semibold text-slate-800">
                    <span className="font-sans">(+) Ingresos por Ventas</span>
                    <span className="text-emerald-700">{fmt(totalVentasNetas)}</span>
                  </div>
                  <div className="flex justify-between items-center px-4 py-2.5 text-slate-700">
                    <span className="font-sans">(-) Costo de Mercancía / Compras</span>
                    <span className="text-rose-600">- {fmt(totalComprasNetas)}</span>
                  </div>
                  <div className="flex justify-between items-center px-4 py-2.5 bg-slate-50/70 font-bold text-slate-900">
                    <span className="font-sans">(=) Margen Bruto Operativo</span>
                    <span className={margenBruto >= 0 ? 'text-emerald-700' : 'text-rose-600'}>{fmt(margenBruto)}</span>
                  </div>
                  <div className="flex justify-between items-center px-4 py-2.5 text-slate-700">
                    <span className="font-sans">(-) Gastos Operativos y Administrativos</span>
                    <span className="text-rose-600">- {fmt(totalGastosMonto)}</span>
                  </div>
                  <div className="flex justify-between items-center px-4 py-3 bg-slate-50 font-extrabold text-sm text-slate-900">
                    <span className="font-sans">(=) Utilidad Neta Preliminar</span>
                    <span className={utilidadNeta >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{fmt(utilidadNeta)}</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Desglose de Gastos por Categoría</span>
                  <span className="text-[11px] font-mono text-slate-500">{periodGastos.length} reg.</span>
                </div>
                <div className="divide-y divide-slate-100 text-xs flex-1">
                  {gastosByCategory.length === 0 ? (
                    <div className="p-6 text-center text-slate-400">
                      Sin gastos registrados en {periodLabel.toLowerCase()}.
                    </div>
                  ) : (
                    gastosByCategory.map(item => (
                      <div key={item.categoria} className="flex items-center justify-between px-4 py-2">
                        <div>
                          <span className="font-medium text-slate-800">{item.categoria}</span>
                          <span className="text-slate-400 ml-1.5">· {item.count}</span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-rose-600">{fmt(item.total)}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-medium">Inventario actual (al costo)</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700">{fmt(inventoryStats.valorCosto)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 6. RESUMEN TRIBUTARIO DGI */}
        {reportType === 'tributario' && !isSimplifiedRegime && (
          <div className="p-3 sm:p-4 overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-240px)] flex-1">
            <div className="max-w-3xl space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500">1. IVA Débito Fiscal (Ventas)</div>
                  <div className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">{fmt(totalIvaVentas)}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Base imponible: {fmt(totalVentasNetas)} · Tasa {(ivaRate * 100).toFixed(0)}%
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500">2. IVA Crédito Fiscal (Compras)</div>
                  <div className="text-lg font-extrabold text-slate-900 font-mono tabular-nums mt-1">{fmt(totalIvaCompras)}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Base imponible: {fmt(totalComprasNetas)} · Tasa {(ivaRate * 100).toFixed(0)}%
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 font-mono tabular-nums">
                <div className="flex justify-between items-center px-4 py-2.5">
                  <span className="font-sans font-semibold text-slate-700">IVA Neto a Pagar DGI</span>
                  <span className="font-bold text-emerald-700">{fmt(ivaNetoAPagar)}</span>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5">
                  <span className="font-sans font-semibold text-slate-700">Crédito Fiscal a Favor</span>
                  <span className="font-bold text-blue-700">{fmt(saldoIvaAFavor)}</span>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5">
                  <span className="font-sans font-semibold text-slate-700">
                    Anticipo Pago a Cuenta IR ({(anticipoIrRate * 100).toFixed(0)}%)
                  </span>
                  <span className="font-bold text-indigo-700">{fmt(anticipoIrMonto)}</span>
                </div>
                <div className="flex justify-between items-center px-4 py-3 bg-slate-50 font-extrabold text-sm text-slate-900">
                  <span className="font-sans">Total Estimado Declaración DGI</span>
                  <span className="text-teal-800">{fmt(totalTributoEstimado)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
