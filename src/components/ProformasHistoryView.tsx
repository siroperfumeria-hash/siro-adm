import React, { useState, useMemo } from 'react';
import {
  FileText,
  Search,
  Printer,
  CheckCircle,
  XCircle,
  ArrowRightLeft,
  Calendar,
  DollarSign,
  Plus,
  Clock,
  AlertTriangle,
  Copy,
  Eye,
  Filter,
  User,
  ShoppingBag,
  RefreshCw
} from 'lucide-react';
import { Invoice, Product } from '../types';
import ConfirmDialog from './ConfirmDialog';

interface ProformasHistoryViewProps {
  invoices: Invoice[];
  products: Product[];
  onUpdateInvoice?: (invoice: Invoice) => void;
  onConvertToInvoice: (restoreData: any) => void;
  onGoToPOSForNewProforma: () => void;
}

export default function ProformasHistoryView({
  invoices,
  products,
  onUpdateInvoice,
  onConvertToInvoice,
  onGoToPOSForNewProforma
}: ProformasHistoryViewProps) {
  // Filter states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendiente' | 'convertida' | 'vencida' | 'anulada'>('todos');
  const [dateDesde, setDateDesde] = useState<string>('');
  const [dateHasta, setDateHasta] = useState<string>('');

  // Selected Proforma for Modal View / Print
  const [selectedProforma, setSelectedProforma] = useState<Invoice | null>(null);
  const [proformaToAnular, setProformaToAnular] = useState<Invoice | null>(null);

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1. Filter only proformas
  const allProformas = useMemo(() => {
    return invoices.filter(inv => inv.documentType === 'proforma');
  }, [invoices]);

  // Today ISO date (YYYY-MM-DD)
  const todayStr = new Date().toISOString().split('T')[0];

  // Helper function to determine real proforma status
  const getProformaStatus = (prof: Invoice): 'pendiente' | 'convertida' | 'vencida' | 'anulada' => {
    if (prof.status === ('reembolsada' as any) || (prof.status as string) === 'anulada') return 'anulada';
    if (prof.paymentStatus === 'cancelada' || prof.status === 'completada') return 'convertida';
    
    // Check if expired
    if (prof.expirationDate && prof.expirationDate < todayStr) {
      return 'vencida';
    }
    return 'pendiente';
  };

  // Filtered Proformas list
  const filteredProformas = useMemo(() => {
    return allProformas.filter(prof => {
      const realStatus = getProformaStatus(prof);

      if (statusFilter !== 'todos' && realStatus !== statusFilter) return false;

      // Date range filter
      const profDateStr = String(prof.date || '').split('T')[0];
      if (dateDesde && profDateStr && profDateStr < dateDesde) return false;
      if (dateHasta && profDateStr && profDateStr > dateHasta) return false;

      // Search Query
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase().trim();
        const numMatch = String(prof.number || (prof as any).invoiceNumber || '').toLowerCase().includes(q);
        const clientNameMatch = String(prof.client?.name || '').toLowerCase().includes(q);
        const clientRucMatch = String(prof.client?.ruc || '').toLowerCase().includes(q);
        const sellerMatch = String(prof.sellerName || '').toLowerCase().includes(q);
        const totalMatch = String(Number(prof.total) || 0).includes(q);
        const notesMatch = String(prof.notes || '').toLowerCase().includes(q);
        const itemsMatch = (Array.isArray(prof.items) ? prof.items : []).some(item =>
          String(item?.name || '').toLowerCase().includes(q) ||
          String(item?.code || '').toLowerCase().includes(q)
        );

        if (!numMatch && !clientNameMatch && !clientRucMatch && !sellerMatch && !totalMatch && !notesMatch && !itemsMatch) {
          return false;
        }
      }

      return true;
    });
  }, [allProformas, statusFilter, dateDesde, dateHasta, searchQuery, todayStr]);

  // KPI Metrics Calculation
  const stats = useMemo(() => {
    let totalCount = allProformas.length;
    let totalMonto = 0;
    let pendientesCount = 0;
    let pendientesMonto = 0;
    let convertidasCount = 0;
    let vencidasCount = 0;

    allProformas.forEach(prof => {
      const st = getProformaStatus(prof);
      const amt = Number(prof.total) || 0;
      totalMonto += amt;

      if (st === 'pendiente') {
        pendientesCount++;
        pendientesMonto += amt;
      } else if (st === 'convertida') {
        convertidasCount++;
      } else if (st === 'vencida') {
        vencidasCount++;
      }
    });

    return {
      totalCount,
      totalMonto,
      pendientesCount,
      pendientesMonto,
      convertidasCount,
      vencidasCount
    };
  }, [allProformas, todayStr]);

  // Handle Convert Proforma to Factura
  const handleConvert = (prof: Invoice) => {
    const cartItems = prof.items.map(item => {
      const foundProd = products.find(p => p.id === item.productId || p.code === item.code);
      const productObj: Product = foundProd || {
        id: item.productId || `prod-${Date.now()}-${Math.random()}`,
        code: item.code || 'SF-001',
        name: item.name || 'Producto Proforma',
        price: item.price || 0,
        cost: 0,
        stock: 100,
        minStock: 5,
        category: 'General'
      };

      return {
        id: productObj.id,
        product: productObj,
        quantity: item.quantity,
        discountPercent: item.discountPercent || 0,
        customPrice: item.price
      };
    });

    const restoreData = {
      cart: cartItems,
      selectedClient: prof.client || null,
      isManualClient: !prof.client,
      manualClientName: prof.client ? prof.client.name : '',
      manualClientRuc: prof.client ? prof.client.ruc : '',
      paymentTerm: prof.paymentTerm || 'Contado',
      sellerName: prof.sellerName || '',
      invoiceNotes: `Convertido desde Proforma ${prof.number}`,
      paymentMethod: prof.paymentMethod || 'Efectivo',
      extractedFromInvoice: prof.number,
      documentType: 'factura'
    };

    onConvertToInvoice(restoreData);
    showToast(`Proforma ${prof.number} cargada en Punto de Venta como Factura.`);
  };

  // Handle Duplicate Proforma
  const handleDuplicate = (prof: Invoice) => {
    const cartItems = prof.items.map(item => {
      const foundProd = products.find(p => p.id === item.productId || p.code === item.code);
      const productObj: Product = foundProd || {
        id: item.productId || `prod-${Date.now()}-${Math.random()}`,
        code: item.code || 'SF-001',
        name: item.name || 'Producto Proforma',
        price: item.price || 0,
        cost: 0,
        stock: 100,
        minStock: 5,
        category: 'General'
      };

      return {
        id: productObj.id,
        product: productObj,
        quantity: item.quantity,
        discountPercent: item.discountPercent || 0,
        customPrice: item.price
      };
    });

    const restoreData = {
      cart: cartItems,
      selectedClient: prof.client || null,
      isManualClient: !prof.client,
      manualClientName: prof.client ? prof.client.name : '',
      manualClientRuc: prof.client ? prof.client.ruc : '',
      paymentTerm: prof.paymentTerm || 'Contado',
      sellerName: prof.sellerName || '',
      invoiceNotes: `Duplicado de Proforma ${prof.number}`,
      paymentMethod: prof.paymentMethod || 'Efectivo',
      documentType: 'proforma'
    };

    onConvertToInvoice(restoreData);
    showToast(`Copiado ítems de Proforma ${prof.number} al Punto de Venta.`);
  };

  // Handle Anular Proforma
  const handleAnular = (prof: Invoice) => {
    setProformaToAnular(prof);
  };

  const confirmAnularProforma = () => {
    if (!proformaToAnular) return;
    if (onUpdateInvoice) {
      onUpdateInvoice({
        ...proformaToAnular,
        status: 'anulada' as any,
        paymentStatus: 'cancelada'
      });
      showToast(`Proforma ${proformaToAnular.number} anulada correctamente.`);
    }
    setProformaToAnular(null);
  };

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-3 text-slate-800 font-sans">
      {/* Toast Notification Popup */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl text-xs font-bold flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top-3">
          <CheckCircle size={16} className="text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1. HEADER & ACTION BUTTON */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-100 text-indigo-700 rounded-2xl">
            <FileText size={22} />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">Historial de Proformas y Cotizaciones</h2>
            <p className="text-xs text-slate-500">Gestión exclusiva de presupuestos temporales y cotizaciones a clientes</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToPOSForNewProforma}
          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm active:scale-98 shrink-0"
        >
          <Plus size={16} />
          <span>Nueva Proforma / Cotización</span>
        </button>
      </div>

      {/* 2. KPI METRICS CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        {/* KPI 1: TOTAL PROFORMAS */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block">Total Proformas</span>
            <div className="text-xl font-mono font-extrabold text-slate-900 mt-0.5">
              {stats.totalCount}
            </div>
            <span className="text-[10px] text-slate-500 font-medium">Acumulado: ${stats.totalMonto.toFixed(2)}</span>
          </div>
          <div className="p-3 bg-slate-100 text-slate-600 rounded-2xl">
            <FileText size={22} />
          </div>
        </div>

        {/* KPI 2: PROFORMAS PENDIENTES / ACTIVAS */}
        <div className="bg-white border border-indigo-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-indigo-800 tracking-wider block">Pendientes / Vigentes</span>
            <div className="text-xl font-mono font-extrabold text-indigo-700 mt-0.5">
              {stats.pendientesCount}
            </div>
            <span className="text-[10px] text-indigo-600 font-semibold font-mono">${stats.pendientesMonto.toFixed(2)} por cerrar</span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
            <Clock size={22} />
          </div>
        </div>

        {/* KPI 3: CONVERTIDAS A FACTURA */}
        <div className="bg-white border border-emerald-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-emerald-800 tracking-wider block">Convertidas a Factura</span>
            <div className="text-xl font-mono font-extrabold text-emerald-700 mt-0.5">
              {stats.convertidasCount}
            </div>
            <span className="text-[10px] text-emerald-600 font-medium">Ventas efectivas cerradas</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
            <CheckCircle size={22} />
          </div>
        </div>

        {/* KPI 4: VENCIDAS */}
        <div className="bg-white border border-amber-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-amber-800 tracking-wider block">Vencidas / Expiradas</span>
            <div className="text-xl font-mono font-extrabold text-amber-700 mt-0.5">
              {stats.vencidasCount}
            </div>
            <span className="text-[10px] text-amber-600 font-medium">Superaron fecha límite</span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl">
            <AlertTriangle size={22} />
          </div>
        </div>
      </div>

      {/* 3. FILTERS & SEARCH BAR */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 shrink-0">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Dynamic Search */}
          <div className="relative flex-1 w-full">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search size={15} className="text-indigo-600" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 Buscar por Nº Proforma, Cliente, RUC, Producto, Vendedor o Monto..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 font-bold text-xs cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Selects */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Estado Filter */}
            <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl">
              <span className="text-slate-400 font-bold">Estado:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none"
              >
                <option value="todos">Todos los Estados</option>
                <option value="pendiente">Vigentes / Pendientes</option>
                <option value="convertida">Convertidas a Factura</option>
                <option value="vencida">Vencidas</option>
                <option value="anulada">Anuladas</option>
              </select>
            </div>

            {/* Fechas Filter */}
            <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono text-xs">
              <span className="text-slate-400 font-bold font-sans">Desde:</span>
              <input
                type="date"
                value={dateDesde}
                onChange={(e) => setDateDesde(e.target.value)}
                className="bg-transparent focus:outline-none text-slate-800"
              />
              <span className="text-slate-400 font-bold font-sans">Hasta:</span>
              <input
                type="date"
                value={dateHasta}
                onChange={(e) => setDateHasta(e.target.value)}
                className="bg-transparent focus:outline-none text-slate-800"
              />
            </div>

            {(searchQuery || statusFilter !== 'todos' || dateDesde || dateHasta) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('todos');
                  setDateDesde('');
                  setDateHasta('');
                }}
                className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-xs transition cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. PROFORMAS TABLE DATA GRID */}
      <div className="flex-1 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden min-h-0">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-100 shadow-2xs">
              <tr className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <th className="py-3 px-3">Nº Proforma</th>
                <th className="py-3 px-3">Fecha Emisión</th>
                <th className="py-3 px-3">Fecha Validez</th>
                <th className="py-3 px-3">Cliente / RUC</th>
                <th className="py-3 px-3">Vendedor</th>
                <th className="py-3 px-3 text-center">Ítems</th>
                <th className="py-3 px-3 text-right">Subtotal</th>
                <th className="py-3 px-3 text-right">Total ($)</th>
                <th className="py-3 px-3 text-center">Estado</th>
                <th className="py-3 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredProformas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400 font-sans">
                    <FileText size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-sm text-slate-600">No se encontraron proformas ni cotizaciones</p>
                    <p className="text-xs text-slate-400 mt-1">Haga clic en "+ Nueva Proforma" para crear una cotización para un cliente.</p>
                  </td>
                </tr>
              ) : (
                filteredProformas.map(prof => {
                  const st = getProformaStatus(prof);
                  const formattedDate = new Date(prof.date).toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric'
                  });
                  const formattedExpDate = prof.expirationDate
                    ? new Date(prof.expirationDate + 'T00:00:00').toLocaleDateString('es-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric'
                      })
                    : 'N/A';

                  return (
                    <tr
                      key={prof.id}
                      className={`hover:bg-slate-50/80 transition ${st === 'anulada' ? 'bg-slate-50 opacity-60' : ''}`}
                    >
                      {/* Nº Proforma */}
                      <td className="py-2.5 px-3 font-extrabold text-indigo-700 font-mono">
                        {prof.number}
                      </td>

                      {/* Fecha Emisión */}
                      <td className="py-2.5 px-3 text-slate-600 text-[11px]">
                        {formattedDate}
                      </td>

                      {/* Fecha Validez */}
                      <td className="py-2.5 px-3 text-[11px]">
                        {st === 'vencida' ? (
                          <span className="text-amber-700 font-bold flex items-center gap-1" title="Proforma Expirada">
                            <AlertTriangle size={12} /> {formattedExpDate}
                          </span>
                        ) : (
                          <span className="text-slate-600">{formattedExpDate}</span>
                        )}
                      </td>

                      {/* Cliente */}
                      <td className="py-2.5 px-3 font-sans max-w-[180px] truncate" title={`${prof.client?.name || 'Cliente Varios'} (${prof.client?.ruc || 'N/A'})`}>
                        <span className="block font-bold text-slate-800 truncate">{prof.client?.name || 'Cliente Varios'}</span>
                        <span className="block text-[10px] text-slate-400 font-mono">RUC: {prof.client?.ruc || 'N/A'}</span>
                      </td>

                      {/* Vendedor */}
                      <td className="py-2.5 px-3 font-sans text-slate-600 text-[11px]">
                        {prof.sellerName || 'Sistema'}
                      </td>

                      {/* Ítems Count */}
                      <td className="py-2.5 px-3 text-center font-bold text-slate-700">
                        {prof.items?.length || 0}
                      </td>

                      {/* Subtotal */}
                      <td className="py-2.5 px-3 text-right font-medium text-slate-600">
                        ${prof.subtotal.toFixed(2)}
                      </td>

                      {/* Total */}
                      <td className="py-2.5 px-3 text-right font-extrabold text-sm text-slate-900">
                        ${prof.total.toFixed(2)}
                      </td>

                      {/* Estado */}
                      <td className="py-2.5 px-3 text-center font-sans">
                        {st === 'pendiente' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Vigente
                          </span>
                        )}
                        {st === 'convertida' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Facturada
                          </span>
                        )}
                        {st === 'vencida' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            Vencida
                          </span>
                        )}
                        {st === 'anulada' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            Anulada
                          </span>
                        )}
                      </td>

                      {/* Acciones */}
                      <td className="py-2.5 px-3 text-center font-sans">
                        <div className="flex items-center justify-center gap-1">
                          {/* Convertir a Factura */}
                          {st !== 'anulada' && (
                            <button
                              type="button"
                              onClick={() => handleConvert(prof)}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[10px] font-extrabold flex items-center gap-1 transition cursor-pointer"
                              title="Convertir esta Proforma a Venta / Factura en POS"
                            >
                              <ArrowRightLeft size={12} />
                              <span>Facturar</span>
                            </button>
                          )}

                          {/* Duplicar */}
                          <button
                            type="button"
                            onClick={() => handleDuplicate(prof)}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer"
                            title="Duplicar proforma en POS"
                          >
                            <Copy size={13} />
                          </button>

                          {/* Ver / Imprimir */}
                          <button
                            type="button"
                            onClick={() => setSelectedProforma(prof)}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer"
                            title="Ver / Imprimir Comprobante de Cotización"
                          >
                            <Printer size={13} />
                          </button>

                          {/* Anular */}
                          {st === 'pendiente' && (
                            <button
                              type="button"
                              onClick={() => handleAnular(prof)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg transition cursor-pointer"
                              title="Anular Proforma"
                            >
                              <XCircle size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        
        {/* BARRA INFERIOR DE TOTALES DE PROFORMAS */}
        <div className="border-t border-slate-200 bg-slate-50/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 select-none text-xs shrink-0 shadow-2xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-semibold">
              Mostrando <strong className="text-slate-900 font-mono">{filteredProformas.length}</strong> de <strong className="font-mono">{invoices.filter(i => i.documentType === 'proforma').length}</strong> proforma(s)
            </span>
          </div>
          <div className="flex items-center gap-3 font-mono font-bold text-slate-700">
            <span className="text-[10px] uppercase font-bold text-slate-400">Total Cotizado:</span>
            <span className="text-indigo-700 text-sm font-black">
              ${filteredProformas.reduce((sum, p) => sum + (p.total || 0), 0).toFixed(2)} USD
            </span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          PRINT / VOUCHER MODAL FOR PROFORMA
          ========================================================================= */}
      {selectedProforma && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-slate-200">
            {/* Modal Header */}
            <div className="bg-indigo-950 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <Printer size={18} className="text-indigo-400" />
                <span>Vista Previa de Proforma / Cotización</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedProforma(null)}
                className="text-slate-400 hover:text-white cursor-pointer font-mono text-xs"
              >
                ✕
              </button>
            </div>

            {/* Document Body */}
            <div className="p-5 max-h-[70vh] overflow-y-auto font-mono text-xs text-slate-800 bg-slate-50">
              <div className="bg-white border border-slate-200 p-5 rounded-xl space-y-4 shadow-xs">
                {/* Header */}
                <div className="text-center border-b border-slate-200 pb-3">
                  <h3 className="font-extrabold text-sm uppercase text-slate-900">SIGMA COMERCIAL S.A.</h3>
                  <p className="text-[10px] text-slate-500">RUC: J0310000000000 | Managua, Nicaragua</p>
                  <p className="text-[10px] text-slate-500">Tel: (505) 2222-3333 | contacto@sigma.com.ni</p>
                  <div className="mt-2.5 py-1 px-3 rounded-full font-extrabold text-xs inline-block uppercase bg-indigo-100 text-indigo-900 border border-indigo-200">
                    PROFORMA / COTIZACIÓN #: {selectedProforma.number}
                  </div>
                </div>

                {/* Details */}
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div><strong>FECHA EMISIÓN:</strong> {new Date(selectedProforma.date).toLocaleDateString('es-ES')}</div>
                  <div><strong>VALIDEZ HASTA:</strong> {selectedProforma.expirationDate ? new Date(selectedProforma.expirationDate + 'T00:00:00').toLocaleDateString('es-ES') : 'N/A'}</div>
                  <div><strong>CLIENTE:</strong> {selectedProforma.client?.name || 'Cliente Varios'}</div>
                  <div><strong>RUC / NIT:</strong> {selectedProforma.client?.ruc || 'N/A'}</div>
                  <div><strong>VENDEDOR:</strong> {selectedProforma.sellerName || 'Sistema'}</div>
                  <div><strong>CONDICIÓN:</strong> {selectedProforma.paymentTerm || 'Contado'}</div>
                </div>

                {/* Items Table */}
                <div className="border-t border-b border-slate-200 py-2">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-bold">
                        <th className="text-left py-1">Ítem / Producto</th>
                        <th className="text-center py-1">Cant</th>
                        <th className="text-right py-1">Precio</th>
                        <th className="text-right py-1">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedProforma.items?.map((it, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 font-bold text-slate-800">{it.name}</td>
                          <td className="py-1.5 text-center font-bold">{it.quantity}</td>
                          <td className="py-1.5 text-right">${it.price.toFixed(2)}</td>
                          <td className="py-1.5 text-right font-extrabold">${(it.quantity * it.price).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals */}
                <div className="space-y-1 text-right text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Subtotal:</span>
                    <span className="font-bold">${selectedProforma.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">IVA / Impuesto:</span>
                    <span className="font-bold">${selectedProforma.taxTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-extrabold text-indigo-900 pt-1 border-t border-slate-200">
                    <span>TOTAL COTIZADO:</span>
                    <span>${selectedProforma.total.toFixed(2)}</span>
                  </div>
                </div>

                {/* Terms Notice */}
                <div className="bg-indigo-50/70 border border-indigo-100 p-2.5 rounded-lg text-[10px] text-indigo-900 leading-relaxed font-sans">
                  <strong>Nota Importante:</strong> Esta proforma representa una cotización formal y no constituye una factura de venta oficial ni afecta el inventario físico hasta ser convertida formalmente en factura.
                </div>
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="bg-slate-100 p-3 flex justify-between items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  handleConvert(selectedProforma);
                  setSelectedProforma(null);
                }}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold text-xs transition cursor-pointer flex items-center gap-1.5"
              >
                <ArrowRightLeft size={14} />
                <span>Facturar Ahora</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-extrabold text-xs transition cursor-pointer flex items-center gap-1.5"
                >
                  <Printer size={14} />
                  <span>Imprimir Documento</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProforma(null)}
                  className="px-3 py-2 border border-slate-300 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-200 transition cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(proformaToAnular)}
        title="Anular Proforma / Cotización"
        message={
          proformaToAnular
            ? `¿Está seguro de anular la proforma ${proformaToAnular.number}?\n\nEsta cotización quedará marcada como anulada.`
            : ''
        }
        confirmLabel="Sí, Anular Proforma"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmAnularProforma}
        onCancel={() => setProformaToAnular(null)}
      />
    </div>
  );
}
