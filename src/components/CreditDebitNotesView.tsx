import React, { useState, useEffect } from 'react';
import {
  FileText,
  Plus,
  Search,
  Filter,
  CheckCircle,
  XCircle,
  Printer,
  DollarSign,
  ArrowDownRight,
  ArrowUpRight,
  Package,
  Calendar,
  AlertCircle,
  RefreshCw,
  FileDown,
  User,
  Hash
} from 'lucide-react';
import { Invoice, Product, Client, CreditDebitNote, CreditDebitNoteItem } from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { hoyLocal } from '../utils/dateUtils';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import { escapeHtml } from '../utils/sanitizeExport';
import { isRegimenSimplificado, CUOTA_FIJA_LEYENDA_LEGAL } from '../utils/systemOptions';

interface CreditDebitNotesViewProps {
  invoices: Invoice[];
  products: Product[];
  notes: CreditDebitNote[];
  onAddNote: (note: CreditDebitNote) => Promise<void> | void;
  onUpdateNote: (note: CreditDebitNote) => void;
  onUpdateInvoice: (invoice: Invoice) => Promise<void> | void;
  onUpdateProductStock: (productId: string, newStock: number) => void;
}

export default function CreditDebitNotesView({
  invoices,
  products,
  notes,
  onAddNote,
  onUpdateNote,
  onUpdateInvoice,
  onUpdateProductStock
}: CreditDebitNotesViewProps) {
  const { can, canAny } = useUserPermissions();
  const canNotas = can('ventas.notas');
  const canAnularNota = canAny(['ventas.notas', 'ventas.anular']);
  const esCuotaFija = isRegimenSimplificado();

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedNoteForPrint, setSelectedNoteForPrint] = useState<CreditDebitNote | null>(null);
  const [noteToAnular, setNoteToAnular] = useState<CreditDebitNote | null>(null);

  // Form states for creating new note
  const [targetInvoiceId, setTargetInvoiceId] = useState<string>('');
  const [invoiceSearchQuery, setInvoiceSearchQuery] = useState<string>('');
  const [noteType, setNoteType] = useState<'credito' | 'debito'>('credito');
  const [reason, setReason] = useState<string>('Devolución de mercadería');
  const [customReason, setCustomReason] = useState<string>('');
  const [applyMode, setApplyMode] = useState<'global' | 'items'>('global');
  const [globalAmount, setGlobalAmount] = useState<number>(0);
  const [restockInventory, setRestockInventory] = useState<boolean>(true);
  const [noteComments, setNoteComments] = useState<string>('');
  
  // Selected items from invoice when applyMode === 'items'
  const [selectedItemQuantities, setSelectedItemQuantities] = useState<{ [itemId: string]: number }>({});

  // Filter & Search states for the data grid
  const [typeFilter, setTypeFilter] = useState<'todos' | 'credito' | 'debito'>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'activa' | 'anulada'>('todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateDesde, setDateDesde] = useState<string>('');
  const [dateHasta, setDateHasta] = useState<string>('');

  // Toast notification & inline modal error
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string>('');
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Target invoice object
  const targetInvoice = invoices.find(inv => inv.id === targetInvoiceId);

  // Auto-generate consecutive note number
  const generateNoteNumber = (type: 'credito' | 'debito') => {
    const prefix = type === 'credito' ? 'NC' : 'ND';
    const countOfType = notes.filter(n => n.type === type).length + 1;
    return `${prefix}-${countOfType.toString().padStart(6, '0')}`;
  };

  // Reset form when target invoice changes
  useEffect(() => {
    if (targetInvoice) {
      setGlobalAmount(0);
      const initialQtys: { [itemId: string]: number } = {};
      targetInvoice.items.forEach(item => {
        initialQtys[(item as any).id || item.productId] = 0;
      });
      setSelectedItemQuantities(initialQtys);
    }
  }, [targetInvoiceId]);

  // Calculate items total when in 'items' mode
  const calculateItemsTotal = () => {
    if (!targetInvoice) return 0;
    let sum = 0;
    targetInvoice.items.forEach(item => {
      const qty = selectedItemQuantities[(item as any).id || item.productId] || 0;
      sum += qty * item.price;
    });
    return sum;
  };

  // Submit Handler: Create Note
  const handleCreateNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!canNotas) {
      setModalError('Permiso denegado: requiere ventas.notas para emitir Notas de Crédito o Débito.');
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setModalError(`Operación bloqueada: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    if (!targetInvoice) {
      setModalError('Por favor seleccione una factura válida.');
      return;
    }

    const finalReason = reason === 'Otra razón...' ? customReason.trim() : reason;
    if (!finalReason) {
      setModalError('Por favor especifique la razón de la nota.');
      return;
    }

    let finalSubtotal = 0;
    let noteItems: CreditDebitNoteItem[] = [];

    if (applyMode === 'global') {
      if (globalAmount <= 0) {
        setModalError('El monto de la nota debe ser mayor a 0.');
        return;
      }
      finalSubtotal = globalAmount;
    } else {
      // Items mode
      const selectedEntries = targetInvoice.items.filter(item => {
        const qty = selectedItemQuantities[(item as any).id || item.productId] || 0;
        return qty > 0;
      });

      if (selectedEntries.length === 0) {
        setModalError('Por favor seleccione al menos 1 producto con cantidad mayor a 0.');
        return;
      }

      noteItems = selectedEntries.map(item => {
        const qty = selectedItemQuantities[(item as any).id || item.productId] || 0;
        return {
          id: `nitem-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          productId: item.productId,
          code: item.code,
          name: item.name,
          quantity: qty,
          price: item.price,
          subtotal: qty * item.price
        };
      });

      finalSubtotal = noteItems.reduce((acc, curr) => acc + curr.subtotal, 0);
    }

    // Proportional tax (e.g. 15% or standard based on invoice tax ratio); en Cuota Fija IVA siempre es 0
    const taxRateRatio = esCuotaFija ? 0 : (targetInvoice.subtotal > 0 ? (targetInvoice.taxTotal / targetInvoice.subtotal) : 0);
    const finalTaxTotal = esCuotaFija ? 0 : Math.round(finalSubtotal * taxRateRatio * 100) / 100;
    const finalTotal = finalSubtotal + finalTaxTotal;

    const isInvoiceCredito = targetInvoice.paymentTerm === 'Crédito' || targetInvoice.paymentMethod === 'Crédito';
    const prevPaymentsPaid = (targetInvoice.payments || []).reduce(
      (sum, p) => (p.type === 'nota_debito' ? sum : sum + Number(p.amount || 0)),
      0
    );
    const prevDebitCharges = (targetInvoice.payments || []).reduce(
      (sum, p) => (p.type === 'nota_debito' ? sum + Number(p.amount || 0) : sum),
      0
    );
    const currentSaldoPendiente = Math.max(
      0,
      Number(targetInvoice.total || 0) + prevDebitCharges - Number(targetInvoice.amountPaid || 0) - prevPaymentsPaid
    );
    const applyToCreditBalance = noteType === 'credito' && isInvoiceCredito && currentSaldoPendiente >= finalTotal - 0.005;
    const inferredOrigin: 'CAJA' | 'BANCO' =
      Number(targetInvoice.bankAmount || 0) > 0 || Boolean(targetInvoice.bankAccountCodigo)
        ? 'BANCO'
        : 'CAJA';

    const newNote: CreditDebitNote = {
      id: `note-${Date.now()}`,
      number: generateNoteNumber(noteType),
      type: noteType,
      date: new Date().toISOString(),
      invoiceId: targetInvoice.id,
      invoiceNumber: targetInvoice.number,
      client: targetInvoice.client,
      reason: finalReason,
      items: noteItems.length > 0 ? noteItems : undefined,
      subtotal: finalSubtotal,
      taxTotal: finalTaxTotal,
      total: finalTotal,
      restockInventory: noteType === 'credito' ? restockInventory : false,
      status: 'activa',
      sellerName: targetInvoice.sellerName || 'Sistema',
      notes: noteComments,
      refundMethod: applyToCreditBalance ? 'CREDITO' : (inferredOrigin === 'BANCO' ? 'Transferencia' : 'Efectivo'),
      origenFondos: applyToCreditBalance ? undefined : inferredOrigin,
      cuentaBancariaId: !applyToCreditBalance && inferredOrigin === 'BANCO' ? targetInvoice.bankAccountCodigo : undefined,
      cuentaBancariaNombre: !applyToCreditBalance && inferredOrigin === 'BANCO' ? targetInvoice.bankAccountName : undefined,
    };

    // Build Invoice update payload without mutating stock or state yet
    let updatedInvoice: Invoice = { ...targetInvoice };

    if (noteType === 'credito') {
      const totalAcreditado = Number(targetInvoice.amountPaid || 0) + prevPaymentsPaid + finalTotal;
      const isFullyPaid = totalAcreditado >= Number(targetInvoice.total || 0) + prevDebitCharges - 0.005;

      const newPaymentHistory = [
        ...(targetInvoice.payments || []),
        {
          id: `pay-nc-${Date.now()}`,
          date: new Date().toISOString(),
          amount: finalTotal,
          type: 'nota_credito' as const,
          paymentMethod: `Nota de Crédito (${newNote.number})`,
          reference: newNote.number,
          notes: finalReason
        }
      ];

      updatedInvoice = {
        ...targetInvoice,
        paymentStatus: isFullyPaid ? 'cancelada' : 'pendiente',
        payments: newPaymentHistory
      };
    } else {
      const newInvoiceTotal = targetInvoice.total + finalTotal;
      const totalCobrado = Number(targetInvoice.amountPaid || 0) + prevPaymentsPaid;
      const newPaymentHistory = [
        ...(targetInvoice.payments || []),
        {
          id: `pay-nd-${Date.now()}`,
          date: new Date().toISOString(),
          amount: finalTotal,
          type: 'nota_debito' as const,
          paymentMethod: `Nota de Débito (${newNote.number})`,
          reference: newNote.number,
          notes: finalReason
        }
      ];

      updatedInvoice = {
        ...targetInvoice,
        total: newInvoiceTotal,
        subtotal: targetInvoice.subtotal + finalSubtotal,
        taxTotal: targetInvoice.taxTotal + finalTaxTotal,
        paymentStatus: totalCobrado >= newInvoiceTotal - 0.005 ? 'cancelada' : 'pendiente',
        payments: newPaymentHistory
      };
    }

    try {
      // 1. Contabilizar y guardar Nota primero (si falla, aborta sin alterar factura ni stock)
      await onAddNote(newNote);

      // 2. Actualizar factura en memoria
      await onUpdateInvoice(updatedInvoice);

      // 3. Reingresar inventario únicamente tras éxito contable
      if (noteType === 'credito' && restockInventory) {
        const sourceItems =
          applyMode === 'items' && noteItems.length > 0
            ? noteItems
            : targetInvoice.items.map(it => ({
                id: `nc-global-${it.productId}`,
                productId: it.productId,
                code: it.code,
                name: it.name,
                description: it.name,
                quantity: it.quantity,
                price: it.price,
                unitPrice: it.price,
                costPrice: it.costoUnitarioCongelado || it.cost || 0,
                subtotal: it.subtotal,
                tax: 0,
                total: it.subtotal
              }));

        const restockByProd = new Map<string, number>();
        sourceItems.forEach(it => {
          const prod = products.find(p => p.id === it.productId || p.code === it.code);
          const isService = prod && (prod.category || '').toLowerCase().includes('servicio');
          if (prod && !isService) {
            restockByProd.set(prod.id, (restockByProd.get(prod.id) || 0) + Number(it.quantity || 0));
          }
        });
        restockByProd.forEach((totalQty, prodId) => {
          const prod = products.find(p => p.id === prodId);
          if (prod) {
            onUpdateProductStock(prod.id, Number(prod.stock || 0) + totalQty);
          }
        });

        try {
          const noteForKardex = { ...newNote, items: sourceItems };
          const calculoDev = inventoryCostingService.calcularYCongelarCostoDevolucion(noteForKardex, targetInvoice);
          inventoryCostingService.registrarDevolucionVentaEnKardex(noteForKardex, calculoDev.costoUnitarioAplicado);
        } catch (kardexErr) {
          console.warn('[KARDEX] Aviso registrando devolución de NC en kardex:', kardexErr);
        }
      }

      showToast(`Nota de ${noteType === 'credito' ? 'Crédito' : 'Débito'} ${newNote.number} emitida correctamente.`);
      setShowCreateModal(false);
      setSelectedNoteForPrint(newNote);
    } catch (err: any) {
      setModalError(err?.message || `No se puede registrar la nota ${newNote.number}.`);
    }
  };

  // Revert / Anular Note
  const handleAnularNote = (note: CreditDebitNote) => {
    if (!canAnularNota) {
      showToast('Permiso denegado: no tiene permiso para anular notas.');
      return;
    }
    if (note.status === 'anulada') return;
    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      showToast(`No se puede anular la nota ${note.number}: El período contable ${fechaHoy.slice(0, 7)} está cerrado.`);
      return;
    }

    if (note.type === 'credito' && note.restockInventory && note.items) {
      for (const nItem of note.items) {
        const prod = products.find(p => p.id === nItem.productId || p.code === nItem.code);
        if (prod && prod.stock < nItem.quantity) {
          showToast(`No se puede anular la nota ${note.number}: Stock insuficiente en "${prod.name}" (${prod.stock}) para revertir el reingreso (${nItem.quantity}).`);
          return;
        }
      }
    }

    setNoteToAnular(note);
  };

  const confirmAnularNote = async () => {
    if (!noteToAnular) return;
    const note = noteToAnular;
    try {
      accountingEngine.reversarPorSistema(note.id, 'NOTAS', `Anulación de Nota ${note.number}`);
    } catch (err: any) {
      showToast(err?.message || `No se puede anular la nota ${note.number}: Error contable.`);
      setNoteToAnular(null);
      return;
    }

    const inv = invoices.find(i => i.id === note.invoiceId || i.number === note.invoiceNumber);
    if (inv) {
      let updatedInv = { ...inv };

      if (note.type === 'credito') {
        const newPaid = Math.max(0, (inv.amountPaid || 0) - note.total);
        updatedInv.amountPaid = newPaid;
        updatedInv.paymentStatus = newPaid >= inv.total ? 'cancelada' : 'pendiente';

        if (note.restockInventory && note.items) {
          const revertByProd = new Map<string, number>();
          note.items.forEach(nItem => {
            const prod = products.find(p => p.id === nItem.productId || p.code === nItem.code);
            const isService = prod && (prod.category || '').toLowerCase().includes('servicio');
            if (prod && !isService) {
              revertByProd.set(prod.id, (revertByProd.get(prod.id) || 0) + Number(nItem.quantity || 0));
            }
          });
          revertByProd.forEach((totalQty, prodId) => {
            const prod = products.find(p => p.id === prodId);
            if (prod) {
              onUpdateProductStock(prod.id, Math.max(0, Number(prod.stock || 0) - totalQty));
            }
          });
          try {
            inventoryCostingService.registrarSalidaPorAnulacionNota(note);
          } catch (kardexErr) {
            console.warn('[KARDEX] Aviso registrando anulación de NC en kardex:', kardexErr);
          }
        }
      } else {
        const newTotal = Math.max(0, inv.total - note.total);
        updatedInv.total = newTotal;
        updatedInv.paymentStatus = (inv.amountPaid || 0) >= newTotal ? 'cancelada' : 'pendiente';
      }

      await onUpdateInvoice(updatedInv);
    }

    const updatedNote: CreditDebitNote = { ...note, status: 'anulada' };
    onUpdateNote(updatedNote);
    showToast(`Nota ${note.number} anulada con éxito.`);
    setNoteToAnular(null);
  };

  // Filter notes
  const filteredNotes = (Array.isArray(notes) ? notes : []).filter(n => {
    if (!n) return false;
    if (typeFilter !== 'todos' && n.type !== typeFilter) return false;
    if (statusFilter !== 'todos' && n.status !== statusFilter) return false;

    if (dateDesde && new Date(n.date) < new Date(dateDesde)) return false;
    if (dateHasta && new Date(n.date) > new Date(dateHasta + 'T23:59:59')) return false;

    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase().trim();
      const numMatch = String(n.number || '').toLowerCase().includes(q);
      const invMatch = String(n.invoiceNumber || '').toLowerCase().includes(q);
      const clientMatch = String(n.client?.name || (n as any).clientName || '').toLowerCase().includes(q);
      const rucMatch = String(n.client?.ruc || (n as any).clientRuc || '').toLowerCase().includes(q);
      const reasonMatch = String(n.reason || '').toLowerCase().includes(q);
      const totalMatch = String(Number(n.total) || 0).includes(q);

      if (!numMatch && !invMatch && !clientMatch && !rucMatch && !reasonMatch && !totalMatch) {
        return false;
      }
    }

    return true;
  });

  // Calculate KPI stats
  const totalCredito = (Array.isArray(notes) ? notes : [])
    .filter(n => n && n.type === 'credito' && n.status === 'activa')
    .reduce((sum, n) => sum + (Number(n.total) || 0), 0);

  const totalDebito = (Array.isArray(notes) ? notes : [])
    .filter(n => n && n.type === 'debito' && n.status === 'activa')
    .reduce((sum, n) => sum + (Number(n.total) || 0), 0);

  const countCredito = (Array.isArray(notes) ? notes : []).filter(n => n && n.type === 'credito' && n.status === 'activa').length;
  const countDebito = (Array.isArray(notes) ? notes : []).filter(n => n && n.type === 'debito' && n.status === 'activa').length;

  // Filtered invoices for modal search
  const filteredModalInvoices = (Array.isArray(invoices) ? invoices : []).filter(inv => {
    if (!inv || inv.documentType === 'proforma') return false; // Only real invoices
    if (!invoiceSearchQuery.trim()) return true;
    const q = invoiceSearchQuery.toLowerCase().trim();
    return (
      String(inv.number || (inv as any).invoiceNumber || '').toLowerCase().includes(q) ||
      String(inv.client?.name || '').toLowerCase().includes(q) ||
      String(inv.client?.ruc || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-3 text-slate-800 font-sans">
      {/* 1. HEADER & KPI CARDS */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl">
              <FileText size={20} />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 tracking-tight">Notas de Crédito y Débito</h2>
              <p className="text-xs text-slate-500">Gestión de ajustes de saldo, devoluciones y recargos a facturas</p>
            </div>
          </div>
        </div>

        {canNotas && (
          <button
            type="button"
            onClick={() => {
              setTargetInvoiceId('');
              setInvoiceSearchQuery('');
              setNoteType('credito');
              setReason('Devolución de mercadería');
              setCustomReason('');
              setApplyMode('global');
              setGlobalAmount(0);
              setRestockInventory(true);
              setNoteComments('');
              setShowCreateModal(true);
            }}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm active:scale-98 shrink-0"
          >
            <Plus size={16} />
            <span>Nueva Nota de Crédito / Débito</span>
          </button>
        )}
      </div>

      {/* KPI METRICS SUMMARY */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
        {/* KPI 1: NOTAS DE CRÉDITO */}
        <div className="bg-white border border-emerald-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-emerald-800 tracking-wider block">Total Notas de Crédito</span>
            <div className="text-lg font-mono font-extrabold text-emerald-700 mt-0.5">
              ${totalCredito.toFixed(2)}
            </div>
            <span className="text-[10px] text-slate-500 font-medium">{countCredito} notas activas emitidas</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
            <ArrowDownRight size={22} />
          </div>
        </div>

        {/* KPI 2: NOTAS DE DÉBITO */}
        <div className="bg-white border border-indigo-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-indigo-800 tracking-wider block">Total Notas de Débito</span>
            <div className="text-lg font-mono font-extrabold text-indigo-700 mt-0.5">
              ${totalDebito.toFixed(2)}
            </div>
            <span className="text-[10px] text-slate-500 font-medium">{countDebito} notas activas emitidas</span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
            <ArrowUpRight size={22} />
          </div>
        </div>

        {/* KPI 3: BALANCE NETO DE AJUSTES */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">Balance Neto Ajustes</span>
            <div className={`text-lg font-mono font-extrabold mt-0.5 ${totalDebito - totalCredito >= 0 ? 'text-indigo-700' : 'text-emerald-700'}`}>
              ${(totalDebito - totalCredito).toFixed(2)}
            </div>
            <span className="text-[10px] text-slate-500 font-medium">Débitos vs Créditos aplicados</span>
          </div>
          <div className="p-3 bg-slate-100 text-slate-600 rounded-2xl">
            <DollarSign size={22} />
          </div>
        </div>
      </div>

      {/* 2. FILTERS & SEARCH BAR */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 shrink-0">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Dynamic Search Bar */}
          <div className="relative flex-1 w-full">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search size={15} />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por Nº Nota, Factura, Cliente, RUC, Razón o Monto..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 font-bold text-xs"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filters Selects */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Tipo */}
            <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl">
              <span className="text-slate-400 font-bold">Tipo:</span>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as any)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none"
              >
                <option value="todos">Todos los Tipos</option>
                <option value="credito">Notas de Crédito (NC)</option>
                <option value="debito">Notas de Débito (ND)</option>
              </select>
            </div>

            {/* Estado */}
            <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl">
              <span className="text-slate-400 font-bold">Estado:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none"
              >
                <option value="todos">Todos los Estados</option>
                <option value="activa">Activas</option>
                <option value="anulada">Anuladas</option>
              </select>
            </div>

            {/* Fechas */}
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

            {(searchQuery || typeFilter !== 'todos' || statusFilter !== 'todos' || dateDesde || dateHasta) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setTypeFilter('todos');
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

      {/* 3. HISTORIAL DATA GRID */}
      <div className="flex-1 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden min-h-0">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-100 shadow-2xs">
              <tr className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <th className="py-3 px-3">Nº Nota</th>
                <th className="py-3 px-3">Tipo</th>
                <th className="py-3 px-3">Nº Factura</th>
                <th className="py-3 px-3">Fecha & Hora</th>
                <th className="py-3 px-3">Cliente</th>
                <th className="py-3 px-3">Motivo / Razon</th>
                <th className="py-3 px-3 text-center">Stock Reingresado</th>
                <th className="py-3 px-3 text-right">Subtotal</th>
                {!esCuotaFija && <th className="py-3 px-3 text-right">IVA</th>}
                <th className="py-3 px-3 text-right">Total Nota</th>
                <th className="py-3 px-3 text-center">Estado</th>
                <th className="py-3 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredNotes.length === 0 ? (
                <tr>
                  <td colSpan={esCuotaFija ? 11 : 12} className="py-12 text-center text-slate-400 font-sans">
                    <FileText size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-sm text-slate-600">No se encontraron notas de crédito o débito</p>
                    <p className="text-xs text-slate-400 mt-1">Haga clic en "+ Nueva Nota" para emitir un ajuste sobre una factura.</p>
                  </td>
                </tr>
              ) : (
                filteredNotes.map(n => {
                  const formattedDate = new Date(n.date).toLocaleString('es-ES', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  });

                  return (
                    <tr
                      key={n.id}
                      className={`hover:bg-slate-50/80 transition ${n.status === 'anulada' ? 'bg-slate-50 opacity-60' : ''}`}
                    >
                      {/* Nº Nota */}
                      <td className="py-2.5 px-3 font-extrabold text-slate-900 font-mono">
                        {n.number}
                      </td>

                      {/* Tipo */}
                      <td className="py-2.5 px-3 font-sans">
                        {n.type === 'credito' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <ArrowDownRight size={12} />
                            <span>CRÉDITO (NC)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200">
                            <ArrowUpRight size={12} />
                            <span>DÉBITO (ND)</span>
                          </span>
                        )}
                      </td>

                      {/* Nº Factura */}
                      <td className="py-2.5 px-3 font-bold text-blue-700">
                        {n.invoiceNumber}
                      </td>

                      {/* Fecha */}
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">
                        {formattedDate}
                      </td>

                      {/* Cliente */}
                      <td className="py-2.5 px-3 font-sans font-bold text-slate-800 max-w-[180px] truncate" title={n.client?.name}>
                        {n.client?.name || 'Cliente Varios'}
                      </td>

                      {/* Motivo */}
                      <td className="py-2.5 px-3 font-sans text-slate-600 max-w-[200px] truncate" title={n.reason}>
                        {n.reason}
                      </td>

                      {/* Stock Reingresado */}
                      <td className="py-2.5 px-3 text-center font-sans">
                        {n.type === 'credito' ? (
                          n.restockInventory ? (
                            <span className="text-emerald-700 font-bold flex items-center justify-center gap-1 text-[11px]">
                              <CheckCircle size={13} /> Sí
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">No</span>
                          )
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* Subtotal */}
                      <td className="py-2.5 px-3 text-right font-medium text-slate-600">
                        ${(Number(n.subtotal) || 0).toFixed(2)}
                      </td>

                      {/* IVA */}
                      {!esCuotaFija && (
                        <td className="py-2.5 px-3 text-right font-medium text-slate-600">
                          ${(Number(n.taxTotal ?? (n as any).tax) || 0).toFixed(2)}
                        </td>
                      )}

                      {/* Total Nota */}
                      <td className={`py-2.5 px-3 text-right font-extrabold text-sm ${n.type === 'credito' ? 'text-emerald-700' : 'text-indigo-700'}`}>
                        ${(Number(n.total) || 0).toFixed(2)}
                      </td>

                      {/* Estado */}
                      <td className="py-2.5 px-3 text-center font-sans">
                        {n.status === 'activa' ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Activa
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            Anulada
                          </span>
                        )}
                      </td>

                      {/* Acciones */}
                      <td className="py-2.5 px-3 text-center font-sans">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedNoteForPrint(n)}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer"
                            title="Ver / Imprimir Comprobante"
                          >
                            <Printer size={14} />
                          </button>

                          {n.status === 'activa' && canAnularNota && (
                            <button
                              type="button"
                              onClick={() => handleAnularNote(n)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg transition cursor-pointer"
                              title="Anular Nota"
                            >
                              <XCircle size={14} />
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

        {/* BARRA INFERIOR DE TOTALES DE NOTAS */}
        <div className="border-t border-slate-200 bg-slate-50/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 select-none text-xs shrink-0 shadow-2xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-semibold">
              Mostrando <strong className="text-slate-900 font-mono">{filteredNotes.length}</strong> de <strong className="font-mono">{notes.length}</strong> nota(s)
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono font-bold text-xs">
            <div className="flex items-center gap-1.5 text-emerald-700">
              <span className="text-[10px] uppercase font-bold text-slate-400">Total NC:</span>
              <span>${totalCredito.toFixed(2)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-indigo-700">
              <span className="text-[10px] uppercase font-bold text-slate-400">Total ND:</span>
              <span>${totalDebito.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          MODAL: CREAR NUEVA NOTA DE CRÉDITO / DÉBITO
          ========================================================================= */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-slate-200 max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm shrink-0">
              <span className="flex items-center gap-2">
                <FileText size={18} className="text-blue-400" />
                <span>Emitir Nota de Crédito / Débito</span>
              </span>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer font-mono text-xs"
              >
                ✕
              </button>
            </div>

            {/* Modal Form Scrollable Body */}
            <form onSubmit={handleCreateNoteSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
              {modalError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{modalError}</span>
                  </div>
                  <button type="button" onClick={() => setModalError('')} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}
              
              {/* STEP 1: Selección de Factura */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">
                  1. Seleccionar Factura Afectada *
                </label>
                
                {/* Search Invoice Input */}
                <div className="relative mb-2">
                  <input
                    type="text"
                    value={invoiceSearchQuery}
                    onChange={(e) => setInvoiceSearchQuery(e.target.value)}
                    placeholder="Buscar factura por número (ej: FAC-000001) o cliente..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                </div>

                <select
                  required
                  value={targetInvoiceId}
                  onChange={(e) => setTargetInvoiceId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                >
                  <option value="">-- Seleccione una factura --</option>
                  {filteredModalInvoices.map(inv => (
                    <option key={inv.id} value={inv.id}>
                      {inv.number} - {inv.client?.name || 'Cliente Varios'} | Total: ${inv.total.toFixed(2)} | Pagado: ${(inv.amountPaid || 0).toFixed(2)}
                    </option>
                  ))}
                </select>

                {/* Target Invoice Details Card */}
                {targetInvoice && (() => {
                  const targetNetPaid =
                    Number(targetInvoice.amountPaid || 0) +
                    (targetInvoice.payments || []).reduce((s, p) => {
                      if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') return s - Number(p.amount || 0);
                      return s + Number(p.amount || 0);
                    }, 0);
                  const targetSaldo = Math.max(0, Number(((targetInvoice.total || 0) - targetNetPaid).toFixed(2)));
                  return (
                  <div className="mt-2.5 p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs space-y-1 font-mono">
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-sans font-bold">Cliente:</span>
                      <span className="text-slate-900 font-bold font-sans">{targetInvoice.client?.name} (RUC: {targetInvoice.client?.ruc || 'N/A'})</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-sans font-bold">Total Factura:</span>
                      <span className="text-slate-900 font-bold">C$ {targetInvoice.total.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-sans font-bold">Monto Pagado:</span>
                      <span className="text-emerald-700 font-bold">C$ {targetNetPaid.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 font-sans font-bold">Saldo Pendiente:</span>
                      <span className="text-blue-800 font-bold">C$ {targetSaldo.toFixed(2)}</span>
                    </div>
                  </div>
                  );
                })()}
              </div>

              {/* STEP 2: Tipo de Nota */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">
                  2. Tipo de Documento *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setNoteType('credito')}
                    className={`p-3 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                      noteType === 'credito'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-2 ring-emerald-500/20'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-left">
                      <span className="block font-extrabold text-xs">Nota de Crédito (NC)</span>
                      <span className="block text-[10px] text-slate-500">Resta saldo / Devolución / Descuento</span>
                    </div>
                    <ArrowDownRight size={20} className={noteType === 'credito' ? 'text-emerald-600' : 'text-slate-400'} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setNoteType('debito')}
                    className={`p-3 rounded-xl border flex items-center justify-between transition cursor-pointer ${
                      noteType === 'debito'
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-left">
                      <span className="block font-extrabold text-xs">Nota de Débito (ND)</span>
                      <span className="block text-[10px] text-slate-500">Aumenta saldo / Cargo / Mora / Interés</span>
                    </div>
                    <ArrowUpRight size={20} className={noteType === 'debito' ? 'text-indigo-600' : 'text-slate-400'} />
                  </button>
                </div>
              </div>

              {/* STEP 3: Motivo / Razón */}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">
                  3. Motivo o Concepto de la Nota *
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 mb-2"
                >
                  {noteType === 'credito' ? (
                    <>
                      <option value="Devolución de mercadería">Devolución de mercadería / productos</option>
                      <option value="Descuento o bonificación concedida">Descuento o bonificación concedida</option>
                      <option value="Anulación o recisión de factura">Ajuste parcial por diferencia de precio</option>
                      <option value="Error en la facturación">Error en el cálculo o facturación</option>
                      <option value="Otra razón...">Otra razón (Escribir personalizada)...</option>
                    </>
                  ) : (
                    <>
                      <option value="Cargo por mora o intereses de pago">Cargo por mora o intereses de pago</option>
                      <option value="Gastos de envío / flete adicionales">Gastos de envío / flete adicionales</option>
                      <option value="Ajuste por precio facturado menor al real">Ajuste por precio facturado menor al real</option>
                      <option value="Gastos administrativos o de cobranza">Gastos administrativos o de cobranza</option>
                      <option value="Otra razón...">Otra razón (Escribir personalizada)...</option>
                    </>
                  )}
                </select>

                {reason === 'Otra razón...' && (
                  <input
                    type="text"
                    required
                    placeholder="Escriba el motivo detallado..."
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                )}
              </div>

              {/* STEP 4: Modalidad de Aplicación (Global vs Por Ítems) */}
              {targetInvoice && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-extrabold text-slate-700 uppercase">
                      4. Detalle del Ajuste *
                    </label>
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setApplyMode('global')}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                          applyMode === 'global' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        Monto Directo ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setApplyMode('items')}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                          applyMode === 'items' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        Por Ítems de Factura
                      </button>
                    </div>
                  </div>

                  {applyMode === 'global' ? (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Monto Subtotal de la Nota ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={globalAmount || ''}
                        onChange={(e) => setGlobalAmount(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-base font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>
                  ) : (
                    /* Table of items from invoice */
                    <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                      <table className="w-full text-left">
                        <thead className="bg-slate-100 font-bold text-[10px] uppercase text-slate-600">
                          <tr>
                            <th className="p-2">Producto</th>
                            <th className="p-2 text-center">Cant. Facturada</th>
                            <th className="p-2 text-right">Precio Unit.</th>
                            <th className="p-2 text-center">Cant. a Aplicar</th>
                            <th className="p-2 text-right">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {targetInvoice.items.map(item => {
                            const itemId = (item as any).id || item.productId;
                            const qty = selectedItemQuantities[itemId] || 0;
                            const sub = qty * item.price;

                            return (
                              <tr key={itemId}>
                                <td className="p-2 font-sans font-bold text-slate-800">{item.name}</td>
                                <td className="p-2 text-center font-bold text-slate-600">{item.quantity}</td>
                                <td className="p-2 text-right">${item.price.toFixed(2)}</td>
                                <td className="p-2 text-center">
                                  <input
                                    type="number"
                                    min="0"
                                    max={item.quantity}
                                    value={qty}
                                    onChange={(e) => {
                                      const val = Math.min(item.quantity, Math.max(0, parseInt(e.target.value) || 0));
                                      setSelectedItemQuantities(prev => ({
                                        ...prev,
                                        [itemId]: val
                                      }));
                                    }}
                                    className="w-16 px-2 py-1 bg-white border border-slate-300 rounded text-center font-bold"
                                  />
                                </td>
                                <td className="p-2 text-right font-bold text-slate-900">${sub.toFixed(2)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <div className="p-2 bg-slate-50 font-mono font-extrabold text-right border-t border-slate-200">
                        Subtotal Calculado Ítems: ${calculateItemsTotal().toFixed(2)}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Checkbox Restock Inventory (Solo Crédito) */}
              {noteType === 'credito' && (
                <div className="flex items-center gap-2 p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs">
                  <input
                    type="checkbox"
                    id="chkRestock"
                    checked={restockInventory}
                    onChange={(e) => setRestockInventory(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                  />
                  <label htmlFor="chkRestock" className="font-bold text-emerald-950 cursor-pointer">
                    Reingresar productos devueltos al inventario (Aumenta stock en Bodega)
                  </label>
                </div>
              )}

              {/* Observaciones Adicionales */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Notas u Observaciones (Opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Comentarios adicionales que figurarán en el comprobante..."
                  value={noteComments}
                  onChange={(e) => setNoteComments(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* Modal Actions Footer */}
              <div className="flex gap-2 pt-3 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-extrabold text-xs transition cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <CheckCircle size={15} />
                  <span>Emitir Nota</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          PRINTABLE VOUCHER / COMPROBANTE MODAL
          ========================================================================= */}
      {selectedNoteForPrint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-slate-200">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <Printer size={18} className="text-emerald-400" />
                <span>Comprobante de Nota</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedNoteForPrint(null)}
                className="text-slate-400 hover:text-white cursor-pointer font-mono text-xs"
              >
                ✕
              </button>
            </div>

            <div className="p-5 max-h-[70vh] overflow-y-auto font-mono text-xs text-slate-800 bg-slate-50" id="note-ticket-print">
              <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-3 shadow-xs">
                {/* Header */}
                <div className="text-center border-b border-slate-200 pb-3">
                  <h3 className="font-extrabold text-sm uppercase text-slate-900">SIGMA COMERCIAL S.A.</h3>
                  <p className="text-[10px] text-slate-500">RUC: J0310000000000 | Managua, Nicaragua</p>
                  <p className="text-[10px] text-slate-500">Tel: (505) 2222-3333</p>
                  <div className={`mt-2 py-1 px-2 rounded font-extrabold text-xs inline-block uppercase ${
                    selectedNoteForPrint.type === 'credito' ? 'bg-emerald-100 text-emerald-900' : 'bg-indigo-100 text-indigo-900'
                  }`}>
                    NOTA DE {selectedNoteForPrint.type === 'credito' ? 'CRÉDITO' : 'DÉBITO'}: #{selectedNoteForPrint.number}
                  </div>
                </div>

                {/* Info */}
                <div className="space-y-1 text-[11px]">
                  <div><strong>FECHA:</strong> {new Date(selectedNoteForPrint.date).toLocaleString('es-ES')}</div>
                  <div><strong>FACTURA AFECTADA:</strong> {selectedNoteForPrint.invoiceNumber}</div>
                  <div><strong>CLIENTE:</strong> {selectedNoteForPrint.client?.name || 'Cliente Varios'}</div>
                  <div><strong>RUC/NIT:</strong> {selectedNoteForPrint.client?.ruc || 'N/A'}</div>
                  <div><strong>MOTIVO:</strong> {selectedNoteForPrint.reason}</div>
                </div>

                {/* Items if any */}
                {selectedNoteForPrint.items && selectedNoteForPrint.items.length > 0 && (
                  <div className="border-t border-b border-slate-200 py-2 my-2">
                    <table className="w-full text-[10px]">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 font-bold">
                          <th className="text-left">Cant / Ítem</th>
                          <th className="text-right">Precio</th>
                          <th className="text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedNoteForPrint.items.map(it => (
                          <tr key={it.id}>
                            <td className="py-1">{it.quantity}x {it.name}</td>
                            <td className="text-right">${it.price.toFixed(2)}</td>
                            <td className="text-right font-bold">${it.subtotal.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Totals */}
                <div className="border-t border-slate-200 pt-2 space-y-1 text-right text-xs">
                  <div>Subtotal: <strong>${selectedNoteForPrint.subtotal.toFixed(2)}</strong></div>
                  {!esCuotaFija && (
                    <div>IVA: <strong>${selectedNoteForPrint.taxTotal.toFixed(2)}</strong></div>
                  )}
                  <div className="text-sm font-extrabold text-slate-900 pt-1 border-t border-slate-200">
                    TOTAL NOTA: ${selectedNoteForPrint.total.toFixed(2)}
                  </div>
                  {esCuotaFija && (
                    <div className="text-[10px] text-slate-500 pt-1 text-center font-medium">
                      {CUOTA_FIJA_LEYENDA_LEGAL}
                    </div>
                  )}
                </div>

                {selectedNoteForPrint.notes && (
                  <div className="text-[10px] text-slate-500 italic pt-2 border-t border-slate-100">
                    Nota: {selectedNoteForPrint.notes}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-white border-t border-slate-150 flex gap-2">
              <button
                type="button"
                onClick={() => setSelectedNoteForPrint(null)}
                className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  const printContents = document.getElementById('note-ticket-print')?.innerHTML;
                  if (printContents) {
                    const printWindow = window.open('', '_blank');
                    if (printWindow) {
                      printWindow.document.write(`
                        <html>
                          <head>
                            <title>Imprimir Nota ${escapeHtml(selectedNoteForPrint.number)}</title>
                            <style>
                              body { font-family: monospace; padding: 20px; font-size: 12px; }
                              #ticket { width: 320px; margin: 0 auto; border: 1px solid #ccc; padding: 15px; }
                              .text-center { text-align: center; }
                              .font-bold { font-weight: bold; }
                              .border-t { border-top: 1px dashed #000; padding-top: 10px; margin-top: 10px; }
                            </style>
                          </head>
                          <body>
                            <div id="ticket">${printContents}</div>
                            <script>window.onload = function() { window.print(); window.close(); }</script>
                          </body>
                        </html>
                      `);
                      printWindow.document.close();
                    }
                  }
                }}
                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Printer size={15} />
                <span>Imprimir Ticket</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION BANNER */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-semibold animate-in slide-in-from-bottom-5 duration-200 border border-slate-800">
          <div className="p-1.5 bg-emerald-500 text-slate-950 rounded-xl">
            <CheckCircle size={16} />
          </div>
          <span>{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} className="ml-2 text-slate-400 hover:text-white cursor-pointer font-mono">✕</button>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(noteToAnular)}
        title="Confirmar Anulación de Nota"
        message={
          noteToAnular
            ? `¿Está seguro de anular la nota ${noteToAnular.number}?\n\nSe revertirá el efecto contable y de saldo sobre la factura ${noteToAnular.invoiceNumber}.`
            : ''
        }
        confirmLabel="Sí, Anular Nota"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmAnularNote}
        onCancel={() => setNoteToAnular(null)}
      />
    </div>
  );
}
