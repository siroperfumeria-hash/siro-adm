import React, { useState, useMemo, useEffect } from 'react';
import { 
  Search, 
  Printer, 
  RefreshCcw, 
  XCircle, 
  CheckCircle,
  FileSpreadsheet,
  Percent,
  Users,
  Check,
  Calendar,
  FileText,
  Tag,
  DollarSign,
  ArrowRightLeft,
  ShieldCheck,
  CreditCard,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Filter,
  SlidersHorizontal,
  RotateCcw,
  X,
  User,
  Receipt,
  Hash,
  PackageSearch,
  Info,
  AlertTriangle,
  FileEdit
} from 'lucide-react';
import { Invoice, Product, CreditDebitNote } from '../types';
import { hoyLocal } from '../utils/dateUtils';
import { TicketComprobante } from './TicketComprobante';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { inventoryCostingService } from '../services/inventoryCostingService';
import ConfirmDialog from './ConfirmDialog';
import { sanitizeCsvCell } from '../utils/sanitizeExport';
import { siroApiFetch } from '../lib/siroApi';

// Robust date parser that handles ISO strings, YYYY-MM-DD, DD/MM/YYYY, or timestamps
const parseDateToYMD = (val: any): string => {
  if (!val) return '';
  const s = String(val).trim();
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return s.slice(0, 10);
};

const formatDateYMD = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

interface InvoicesHistoryViewProps {
  invoices: Invoice[];
  products: Product[];
  creditDebitNotes?: CreditDebitNote[];
  onRefundInvoice: (invoiceId: string) => Promise<void> | void;
  onUpdateInvoice?: (invoice: Invoice) => Promise<void> | void;
  onUpdateProductStock: (productId: string, newStock: number) => void;
  onExtractInvoiceData?: (restoreData: any) => void;
  onEditInvoice?: (invoice: Invoice) => void;
}

export default function InvoicesHistoryView({
  invoices,
  products,
  creditDebitNotes = [],
  onRefundInvoice,
  onUpdateInvoice,
  onUpdateProductStock,
  onExtractInvoiceData,
  onEditInvoice
}: InvoicesHistoryViewProps) {
  const { can, canAny } = useUserPermissions();
  const canAnular = can('ventas.anular');
  const canCrearVenta = can('ventas.crear');
  const canDarPago = canAny(['cuentas_por_cobrar.cobrar', 'ventas.crear']);
  const canDevolver = canAny(['ventas.notas', 'inventario.ajustes', 'ventas.anular']);

  const showPermDenied = (msg: string) => {
    showToast(msg, 'error');
  };
  
  // Right-click context menu state
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    invoice: Invoice;
  } | null>(null);

  // Notification Toast state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastType(type);
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Payment Modal state ("Dar Pago")
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<Invoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>('Efectivo');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [paymentNotes, setPaymentNotes] = useState<string>('');
  const [invoiceToAnular, setInvoiceToAnular] = useState<{ invoice: Invoice; message: string } | null>(null);

  // Close context menu on outside click or scroll or escape key
  useEffect(() => {
    const handleCloseMenu = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', handleCloseMenu);
    window.addEventListener('scroll', handleCloseMenu, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleCloseMenu);
      window.removeEventListener('scroll', handleCloseMenu, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Context Menu Handlers
  const handleContextMenu = (e: React.MouseEvent, inv: Invoice) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 260;
    const menuHeight = 240;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 10);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 10);
    setContextMenu({ x, y, invoice: inv });
  };

  // Solo facturas de venta oficiales (las proformas tienen su propia pestaña aparte)
  const salesInvoices = useMemo(() => {
    return invoices.filter(inv => inv.documentType !== 'proforma');
  }, [invoices]);

  const executeAnularInvoice = async () => {
    if (!invoiceToAnular) return;
    const { invoice } = invoiceToAnular;
    try {
      await onRefundInvoice(invoice.id);
      const returnByProd = new Map<string, number>();
      const physicalItems = invoice.items.filter(item => {
        const prod = products.find(p => p.id === item.productId || p.code === item.code);
        const isService = prod && (prod.category || '').toLowerCase().includes('servicio');
        if (prod && !isService) {
          returnByProd.set(prod.id, (returnByProd.get(prod.id) || 0) + Number(item.quantity || 0));
          return true;
        }
        return false;
      });
      returnByProd.forEach((totalQty, prodId) => {
        const prod = products.find(p => p.id === prodId);
        if (prod) {
          onUpdateProductStock(prod.id, Number(prod.stock || 0) + totalQty);
        }
      });
      try {
        if (physicalItems.length > 0) {
          inventoryCostingService.registrarReingresoPorAnulacionFactura({ ...invoice, items: physicalItems });
        }
      } catch (kardexErr) {
        console.warn('[KARDEX] Aviso registrando anulación de factura:', kardexErr);
      }
      showToast(`Factura ${invoice.number} anulada exitosamente.`);
    } catch (err: any) {
      showToast(err?.message || `No se puede anular la factura ${invoice.number}.`, 'error');
    } finally {
      setInvoiceToAnular(null);
    }
  };

  // 2. FACTURA: Anular
  const handleAnularFactura = (inv: Invoice) => {
    if (!canAnular) {
      showPermDenied('Permiso denegado: requiere ventas.anular para anular facturas.');
      setContextMenu(null);
      return;
    }
    if (inv.status === 'reembolsada') {
      showToast(`La factura ${inv.number} ya se encuentra anulada.`);
      setContextMenu(null);
      return;
    }

    setContextMenu(null);
    setInvoiceToAnular({
      invoice: inv,
      message: `¿Está seguro de anular la factura ${inv.number}?\n\nSe devolverán los productos al inventario y se revertirá el registro contable.`
    });
  };

  // 3. FACTURA: Extraer datos de factura (mandar a venta los productos facturados pero con el consecutivo vigente de ventas)
  const handleExtraerDatosFactura = (inv: Invoice) => {
    if (!canCrearVenta) {
      showPermDenied('Permiso denegado: requiere ventas.crear para cargar datos en POS.');
      setContextMenu(null);
      return;
    }
    const cartItems = inv.items.map(item => {
      const foundProd = products.find(p => p.id === item.productId || p.code === item.code);
      const productObj: Product = foundProd || {
        id: item.productId || `prod-${Date.now()}-${Math.random()}`,
        code: item.code || 'SF-001',
        name: item.name || 'Producto Facturado',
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
      selectedClient: inv.client || null,
      isManualClient: !inv.client,
      manualClientName: inv.client ? inv.client.name : '',
      manualClientRuc: inv.client ? inv.client.ruc : '',
      paymentTerm: inv.paymentTerm || 'Contado',
      sellerName: inv.sellerName || '',
      invoiceNotes: `Extraído de factura ${inv.number}`,
      paymentMethod: inv.paymentMethod || 'Efectivo',
      extractedFromInvoice: inv.number
    };

    if (onExtractInvoiceData) {
      onExtractInvoiceData(restoreData);
      showToast(`Datos de Factura ${inv.number} extraídos y cargados en POS con el consecutivo vigente.`);
    } else {
      showToast(`Datos de Factura ${inv.number} extraídos.`);
    }
    setContextMenu(null);
  };

  // 4. FACTURA: Validar
  const handleValidarFactura = (inv: Invoice) => {
    if (!canCrearVenta) {
      showPermDenied('Permiso denegado: requiere ventas.crear para validar facturas.');
      setContextMenu(null);
      return;
    }
    const updatedInvoice: Invoice = {
      ...inv,
      status: 'completada',
      paymentStatus: inv.paymentStatus === 'pendiente' ? 'pendiente' : 'cancelada'
    };

    if (onUpdateInvoice) {
      onUpdateInvoice(updatedInvoice);
    }
    showToast(`Factura ${inv.number} validada con éxito.`);
    setContextMenu(null);
  };

  const getInvoiceNetPaid = (inv: Invoice): number => {
    const prima = Number(inv.amountPaid || 0);
    const paymentsNet = (inv.payments || []).reduce((sum, p) => {
      if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') {
        return sum - Number(p.amount || 0);
      }
      return sum + Number(p.amount || 0);
    }, 0);
    const isCredit =
      inv.paymentTerm === 'Crédito' ||
      inv.paymentStatus === 'pendiente' ||
      inv.paymentStatus === 'pendiente_y_envio' ||
      (inv.payments && inv.payments.length > 0);
    if (!isCredit && (inv.paymentStatus === 'cancelada' || inv.paymentStatus === 'pagado')) {
      return Math.max(prima + paymentsNet, inv.total || 0);
    }
    return prima + paymentsNet;
  };

  // 5. FACTURA: Dar Pago
  const handleOpenDarPago = (inv: Invoice) => {
    if (!canDarPago) {
      showPermDenied('Permiso denegado: requiere cuentas_por_cobrar.cobrar o ventas.crear para registrar pagos.');
      setContextMenu(null);
      return;
    }
    const paid = getInvoiceNetPaid(inv);
    const remaining = Math.max(0, Number(((inv.total || 0) - paid).toFixed(2)));

    setPaymentModalInvoice(inv);
    setPaymentAmount(remaining > 0 ? remaining : inv.total);
    setPaymentMethod(inv.paymentMethod || 'Efectivo');
    setPaymentReference('');
    setPaymentNotes('');
    setContextMenu(null);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDarPago) {
      showPermDenied('Permiso denegado: no tiene autorización para registrar cobros.');
      return;
    }
    if (!paymentModalInvoice) return;
    if (paymentAmount <= 0) {
      showToast('El monto del pago debe ser mayor a 0.', 'error');
      return;
    }

    const currentPaid = getInvoiceNetPaid(paymentModalInvoice);
    const newTotalPaid = Number((currentPaid + paymentAmount).toFixed(2));
    const isFullyPaid = newTotalPaid >= (paymentModalInvoice.total || 0) - 0.05;

    const newPaymentItem = {
      id: `pay-${Date.now()}`,
      date: new Date().toISOString(),
      amount: paymentAmount,
      type: 'abono' as const,
      paymentMethod,
      reference: paymentReference,
      notes: paymentNotes
    };

    // Mantener amountPaid como prima inicial (no sumar abonos CxC aquí para evitar doble conteo)
    const updatedInvoice: Invoice = {
      ...paymentModalInvoice,
      amountPaid: Number(paymentModalInvoice.amountPaid || 0),
      paymentStatus: isFullyPaid ? 'pagado' : 'pendiente',
      payments: [...(paymentModalInvoice.payments || []), newPaymentItem]
    };

    try {
      if (onUpdateInvoice) {
        await onUpdateInvoice(updatedInvoice);
      }
      showToast(`Pago de C$ ${paymentAmount.toFixed(2)} registrado para Factura ${paymentModalInvoice.number}`);
      setPaymentModalInvoice(null);
    } catch (err: any) {
      showToast(err?.message || `No se puede registrar el pago en la factura ${paymentModalInvoice.number}.`, 'error');
    }
  };
  
  // Advanced Filter state inspired by the POS ERP layout
  const [filterCliente, setFilterCliente] = useState('Todos');
  const [filterNumFactura, setFilterNumFactura] = useState('');
  const [filterCaja, setFilterCaja] = useState('Todas');
  const [filterProducto, setFilterProducto] = useState('');
  
  const [filterTipo, setFilterTipo] = useState('Todos'); // CONTADO / CREDITO
  const [filterEstadoDoc, setFilterEstadoDoc] = useState('Todos'); // VIGENTE / ANULADO / TEMPORAL
  const [filterEstadoFact, setFilterEstadoFact] = useState('Todos'); // CANCELADA / PENDIENTE DE COBRO
  const [filterEstadoTrans, setFilterEstadoTrans] = useState('Todos'); // DE ENVIO / SIN VALIDAR / VALIDADAS
  const [filterVendedor, setFilterVendedor] = useState('Todos');
  const [filterTurno, setFilterTurno] = useState('Todos');
  const [filterNumDesde, setFilterNumDesde] = useState('');
  const [filterNumHasta, setFilterNumHasta] = useState('');
  const [filterNombre, setFilterNombre] = useState('');
  
  // Dynamic search bar state for live filtering
  const [dynamicSearch, setDynamicSearch] = useState('');
  
  // Dates state
  const [dateDesde, setDateDesde] = useState(''); // YYYY-MM-DD
  const [dateHasta, setDateHasta] = useState(''); // YYYY-MM-DD
  const [activeQuickDate, setActiveQuickDate] = useState<string>('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Checkbox activations for filters (for visual matching)
  const [chkCliente, setChkCliente] = useState(true);
  const [chkEstadoTrans, setChkEstadoTrans] = useState(true);
  const [chkEstadoFact, setChkEstadoFact] = useState(false);
  const [chkNumFactura, setChkNumFactura] = useState(false);
  const [chkCaja, setChkCaja] = useState(true);
  const [chkProducto, setChkProducto] = useState(false);
  
  const [chkTipo, setChkTipo] = useState(true);
  const [chkEstadoDoc, setChkEstadoDoc] = useState(false);
  const [chkVendedor, setChkVendedor] = useState(true);
  const [chkTurno, setChkTurno] = useState(false);
  const [chkNumeros, setChkNumeros] = useState(false);
  const [chkNombre, setChkNombre] = useState(false);
  const [chkFechas, setChkFechas] = useState(true);

  // Quick visual row styling setting matching "Aplicar estilos de colores a filas"
  const [aplicarEstilosColores, setAplicarEstilosColores] = useState(true);

  // Column Widths for Adjustable Columns
  const [widths, setWidths] = useState<Record<string, number>>({
    codigoCliente: 110,
    nombre: 170,
    factura: 110,
    fecha: 100,
    hora: 80,
    tipoFactura: 100,
    estadoTransaccion: 150,
    descripcion: 220,
    subTotal: 100,
    descuento: 100,
    iva: 100,
    total: 100,
    notaCredito: 125,
    notaDebito: 120,
    granTotal: 115,
    estadoDocumento: 150,
    vendedor: 130,
    montoDolar: 110,
    acciones: 185
  });

  const handleMouseDown = (colKey: string, e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.pageX;
    const startWidth = widths[colKey];

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.pageX - startX;
      setWidths(prev => ({
        ...prev,
        [colKey]: Math.max(50, startWidth + deltaX)
      }));
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Simulated reloading state for F5
  const [isReloading, setIsReloading] = useState(false);

  // Reprint ticket modal
  const [printingInvoice, setPrintingInvoice] = useState<Invoice | null>(null);

  // SIRO condition-based returns modal
  const [siroReturnInvoice, setSiroReturnInvoice] = useState<Invoice | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnCondition, setReturnCondition] = useState<'sellable' | 'damaged'>('sellable');
  const [returnReason, setReturnReason] = useState<string>('');
  const [returnSubmitting, setReturnSubmitting] = useState<boolean>(false);
  const [returnError, setReturnError] = useState<string | null>(null);

  const openSiroReturnModal = (inv: Invoice) => {
    const initialQty: Record<string, number> = {};
    (inv.items || []).forEach((it) => {
      if (it.productId) {
        initialQty[it.productId] = Number(it.quantity || 0);
      }
    });
    setReturnQuantities(initialQty);
    setReturnCondition('sellable');
    setReturnReason('');
    setReturnError(null);
    setSiroReturnInvoice(inv);
  };

  const handleSubmitSiroReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siroReturnInvoice) return;
    const selectedItems = (siroReturnInvoice.items || [])
      .map((it) => ({
        productId: String(it.productId || ''),
        quantity: Math.min(Number(it.quantity || 0), Math.max(0, Number(returnQuantities[String(it.productId || '')] || 0))),
        price: Number(it.price || 0),
      }))
      .filter((it) => it.productId && it.quantity > 0);

    if (selectedItems.length === 0) {
      setReturnError('Selecciona al menos una unidad para devolver.');
      return;
    }

    setReturnSubmitting(true);
    setReturnError(null);
    try {
      const note = await siroApiFetch<{ number?: string }>('/api/siro/returns', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: siroReturnInvoice.id,
          condition: returnCondition,
          reason: returnReason.trim() || (returnCondition === 'sellable' ? 'Devolución en buen estado' : 'Devolución por producto dañado'),
          items: selectedItems,
        }),
      });

      if (returnCondition === 'sellable') {
        selectedItems.forEach((it) => {
          const prod = products.find((p) => p.id === it.productId);
          if (prod) {
            onUpdateProductStock(prod.id, Number((Number(prod.stock || 0) + it.quantity).toFixed(2)));
          }
        });
      }
      window.dispatchEvent(new Event('inv-movements-updated'));
      showToast(
        `Devolución ${note?.number || ''} registrada (${returnCondition === 'sellable' ? 'reingresado al stock' : 'registrado como dañado'}).`,
        'success'
      );
      setSiroReturnInvoice(null);
    } catch (err: any) {
      setReturnError(err?.message || 'Error al registrar devolución.');
    } finally {
      setReturnSubmitting(false);
    }
  };

  // Unique clients derived from sales invoices
  const uniqueClients = useMemo(() => {
    const clientsMap = new Map<string, string>();
    salesInvoices.forEach(inv => {
      if (inv.client) {
        clientsMap.set(inv.client.id, inv.client.name);
      }
    });
    return Array.from(clientsMap.entries()).map(([id, name]) => ({ id, name }));
  }, [salesInvoices]);

  // Unique sellers derived from sales invoices
  const uniqueSellers = useMemo(() => {
    const sellersSet = new Set<string>();
    salesInvoices.forEach(inv => {
      if (inv.sellerName) {
        sellersSet.add(inv.sellerName);
      }
    });
    return Array.from(sellersSet);
  }, [salesInvoices]);

  // Filter triggers logic
  const filteredInvoices = useMemo(() => {
    return [...salesInvoices].filter(inv => {
      // 1. Cliente
      if (filterCliente !== 'Todos') {
        const clientVal = inv.client?.id || 'cli-generic';
        if (clientVal !== filterCliente) return false;
      }

      // 3. Estado Doc (vigente, anulado, temporal)
      if (filterEstadoDoc !== 'Todos') {
        const docStatus = inv.status as string;
        if (filterEstadoDoc === 'VIGENTE') {
          if (docStatus !== 'completada') return false;
        } else if (filterEstadoDoc === 'ANULADO') {
          if (docStatus !== 'reembolsada' && docStatus !== 'cancelada') return false;
        } else if (filterEstadoDoc === 'TEMPORAL') {
          if (docStatus !== 'temporal') return false;
        }
      }

      // 4. Tipo (CONTADO / CREDITO)
      if (filterTipo !== 'Todos') {
        const method = (inv.paymentMethod || 'Efectivo').toUpperCase();
        if (filterTipo === 'CONTADO') {
          if (method === 'CRÉDITO' || method === 'CREDITO') return false;
        } else if (filterTipo === 'CREDITO') {
          if (method !== 'CRÉDITO' && method !== 'CREDITO') return false;
        }
      }

      // 5. Estado Fact (cancelada, pendiente de cobro)
      if (filterEstadoFact !== 'Todos') {
        const payStatus = inv.paymentStatus as string;
        if (filterEstadoFact === 'CANCELADA') {
          if (payStatus !== 'cancelada_y_envio' && inv.status !== 'reembolsada') return false;
        } else if (filterEstadoFact === 'PENDIENTE DE COBRO') {
          if (payStatus !== 'pendiente' && payStatus !== 'pendiente_y_envio') return false;
        }
      }

      // 6. Estado Trans (de envio, sin validar, validadas)
      if (filterEstadoTrans !== 'Todos') {
        if (filterEstadoTrans === 'DE ENVIO') {
          if (inv.paymentStatus !== 'cancelada_y_envio' && inv.paymentStatus !== 'pendiente_y_envio' && !inv.deliveryAddress) return false;
        } else if (filterEstadoTrans === 'SIN VALIDAR') {
          if (inv.status === 'completada') return false;
        } else if (filterEstadoTrans === 'VALIDADAS') {
          if (inv.status !== 'completada') return false;
        }
      }

      // 7. Nº de Factura
      if (filterNumFactura.trim() !== '') {
        if (!String(inv.number || (inv as any).invoiceNumber || '').toLowerCase().includes(filterNumFactura.trim().toLowerCase())) return false;
      }
      
      // 8. Caja
      if (filterCaja !== 'Todas') {
        const cajaName = 'Caja 1';
        if (cajaName !== filterCaja) return false;
      }
      
      // 9. Producto (search inside invoice items)
      if (filterProducto.trim() !== '') {
        const query = filterProducto.toLowerCase().trim();
        const hasProduct = (Array.isArray(inv.items) ? inv.items : []).some(item => 
          String(item?.name || '').toLowerCase().includes(query) || 
          String(item?.productId || '').toLowerCase().includes(query) ||
          String(item?.code || '').toLowerCase().includes(query)
        );
        if (!hasProduct) return false;
      }
      
      // 10. Vendedor
      if (filterVendedor !== 'Todos') {
        const seller = inv.sellerName || '';
        if (seller !== filterVendedor) return false;
      }
      
      // 11. Números range
      if (filterNumDesde.trim() !== '' || filterNumHasta.trim() !== '') {
        const invNum = parseInt(String(inv.number || '').replace(/\D/g, '')) || 0;
        if (filterNumDesde.trim() !== '') {
          const limit = parseInt(filterNumDesde) || 0;
          if (invNum < limit) return false;
        }
        if (filterNumHasta.trim() !== '') {
          const limit = parseInt(filterNumHasta) || 0;
          if (invNum > limit) return false;
        }
      }
      
      // 12. Nombre search (matches client name or seller)
      if (filterNombre.trim() !== '') {
        const query = filterNombre.toLowerCase().trim();
        const matchesClient = String(inv.client?.name || '').toLowerCase().includes(query);
        const matchesSeller = String(inv.sellerName || '').toLowerCase().includes(query);
        if (!matchesClient && !matchesSeller) return false;
      }
      
      // 13. Date Desde & Hasta range
      if (dateDesde || dateHasta) {
        const invYMD = parseDateToYMD(inv.date);
        let desdeYMD = dateDesde ? parseDateToYMD(dateDesde) : '';
        let hastaYMD = dateHasta ? parseDateToYMD(dateHasta) : '';

        // Handle inverted date range gracefully if user enters them backwards
        if (desdeYMD && hastaYMD && desdeYMD > hastaYMD) {
          const temp = desdeYMD;
          desdeYMD = hastaYMD;
          hastaYMD = temp;
        }

        if (desdeYMD && invYMD && invYMD < desdeYMD) return false;
        if (hastaYMD && invYMD && invYMD > hastaYMD) return false;
      }

      // 14. Búsqueda Dinámica en Tiempo Real
      if (dynamicSearch.trim() !== '') {
        const query = dynamicSearch.toLowerCase().trim();
        const numMatch = String(inv.number || (inv as any).invoiceNumber || '').toLowerCase().includes(query);
        const clientNameMatch = String(inv.client?.name || '').toLowerCase().includes(query);
        const clientRucMatch = String(inv.client?.ruc || '').toLowerCase().includes(query);
        const clientCodeMatch = String(inv.client?.code || inv.client?.id || '').toLowerCase().includes(query);
        const sellerMatch = String(inv.sellerName || '').toLowerCase().includes(query);
        const totalMatch = String(Number(inv.total) || 0).includes(query);
        const notesMatch = String(inv.notes || '').toLowerCase().includes(query);
        const paymentMethodMatch = String(inv.paymentMethod || '').toLowerCase().includes(query);
        const clubCodeMatch =
          String(inv.siroClubIssuedCode || '').toLowerCase().includes(query) ||
          String(inv.siroClubCode || '').toLowerCase().includes(query);
        const itemsMatch = (Array.isArray(inv.items) ? inv.items : []).some(item => 
          String(item?.name || '').toLowerCase().includes(query) || 
          String(item?.code || '').toLowerCase().includes(query)
        );

        if (!numMatch && !clientNameMatch && !clientRucMatch && !clientCodeMatch && !sellerMatch && !totalMatch && !notesMatch && !paymentMethodMatch && !clubCodeMatch && !itemsMatch) {
          return false;
        }
      }
      
      return true;
    });
  }, [
    salesInvoices,
    filterCliente,
    filterEstadoDoc,
    filterTipo,
    filterEstadoFact,
    filterEstadoTrans,
    filterNumFactura,
    filterCaja,
    filterProducto,
    filterVendedor,
    filterNumDesde, filterNumHasta,
    filterNombre,
    dateDesde, dateHasta,
    dynamicSearch
  ]);

  // Count active filters in the advanced drawer
  const advancedFiltersCount = useMemo(() => {
    let count = 0;
    if (filterCliente !== 'Todos') count++;
    if (filterVendedor !== 'Todos') count++;
    if (filterCaja !== 'Todas') count++;
    if (filterNumFactura.trim() !== '') count++;
    if (filterNumDesde.trim() !== '' || filterNumHasta.trim() !== '') count++;
    if (filterEstadoTrans !== 'Todos') count++;
    if (filterEstadoFact !== 'Todos') count++;
    if (filterProducto.trim() !== '') count++;
    if (filterNombre.trim() !== '') count++;
    if (dateDesde !== '' || dateHasta !== '') count++;
    return count;
  }, [
    filterCliente, filterVendedor, filterCaja, filterNumFactura,
    filterNumDesde, filterNumHasta, filterEstadoTrans, filterEstadoFact,
    filterProducto, filterNombre, dateDesde, dateHasta
  ]);

  // Total active filters count
  const totalActiveFiltersCount = useMemo(() => {
    let count = advancedFiltersCount;
    if (filterEstadoDoc !== 'Todos') count++;
    if (filterTipo !== 'Todos') count++;
    if (dynamicSearch.trim() !== '') count++;
    return count;
  }, [advancedFiltersCount, filterEstadoDoc, filterTipo, dynamicSearch]);

  // Invoice KPIs calculation
  const stats = useMemo(() => {
    const activeInvoices = salesInvoices.filter(i => i.status === 'completada');
    
    const totalSales = activeInvoices.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
    const totalTaxes = activeInvoices.reduce((sum, inv) => sum + (Number(inv.taxTotal ?? (inv as any).tax) || 0), 0);
    const totalDiscounts = activeInvoices.reduce((sum, inv) => sum + (Number(inv.discountTotal ?? (inv as any).discount) || 0), 0);
    const avgTicket = activeInvoices.length > 0 ? totalSales / activeInvoices.length : 0;
    
    // total net earnings
    let totalCost = 0;
    activeInvoices.forEach(inv => {
      (Array.isArray(inv.items) ? inv.items : []).forEach(item => {
        const prod = products.find(p => p.id === item.productId);
        const itemCost = prod ? (Number(prod.cost) || 0) : ((Number(item.price) || 0) * 0.4);
        totalCost += itemCost * (Number(item.quantity) || 0);
      });
    });

    const netEarnings = totalSales > 0 ? (totalSales - totalCost - totalTaxes) : 0;

    return {
      totalSales,
      totalTaxes,
      totalDiscounts,
      avgTicket,
      netEarnings,
      invoiceCount: activeInvoices.length,
      refundedCount: salesInvoices.filter(i => i.status === 'reembolsada').length
    };
  }, [salesInvoices, products]);

  // Per-invoice Nota de Crédito, Nota de Débito, and Gran Total breakdown (deduplicated across notes & payments)
  const getInvoiceNotesMetrics = (inv: Invoice) => {
    const linkedNotes = creditDebitNotes.filter(
      (n) => n && (n.invoiceId === inv.id || (inv.number && n.invoiceNumber === inv.number))
    );
    const activeNotes = linkedNotes.filter((n) => n.status !== 'anulada');
    const allNoteNumbers = new Set(linkedNotes.map((n) => String(n.number || '').trim()).filter(Boolean));

    let notaCredito = activeNotes
      .filter((n) => n.type === 'credito')
      .reduce((sum, n) => sum + Math.max(0, Number(n.total || 0)), 0);

    let notaDebito = activeNotes
      .filter((n) => n.type === 'debito')
      .reduce((sum, n) => sum + Math.max(0, Number(n.total || 0)), 0);

    (Array.isArray(inv.payments) ? inv.payments : []).forEach((p) => {
      const refKey = String(p?.reference || '').trim();
      if (refKey && allNoteNumbers.has(refKey)) return;
      const amt = Math.max(0, Number(p?.amount || 0));
      if (amt <= 0) return;
      if (p?.type === 'nota_credito' || p?.paymentMethod === 'Nota de Crédito') {
        notaCredito += amt;
      } else if (p?.type === 'nota_debito' || p?.paymentMethod === 'Nota de Débito') {
        notaDebito += amt;
      }
    });

    notaCredito = Math.round(notaCredito * 100) / 100;
    notaDebito = Math.round(notaDebito * 100) / 100;

    let baseTotal = Number(inv.total || 0);
    if (notaDebito > 0 && Array.isArray(inv.items) && inv.items.length > 0) {
      const itemsGross = inv.items.reduce(
        (s, it) => s + Math.max(0, Number(it?.quantity || 0)) * Math.max(0, Number(it?.price || 0)),
        0
      );
      const lineDisc = inv.items.reduce((s, it) => {
        const g = Math.max(0, Number(it?.quantity || 0)) * Math.max(0, Number(it?.price || 0));
        return s + g * (Math.max(0, Number(it?.discountPercent || 0)) / 100);
      }, 0);
      const globalDisc = Math.max(0, Number(inv.globalDiscountAmount || 0));
      const discTotal = Math.max(Number(inv.discountTotal || 0), lineDisc + globalDisc);
      const rawItemsSub = Math.max(0, itemsGross - discTotal);
      const itemsTax = inv.isExempt
        ? 0
        : inv.items.reduce((s, it) => {
            const g = Math.max(0, Number(it?.quantity || 0)) * Math.max(0, Number(it?.price || 0));
            const net = g * (1 - Math.max(0, Number(it?.discountPercent || 0)) / 100);
            const isEx = Boolean(it?.isExempt) || it?.taxType === 'sin_iva' || it?.taxType === 'exento' || Number(it?.taxRate) === 0;
            const rate = isEx ? 0 : (Number(it?.taxRate) > 1 ? Number(it?.taxRate) / 100 : Number(it?.taxRate ?? 0.15));
            return s + net * rate;
          }, 0);
      const approxItemsTotal = Math.round((rawItemsSub + itemsTax) * 100) / 100;
      if (Math.abs(baseTotal - (approxItemsTotal + notaDebito)) < 0.05) {
        baseTotal = approxItemsTotal;
      }
    }

    const granTotal = Math.round((baseTotal - notaCredito + notaDebito) * 100) / 100;
    return { baseTotal, notaCredito, notaDebito, granTotal };
  };

  // Totals for filtered invoices currently shown in the table
  const totalsSummary = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, inv) => {
        if (inv.status === 'completada') {
          const { baseTotal, notaCredito, notaDebito, granTotal } = getInvoiceNotesMetrics(inv);
          acc.subtotal += inv.subtotal || 0;
          acc.descuento += inv.discountTotal || 0;
          acc.iva += inv.taxTotal || 0;
          acc.total += baseTotal;
          acc.notaCredito += notaCredito;
          acc.notaDebito += notaDebito;
          acc.granTotal += granTotal;
        }
        return acc;
      },
      { subtotal: 0, descuento: 0, iva: 0, total: 0, notaCredito: 0, notaDebito: 0, granTotal: 0 }
    );
  }, [filteredInvoices, creditDebitNotes]);

  // Sum of column widths for table sizing
  const totalColumnsWidth = useMemo(() => {
    return (Object.values(widths) as number[]).reduce((a, b) => a + b, 0);
  }, [widths]);

  // Handle invoice refund / cancellation
  const handleCancelInvoice = (invoice: Invoice) => {
    if (!canAnular) {
      showPermDenied('Permiso denegado: requiere ventas.anular para anular facturas.');
      return;
    }
    if (invoice.status === 'reembolsada') {
      showToast('Esta factura ya se encuentra anulada/reembolsada.', 'error');
      return;
    }

    setInvoiceToAnular({
      invoice,
      message: `Al anular la factura ${invoice.number}, se devolverá el inventario y se descontará del balance de ventas.\n\n¿Desea continuar?`
    });
  };

  // Export invoices log in clean CSV spreadsheet style
  const handleExportJournal = () => {
    const lines: string[] = [
      '#Factura,Fecha,Cliente,Tipo,Subtotal,Descuento,IVA,Total,Nota de Crédito,Nota de Débito,Gran Total,Estado'
    ];

    filteredInvoices.forEach(inv => {
      const dateFormatted = new Date(inv.date).toLocaleDateString();
      const clientName = inv.client?.name || 'Cliente Varios';
      const type = (inv.paymentMethod || 'Efectivo').toUpperCase();
      const { baseTotal, notaCredito, notaDebito, granTotal } = getInvoiceNotesMetrics(inv);
      const sub = (inv.subtotal || 0).toFixed(2);
      const desc = (inv.discountTotal || 0).toFixed(2);
      const tax = (inv.taxTotal || 0).toFixed(2);
      const tot = baseTotal.toFixed(2);
      const nc = notaCredito.toFixed(2);
      const nd = notaDebito.toFixed(2);
      const gt = granTotal.toFixed(2);
      const est = inv.status === 'completada' ? 'VIGENTE' : 'ANULADA';

      lines.push([
        sanitizeCsvCell(inv.number, true),
        sanitizeCsvCell(dateFormatted, true),
        sanitizeCsvCell(clientName, true),
        sanitizeCsvCell(type, true),
        sub,
        desc,
        tax,
        tot,
        nc,
        nd,
        gt,
        sanitizeCsvCell(est, true)
      ].join(','));
    });

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Listado_Ventas_${hoyLocal()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Quick date pickers handler
  const applyQuickDate = (range: 'H' | '7D' | '15D' | '1M' | '6M' | '1A' | 'ALL') => {
    setChkFechas(true);
    if (range === 'ALL') {
      setDateDesde('');
      setDateHasta('');
      setActiveQuickDate('ALL');
      return;
    }
    setActiveQuickDate(range);
    const todayStr = hoyLocal();
    setDateHasta(todayStr);

    const [y, m, d] = todayStr.split('-').map(Number);
    const today = new Date(y, m - 1, d, 12, 0, 0);

    let targetDate = new Date(today);
    if (range === 'H') {
      setDateDesde(todayStr);
    } else if (range === '7D') {
      targetDate.setDate(today.getDate() - 7);
      setDateDesde(formatDateYMD(targetDate));
    } else if (range === '15D') {
      targetDate.setDate(today.getDate() - 15);
      setDateDesde(formatDateYMD(targetDate));
    } else if (range === '1M') {
      targetDate.setMonth(today.getMonth() - 1);
      setDateDesde(formatDateYMD(targetDate));
    } else if (range === '6M') {
      targetDate.setMonth(today.getMonth() - 6);
      setDateDesde(formatDateYMD(targetDate));
    } else if (range === '1A') {
      targetDate.setFullYear(today.getFullYear() - 1);
      setDateDesde(formatDateYMD(targetDate));
    }
  };

  // Clear all filters
  const resetFilters = () => {
    setIsReloading(true);
    setTimeout(() => {
      setFilterCliente('Todos');
      setFilterEstadoTrans('Todos');
      setFilterEstadoFact('Todos');
      setFilterNumFactura('');
      setFilterCaja('Todas');
      setFilterProducto('');
      setFilterTipo('Todos');
      setFilterEstadoDoc('Todos');
      setFilterVendedor('Todos');
      setFilterTurno('Todos');
      setFilterNumDesde('');
      setFilterNumHasta('');
      setFilterNombre('');
      setDateDesde('');
      setDateHasta('');
      setDynamicSearch('');
      setActiveQuickDate('ALL');
      
      setChkCliente(true);
      setChkEstadoTrans(true);
      setChkEstadoFact(false);
      setChkNumFactura(false);
      setChkCaja(true);
      setChkProducto(false);
      setChkTipo(true);
      setChkEstadoDoc(false);
      setChkVendedor(true);
      setChkTurno(false);
      setChkNumeros(false);
      setChkNombre(false);
      setChkFechas(true);
      
      setIsReloading(false);
    }, 300);
  };

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-3">
      
      {/* 2. TABLERO DE FILTROS Y BÚSQUEDA AVANZADA DE VENTAS (MODERNO Y EJECUTIVO) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs relative overflow-hidden transition-all shrink-0">
        {isReloading && (
          <div className="absolute inset-0 bg-white/80 backdrop-blur-3xs z-30 flex items-center justify-center">
            <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl shadow-md border border-slate-200 text-blue-600 font-bold text-xs">
              <RefreshCcw className="animate-spin" size={14} />
              <span>Recargando datos...</span>
            </div>
          </div>
        )}

        {/* A. CABECERA DEL TABLERO DE FILTROS */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100/60 shadow-3xs">
              <Filter size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-sans font-bold text-slate-800 text-sm sm:text-base">Filtros y Búsqueda de Ventas</h2>
                <span className="text-[11px] font-semibold text-slate-300">·</span>
                <span className="text-xs text-slate-500 font-mono">
                  <strong className="text-blue-700 font-bold">{filteredInvoices.length}</strong> de {salesInvoices.length} facturas
                </span>
                {totalActiveFiltersCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-700 border border-blue-200">
                    {totalActiveFiltersCount} {totalActiveFiltersCount === 1 ? 'filtro activo' : 'filtros activos'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">Búsqueda rápida en tiempo real, segmentación por comprobante, estado y rangos contables</p>
            </div>
          </div>

          {/* Herramientas de acción rápida */}
          <div className="flex items-center gap-2 flex-wrap">
            {totalActiveFiltersCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                title="Restablecer todos los filtros"
              >
                <RotateCcw size={12} />
                <span>Limpiar filtros</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer border ${
                showAdvancedFilters || advancedFiltersCount > 0
                  ? 'bg-blue-50 text-blue-700 border-blue-200 shadow-3xs'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
              title="Mostrar u ocultar filtros avanzados por vendedor, cliente, productos y folios"
            >
              <SlidersHorizontal size={13} />
              <span>Filtros Avanzados</span>
              {advancedFiltersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[9.5px] font-mono flex items-center justify-center font-bold">
                  {advancedFiltersCount}
                </span>
              )}
              {showAdvancedFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <button
              type="button"
              onClick={handleExportJournal}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-xs active:scale-98"
              title="Exportar listado filtrado a formato Excel / CSV"
            >
              <FileSpreadsheet size={13} />
              <span>Exportar XLS / CSV</span>
            </button>
          </div>
        </div>

        {/* B. BARRA PRINCIPAL DE FILTRADO (NIVEL 1 - RÁPIDO Y CONTINUO) */}
        <div className="p-4 sm:p-5 bg-slate-50/50 space-y-3.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            
            {/* 1. Búsqueda Rápida Universal */}
            <div className="md:col-span-6 relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Search size={15} />
              </div>
              <input
                type="text"
                value={dynamicSearch}
                onChange={(e) => setDynamicSearch(e.target.value)}
                placeholder="Buscar por Nº factura, cliente, RUC, vendedor, producto o monto..."
                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition shadow-2xs"
              />
              {dynamicSearch && (
                <button
                  type="button"
                  onClick={() => setDynamicSearch('')}
                  className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Borrar búsqueda"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* 2. Estado del Documento */}
            <div className="md:col-span-3">
              <select
                value={filterEstadoDoc}
                onChange={(e) => setFilterEstadoDoc(e.target.value)}
                className={`w-full h-[36px] px-2.5 text-xs bg-white border rounded-xl font-bold transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${
                  filterEstadoDoc !== 'Todos'
                    ? 'border-blue-500 text-blue-700 bg-blue-50/40'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <option value="Todos">Estado: Todos</option>
                <option value="VIGENTE">Vigente</option>
                <option value="ANULADO">Anulado</option>
                <option value="TEMPORAL">Temporal</option>
              </select>
            </div>

            {/* 3. Condición de Pago */}
            <div className="md:col-span-3">
              <select
                value={filterTipo}
                onChange={(e) => setFilterTipo(e.target.value)}
                className={`w-full h-[36px] px-2.5 text-xs bg-white border rounded-xl font-bold transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${
                  filterTipo !== 'Todos'
                    ? 'border-blue-500 text-blue-700 bg-blue-50/40'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <option value="Todos">Condición: Todas</option>
                <option value="CONTADO">Contado</option>
                <option value="CREDITO">Crédito</option>
              </select>
            </div>

          </div>

          {/* Fila de Accesos Rápidos de Rango de Fecha y Búsqueda Manual */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/60">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1 mr-1">
                <Calendar size={12} className="text-blue-500" />
                Período:
              </span>
              {[
                { id: 'H', label: 'Hoy' },
                { id: '7D', label: '7 Días' },
                { id: '15D', label: '15 Días' },
                { id: '1M', label: '30 Días' },
                { id: '6M', label: '6 Meses' },
                { id: '1A', label: 'Este Año' },
                { id: 'ALL', label: 'Todo el Histórico' },
              ].map(item => {
                const isSelected = activeQuickDate === item.id || (item.id === 'ALL' && !dateDesde && !dateHasta);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => applyQuickDate(item.id as any)}
                    className={`text-[11px] py-1 px-2.5 rounded-lg font-bold transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                        : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Selector Manual de Rango entre Fechas */}
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200/90 rounded-xl px-2.5 py-1 text-xs">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                <Calendar size={12} className="text-blue-600" />
                Rango Manual:
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-slate-400">Desde:</span>
                <input
                  type="date"
                  value={dateDesde}
                  onChange={(e) => {
                    setDateDesde(e.target.value);
                    setActiveQuickDate('');
                  }}
                  className="bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg px-2 py-0.5 text-xs text-slate-700 font-mono transition cursor-pointer shadow-2xs"
                  title="Fecha inicial del rango de búsqueda"
                />
              </div>
              <span className="text-slate-400 text-xs font-bold">➔</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-slate-400">Hasta:</span>
                <input
                  type="date"
                  value={dateHasta}
                  onChange={(e) => {
                    setDateHasta(e.target.value);
                    setActiveQuickDate('');
                  }}
                  className="bg-white border border-slate-200 hover:border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg px-2 py-0.5 text-xs text-slate-700 font-mono transition cursor-pointer shadow-2xs"
                  title="Fecha final del rango de búsqueda"
                />
              </div>
              {(dateDesde || dateHasta) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateDesde('');
                    setDateHasta('');
                    setActiveQuickDate('ALL');
                  }}
                  className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 p-1 rounded-md transition cursor-pointer ml-1"
                  title="Limpiar rango de fechas (Ver Todo)"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {/* Resumen de Chips de Filtros Activos */}
          {totalActiveFiltersCount > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/60 text-xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Filtros aplicados:</span>
              {dynamicSearch && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md text-[11px] font-semibold">
                  <span>Búsqueda: "{dynamicSearch}"</span>
                  <button type="button" onClick={() => setDynamicSearch('')} className="hover:text-blue-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterEstadoDoc !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md text-[11px] font-semibold">
                  <span>Estado: {filterEstadoDoc}</span>
                  <button type="button" onClick={() => setFilterEstadoDoc('Todos')} className="hover:text-blue-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterTipo !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md text-[11px] font-semibold">
                  <span>Condición: {filterTipo}</span>
                  <button type="button" onClick={() => setFilterTipo('Todos')} className="hover:text-blue-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterCliente !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded-md text-[11px] font-semibold">
                  <span>Cliente: {uniqueClients.find(c => c.id === filterCliente)?.name || filterCliente}</span>
                  <button type="button" onClick={() => setFilterCliente('Todos')} className="hover:text-purple-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterVendedor !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded-md text-[11px] font-semibold">
                  <span>Vendedor: {filterVendedor}</span>
                  <button type="button" onClick={() => setFilterVendedor('Todos')} className="hover:text-purple-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterProducto.trim() !== '' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-md text-[11px] font-semibold">
                  <span>Producto: "{filterProducto}"</span>
                  <button type="button" onClick={() => setFilterProducto('')} className="hover:text-amber-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterNumFactura.trim() !== '' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-[11px] font-semibold">
                  <span>Factura: {filterNumFactura}</span>
                  <button type="button" onClick={() => setFilterNumFactura('')} className="hover:text-emerald-900 cursor-pointer">✕</button>
                </span>
              )}
              {(filterNumDesde.trim() !== '' || filterNumHasta.trim() !== '') && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-md text-[11px] font-semibold">
                  <span>Folios: {filterNumDesde || '0'} - {filterNumHasta || '∞'}</span>
                  <button type="button" onClick={() => { setFilterNumDesde(''); setFilterNumHasta(''); }} className="hover:text-slate-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterEstadoTrans !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-[11px] font-semibold">
                  <span>Transacción: {filterEstadoTrans}</span>
                  <button type="button" onClick={() => setFilterEstadoTrans('Todos')} className="hover:text-indigo-900 cursor-pointer">✕</button>
                </span>
              )}
              {filterEstadoFact !== 'Todos' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-[11px] font-semibold">
                  <span>Cobro: {filterEstadoFact}</span>
                  <button type="button" onClick={() => setFilterEstadoFact('Todos')} className="hover:text-indigo-900 cursor-pointer">✕</button>
                </span>
              )}
            </div>
          )}
        </div>

        {/* C. PANEL DE FILTROS AVANZADOS (DESPLEGABLE / MODULAR) */}
        {showAdvancedFilters && (
          <div className="p-4 sm:p-5 border-t border-slate-200 bg-white">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-blue-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Filtros Avanzados y Segmentación Específica</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilterCliente('Todos');
                  setFilterVendedor('Todos');
                  setFilterCaja('Todas');
                  setFilterNumFactura('');
                  setFilterNumDesde('');
                  setFilterNumHasta('');
                  setFilterEstadoTrans('Todos');
                  setFilterEstadoFact('Todos');
                  setFilterProducto('');
                  setFilterNombre('');
                  setDateDesde('');
                  setDateHasta('');
                  setActiveQuickDate('ALL');
                }}
                className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
              >
                Limpiar solo avanzados
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Bloque 1: Rango de Fechas Personalizado */}
              <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Calendar size={13} className="text-blue-600" />
                  <span>Fechas Exactas</span>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Desde:</label>
                  <input
                    type="date"
                    value={dateDesde}
                    onChange={(e) => {
                      setDateDesde(e.target.value);
                      setActiveQuickDate('');
                    }}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Hasta:</label>
                  <input
                    type="date"
                    value={dateHasta}
                    onChange={(e) => {
                      setDateHasta(e.target.value);
                      setActiveQuickDate('');
                    }}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs"
                  />
                </div>
              </div>

              {/* Bloque 2: Cliente & Operador */}
              <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Users size={13} className="text-blue-600" />
                  <span>Cliente & Vendedor</span>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Cliente Receptor:</label>
                  <select
                    value={filterCliente}
                    onChange={(e) => setFilterCliente(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs cursor-pointer truncate"
                  >
                    <option value="Todos">-- TODOS LOS CLIENTES --</option>
                    {uniqueClients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Vendedor / Cajero:</label>
                  <select
                    value={filterVendedor}
                    onChange={(e) => setFilterVendedor(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs cursor-pointer truncate"
                  >
                    <option value="Todos">-- TODOS LOS VENDEDORES --</option>
                    {uniqueSellers.map(v => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Caja / Terminal:</label>
                  <select
                    value={filterCaja}
                    onChange={(e) => setFilterCaja(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs cursor-pointer"
                  >
                    <option value="Todas">Todas las cajas</option>
                    <option value="Caja 1">Caja 1</option>
                  </select>
                </div>
              </div>

              {/* Bloque 3: Consecutivos & Transacción */}
              <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Receipt size={13} className="text-blue-600" />
                  <span>Comprobante & Folios</span>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Nº de Factura Exacto:</label>
                  <input
                    type="text"
                    placeholder="Ej. FAC-0001"
                    value={filterNumFactura}
                    onChange={(e) => setFilterNumFactura(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-slate-700 shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Rango Consecutivo (Min - Max):</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      placeholder="Min"
                      value={filterNumDesde}
                      onChange={(e) => setFilterNumDesde(e.target.value)}
                      className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-slate-700 shadow-2xs"
                    />
                    <span className="text-slate-400 text-xs">-</span>
                    <input
                      type="number"
                      placeholder="Max"
                      value={filterNumHasta}
                      onChange={(e) => setFilterNumHasta(e.target.value)}
                      className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-slate-700 shadow-2xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Estado de Transacción:</label>
                  <select
                    value={filterEstadoTrans}
                    onChange={(e) => setFilterEstadoTrans(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs cursor-pointer"
                  >
                    <option value="Todos">-- TODOS --</option>
                    <option value="DE ENVIO">DE ENVÍO</option>
                    <option value="SIN VALIDAR">SIN VALIDAR</option>
                    <option value="VALIDADAS">VALIDADAS</option>
                  </select>
                </div>
              </div>

              {/* Bloque 4: Contenido y Estado de Cobro */}
              <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <PackageSearch size={13} className="text-blue-600" />
                  <span>Artículos & Cobro</span>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Producto en Detalle:</label>
                  <input
                    type="text"
                    placeholder="Nombre o código SKU..."
                    value={filterProducto}
                    onChange={(e) => setFilterProducto(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Estado de Cobro / Cancelación:</label>
                  <select
                    value={filterEstadoFact}
                    onChange={(e) => setFilterEstadoFact(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs cursor-pointer"
                  >
                    <option value="Todos">-- TODOS --</option>
                    <option value="CANCELADA">CANCELADA</option>
                    <option value="PENDIENTE DE COBRO">PENDIENTE DE COBRO</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Nombre / Referencia:</label>
                  <input
                    type="text"
                    placeholder="Ej. SILVA"
                    value={filterNombre}
                    onChange={(e) => setFilterNombre(e.target.value)}
                    className="w-full text-xs py-1.5 px-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-700 shadow-2xs"
                  />
                </div>
              </div>

            </div>
          </div>
        )}

      </div>

      {/* 3. DENSE MULTI-COLUMN JOURNAL GRID WITH ADJUSTABLE COLUMN WIDTHS */}
      <div className="flex-1 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden min-h-0">
        <div className="overflow-auto flex-1 min-h-0">
          <table 
            style={{ 
              tableLayout: 'fixed', 
              minWidth: '100%',
              width: `max(100%, ${totalColumnsWidth}px)` 
            }} 
            className="w-full text-left border-collapse"
          >
            <thead className="sticky top-0 z-20 bg-slate-100 shadow-2xs">
              <tr className="bg-slate-100 text-[10px] uppercase text-slate-600 font-bold tracking-wider font-mono select-none border-b border-slate-200">
                
                {/* 1. Código Cliente */}
                <th style={{ width: `${widths.codigoCliente}px` }} className="relative py-2.5 px-3 border-r border-slate-200">
                  <span className="truncate block pr-2">Código Cliente</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('codigoCliente', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 2. Nombre */}
                <th style={{ width: `${widths.nombre}px` }} className="relative py-2.5 px-3 border-r border-slate-200">
                  <span className="truncate block pr-2">Nombre</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('nombre', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 3. Factura */}
                <th style={{ width: `${widths.factura}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Factura</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('factura', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 4. Fecha */}
                <th style={{ width: `${widths.fecha}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Fecha</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('fecha', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 5. Hora */}
                <th style={{ width: `${widths.hora}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Hora</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('hora', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 6. Tipo Factura */}
                <th style={{ width: `${widths.tipoFactura}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Tipo Factura</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('tipoFactura', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 7. Estado de Transacción */}
                <th style={{ width: `${widths.estadoTransaccion}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Estado Transacción</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('estadoTransaccion', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 8. Descripción */}
                <th style={{ width: `${widths.descripcion}px` }} className="relative py-2.5 px-3 border-r border-slate-200">
                  <span className="truncate block pr-2">Descripción</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('descripcion', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 9. Sub Total */}
                <th style={{ width: `${widths.subTotal}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Sub Total</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('subTotal', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 10. Descuento */}
                <th style={{ width: `${widths.descuento}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Descuento</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('descuento', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 11. IVA */}
                <th style={{ width: `${widths.iva}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">IVA</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('iva', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 12. Total */}
                <th style={{ width: `${widths.total}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Total</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('total', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 12b. Nota de Crédito */}
                <th style={{ width: `${widths.notaCredito}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Nota de Crédito</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('notaCredito', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 12c. Nota de Débito */}
                <th style={{ width: `${widths.notaDebito}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Nota de Débito</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('notaDebito', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 12d. Gran Total */}
                <th style={{ width: `${widths.granTotal}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Gran Total</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('granTotal', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 13. Estado de Documento */}
                <th style={{ width: `${widths.estadoDocumento}px` }} className="relative py-2.5 px-3 text-center border-r border-slate-200">
                  <span className="truncate block pr-2">Estado Documento</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('estadoDocumento', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 14. Vendedor */}
                <th style={{ width: `${widths.vendedor}px` }} className="relative py-2.5 px-3 border-r border-slate-200">
                  <span className="truncate block pr-2">Vendedor</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('vendedor', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 15. Monto Dólar */}
                <th style={{ width: `${widths.montoDolar}px` }} className="relative py-2.5 px-3 text-right border-r border-slate-200">
                  <span className="truncate block pr-2">Monto Dólar</span>
                  <div 
                    onMouseDown={(e) => handleMouseDown('montoDolar', e)} 
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-400 bg-slate-300/20 z-10"
                  />
                </th>

                {/* 16. Acciones */}
                <th style={{ width: `${widths.acciones}px` }} className="relative py-2.5 px-3 text-center">
                  <span className="truncate block">Acciones</span>
                </th>

              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-[11px] text-slate-700">
              {filteredInvoices.map((inv) => {
                const dateObj = new Date(inv.date);
                const fechaStr = dateObj.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
                const horaStr = dateObj.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
                
                // Mapped pricing + credit/debit notes
                const subVal = inv.subtotal || 0;
                const descVal = inv.discountTotal || 0;
                const taxVal = inv.taxTotal || 0;
                const { baseTotal: totVal, notaCredito: ncVal, notaDebito: ndVal, granTotal: granTotalVal } = getInvoiceNotesMetrics(inv);

                // Payment Type CONTADO vs CREDITO
                const method = (inv.paymentMethod || 'Efectivo').toUpperCase();
                const isCreditInvoice =
                  inv.paymentTerm === 'Crédito' ||
                  inv.paymentStatus === 'pendiente' ||
                  inv.paymentStatus === 'pendiente_y_envio' ||
                  method === 'CRÉDITO' ||
                  method === 'CREDITO';
                const tipoStr = isCreditInvoice ? 'CRÉDITO' : 'CONTADO';

                // Description string join
                let descStr = inv.items?.map(i => `${i.quantity}x ${i.name}`).join(', ') || 'Venta de productos';
                if (inv.paymentStatus === 'cancelada_y_envio') {
                  descStr = `[ENVÍO - CONTADO: ${inv.deliveryAddress || 'N/A'}] ${descStr}`;
                } else if (inv.paymentStatus === 'pendiente_y_envio' || (inv.paymentTerm === 'Crédito' && (inv.deliveryAddress || inv.deliveryPhone))) {
                  descStr = `[ENVÍO - CRÉDITO: ${inv.deliveryAddress || 'N/A'}] ${descStr}`;
                } else if (inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente') {
                  descStr = `[VENTA A CRÉDITO] ${descStr}`;
                }
                if (inv.siroClubIssuedCode) {
                  descStr = `${descStr} · [SIRO CLUB: ${inv.siroClubIssuedCode}]`;
                }

                // Client Details
                const clientCode = inv.client?.id ? inv.client.id.toUpperCase() : 'CLI-VAR';
                const clientName = inv.client?.name || 'Cliente Varios';

                // Est color circles & status
                const isCompletada = inv.status === 'completada';

                // Convert to USD (Standard rate e.g. 36.5 C$)
                const exchangeRate = 36.5;
                const totalDolar = granTotalVal / exchangeRate;

                // Apply dynamic colored backgrounds if checkbox enabled
                let rowColorClass = "hover:bg-slate-50/50 transition";
                if (aplicarEstilosColores) {
                  rowColorClass = isCompletada 
                    ? "bg-emerald-50/20 hover:bg-emerald-50/45 transition" 
                    : "bg-rose-50/20 hover:bg-rose-50/45 transition text-slate-500";
                }

                return (
                  <tr 
                    key={inv.id} 
                    className={`${rowColorClass} cursor-context-menu select-none`}
                    onContextMenu={(e) => handleContextMenu(e, inv)}
                    title="Haz clic derecho para desplegar opciones (Anular, Extraer, Validar, Dar pago)"
                  >
                    
                    {/* 1. Código Cliente */}
                    <td className="py-2 px-3 font-mono font-medium text-slate-500 border-r border-slate-100 truncate" style={{ width: `${widths.codigoCliente}px` }} title={clientCode}>
                      {clientCode}
                    </td>

                    {/* 2. Nombre */}
                    <td className="py-2 px-3 font-bold text-slate-800 border-r border-slate-100 truncate" style={{ width: `${widths.nombre}px` }} title={clientName}>
                      {clientName}
                    </td>

                    {/* 3. Factura */}
                    <td className="py-2 px-3 font-mono font-bold text-blue-600 text-center text-xs border-r border-slate-100 truncate" style={{ width: `${widths.factura}px` }}>
                      {inv.number}
                    </td>

                    {/* 4. Fecha */}
                    <td className="py-2 px-3 text-center font-mono text-slate-500 border-r border-slate-100 truncate" style={{ width: `${widths.fecha}px` }}>
                      {fechaStr}
                    </td>

                    {/* 5. Hora */}
                    <td className="py-2 px-3 text-center font-mono text-slate-500 border-r border-slate-100 truncate" style={{ width: `${widths.hora}px` }}>
                      {horaStr}
                    </td>

                    {/* 6. Tipo Factura */}
                    <td className="py-2 px-3 text-center border-r border-slate-100 truncate" style={{ width: `${widths.tipoFactura}px` }}>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                        isCreditInvoice ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {tipoStr}
                      </span>
                    </td>

                    {/* 7. Estado de Transacción */}
                    <td className="py-2 px-3 text-center border-r border-slate-100 truncate" style={{ width: `${widths.estadoTransaccion}px` }}>
                      {inv.paymentStatus === 'pendiente_y_envio' || (inv.paymentTerm === 'Crédito' && (inv.deliveryAddress || inv.deliveryPhone)) ? (
                        <span className="px-2 py-0.5 rounded-md font-bold text-[9px] bg-indigo-100 text-indigo-800 border border-indigo-200">
                          CRÉDITO Y ENVÍO
                        </span>
                      ) : inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' ? (
                        <span className="px-2 py-0.5 rounded-md font-bold text-[9px] bg-amber-100 text-amber-800 border border-amber-200">
                          CRÉDITO
                        </span>
                      ) : inv.paymentStatus === 'cancelada_y_envio' ? (
                        <span className="px-2 py-0.5 rounded-md font-bold text-[9px] bg-sky-100 text-sky-800 border border-sky-200">
                          CONTADO Y ENVÍO
                        </span>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-md font-bold text-[9px] inline-flex items-center gap-1 ${
                          isCompletada ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800 line-through'
                        }`}>
                          {isCompletada ? 'CONTADO (PAGADO)' : 'ANULADA'}
                        </span>
                      )}
                    </td>

                    {/* 8. Descripción */}
                    <td className="py-2 px-3 text-slate-500 border-r border-slate-100 truncate" style={{ width: `${widths.descripcion}px` }} title={descStr}>
                      {descStr}
                    </td>

                    {/* 9. Sub Total */}
                    <td className="py-2 px-3 text-right font-mono text-slate-600 border-r border-slate-100 truncate" style={{ width: `${widths.subTotal}px` }}>
                      ${subVal.toFixed(2)}
                    </td>

                    {/* 10. Descuento */}
                    <td className="py-2 px-3 text-right font-mono text-rose-600 font-bold border-r border-slate-100 truncate" style={{ width: `${widths.descuento}px` }}>
                      {descVal > 0 ? `-$${descVal.toFixed(2)}` : '$0.00'}
                    </td>

                    {/* 11. IVA */}
                    <td className="py-2 px-3 text-right font-mono text-slate-600 border-r border-slate-100 truncate" style={{ width: `${widths.iva}px` }}>
                      ${taxVal.toFixed(2)}
                    </td>

                    {/* 12. Total */}
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 text-xs border-r border-slate-100 truncate" style={{ width: `${widths.total}px` }}>
                      ${totVal.toFixed(2)}
                    </td>

                    {/* 12b. Nota de Crédito */}
                    <td className={`py-2 px-3 text-right font-mono tabular-nums border-r border-slate-100 truncate ${ncVal > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}`} style={{ width: `${widths.notaCredito}px` }}>
                      {ncVal > 0 ? `-$${ncVal.toFixed(2)}` : '$0.00'}
                    </td>

                    {/* 12c. Nota de Débito */}
                    <td className={`py-2 px-3 text-right font-mono tabular-nums border-r border-slate-100 truncate ${ndVal > 0 ? 'text-indigo-600 font-bold' : 'text-slate-400'}`} style={{ width: `${widths.notaDebito}px` }}>
                      {ndVal > 0 ? `+$${ndVal.toFixed(2)}` : '$0.00'}
                    </td>

                    {/* 12d. Gran Total */}
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-extrabold text-blue-700 text-xs border-r border-slate-100 truncate" style={{ width: `${widths.granTotal}px` }}>
                      ${granTotalVal.toFixed(2)}
                    </td>

                    {/* 13. Estado de Documento */}
                    <td className="py-2 px-3 text-center border-r border-slate-100 truncate" style={{ width: `${widths.estadoDocumento}px` }}>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        isCompletada ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'bg-slate-100 text-slate-400'
                      }`}>
                        {isCompletada ? 'VALIDADA CON ÉXITO' : 'SIN VALIDAR'}
                      </span>
                    </td>

                    {/* 14. Vendedor */}
                    <td className="py-2 px-3 text-slate-600 border-r border-slate-100 truncate font-semibold" style={{ width: `${widths.vendedor}px` }} title={inv.sellerName || 'Caja Principal'}>
                      {inv.sellerName || 'Caja Principal'}
                    </td>

                    {/* 15. Monto Dólar */}
                    <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 text-xs border-r border-slate-100 truncate" style={{ width: `${widths.montoDolar}px` }}>
                      ${totalDolar.toFixed(2)}
                    </td>

                    {/* 16. Acciones */}
                    <td className="py-2 px-3 text-center truncate" style={{ width: `${widths.acciones}px` }}>
                      <div className="flex items-center justify-center gap-1.5">
                        {onEditInvoice && isCompletada && (
                          <button
                            type="button"
                            onClick={() => onEditInvoice(inv)}
                            title="Abrir en Editor de Factura"
                            className="p-1 bg-slate-900 text-white hover:bg-slate-700 rounded-lg transition flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                          >
                            <FileEdit size={11} />
                            <span>Editar</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setPrintingInvoice(inv)}
                          title="Reimprimir Comprobante térmico"
                          className="p-1 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                        >
                          <Printer size={11} />
                          <span>Ticket</span>
                        </button>

                        {canDevolver && isCompletada && (
                          <button
                            type="button"
                            onClick={() => openSiroReturnModal(inv)}
                            title="Registrar devolución (vendible o dañado)"
                            className="p-1 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg transition flex items-center gap-1 text-[10px] font-bold cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            <span>Devolver</span>
                          </button>
                        )}

                        {canAnular && (
                          <button
                            type="button"
                            onClick={() => handleCancelInvoice(inv)}
                            disabled={!isCompletada}
                            title="Anular venta y devolver stock"
                            className={`p-1 rounded-lg transition cursor-pointer ${
                              !isCompletada
                                ? 'text-slate-300 bg-slate-50 cursor-not-allowed'
                                : 'text-rose-500 bg-rose-50 hover:bg-rose-100 hover:text-rose-700'
                            }`}
                          >
                            <XCircle size={11} />
                          </button>
                        )}
                      </div>
                    </td>

                  </tr>
                );
              })}

              {filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={19} className="py-24 text-center text-slate-400 font-medium bg-slate-50/30">
                    <div className="flex flex-col items-center justify-center gap-3 max-w-md mx-auto px-4">
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-500 flex items-center justify-center shadow-2xs">
                        <Calendar size={22} />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-700">No se encontraron facturas en este rango o filtro</p>
                        <p className="text-xs text-slate-400">
                          {dateDesde || dateHasta 
                            ? `No hay comprobantes emitidos entre ${dateDesde || 'el inicio'} y ${dateHasta || 'hoy'}. Ajuste las fechas o haga clic en "Todo el Histórico".`
                            : 'No se encontraron comprobantes registrados que coincidan con los criterios de búsqueda activos.'}
                        </p>
                      </div>
                      {(dateDesde || dateHasta || totalActiveFiltersCount > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDateDesde('');
                            setDateHasta('');
                            setActiveQuickDate('ALL');
                            resetFilters();
                          }}
                          className="mt-2 text-xs font-bold px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition shadow-2xs cursor-pointer active:scale-95"
                        >
                          Ver Todo el Histórico
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* BARRA INFERIOR DE TOTALES Y RESUMEN CONTABLE */}
        <div className="border-t border-slate-200 bg-slate-50/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 select-none text-xs shrink-0 shadow-2xs">
          {/* Metadata izquierda */}
          <div className="flex items-center gap-2.5 text-slate-600 flex-wrap">
            <span className="font-semibold">
              Mostrando <span className="font-bold text-slate-900 font-mono">{filteredInvoices.length}</span> de <span className="font-mono">{salesInvoices.length}</span> factura(s)
            </span>
            {(dateDesde || dateHasta) && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold">
                <Calendar size={11} />
                <span>Rango: {dateDesde || 'Inicio'} ➔ {dateHasta || 'Hoy'}</span>
              </span>
            )}
            {salesInvoices.some(i => i.status === 'reembolsada') && (
              <span className="text-[11px] text-slate-400">
                ({salesInvoices.filter(i => i.status === 'reembolsada').length} anuladas excluidas del total)
              </span>
            )}
          </div>

          {/* Totales agrupados derecha */}
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-1.5 font-mono">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Subtotal:</span>
              <span className="font-bold text-slate-700">C$ {totalsSummary.subtotal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Descuento:</span>
              <span className="font-bold text-rose-600">
                {totalsSummary.descuento > 0 ? `-C$ ${totalsSummary.descuento.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'C$ 0.00'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="text-[10px] font-bold text-slate-400 uppercase">IVA:</span>
              <span className="font-bold text-slate-700">C$ {totalsSummary.iva.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="text-[10px] font-bold text-slate-400 uppercase">N. Crédito:</span>
              <span className={`font-bold ${totalsSummary.notaCredito > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                {totalsSummary.notaCredito > 0 ? `-C$ ${totalsSummary.notaCredito.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'C$ 0.00'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono tabular-nums">
              <span className="text-[10px] font-bold text-slate-400 uppercase">N. Débito:</span>
              <span className={`font-bold ${totalsSummary.notaDebito > 0 ? 'text-indigo-600' : 'text-slate-500'}`}>
                {totalsSummary.notaDebito > 0 ? `+C$ ${totalsSummary.notaDebito.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'C$ 0.00'}
              </span>
            </div>
            <div className="flex items-center gap-2 pl-3 border-l border-slate-200 bg-white py-1.5 px-3 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Gran Total:</span>
              <span className="font-mono tabular-nums font-black text-blue-700 text-sm">
                C$ {totalsSummary.granTotal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-emerald-600 font-bold ml-1">
                (${(totalsSummary.granTotal / 36.624).toFixed(2)} USD)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          REPRINT MODAL (TICKET PROFESIONAL)
          ========================================================================= */}
      {printingInvoice && (
        <TicketComprobante
          invoice={printingInvoice}
          isCopy
          onClose={() => setPrintingInvoice(null)}
          onEdit={
            onEditInvoice && printingInvoice.status === 'completada'
              ? () => {
                  const target = printingInvoice;
                  setPrintingInvoice(null);
                  onEditInvoice(target);
                }
              : undefined
          }
          continueLabel="Continuar"
        />
      )}

      {/* =========================================================================
          CONTEXT MENU (CLICK DERECHO EN FILA DE FACTURA / PROFORMA)
          ========================================================================= */}
      {contextMenu && (
        <div 
          className="fixed z-50 bg-white border border-slate-200/90 rounded-2xl shadow-2xl py-1.5 w-64 text-slate-800 text-xs font-sans animate-in fade-in zoom-in-95 duration-100 divide-y divide-slate-100"
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-3.5 py-2 bg-slate-50/90 flex items-center justify-between">
            <div className="flex items-center gap-1.5 min-w-0">
              <FileText size={14} className="text-blue-600" />
              <span className="font-extrabold text-slate-900 truncate">
                FACTURA: {contextMenu.invoice.number}
              </span>
            </div>
            <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-full uppercase bg-blue-100 text-blue-800">
              Factura
            </span>
          </div>

          {/* Menu Items */}
          <div className="py-1">
              {/* OPCIONES DE FACTURA: Editar, Anular, Extraer datos, Validar, Dar pago */}
              <div className="space-y-0.5">
                {/* 0. Editar Factura */}
                {onEditInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMenu.invoice;
                      setContextMenu(null);
                      onEditInvoice(target);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-100 text-slate-900 flex items-center gap-2.5 transition cursor-pointer font-bold group"
                  >
                    <div className="p-1.5 bg-slate-900 text-white rounded-lg transition shrink-0">
                      <FileEdit size={15} />
                    </div>
                    <div>
                      <span className="block font-bold text-xs">Editar factura</span>
                      <span className="block text-[9.5px] text-slate-400 font-normal">Modificar líneas, precios, cliente o pago</span>
                    </div>
                  </button>
                )}

                {/* 1. Anular */}
                {canAnular && (
                  <button
                    type="button"
                    onClick={() => handleAnularFactura(contextMenu.invoice)}
                    disabled={contextMenu.invoice.status === 'reembolsada'}
                    className={`w-full text-left px-3.5 py-2 hover:bg-rose-50 flex items-center gap-2.5 transition cursor-pointer font-bold group ${
                      contextMenu.invoice.status === 'reembolsada' ? 'opacity-50 cursor-not-allowed' : 'text-slate-800 hover:text-rose-900'
                    }`}
                  >
                    <div className="p-1.5 bg-rose-100 text-rose-700 rounded-lg group-hover:bg-rose-600 group-hover:text-white transition shrink-0">
                      <XCircle size={15} />
                    </div>
                    <div>
                      <span className="block font-bold text-xs">Anular</span>
                      <span className="block text-[9.5px] text-slate-400 group-hover:text-rose-700 font-normal">Anula la venta y reingresa el stock</span>
                    </div>
                  </button>
                )}

                {/* 2. Extraer datos de factura */}
                {canCrearVenta && (
                  <button
                    type="button"
                    onClick={() => handleExtraerDatosFactura(contextMenu.invoice)}
                    className="w-full text-left px-3.5 py-2 hover:bg-indigo-50 text-slate-800 hover:text-indigo-900 flex items-center gap-2.5 transition cursor-pointer font-bold group"
                  >
                    <div className="p-1.5 bg-indigo-100 text-indigo-700 rounded-lg group-hover:bg-indigo-600 group-hover:text-white transition shrink-0">
                      <ArrowRightLeft size={15} />
                    </div>
                    <div>
                      <span className="block font-bold text-xs">Extraer datos de factura</span>
                      <span className="block text-[9.5px] text-slate-400 group-hover:text-indigo-700 font-normal">Manda a venta con consecutivo vigente</span>
                    </div>
                  </button>
                )}

                {/* 3. Validar */}
                {canCrearVenta && (
                  <button
                    type="button"
                    onClick={() => handleValidarFactura(contextMenu.invoice)}
                    className="w-full text-left px-3.5 py-2 hover:bg-emerald-50 text-slate-800 hover:text-emerald-900 flex items-center gap-2.5 transition cursor-pointer font-bold group"
                  >
                    <div className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg group-hover:bg-emerald-600 group-hover:text-white transition shrink-0">
                      <ShieldCheck size={15} />
                    </div>
                    <div>
                      <span className="block font-bold text-xs">Validar</span>
                      <span className="block text-[9.5px] text-slate-400 group-hover:text-emerald-700 font-normal">Marca como auditada y validada</span>
                    </div>
                  </button>
                )}

                {/* 4. Dar pago - Solo visible para facturas pendientes de pago */}
                {canDarPago && (contextMenu.invoice.paymentStatus === 'pendiente' || contextMenu.invoice.paymentStatus === 'pendiente_y_envio' || getInvoiceNetPaid(contextMenu.invoice) < contextMenu.invoice.total - 0.05) && contextMenu.invoice.status !== 'reembolsada' && contextMenu.invoice.status !== 'anulada' && (
                  <button
                    type="button"
                    onClick={() => handleOpenDarPago(contextMenu.invoice)}
                    className="w-full text-left px-3.5 py-2 hover:bg-blue-50 text-slate-800 hover:text-blue-900 flex items-center gap-2.5 transition cursor-pointer font-bold group"
                  >
                    <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition shrink-0">
                      <DollarSign size={15} />
                    </div>
                    <div>
                      <span className="block font-bold text-xs">Dar pago</span>
                      <span className="block text-[9.5px] text-slate-400 group-hover:text-blue-700 font-normal">Registrar abono o pago pendiente</span>
                    </div>
                  </button>
                )}
              </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: DAR PAGO A FACTURA
          ========================================================================= */}
      {paymentModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-slate-200">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <DollarSign size={18} className="text-emerald-400" />
                <span>Registrar Pago - Factura #{paymentModalInvoice.number}</span>
              </span>
              <button onClick={() => setPaymentModalInvoice(null)} className="text-slate-400 hover:text-white cursor-pointer font-mono text-xs">✕</button>
            </div>

            <form onSubmit={handleSubmitPayment} className="p-5 space-y-4">
              {/* Info Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-slate-600">
                  <span>Cliente:</span>
                  <strong className="text-slate-900">{paymentModalInvoice.client?.name || 'Cliente Varios'}</strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total Factura:</span>
                  <strong className="text-slate-900">${paymentModalInvoice.total.toFixed(2)}</strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Monto Pagado Previo:</span>
                  <strong className="text-emerald-700">C$ {getInvoiceNetPaid(paymentModalInvoice).toFixed(2)}</strong>
                </div>
                <div className="flex justify-between text-slate-800 pt-1.5 border-t border-slate-200 font-extrabold text-sm">
                  <span>Saldo Pendiente:</span>
                  <strong className="text-blue-700">C$ {Math.max(0, paymentModalInvoice.total - getInvoiceNetPaid(paymentModalInvoice)).toFixed(2)}</strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">Monto a Abonar / Pagar ($) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={paymentAmount || ''}
                  onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-base font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">Método de Pago</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-800 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                >
                  <option value="Efectivo">Efectivo</option>
                  <option value="Tarjeta de Crédito/Débito">Tarjeta de Crédito / Débito</option>
                  <option value="Transferencia Bancaria">Transferencia Bancaria</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Depósito">Depósito</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Nº Referencia / Voucher (Opcional)</label>
                <input
                  type="text"
                  placeholder="e.g. TR-998823 / V-1234"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Observaciones / Notas</label>
                <input
                  type="text"
                  placeholder="Comentario adicional del abono..."
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentModalInvoice(null)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  <CheckCircle size={15} />
                  <span>Aplicar Pago</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          TOAST NOTIFICATION BANNER
          ========================================================================= */}
      {toastMessage && (
        <div className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 text-xs font-semibold animate-in slide-in-from-bottom-5 duration-200 border ${
          toastType === 'error'
            ? 'bg-rose-950 text-white border-rose-700'
            : 'bg-slate-900 text-white border-slate-800'
        }`}>
          <div className={`p-1.5 rounded-xl ${toastType === 'error' ? 'bg-rose-500 text-white' : 'bg-emerald-500 text-slate-950'}`}>
            {toastType === 'error' ? <AlertTriangle size={16} /> : <CheckCircle size={16} />}
          </div>
          <span>{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} className="ml-2 text-slate-300 hover:text-white cursor-pointer font-mono">✕</button>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(invoiceToAnular)}
        title="Confirmar Anulación de Factura"
        message={invoiceToAnular?.message || ''}
        confirmLabel="Sí, Anular Factura"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={executeAnularInvoice}
        onCancel={() => setInvoiceToAnular(null)}
      />

      {siroReturnInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Devolución de Venta · {siroReturnInvoice.number}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cliente: {siroReturnInvoice.client?.name || 'Consumidor Final'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSiroReturnInvoice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitSiroReturn} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Estado del Producto Devuelto
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReturnCondition('sellable')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      returnCondition === 'sellable'
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold">Vendible</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Reingresa automáticamente al inventario disponible</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReturnCondition('damaged')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      returnCondition === 'damaged'
                        ? 'bg-rose-50 border-rose-500 text-rose-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold">Dañado / Pérdida</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Registra merma sin aumentar existencias vendibles</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Cantidades a Devolver
                </label>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-48 overflow-y-auto">
                  {(siroReturnInvoice.items || []).map((it) => {
                    const pid = String(it.productId || '');
                    const maxQty = Number(it.quantity || 0);
                    return (
                      <div key={pid || it.name} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-800 truncate">{it.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            Vendido: {maxQty} · C$ {Number(it.price || 0).toFixed(2)}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={maxQty}
                          step="1"
                          value={returnQuantities[pid] ?? 0}
                          onChange={(e) => {
                            const next = Math.max(0, Math.min(maxQty, Number(e.target.value || 0)));
                            setReturnQuantities((prev) => ({ ...prev, [pid]: next }));
                          }}
                          className="w-20 px-2 py-1 border border-slate-300 rounded-lg text-right font-mono font-bold text-slate-900"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Motivo de Devolución
                </label>
                <input
                  type="text"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder="Ej: Atomizador defectuoso, cambio de fragancia, empaque sellado..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {returnError && (
                <p className="text-xs font-semibold text-rose-600">{returnError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSiroReturnInvoice(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={returnSubmitting}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {returnSubmitting ? 'Procesando...' : 'Confirmar Devolución'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
