import React, { useState, useMemo, useEffect } from 'react';
import { 
  FileText, 
  Search, 
  Plus, 
  Calendar, 
  Truck, 
  ChevronRight, 
  Trash2, 
  X, 
  Check, 
  DollarSign, 
  AlertCircle, 
  Clock, 
  Printer, 
  CheckCircle2, 
  PackageCheck, 
  Building2, 
  User, 
  ArrowRight, 
  Copy, 
  Edit, 
  ExternalLink, 
  ShieldCheck, 
  Send,
  MapPin,
  Warehouse,
  Phone,
  CreditCard,
  Wallet,
  RefreshCw,
  Store,
  Sparkles
} from 'lucide-react';
import { PurchaseOrder, PurchaseOrderItem, PurchaseOrderStatus, Supplier, Product, Purchase } from '../types';

interface PurchaseOrdersViewProps {
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  products: Product[];
  onAddPurchaseOrder: (order: PurchaseOrder) => void;
  onUpdatePurchaseOrder: (order: PurchaseOrder) => void;
  onDeletePurchaseOrder: (orderId: string) => void;
  onConvertToPurchase: (order: PurchaseOrder, purchaseData: {
    invoiceNumber: string;
    paymentMethod: string;
    paymentStatus: 'pagado' | 'pendiente' | 'por_pagar';
    expirationDate?: string;
    notes?: string;
  }) => void;
  onViewPurchaseDetail?: (purchaseId: string) => void;
  onAddSupplier?: (supplier: Supplier) => void;
}

import { getSystemBranches, getSystemWarehouses, getSystemReceivers } from '../utils/systemOptions';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { validateSupplierForCredit } from '../utils/supplierCreditValidation';
import ConfirmDialog from './ConfirmDialog';

export default function PurchaseOrdersView({
  purchaseOrders,
  suppliers,
  products,
  onAddPurchaseOrder,
  onUpdatePurchaseOrder,
  onDeletePurchaseOrder,
  onConvertToPurchase,
  onViewPurchaseDetail,
  onAddSupplier
}: PurchaseOrdersViewProps) {
  const { can, canAny } = useUserPermissions();
  const canOrdenes = can('compras.ordenes');
  const canRecibir = can('compras.crear');
  const canEliminarOC = canAny(['compras.anular', 'compras.ordenes']);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [supplierFilter, setSupplierFilter] = useState<string>('todos');

  // Modal states
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrder | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrder | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [orderToReceive, setOrderToReceive] = useState<PurchaseOrder | null>(null);
  const [orderToDelete, setOrderToDelete] = useState<PurchaseOrder | null>(null);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 4000);
  };

  // Auto-generate consecutive order number
  const nextConsecutiveNumber = useMemo(() => {
    let maxNum = 0;
    purchaseOrders.forEach(o => {
      const match = o.orderNumber?.match(/(\d+)$/);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > maxNum) {
          maxNum = val;
        }
      }
    });
    const nextSeq = maxNum + 1;
    const year = new Date().getFullYear();
    return `OC-${year}-${String(nextSeq).padStart(4, '0')}`;
  }, [purchaseOrders]);

  // Form Fields State
  const [supplierMode, setSupplierMode] = useState<'registered' | 'manual'>('registered');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  
  // Manual Supplier State
  const [manualSupplierName, setManualSupplierName] = useState('');
  const [manualSupplierRuc, setManualSupplierRuc] = useState('');
  const [manualSupplierAddress, setManualSupplierAddress] = useState('');
  const [manualSupplierPhone, setManualSupplierPhone] = useState('');
  const [saveManualSupplierToDirectory, setSaveManualSupplierToDirectory] = useState(true);

  // Consecutive & Order Info
  const [orderNumber, setOrderNumber] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  
  // Opciones reales del sistema
  const branchOptions = useMemo(() => getSystemBranches(), [showFormModal]);
  const warehouseOptions = useMemo(() => getSystemWarehouses(products), [products, showFormModal]);
  const purchasingUsers = useMemo(() => getSystemReceivers(), [showFormModal]);

  // Logistics: Sucursal, Bodega, Dirección
  const [sucursal, setSucursal] = useState('');
  const [customSucursal, setCustomSucursal] = useState('');
  const [bodega, setBodega] = useState('');
  const [customBodega, setCustomBodega] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  // Commercial terms: Contado o Crédito
  const [paymentType, setPaymentType] = useState<'Contado' | 'Crédito'>('Contado');
  const [creditDays, setCreditDays] = useState<number>(30);
  const [paymentTerm, setPaymentTerm] = useState('Contado');

  // Purchasing Users
  const [buyerName, setBuyerName] = useState('');
  const [customBuyerName, setCustomBuyerName] = useState('');

  // Sincronizar selección inicial con opciones reales del sistema
  useEffect(() => {
    if (showFormModal) {
      if (!sucursal || !branchOptions.includes(sucursal)) {
        setSucursal(branchOptions[0] || 'Casa Matriz Managua');
      }
      if (!bodega || !warehouseOptions.includes(bodega)) {
        setBodega(warehouseOptions[0] || 'Bodega Principal');
      }
      if (!buyerName || !purchasingUsers.includes(buyerName)) {
        setBuyerName(purchasingUsers[0] || 'Usuario Administrador');
      }
    }
  }, [showFormModal, branchOptions, warehouseOptions, purchasingUsers]);

  // Status & Notes
  const [status, setStatus] = useState<PurchaseOrderStatus>('solicitada');
  const [notes, setNotes] = useState('');

  // Items builder state
  const [cartItems, setCartItems] = useState<{
    product: Product;
    quantity: number;
    customCost: number;
  }[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);

  // Receive / Convert Modal Form State
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [receivePaymentMethod, setReceivePaymentMethod] = useState<'Transferencia' | 'Efectivo' | 'Tarjeta' | 'Crédito' | 'Cheque'>('Transferencia');
  const [receivePaymentStatus, setReceivePaymentStatus] = useState<'pagado' | 'pendiente'>('pagado');
  const [receiveExpirationDate, setReceiveExpirationDate] = useState('');
  const [receiveNotes, setReceiveNotes] = useState('');

  // Statistics
  const stats = useMemo(() => {
    const totalAmount = purchaseOrders.reduce((acc, curr) => acc + curr.total, 0);
    const drafts = purchaseOrders.filter(o => o.status === 'borrador');
    const solicitadas = purchaseOrders.filter(o => o.status === 'solicitada');
    const aprobadas = purchaseOrders.filter(o => o.status === 'aprobada');
    const recibidas = purchaseOrders.filter(o => o.status === 'recibida' || (o.status as any) === 'recibida_total');

    return {
      totalOrders: purchaseOrders.length,
      totalAmount,
      draftsCount: drafts.length,
      draftsAmount: drafts.reduce((acc, curr) => acc + curr.total, 0),
      solicitadasCount: solicitadas.length,
      solicitadasAmount: solicitadas.reduce((acc, curr) => acc + curr.total, 0),
      aprobadasCount: aprobadas.length,
      aprobadasAmount: aprobadas.reduce((acc, curr) => acc + curr.total, 0),
      recibidasCount: recibidas.length,
      recibidasAmount: recibidas.reduce((acc, curr) => acc + curr.total, 0)
    };
  }, [purchaseOrders]);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return (Array.isArray(purchaseOrders) ? purchaseOrders : []).filter(order => {
      if (!order) return false;
      const matchesSearch =
        String(order.orderNumber || '').toLowerCase().includes(q) ||
        String(order.supplier?.name || '').toLowerCase().includes(q) ||
        String(order.supplier?.ruc || '').toLowerCase().includes(q) ||
        String(order.buyerName || '').toLowerCase().includes(q) ||
        String(order.sucursal || '').toLowerCase().includes(q) ||
        String(order.bodega || '').toLowerCase().includes(q) ||
        String(order.notes || '').toLowerCase().includes(q);

      const isReceived = order.status === 'recibida' || (order.status as any) === 'recibida_total';
      const matchesStatus = 
        statusFilter === 'todos' || 
        (statusFilter === 'recibida' ? isReceived : order.status === statusFilter);

      const matchesSupplier = supplierFilter === 'todos' || order.supplier?.id === supplierFilter;

      return matchesSearch && matchesStatus && matchesSupplier;
    });
  }, [purchaseOrders, searchQuery, statusFilter, supplierFilter]);

  // Filtered products for item selection
  const filteredProductsToAdd = useMemo(() => {
    if (!productSearch) return [];
    const q = productSearch.toLowerCase();
    return (Array.isArray(products) ? products : []).filter(p => 
      String(p?.name || '').toLowerCase().includes(q) || 
      String(p?.code || '').toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  // Selected registered supplier object
  const currentSelectedSupplier = useMemo(() => {
    return suppliers.find(s => s.id === selectedSupplierId) || suppliers[0];
  }, [suppliers, selectedSupplierId]);

  // Estimated Due Date based on order date and credit days
  const estimatedDueDate = useMemo(() => {
    if (paymentType !== 'Crédito' || !orderDate) return '';
    try {
      const d = new Date(orderDate);
      if (isNaN(d.getTime())) return '';
      d.setDate(d.getDate() + (Number(creditDays) || 0));
      return d.toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: '2-digit' });
    } catch {
      return '';
    }
  }, [paymentType, orderDate, creditDays]);

  // Totals of items in builder
  const builderTotals = useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;

    cartItems.forEach(item => {
      const lineSubtotal = item.quantity * item.customCost;
      const lineTax = lineSubtotal * ((item.product.taxRate || 0) / 100);
      subtotal += lineSubtotal;
      taxTotal += lineTax;
    });

    const total = subtotal + taxTotal;
    return { subtotal, taxTotal, total };
  }, [cartItems]);

  const orderSupplierCreditCheck = useMemo(() => {
    const selectedSup =
      supplierMode === 'registered'
        ? suppliers.find(s => s.id === selectedSupplierId) || null
        : null;
    return validateSupplierForCredit(supplierMode, selectedSup, {
      purchaseAmount: builderTotals.total
    });
  }, [supplierMode, suppliers, selectedSupplierId, builderTotals.total]);

  // Open Form to Create
  const handleOpenCreate = () => {
    setEditingOrder(null);
    
    // Supplier mode default
    if (suppliers.length > 0) {
      setSupplierMode('registered');
      setSelectedSupplierId(suppliers[0].id);
      const isCred = validateSupplierForCredit('registered', suppliers[0]).valid;
      setPaymentType(isCred ? 'Crédito' : 'Contado');
      setCreditDays(suppliers[0].diasCredito || 30);
      setPaymentTerm(isCred ? `Crédito ${suppliers[0].diasCredito || 30} días` : 'Contado');
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId('');
      setPaymentType('Contado');
      setCreditDays(30);
      setPaymentTerm('Contado');
    }

    setManualSupplierName('');
    setManualSupplierRuc('');
    setManualSupplierAddress('');
    setManualSupplierPhone('');
    setSaveManualSupplierToDirectory(true);

    // Automatic consecutive order number
    setOrderNumber(nextConsecutiveNumber);

    // Dates
    const today = new Date().toISOString().split('T')[0];
    setOrderDate(today);
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    setExpectedDeliveryDate(nextWeek.toISOString().split('T')[0]);

    // Logistics & Branch
    setSucursal(branchOptions[0] || 'Casa Matriz Managua');
    setCustomSucursal('');
    setBodega(warehouseOptions[0] || 'Bodega Principal');
    setCustomBodega('');
    setDeliveryAddress('');

    // Purchasing user
    setBuyerName(purchasingUsers[0] || 'Usuario Administrador');
    setCustomBuyerName('');

    // Status & Notes
    setStatus('solicitada');
    setNotes('');

    // Items
    setCartItems([]);
    setProductSearch('');
    setShowFormModal(true);
  };

  // Open Form to Edit
  const handleOpenEdit = (order: PurchaseOrder) => {
    setEditingOrder(order);

    // Supplier detection: registered vs manual
    const existing = suppliers.find(s => s.id === order.supplier.id);
    if (existing) {
      setSupplierMode('registered');
      setSelectedSupplierId(existing.id);
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId('');
      setManualSupplierName(order.supplier.name || '');
      setManualSupplierRuc(order.supplier.ruc || '');
      setManualSupplierAddress(order.supplier.address || '');
      setManualSupplierPhone(order.supplier.phone || '');
    }

    setOrderNumber(order.orderNumber);
    setOrderDate(order.date.split('T')[0]);
    setExpectedDeliveryDate(order.expectedDeliveryDate ? order.expectedDeliveryDate.split('T')[0] : '');

    // Sucursal & Bodega
    setSucursal(order.sucursal || branchOptions[0] || 'Casa Matriz Managua');
    setCustomSucursal('');

    setBodega(order.bodega || warehouseOptions[0] || 'Bodega Principal');
    setCustomBodega('');

    setDeliveryAddress(order.deliveryAddress || `${warehouseOptions[0] || 'Bodega Principal'} - ${branchOptions[0] || 'Casa Matriz'}`);

    // Payment condition
    const isCred = order.paymentType === 'Crédito' || order.paymentTerm?.toLowerCase().includes('crédito');
    setPaymentType(isCred ? 'Crédito' : 'Contado');
    setCreditDays(order.creditDays || (order.supplier.diasCredito || 30));
    setPaymentTerm(order.paymentTerm || (isCred ? `Crédito ${order.creditDays || 30} días` : 'Contado'));

    // Buyer
    setBuyerName(order.buyerName || purchasingUsers[0] || 'Usuario Administrador');
    setCustomBuyerName('');

    setStatus(order.status);
    setNotes(order.notes || '');

    // Convert items
    const loadedCart = order.items.map(it => {
      const prod = products.find(p => p.id === it.productId) || {
        id: it.productId,
        code: it.code,
        name: it.name,
        price: it.cost * 1.3,
        cost: it.cost,
        stock: 0,
        minStock: 5,
        category: 'General',
        taxRate: it.taxRate ?? 15
      };
      return {
        product: prod,
        quantity: it.quantity,
        customCost: it.cost
      };
    });
    setCartItems(loadedCart);
    setShowFormModal(true);
  };

  // Duplicate an order
  const handleDuplicate = (order: PurchaseOrder) => {
    setEditingOrder(null);

    const existing = suppliers.find(s => s.id === order.supplier.id);
    if (existing) {
      setSupplierMode('registered');
      setSelectedSupplierId(existing.id);
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId('');
      setManualSupplierName(order.supplier.name || '');
      setManualSupplierRuc(order.supplier.ruc || '');
      setManualSupplierAddress(order.supplier.address || '');
      setManualSupplierPhone(order.supplier.phone || '');
    }

    // New consecutive
    setOrderNumber(nextConsecutiveNumber);

    const today = new Date().toISOString().split('T')[0];
    setOrderDate(today);
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    setExpectedDeliveryDate(nextWeek.toISOString().split('T')[0]);

    setSucursal(order.sucursal || branchOptions[0] || 'Casa Matriz Managua');
    setBodega(order.bodega || warehouseOptions[0] || 'Bodega Principal');
    setDeliveryAddress(order.deliveryAddress || `${warehouseOptions[0] || 'Bodega Principal'} - ${branchOptions[0] || 'Casa Matriz'}`);

    const isCred = order.paymentType === 'Crédito' || order.paymentTerm?.toLowerCase().includes('crédito');
    setPaymentType(isCred ? 'Crédito' : 'Contado');
    setCreditDays(order.creditDays || 30);
    setPaymentTerm(isCred ? `Crédito ${order.creditDays || 30} días` : 'Contado');

    setBuyerName(order.buyerName || purchasingUsers[0] || 'Usuario Administrador');
    setStatus('borrador');
    setNotes(order.notes ? `Copia de ${order.orderNumber}: ${order.notes}` : `Copia de orden ${order.orderNumber}`);

    const loadedCart = order.items.map(it => {
      const prod = products.find(p => p.id === it.productId) || {
        id: it.productId,
        code: it.code,
        name: it.name,
        price: it.cost * 1.3,
        cost: it.cost,
        stock: 0,
        minStock: 5,
        category: 'General',
        taxRate: it.taxRate ?? 15
      };
      return {
        product: prod,
        quantity: it.quantity,
        customCost: it.cost
      };
    });
    setCartItems(loadedCart);
    setShowFormModal(true);
  };

  // Add Item to cart
  const handleAddItem = (prod: Product) => {
    const exists = cartItems.find(item => item.product.id === prod.id);
    if (exists) {
      setCartItems(cartItems.map(item => 
        item.product.id === prod.id 
          ? { ...item, quantity: item.quantity + 1 } 
          : item
      ));
    } else {
      setCartItems([...cartItems, {
        product: prod,
        quantity: 1,
        customCost: prod.cost || 0
      }]);
    }
    setProductSearch('');
    setShowProductDropdown(false);
  };

  // Update item
  const handleUpdateCartItem = (prodId: string, fields: { quantity?: number; customCost?: number }) => {
    setCartItems(cartItems.map(item => {
      if (item.product.id === prodId) {
        return {
          ...item,
          quantity: fields.quantity !== undefined ? Math.max(1, fields.quantity) : item.quantity,
          customCost: fields.customCost !== undefined ? Math.max(0, fields.customCost) : item.customCost
        };
      }
      return item;
    }));
  };

  // Delete item
  const handleDeleteCartItem = (prodId: string) => {
    setCartItems(cartItems.filter(item => item.product.id !== prodId));
  };

  // Submit Order Save/Update
  const handleSubmitOrder = (e: React.FormEvent, forcedStatus?: PurchaseOrderStatus) => {
    if (e) e.preventDefault();

    // 1. Supplier Resolution
    let finalSupplier: Supplier;

    if (supplierMode === 'registered') {
      if (!selectedSupplierId) {
        showToast('Por favor seleccione un proveedor registrado.', 'error');
        return;
      }
      const found = suppliers.find(s => s.id === selectedSupplierId);
      if (!found) {
        showToast('Proveedor seleccionado no es válido.', 'error');
        return;
      }
      finalSupplier = found;
    } else {
      // Manual entry validation
      if (!manualSupplierName.trim()) {
        showToast('Por favor ingrese el nombre del proveedor.', 'error');
        return;
      }
      if (!manualSupplierAddress.trim()) {
        showToast('Por favor ingrese la ubicación o dirección del proveedor.', 'error');
        return;
      }
      if (!manualSupplierPhone.trim()) {
        showToast('Por favor ingrese el número de teléfono del proveedor.', 'error');
        return;
      }

      if (paymentType === 'Crédito') {
        showToast('Para emitir una orden al CRÉDITO debe seleccionar un proveedor ya registrado y configurado para crédito.', 'error');
        return;
      }

      finalSupplier = {
        id: `sup-man-${Date.now()}`,
        name: manualSupplierName.trim(),
        ruc: manualSupplierRuc.trim() || 'S/N',
        phone: manualSupplierPhone.trim(),
        email: '',
        address: manualSupplierAddress.trim(),
        contactName: manualSupplierName.trim(),
        tipoCuenta: 'Contado',
        diasCredito: undefined
      };

      // Save to global directory if requested
      if (saveManualSupplierToDirectory && onAddSupplier) {
        onAddSupplier(finalSupplier);
      }
    }

    if (paymentType === 'Crédito') {
      const creditCheck = validateSupplierForCredit(
        supplierMode,
        supplierMode === 'registered' ? finalSupplier : null,
        { purchaseAmount: builderTotals.total }
      );
      if (!creditCheck.valid) {
        showToast(
          `${creditCheck.reasons[0]}${creditCheck.missingFields.length > 0 ? ` Falta: ${creditCheck.missingFields.join(', ')}.` : ''}`,
          'error'
        );
        return;
      }
    }

    // 2. Cart Items Validation
    if (cartItems.length === 0) {
      showToast('Debe agregar al menos un producto del catálogo a la orden de compra.', 'error');
      return;
    }

    const uncatalogedItems = cartItems.filter(it => !products.some(p => p.id === it.product.id));
    if (uncatalogedItems.length > 0) {
      showToast(
        `No se permiten productos no catalogados (${uncatalogedItems.map(i => i.product.name).join(', ')}). Regístrelos primero en el módulo de Inventario.`,
        'error'
      );
      return;
    }

    // 3. Resolve sucursal, bodega, and buyer
    const resolvedSucursal = sucursal === 'Otra (Especificar)' ? (customSucursal.trim() || 'Sucursal General') : sucursal;
    const resolvedBodega = bodega === 'Otra (Especificar)' ? (customBodega.trim() || 'Bodega Central') : bodega;
    const resolvedBuyer = buyerName === 'Otro (Especificar)' ? (customBuyerName.trim() || 'Dpto. de Compras') : buyerName;
    const resolvedTerm = paymentType === 'Crédito' ? `Crédito ${creditDays} días` : 'Contado';
    const finalStatus: PurchaseOrderStatus = forcedStatus || status;

    const itemsPayload: PurchaseOrderItem[] = cartItems.map(item => {
      const sub = item.quantity * item.customCost;
      return {
        productId: item.product.id,
        code: item.product.code,
        name: item.product.name,
        quantity: item.quantity,
        cost: item.customCost,
        taxRate: item.product.taxRate ?? 15,
        subtotal: sub,
        receivedQuantity: 0
      };
    });

    if (editingOrder) {
      const updated: PurchaseOrder = {
        ...editingOrder,
        orderNumber: orderNumber.trim() || editingOrder.orderNumber,
        date: orderDate ? new Date(orderDate).toISOString() : editingOrder.date,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        supplier: finalSupplier,
        items: itemsPayload,
        subtotal: builderTotals.subtotal,
        taxTotal: builderTotals.taxTotal,
        total: builderTotals.total,
        status: finalStatus,
        paymentType,
        creditDays: paymentType === 'Crédito' ? creditDays : undefined,
        paymentTerm: resolvedTerm,
        sucursal: resolvedSucursal,
        bodega: resolvedBodega,
        deliveryAddress: deliveryAddress.trim() || `${resolvedBodega} - ${resolvedSucursal}`,
        buyerName: resolvedBuyer,
        notes: notes.trim()
      };
      onUpdatePurchaseOrder(updated);
    } else {
      const newOrder: PurchaseOrder = {
        id: `po-${Date.now()}`,
        orderNumber: orderNumber.trim() || nextConsecutiveNumber,
        date: orderDate ? new Date(orderDate).toISOString() : new Date().toISOString(),
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        supplier: finalSupplier,
        items: itemsPayload,
        subtotal: builderTotals.subtotal,
        taxTotal: builderTotals.taxTotal,
        total: builderTotals.total,
        status: finalStatus,
        paymentType,
        creditDays: paymentType === 'Crédito' ? creditDays : undefined,
        paymentTerm: resolvedTerm,
        sucursal: resolvedSucursal,
        bodega: resolvedBodega,
        deliveryAddress: deliveryAddress.trim() || `${resolvedBodega} - ${resolvedSucursal}`,
        buyerName: resolvedBuyer,
        notes: notes.trim()
      };
      onAddPurchaseOrder(newOrder);
    }

    setShowFormModal(false);
  };

  // Quick Status Transition
  const handleQuickStatusChange = (order: PurchaseOrder, newStatus: PurchaseOrderStatus) => {
    const updated: PurchaseOrder = {
      ...order,
      status: newStatus
    };
    onUpdatePurchaseOrder(updated);
  };

  // Open Receive / Convert Modal
  const handleOpenReceiveModal = (order: PurchaseOrder) => {
    setOrderToReceive(order);
    setSupplierInvoiceNumber(`FP-${order.supplier.ruc?.slice(-4) || '2026'}-${order.orderNumber.replace('OC-', '')}`);
    const isCredit = order.paymentType === 'Crédito' || order.paymentTerm?.toLowerCase().includes('crédito');
    setReceivePaymentMethod(isCredit ? 'Crédito' : 'Transferencia');
    setReceivePaymentStatus(isCredit ? 'pendiente' : 'pagado');
    const days = order.creditDays || order.supplier.diasCredito || 30;
    const defaultExp = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    setReceiveExpirationDate(defaultExp);
    setReceiveNotes(`Recepción de mercancía correspondiente a la Orden de Compra ${order.orderNumber}.`);
    setShowReceiveModal(true);
  };

  // Confirm Receipt and Convert to Purchase
  const handleConfirmReceive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderToReceive) return;

    if (!supplierInvoiceNumber.trim()) {
      showToast('Por favor ingrese el número de factura o remisión del proveedor.', 'error');
      return;
    }

    onConvertToPurchase(orderToReceive, {
      invoiceNumber: supplierInvoiceNumber.trim(),
      paymentMethod: receivePaymentMethod,
      paymentStatus:
        receivePaymentMethod === 'Crédito'
          ? 'pendiente'
          : receivePaymentStatus === 'pagado'
            ? 'pagado'
            : 'por_pagar',
      expirationDate: receivePaymentMethod === 'Crédito' ? receiveExpirationDate : undefined,
      notes: receiveNotes
    });

    setShowReceiveModal(false);
    setOrderToReceive(null);
  };

  // Print Order document
  const handleTriggerPrint = () => {
    window.print();
  };

  // Helpers for Status Badges
  const getStatusBadge = (st: PurchaseOrderStatus | string) => {
    switch (st) {
      case 'borrador':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-slate-100 text-slate-600 border border-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
            Borrador
          </span>
        );
      case 'solicitada':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
            Solicitada
          </span>
        );
      case 'aprobada':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Aprobada
          </span>
        );
      case 'recibida':
      case 'recibida_total':
      case 'recibida_parcial':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 size={11} className="text-emerald-600" />
            Recibida
          </span>
        );
      default:
        return <span className="text-xs text-slate-500">{st}</span>;
    }
  };

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-2.5">
      
      {/* 1. COMPACT TOP STATS / KPIS FOR PURCHASE ORDERS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
        <div 
          onClick={() => setStatusFilter('todos')}
          className={`bg-white border rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2 cursor-pointer transition ${
            statusFilter === 'todos' ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Total Órdenes</span>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-lg font-extrabold text-slate-800 leading-tight">{stats.totalOrders}</span>
              <span className="text-[10.5px] text-slate-400 font-mono truncate">
                C$ {stats.totalAmount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
          <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
            <FileText size={16} />
          </div>
        </div>

        <div 
          onClick={() => setStatusFilter('solicitada')}
          className={`bg-white border rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2 cursor-pointer transition ${
            statusFilter === 'solicitada' ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Solicitadas</span>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-lg font-extrabold text-blue-600 leading-tight">{stats.solicitadasCount}</span>
              <span className="text-[10.5px] text-blue-600 font-mono truncate">
                C$ {stats.solicitadasAmount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
          <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
            <Clock size={16} />
          </div>
        </div>

        <div 
          onClick={() => setStatusFilter('aprobada')}
          className={`bg-white border rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2 cursor-pointer transition ${
            statusFilter === 'aprobada' ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Aprobadas</span>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-lg font-extrabold text-amber-600 leading-tight">{stats.aprobadasCount}</span>
              <span className="text-[10.5px] text-amber-600 font-mono truncate">
                C$ {stats.aprobadasAmount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
          <div className="p-2 bg-amber-50 text-amber-500 rounded-lg shrink-0">
            <ShieldCheck size={16} />
          </div>
        </div>

        <div 
          onClick={() => setStatusFilter('recibida')}
          className={`bg-white border rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2 cursor-pointer transition ${
            statusFilter === 'recibida' ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="min-w-0">
            <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Recibidas</span>
            <div className="flex items-baseline gap-2">
              <span className="text-base sm:text-lg font-extrabold text-emerald-600 leading-tight">{stats.recibidasCount}</span>
              <span className="text-[10.5px] text-emerald-600 font-mono truncate">
                C$ {stats.recibidasAmount.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
          <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
            <PackageCheck size={16} />
          </div>
        </div>
      </div>

      {/* 2. UNIFIED TOOLBAR + PURCHASE ORDERS TABLE */}
      <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs min-h-[260px] md:min-h-[420px]">
        <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/40 space-y-2 shrink-0">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2">
            {/* Search bar */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                placeholder="Buscar por N° OC, proveedor, RUC, comprador o notas..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850"
              />
              {searchQuery && (
                <button 
                  type="button" 
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Supplier filter + Create Button */}
            <div className="flex items-center gap-2">
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="todos">Todos los Proveedores</option>
                {suppliers.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>

              {canOrdenes && (
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs shrink-0"
                >
                  <Plus size={14} />
                  <span>Nueva Orden de Compra</span>
                </button>
              )}
            </div>
          </div>

          {/* Status filter chips */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Estado:</span>
            {[
              { id: 'todos', label: 'Todos', count: purchaseOrders.length },
              { id: 'borrador', label: 'Borradores', count: stats.draftsCount },
              { id: 'solicitada', label: 'Solicitadas', count: stats.solicitadasCount },
              { id: 'aprobada', label: 'Aprobadas', count: stats.aprobadasCount },
              { id: 'recibida', label: 'Recibidas', count: stats.recibidasCount }
            ].map(chip => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`px-2.5 py-0.5 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer text-[11px] shrink-0 ${
                  statusFilter === chip.id
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 hover:bg-slate-100 text-slate-600'
                }`}
              >
                <span>{chip.label}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${
                  statusFilter === chip.id ? 'bg-blue-800 text-blue-100' : 'bg-slate-100 text-slate-700'
                }`}>
                  {chip.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-slate-500 font-mono text-[9.5px] uppercase font-bold tracking-wider">
                <th className="py-2 px-3.5 font-semibold">N° Orden</th>
                <th className="py-2 px-3.5 font-semibold">Fecha Emisión / Entrega</th>
                <th className="py-2 px-3.5 font-semibold">Proveedor</th>
                <th className="py-2 px-3.5 font-semibold text-center">Ítems</th>
                <th className="py-2 px-3.5 font-semibold">Condición Pago</th>
                <th className="py-2 px-3.5 font-semibold">Estado</th>
                <th className="py-2 px-3.5 font-semibold text-right">Total (C$)</th>
                <th className="py-2 px-3.5 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-24 text-center">
                    <div className="flex flex-col items-center justify-center text-slate-400 space-y-2">
                      <FileText size={32} className="text-slate-300" />
                      <span className="font-semibold text-slate-600 text-xs">No se encontraron órdenes de compra</span>
                      <p className="text-[11px] text-slate-400 max-w-sm">
                        {searchQuery || statusFilter !== 'todos' || supplierFilter !== 'todos'
                          ? 'Intente modificar los filtros o el término de búsqueda.'
                          : 'Comience creando una nueva orden de compra formal para gestionar el aprovisionamiento de stock.'}
                      </p>
                      {purchaseOrders.length === 0 && canOrdenes && (
                        <button
                          type="button"
                          onClick={handleOpenCreate}
                          className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <Plus size={14} />
                          <span>Crear Primera Orden de Compra</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map(order => {
                  const isReceived = order.status === 'recibida' || (order.status as any) === 'recibida_total';

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* N° Orden */}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => { setSelectedOrder(order); setShowDetailModal(true); }}
                          className="font-mono font-bold text-blue-600 hover:text-blue-800 transition flex items-center gap-1 text-left cursor-pointer"
                        >
                          <span>{order.orderNumber}</span>
                          <ExternalLink size={11} className="text-blue-400" />
                        </button>
                        {order.buyerName && (
                          <span className="text-[10px] text-slate-400 block truncate max-w-[120px]">
                            {order.buyerName}
                          </span>
                        )}
                      </td>

                      {/* Fechas */}
                      <td className="py-3.5 px-4 text-slate-600">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Calendar size={12} className="text-slate-400" />
                          <span>{new Date(order.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: '2-digit' })}</span>
                        </div>
                        {order.expectedDeliveryDate && (
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5 font-mono">
                            <Clock size={10} className="text-amber-500" />
                            <span>Entrega: {new Date(order.expectedDeliveryDate).toLocaleDateString('es-ES', { month: 'short', day: '2-digit' })}</span>
                          </div>
                        )}
                      </td>

                      {/* Proveedor */}
                      <td className="py-3.5 px-4">
                        <div>
                          <span className="font-bold text-slate-800 block truncate max-w-[200px]">{order.supplier.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono">RUC: {order.supplier.ruc || 'S/N'}</span>
                        </div>
                      </td>

                      {/* Cantidad Ítems */}
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-block px-2 py-0.5 bg-slate-100 text-slate-700 rounded-lg font-bold font-mono text-[10.5px]">
                          {order.items.reduce((acc, i) => acc + i.quantity, 0)} uds ({order.items.length})
                        </span>
                      </td>

                      {/* Condición de Pago & Destino */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            order.paymentType === 'Crédito' || order.paymentTerm?.toLowerCase().includes('crédito')
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}>
                            {order.paymentType || (order.paymentTerm?.toLowerCase().includes('crédito') ? 'Crédito' : 'Contado')}
                          </span>
                          {(order.creditDays || (order.paymentTerm?.match(/(\d+)\s*días/i)?.[1])) && (
                            <span className="text-[10px] text-slate-500 font-mono font-bold">
                              {order.creditDays || order.paymentTerm?.match(/(\d+)\s*días/i)?.[1]}d
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[150px] mt-0.5" title={order.deliveryAddress || `${order.bodega || ''} - ${order.sucursal || ''}`}>
                          {order.sucursal ? order.sucursal : (order.deliveryAddress || 'Bodega Principal')}
                        </div>
                      </td>

                      {/* Estado */}
                      <td className="py-3.5 px-4">
                        {getStatusBadge(order.status)}
                      </td>

                      {/* Total */}
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-800">
                        C$ {order.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>

                      {/* Acciones */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          
                          {/* Transición rápida: Borrador -> Solicitada */}
                          {order.status === 'borrador' && canOrdenes && (
                            <button
                              type="button"
                              onClick={() => handleQuickStatusChange(order, 'solicitada')}
                              title="Enviar / Pasar a Solicitada"
                              className="px-2 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-xl font-bold text-[10px] transition flex items-center gap-1 cursor-pointer"
                            >
                              <Send size={11} />
                              <span className="hidden sm:inline">Solicitar</span>
                            </button>
                          )}

                          {/* Transición rápida: Solicitada -> Aprobada */}
                          {order.status === 'solicitada' && canOrdenes && (
                            <button
                              type="button"
                              onClick={() => handleQuickStatusChange(order, 'aprobada')}
                              title="Aprobar Orden de Compra"
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 rounded-xl font-bold text-[10px] transition flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck size={11} />
                              <span className="hidden sm:inline">Aprobar</span>
                            </button>
                          )}

                          {/* Botón Recepcionar / Convertir a Compra */}
                          {!isReceived && canRecibir && (
                            <button
                              type="button"
                              onClick={() => handleOpenReceiveModal(order)}
                              title="Recibir Mercancía y Convertir en Factura de Compra"
                              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded-xl font-bold text-[10.5px] transition flex items-center gap-1 cursor-pointer shadow-3xs"
                            >
                              <PackageCheck size={12} className="text-emerald-600" />
                              <span className="hidden sm:inline">Recibir</span>
                            </button>
                          )}

                          {/* Si ya está recibida, mostrar enlace a la compra */}
                          {isReceived && order.linkedPurchaseId && onViewPurchaseDetail && (
                            <button
                              type="button"
                              onClick={() => onViewPurchaseDetail(order.linkedPurchaseId!)}
                              title="Ver Factura de Compra Generada"
                              className="px-2 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-xl font-bold text-[10px] transition flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 size={11} />
                              <span>Facturada</span>
                            </button>
                          )}

                          {/* Botón Imprimir / PDF */}
                          <button
                            type="button"
                            onClick={() => { setSelectedOrder(order); setShowPrintModal(true); }}
                            title="Imprimir Orden de Compra"
                            className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
                          >
                            <Printer size={13} />
                          </button>

                          {/* Botón Ver Detalle */}
                          <button
                            type="button"
                            onClick={() => { setSelectedOrder(order); setShowDetailModal(true); }}
                            title="Ver Detalle Completo"
                            className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
                          >
                            <ChevronRight size={13} />
                          </button>

                          {/* Botón Editar (si no está recibida) */}
                          {!isReceived && canOrdenes && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(order)}
                              title="Editar Orden"
                              className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
                            >
                              <Edit size={13} />
                            </button>
                          )}

                          {/* Botón Duplicar */}
                          {canOrdenes && (
                            <button
                              type="button"
                              onClick={() => handleDuplicate(order)}
                              title="Duplicar Orden"
                              className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-500 rounded-xl transition cursor-pointer"
                            >
                              <Copy size={13} />
                            </button>
                          )}

                          {/* Botón Eliminar */}
                          {!isReceived && canEliminarOC && (
                            <button
                              type="button"
                              onClick={() => setOrderToDelete(order)}
                              title="Eliminar Orden"
                              className="p-1.5 bg-slate-50 hover:bg-rose-50 hover:text-rose-600 border border-slate-200 text-slate-400 rounded-xl transition cursor-pointer"
                            >
                              <Trash2 size={13} />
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
      </div>

      {/* =========================================================================
          MODAL 1: CREAR / EDITAR ORDEN DE COMPRA (DISEÑO MEJORADO Y PROFESIONAL)
          ========================================================================= */}
      {showFormModal && (
        <div className="fixed inset-0 bg-slate-950/70 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-6xl w-full border border-slate-200 shadow-2xl flex flex-col h-[94vh] max-h-[96vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            {/* 1. MODAL TOP HEADER */}
            <div className="bg-slate-900 text-white px-5 sm:px-7 py-3.5 sm:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-2xl shrink-0">
                  <FileText size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-white text-base tracking-tight font-sans">
                      {editingOrder ? `Editar Orden de Compra: ${editingOrder.orderNumber}` : 'Nueva Orden de Compra (OC)'}
                    </h3>
                    <span className="text-[10px] font-mono uppercase bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full font-bold">
                      Requisición Mercantil
                    </span>
                  </div>
                  <p className="text-[11.5px] text-slate-400 mt-0.5">
                    Solicitud formal de aprovisionamiento de inventario a proveedores antes de recepción y pago
                  </p>
                </div>
              </div>

              {/* Right side of header: Consecutive indicator, status & close */}
              <div className="flex items-center gap-2.5 self-end sm:self-auto">
                {/* Consecutivo badge */}
                <div className="bg-slate-800 border border-slate-700/80 rounded-xl px-3 py-1 flex items-center gap-2">
                  <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">N° Orden:</span>
                  <span className="font-mono font-black text-emerald-400 text-xs sm:text-sm tracking-wide">
                    {orderNumber || nextConsecutiveNumber}
                  </span>
                  {!editingOrder && (
                    <button
                      type="button"
                      onClick={() => setOrderNumber(nextConsecutiveNumber)}
                      title="Recalcular consecutivo automático"
                      className="p-1 text-slate-400 hover:text-emerald-400 hover:bg-slate-700 rounded-lg transition cursor-pointer"
                    >
                      <RefreshCw size={11} />
                    </button>
                  )}
                </div>

                {/* Quick Status selector */}
                <div className="flex items-center bg-slate-800 border border-slate-700 rounded-xl px-2 py-1">
                  <span className="text-[10px] text-slate-400 font-semibold mr-1.5 hidden md:inline">Estado:</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as PurchaseOrderStatus)}
                    className="bg-transparent text-white font-bold text-xs focus:outline-none cursor-pointer"
                  >
                    <option value="borrador" className="bg-slate-900 text-slate-200">Borrador</option>
                    <option value="solicitada" className="bg-slate-900 text-blue-300">Solicitada</option>
                    <option value="aprobada" className="bg-slate-900 text-amber-300">Aprobada</option>
                    <option value="recibida" className="bg-slate-900 text-emerald-300">Recibida</option>
                  </select>
                </div>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
                  title="Cerrar modal"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* 2. MODAL FORM BODY */}
            <form onSubmit={handleSubmitOrder} className="flex-1 overflow-y-auto flex flex-col lg:flex-row min-h-0 bg-slate-100/40">
              
              {/* =====================================================================
                  LEFT PANEL (46% width): PROVEEDOR, LOGÍSTICA, FECHAS & CONDICIONES
                  ===================================================================== */}
              <div className="w-full lg:w-[46%] p-4 sm:p-5 lg:p-6 space-y-4 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70 overflow-y-auto">
                
                {/* -------------------------------------------------------------
                    SECCIÓN 1: PROVEEDOR (REGISTRADO O INGRESO MANUAL)
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <Building2 size={13} className="text-blue-600" />
                      <span>Proveedor Abastecedor *</span>
                    </label>

                    {/* Mode selector pills */}
                    <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-[10.5px]">
                      <button
                        type="button"
                        onClick={() => {
                          setSupplierMode('registered');
                          if (suppliers.length > 0 && !selectedSupplierId) {
                            setSelectedSupplierId(suppliers[0].id);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                          supplierMode === 'registered'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Store size={11} />
                        <span>Registrado</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSupplierMode('manual');
                          if (paymentType === 'Crédito') {
                            setPaymentType('Contado');
                            setPaymentTerm('Contado');
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                          supplierMode === 'manual'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Edit size={11} />
                        <span>Ingreso Manual</span>
                      </button>
                    </div>
                  </div>

                  {/* MODE 1: PROVEEDOR REGISTRADO */}
                  {supplierMode === 'registered' ? (
                    suppliers.length === 0 ? (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
                        <div className="font-bold flex items-center gap-1">
                          <AlertCircle size={13} className="text-amber-600" />
                          <span>No hay proveedores guardados en el directorio</span>
                        </div>
                        <p className="text-[11px] text-amber-700">
                          Utilice la opción <strong>"Ingreso Manual"</strong> para órdenes al contado, o registre primero el proveedor en <strong>Proveedores</strong> para crédito.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <select
                          value={selectedSupplierId}
                          onChange={(e) => {
                            const supId = e.target.value;
                            setSelectedSupplierId(supId);
                            const found = suppliers.find(s => s.id === supId);
                            if (found) {
                              const isCred = validateSupplierForCredit('registered', found).valid;
                              setPaymentType(isCred ? 'Crédito' : 'Contado');
                              if (isCred && found.diasCredito) {
                                setCreditDays(found.diasCredito);
                                setPaymentTerm(`Crédito ${found.diasCredito} días`);
                              } else {
                                setPaymentTerm('Contado');
                              }
                            }
                          }}
                          required
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850 font-bold cursor-pointer"
                        >
                          {suppliers.map(s => (
                            <option key={s.id} value={s.id}>
                              {s.name} — RUC: {s.ruc || 'S/N'} {s.tipoCuenta === 'Crédito' ? `(Crédito ${s.diasCredito || 30}d)` : '(Contado)'}
                            </option>
                          ))}
                        </select>

                        {/* Supplier Info Summary Card */}
                        {currentSelectedSupplier && (
                          <div className="p-3 bg-blue-50/60 border border-blue-100 rounded-xl text-xs space-y-1 text-slate-700">
                            <div className="flex items-center justify-between font-bold text-slate-850">
                              <span className="truncate">{currentSelectedSupplier.name}</span>
                              <span className="font-mono text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded-md shrink-0">
                                RUC: {currentSelectedSupplier.ruc || 'Sin RUC'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 flex items-center gap-1 truncate">
                              <MapPin size={11} className="text-blue-500 shrink-0" />
                              <span className="truncate">{currentSelectedSupplier.address || 'Ubicación no especificada'}</span>
                            </div>
                            <div className="text-[11px] text-slate-600 flex items-center gap-1">
                              <Phone size={11} className="text-blue-500 shrink-0" />
                              <span>{currentSelectedSupplier.phone || 'Sin teléfono'} • Contacto: {currentSelectedSupplier.contactName || 'Ventas'}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  ) : (
                    /* MODE 2: INGRESO MANUAL DE PROVEEDOR */
                    <div className="space-y-2.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Nombre o Razón Social del Proveedor *
                        </label>
                        <div className="relative">
                          <Building2 size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                          <input
                            type="text"
                            required
                            placeholder="Ej. Importaciones & Suministros Managua S.A."
                            value={manualSupplierName}
                            onChange={(e) => setManualSupplierName(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            RUC / Cédula / Identificación
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. J0310000123456"
                            value={manualSupplierRuc}
                            onChange={(e) => setManualSupplierRuc(e.target.value)}
                            className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Número de Contacto / Teléfono *
                          </label>
                          <div className="relative">
                            <Phone size={12} className="absolute left-2.5 top-2.5 text-slate-400" />
                            <input
                              type="text"
                              required
                              placeholder="Ej. +505 2244-5566 / 8899-0011"
                              value={manualSupplierPhone}
                              onChange={(e) => setManualSupplierPhone(e.target.value)}
                              className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Ubicación / Dirección del Proveedor *
                        </label>
                        <div className="relative">
                          <MapPin size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                          <input
                            type="text"
                            required
                            placeholder="Ej. Km 5.5 Carretera Norte, Managua, Edificio Central"
                            value={manualSupplierAddress}
                            onChange={(e) => setManualSupplierAddress(e.target.value)}
                            className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                          />
                        </div>
                      </div>

                      {/* Checkbox: Guardar en el directorio */}
                      <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={saveManualSupplierToDirectory}
                          onChange={(e) => setSaveManualSupplierToDirectory(e.target.checked)}
                          className="w-4 h-4 text-blue-600 rounded-md border-slate-300 focus:ring-blue-500 cursor-pointer"
                        />
                        <span className="text-[11px] font-semibold text-slate-700">
                          Guardar automáticamente este proveedor en mi directorio permanente
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {/* -------------------------------------------------------------
                    SECCIÓN 2: SUCURSAL, BODEGA & DIRECCIÓN DE ENTREGA
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-3">
                  <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Truck size={13} className="text-emerald-600" />
                    <span>Destino & Logística de Recepción</span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* SUCURSAL */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Store size={11} className="text-slate-400" />
                        <span>Sucursal *</span>
                      </label>
                      <select
                        value={sucursal}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSucursal(val);
                          setDeliveryAddress(`${bodega} - ${val}`);
                        }}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-semibold cursor-pointer"
                      >
                        {branchOptions.map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>

                    {/* BODEGA */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                        <Warehouse size={11} className="text-slate-400" />
                        <span>Bodega *</span>
                      </label>
                      <select
                        value={bodega}
                        onChange={(e) => {
                          const val = e.target.value;
                          setBodega(val);
                          setDeliveryAddress(`${val} - ${sucursal}`);
                        }}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-semibold cursor-pointer"
                      >
                        {warehouseOptions.map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* DIRECCIÓN */}
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1">
                      <MapPin size={11} className="text-slate-400" />
                      <span>Dirección Física de Entrega *</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Bodega Principal - Km 4.5 Carretera Norte, Almacén General"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                    />
                  </div>
                </div>

                {/* -------------------------------------------------------------
                    SECCIÓN 3: FECHAS (CRONOGRAMA DE PEDIDO)
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-3">
                  <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar size={13} className="text-purple-600" />
                    <span>Fechas de la Orden</span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* FECHA SOLICITADA */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Fecha Solicitada *
                      </label>
                      <input
                        type="date"
                        required
                        value={orderDate}
                        onChange={(e) => setOrderDate(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono font-bold"
                      />
                    </div>

                    {/* FECHA ENTREGA PROMETIDA */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Fecha Entrega Prometida
                      </label>
                      <input
                        type="date"
                        value={expectedDeliveryDate}
                        onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* -------------------------------------------------------------
                    SECCIÓN 4: CONDICIÓN COMERCIAL: CONTADO O CRÉDITO & DÍAS
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-3">
                  <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <CreditCard size={13} className="text-amber-600" />
                    <span>Condición Comercial & Términos de Pago *</span>
                  </label>

                  {/* TIPO: CONTADO O CRÉDITO */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentType('Contado');
                        setPaymentTerm('Contado');
                      }}
                      className={`p-2 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentType === 'Contado'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-800 ring-1 ring-emerald-500 shadow-xs'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <Wallet size={14} className={paymentType === 'Contado' ? 'text-emerald-600' : 'text-slate-400'} />
                      <span>CONTADO</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!orderSupplierCreditCheck.valid) {
                          showToast(
                            `${orderSupplierCreditCheck.reasons[0]}${orderSupplierCreditCheck.missingFields.length > 0 ? ` Falta: ${orderSupplierCreditCheck.missingFields.join(', ')}.` : ''}`,
                            'error'
                          );
                          return;
                        }
                        setPaymentType('Crédito');
                        const days = currentSelectedSupplier?.diasCredito || creditDays;
                        setCreditDays(days);
                        setPaymentTerm(`Crédito ${days} días`);
                      }}
                      title={
                        orderSupplierCreditCheck.valid
                          ? 'Seleccionar condición de crédito'
                          : orderSupplierCreditCheck.reasons[0]
                      }
                      className={`p-2 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentType === 'Crédito'
                          ? 'bg-blue-50 border-blue-500 text-blue-800 ring-1 ring-blue-500 shadow-xs'
                          : orderSupplierCreditCheck.valid
                            ? 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            : 'bg-slate-100/80 border-amber-300 text-slate-500 hover:bg-amber-50/70'
                      }`}
                    >
                      {orderSupplierCreditCheck.valid ? (
                        <CreditCard size={14} className={paymentType === 'Crédito' ? 'text-blue-600' : 'text-slate-400'} />
                      ) : (
                        <AlertCircle size={14} className="text-amber-600" />
                      )}
                      <span>CRÉDITO</span>
                      {!orderSupplierCreditCheck.valid && (
                        <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-md">
                          No habilitado
                        </span>
                      )}
                    </button>
                  </div>

                  {!orderSupplierCreditCheck.valid && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-start gap-2">
                      <AlertCircle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Crédito restringido:</strong> {orderSupplierCreditCheck.reasons[0]}
                        {orderSupplierCreditCheck.missingFields.length > 0 && (
                          <span className="block mt-0.5 text-[10.5px] text-amber-700">
                            Falta configurar: {orderSupplierCreditCheck.missingFields.join(', ')}.
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TÉRMINOS DE PAGO: DÍAS DE CRÉDITO */}
                  {paymentType === 'Crédito' ? (
                    <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-blue-900 uppercase tracking-wider">
                          Días de Crédito Acordados *
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="1"
                            max="365"
                            required
                            value={creditDays}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value) || 1);
                              setCreditDays(val);
                              setPaymentTerm(`Crédito ${val} días`);
                            }}
                            className="w-20 px-2 py-1 bg-white border border-blue-300 rounded-lg text-xs font-bold text-center font-mono focus:outline-none"
                          />
                          <span className="text-xs text-blue-700 font-semibold">días</span>
                        </div>
                      </div>

                      {/* Quick days selector pills */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[9.5px] text-blue-600 font-medium">Accesos rápidos:</span>
                        {[15, 30, 45, 60, 90].map(days => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => {
                              setCreditDays(days);
                              setPaymentTerm(`Crédito ${days} días`);
                            }}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer ${
                              creditDays === days
                                ? 'bg-blue-600 text-white'
                                : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-100'
                            }`}
                          >
                            {days}d
                          </button>
                        ))}
                      </div>

                      {/* Estimated Due Date */}
                      {estimatedDueDate && (
                        <div className="text-[11px] text-blue-800 font-medium flex items-center justify-between border-t border-blue-200/60 pt-1.5">
                          <span>Fecha Estimada de Vencimiento:</span>
                          <span className="font-mono font-bold text-blue-900">{estimatedDueDate}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-100 text-[11px] text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                      <span>Pago Inmediato: Cancelación contra entrega de mercancía o transferencia previa.</span>
                    </div>
                  )}
                </div>

                {/* -------------------------------------------------------------
                    SECCIÓN 5: SOLICITADO POR (USUARIOS DE COMPRAS)
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-2">
                  <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <User size={13} className="text-slate-600" />
                    <span>Solicitado Por (Usuarios de Compras) *</span>
                  </label>

                  <select
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-semibold cursor-pointer"
                  >
                    {purchasingUsers.map(user => (
                      <option key={user} value={user}>{user}</option>
                    ))}
                  </select>
                </div>

                {/* -------------------------------------------------------------
                    SECCIÓN 6: OBSERVACIONES / CONDICIONES AL PROVEEDOR
                    ------------------------------------------------------------- */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-1.5">
                  <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider block">
                    Observaciones & Términos Especiales
                  </label>
                  <textarea
                    placeholder="Instrucciones de empaque, referencia de cotización, horario de recepción de bodega..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 resize-none"
                  />
                </div>

              </div>

              {/* =====================================================================
                  RIGHT PANEL (54% width): CONSTRUCTOR DE ÍTEMS Y TOTALES
                  ===================================================================== */}
              <div className="flex-1 p-4 sm:p-5 lg:p-6 flex flex-col h-full min-w-0 bg-white">
                
                {/* Header de Productos */}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                      Productos Solicitados en la Orden
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-blue-100 text-blue-700">
                      {cartItems.reduce((acc, i) => acc + i.quantity, 0)} uds ({cartItems.length})
                    </span>
                  </div>
                </div>

                {/* Buscador de Productos del Catálogo */}
                <div className="relative mb-3">
                  <div className="relative">
                    <Search className="absolute left-3.5 top-2.5 text-slate-400" size={15} />
                    <input
                      type="text"
                      placeholder="Buscar en el catálogo por nombre, SKU o código de barras..."
                      value={productSearch}
                      onChange={(e) => {
                        setProductSearch(e.target.value);
                        setShowProductDropdown(true);
                      }}
                      onFocus={() => setShowProductDropdown(true)}
                      className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850"
                    />
                    {productSearch && (
                      <button
                        type="button"
                        onClick={() => { setProductSearch(''); setShowProductDropdown(false); }}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Dropdown de productos */}
                  {showProductDropdown && productSearch && (
                    <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl z-30 max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {filteredProductsToAdd.length === 0 ? (
                        <div className="p-4 text-center space-y-1">
                          <p className="text-xs text-slate-600 font-semibold">No se encontró producto con "{productSearch}".</p>
                          <p className="text-[11px] text-amber-700 font-medium">
                            Solo se permiten productos previamente registrados en el catálogo de Inventario.
                          </p>
                        </div>
                      ) : (
                        filteredProductsToAdd.map(p => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleAddItem(p)}
                            className="w-full text-left p-2.5 hover:bg-blue-50/50 transition flex justify-between items-center text-xs cursor-pointer group"
                          >
                            <div className="min-w-0 pr-3">
                              <div className="font-bold text-slate-850 group-hover:text-blue-600 truncate">{p.name}</div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                SKU: {p.code} • Stock actual: <strong className="text-slate-600">{p.stock}</strong> • {p.taxType === 'sin_iva' ? 'SIN IVA' : p.taxType === 'exento' || p.taxRate === 0 ? 'EXENTO 0%' : `IVA ${p.taxRate ?? 15}%`}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="font-bold font-mono text-slate-700 bg-slate-100 px-2 py-0.5 rounded-lg text-[11px] block">
                                Ref: C$ {p.cost?.toFixed(2) || '0.00'}
                              </span>
                              <span className="text-[9px] text-blue-600 font-bold mt-0.5 block">
                                + Clic para agregar
                              </span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Tabla de Productos / Carrito */}
                <div className="flex-1 overflow-y-auto border border-slate-200 rounded-2xl min-h-[180px] bg-slate-50/20">
                  {cartItems.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center p-8 text-slate-400">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                        <FileText size={24} />
                      </div>
                      <span className="text-xs font-bold text-slate-700">Ningún producto agregado aún</span>
                      <span className="text-[11px] text-slate-400 text-center max-w-xs mt-1">
                        Utilice el buscador superior para agregar productos de su catálogo a esta orden de compra formal.
                      </span>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {cartItems.map((item, idx) => (
                        <div key={item.product.id} className="p-3 sm:p-3.5 flex items-center justify-between gap-3 hover:bg-white transition-colors">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-400 font-mono text-[10px]">#{idx + 1}</span>
                              <span className="font-bold text-slate-850 truncate">{item.product.name}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-2">
                              <span>SKU: {item.product.code}</span>
                              <span>•</span>
                              <span>Stock actual: <strong className="text-slate-600">{item.product.stock}</strong></span>
                              <span>•</span>
                              <span>{item.product.taxType === 'sin_iva' ? 'SIN IVA' : item.product.taxType === 'exento' || item.product.taxRate === 0 ? 'EXENTO 0%' : `IVA ${item.product.taxRate ?? 15}%`}</span>
                            </div>
                          </div>

                          {/* Inputs de costo, cantidad y total de línea */}
                          <div className="flex items-center gap-2.5 shrink-0">
                            {/* Costo pactado */}
                            <div className="w-24">
                              <span className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Costo Unit.</span>
                              <div className="flex items-center bg-white border border-slate-200 rounded-lg px-2 py-1">
                                <span className="text-slate-400 font-mono text-[10px] mr-0.5">C$</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.customCost}
                                  onChange={(e) => handleUpdateCartItem(item.product.id, { customCost: parseFloat(e.target.value) || 0 })}
                                  className="w-full bg-transparent text-slate-800 text-[11px] font-mono font-bold focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Cantidad requerida */}
                            <div className="w-20">
                              <span className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5 text-center">Cant.</span>
                              <input
                                type="number"
                                min="1"
                                value={item.quantity}
                                onChange={(e) => handleUpdateCartItem(item.product.id, { quantity: parseInt(e.target.value) || 1 })}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-800 text-[11px] font-mono font-bold focus:outline-none text-center"
                              />
                            </div>

                            {/* Subtotal de línea */}
                            <div className="w-24 text-right">
                              <span className="block text-[9px] font-bold text-slate-400 uppercase mb-0.5">Subtotal</span>
                              <span className="font-bold font-mono text-[11px] text-slate-850 block">
                                C$ {(item.quantity * item.customCost).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>

                            {/* Eliminar ítem */}
                            <button
                              type="button"
                              onClick={() => handleDeleteCartItem(item.product.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition mt-3 cursor-pointer"
                              title="Quitar ítem"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. RESUMEN FINANCIERO Y BARRA DE ACCIÓN */}
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl shrink-0 mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-3xs">
                  <div className="flex gap-4 sm:gap-6 text-xs">
                    <div>
                      <span className="text-slate-400 font-semibold block text-[10px] uppercase">Subtotal</span>
                      <span className="font-extrabold font-mono text-slate-700 text-xs sm:text-sm">
                        C$ {builderTotals.subtotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-400 font-semibold block text-[10px] uppercase">IVA Total</span>
                      <span className="font-extrabold font-mono text-slate-700 text-xs sm:text-sm">
                        C$ {builderTotals.taxTotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div className="border-l border-slate-200 pl-4 sm:pl-6">
                      <span className="text-blue-600 font-black block text-[10px] uppercase tracking-wider">Total Orden</span>
                      <span className="font-black font-mono text-blue-700 text-sm sm:text-base">
                        C$ {builderTotals.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  {/* Botones de acción */}
                  <div className="flex items-center gap-2 justify-end flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowFormModal(false)}
                      className="px-3.5 py-2 text-xs font-bold text-slate-500 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                    >
                      Cancelar
                    </button>

                    <button
                      type="button"
                      disabled={cartItems.length === 0}
                      onClick={(e) => handleSubmitOrder(e, 'borrador')}
                      className="px-3.5 py-2 text-xs font-bold bg-slate-200 hover:bg-slate-300 disabled:opacity-50 text-slate-700 rounded-xl transition cursor-pointer"
                      title="Guardar como borrador para continuar luego"
                    >
                      Borrador
                    </button>

                    <button
                      type="submit"
                      disabled={cartItems.length === 0}
                      className="px-5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                    >
                      <Check size={14} />
                      <span>{editingOrder ? 'Guardar Cambios' : 'Emitir Orden de Compra'}</span>
                    </button>
                  </div>
                </div>

              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: DETALLES COMPLETOS DE LA ORDEN DE COMPRA
          ========================================================================= */}
      {showDetailModal && selectedOrder && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-150 shadow-2xl flex flex-col max-h-[90vh]">
            
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-150 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-blue-600" />
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-2">
                    <span>Orden de Compra: {selectedOrder.orderNumber}</span>
                    {getStatusBadge(selectedOrder.status)}
                  </h3>
                  <span className="text-[10.5px] text-slate-400">
                    Emitida el {new Date(selectedOrder.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setSelectedOrder(null); setShowDetailModal(false); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Content */}
            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              
              {/* Info Cards */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-150 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5 text-slate-600">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Proveedor Destinatario</span>
                  <div className="font-bold text-slate-850 text-sm">{selectedOrder.supplier.name}</div>
                  <div><strong className="text-slate-800">RUC/NIT:</strong> {selectedOrder.supplier.ruc || 'S/N'}</div>
                  <div><strong className="text-slate-800">Teléfono:</strong> {selectedOrder.supplier.phone || 'No registrado'}</div>
                  <div><strong className="text-slate-800">Ubicación / Dirección:</strong> {selectedOrder.supplier.address || 'No registrada'}</div>
                </div>

                <div className="space-y-1.5 text-slate-600">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Destino & Condiciones Comerciales</span>
                  <div><strong className="text-slate-800">Sucursal / Sede:</strong> {selectedOrder.sucursal || 'Sucursal Central / Sede Matriz'}</div>
                  <div><strong className="text-slate-800">Bodega de Destino:</strong> {selectedOrder.bodega || 'Bodega Principal - Almacén Central'}</div>
                  <div><strong className="text-slate-800">Dirección de Entrega:</strong> {selectedOrder.deliveryAddress || 'Almacén Central'}</div>
                  <div><strong className="text-slate-800">Condición de Pago:</strong> {selectedOrder.paymentType || (selectedOrder.paymentTerm?.includes('Crédito') ? 'Crédito' : 'Contado')} {selectedOrder.creditDays ? `(${selectedOrder.creditDays} días)` : ''}</div>
                  <div><strong className="text-slate-800">Solicitado por:</strong> {selectedOrder.buyerName || 'Dpto. de Compras'}</div>
                  <div><strong className="text-slate-800">Fecha Estimada Entrega:</strong> {selectedOrder.expectedDeliveryDate ? new Date(selectedOrder.expectedDeliveryDate).toLocaleDateString('es-ES') : 'Inmediata'}</div>
                </div>
              </div>

              {/* Items Table */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Productos Solicitados</h4>
                <div className="border border-slate-150 rounded-xl overflow-hidden text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-150 text-slate-400 text-[9.5px] font-mono uppercase font-bold tracking-wider">
                        <th className="p-2.5 px-3">Código</th>
                        <th className="p-2.5 px-3">Descripción</th>
                        <th className="p-2.5 px-3 text-center">Cantidad</th>
                        <th className="p-2.5 px-3 text-right">Costo Unit.</th>
                        <th className="p-2.5 px-3 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedOrder.items.map((it, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="p-2.5 px-3 font-mono text-slate-500">{it.code}</td>
                          <td className="p-2.5 px-3 font-bold text-slate-800">{it.name}</td>
                          <td className="p-2.5 px-3 text-center font-bold text-slate-700">{it.quantity}</td>
                          <td className="p-2.5 px-3 text-right font-mono text-slate-650">C$ {it.cost.toFixed(2)}</td>
                          <td className="p-2.5 px-3 text-right font-mono font-bold text-slate-850">C$ {it.subtotal.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Notes */}
              {selectedOrder.notes && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700">
                  <span className="font-bold block text-[10px] text-slate-400 uppercase mb-0.5">Observaciones:</span>
                  <p>{selectedOrder.notes}</p>
                </div>
              )}

              {/* Totals */}
              <div className="flex justify-end pt-2">
                <div className="w-64 space-y-1.5 text-xs border-t border-slate-150 pt-2">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal:</span>
                    <span className="font-mono font-semibold">C$ {selectedOrder.subtotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>IVA Total:</span>
                    <span className="font-mono font-semibold">C$ {selectedOrder.taxTotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-850 text-sm border-t border-slate-100 pt-1.5">
                    <span>Total Orden:</span>
                    <span className="font-mono text-blue-600">C$ {selectedOrder.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-slate-150 bg-slate-50 flex items-center justify-between rounded-b-2xl">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { setShowDetailModal(false); setShowPrintModal(true); }}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer"
                >
                  <Printer size={13} />
                  <span>Imprimir / PDF</span>
                </button>

                {selectedOrder.status !== 'recibida' && (selectedOrder.status as any) !== 'recibida_total' && (
                  <button
                    type="button"
                    onClick={() => { setShowDetailModal(false); handleOpenReceiveModal(selectedOrder); }}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer shadow-3xs"
                  >
                    <PackageCheck size={13} />
                    <span>Recibir y Facturar</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => { setSelectedOrder(null); setShowDetailModal(false); }}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 3: RECEPCIONAR MERCANCÍA Y CONVERTIR EN FACTURA DE COMPRA
          ========================================================================= */}
      {showReceiveModal && orderToReceive && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-xl w-full border border-slate-150 shadow-2xl flex flex-col">
            
            <div className="px-5 py-3.5 border-b border-slate-150 flex items-center justify-between bg-emerald-50/50">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl">
                  <PackageCheck size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm font-sans">
                    Recepción de Mercancía: {orderToReceive.orderNumber}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Al confirmar, los productos ingresarán a stock y se creará la Factura de Compra oficial.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setShowReceiveModal(false); setOrderToReceive(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmReceive} className="p-5 space-y-4">
              
              {/* Order Summary Box */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Proveedor:</span>
                  <span className="font-bold text-slate-800">{orderToReceive.supplier.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Artículos a Ingresar:</span>
                  <span className="font-mono font-bold text-slate-800">
                    {orderToReceive.items.reduce((acc, i) => acc + i.quantity, 0)} unidades ({orderToReceive.items.length} productos)
                  </span>
                </div>
                <div className="flex justify-between text-blue-700 font-bold border-t border-slate-200 pt-1.5">
                  <span>Monto Total a Facturar:</span>
                  <span className="font-mono text-sm">
                    C$ {orderToReceive.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              {/* Form Inputs */}
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  N° de Factura / Remisión del Proveedor *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. FAC-2026-9948"
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-850 font-bold font-mono"
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  Identificador del comprobante fiscal entregado por el transportista o proveedor.
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Forma de Pago
                  </label>
                  <select
                    value={receivePaymentMethod}
                    onChange={(e) => {
                      const val = e.target.value as any;
                      setReceivePaymentMethod(val);
                      if (val === 'Crédito') {
                        setReceivePaymentStatus('pendiente');
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 font-semibold cursor-pointer"
                  >
                    <option value="Transferencia">Transferencia Bancaria</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Tarjeta">Tarjeta de Crédito</option>
                    <option value="Crédito">Crédito (Cuentas por Pagar)</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                {receivePaymentMethod === 'Crédito' ? (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Fecha Vencimiento CxP
                    </label>
                    <input
                      type="date"
                      required
                      value={receiveExpirationDate}
                      onChange={(e) => setReceiveExpirationDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                      Estado Pago
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setReceivePaymentStatus('pagado')}
                        className={`py-1.5 rounded-lg text-[10px] font-extrabold transition cursor-pointer ${
                          receivePaymentStatus === 'pagado' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        PAGADO
                      </button>
                      <button
                        type="button"
                        onClick={() => setReceivePaymentStatus('pendiente')}
                        className={`py-1.5 rounded-lg text-[10px] font-extrabold transition cursor-pointer ${
                          receivePaymentStatus === 'pendiente' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        PENDIENTE
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Notas de Recepción
                </label>
                <textarea
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 resize-none"
                />
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-800 flex items-start gap-2">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <strong>Actualización Inmediata de Inventario:</strong> Al dar clic en confirmar, se aumentará el stock de cada producto y la orden quedará registrada como <em>Recibida (Facturada)</em>.
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-150">
                <button
                  type="button"
                  onClick={() => { setShowReceiveModal(false); setOrderToReceive(null); }}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <PackageCheck size={14} />
                  <span>Confirmar Recepción y Actualizar Stock</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 4: VISTA DE IMPRESIÓN OFICIAL (DOCUMENTO CORPORATIVO DE OC)
          ========================================================================= */}
      {showPrintModal && selectedOrder && (
        <div className="fixed inset-0 bg-slate-900/70 flex items-center justify-center p-3 sm:p-6 z-50 overflow-y-auto backdrop-blur-xs print:p-0 print:bg-white">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl flex flex-col max-h-[95vh] print:max-h-none print:shadow-none print:border-none print:w-full">
            
            {/* Top Toolbar (Hidden on print) */}
            <div className="p-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/70 print:hidden shrink-0">
              <div className="flex items-center gap-2">
                <Printer size={18} className="text-blue-600" />
                <span className="font-extrabold text-slate-800 text-xs">
                  Vista Previa de Impresión: Orden de Compra {selectedOrder.orderNumber}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTriggerPrint}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                >
                  <Printer size={13} />
                  <span>Imprimir Documento</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="p-1.5 text-slate-400 hover:bg-slate-200 rounded-lg transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Printable Document Body */}
            <div className="p-8 flex-1 overflow-y-auto space-y-6 font-sans text-slate-800 bg-white print:p-0">
              
              {/* Document Header */}
              <div className="flex items-start justify-between border-b border-slate-200 pb-5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-black text-sm">Σ</span>
                    <span className="font-black text-xl tracking-tight text-slate-900">SIGMA ERP</span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-semibold block mt-0.5">Sistema Integrado de Gestión Empresarial</span>
                  <div className="text-[10px] text-slate-500 mt-2 space-y-0.5">
                    <div>RUC Empresa: 900.829.102-4</div>
                    <div>Dirección: Av. Empresarial #45-10, Sede Central</div>
                    <div>Teléfono: +505 2266-9900 • compras@sigmaerp.com</div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="inline-block bg-blue-50 border border-blue-200 rounded-xl px-4 py-2">
                    <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest block">ORDEN DE COMPRA</span>
                    <span className="font-mono font-black text-lg text-blue-700 block">{selectedOrder.orderNumber}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-2 space-y-0.5 font-medium">
                    <div>Fecha: {new Date(selectedOrder.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: '2-digit' })}</div>
                    {selectedOrder.expectedDeliveryDate && (
                      <div>Entrega Estimada: {new Date(selectedOrder.expectedDeliveryDate).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: '2-digit' })}</div>
                    )}
                    <div>Estado: <strong className="uppercase">{selectedOrder.status}</strong></div>
                  </div>
                </div>
              </div>

              {/* Vendor & Delivery Box */}
              <div className="grid grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-1 text-xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">DATOS DEL PROVEEDOR</span>
                  <div className="font-bold text-slate-850 text-sm">{selectedOrder.supplier.name}</div>
                  <div className="text-slate-600">RUC/NIT: <span className="font-mono">{selectedOrder.supplier.ruc || 'S/N'}</span></div>
                  <div className="text-slate-600">Contacto: {selectedOrder.supplier.contactName || 'Ventas'}</div>
                  <div className="text-slate-600">Tel: {selectedOrder.supplier.phone || 'S/N'} • {selectedOrder.supplier.email}</div>
                  <div className="text-slate-600">Dirección: {selectedOrder.supplier.address}</div>
                </div>

                <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-1 text-xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">CONDICIONES DE LA ORDEN</span>
                  <div className="text-slate-600">Sucursal: <strong className="text-slate-800">{selectedOrder.sucursal || 'Sucursal Matriz'}</strong></div>
                  <div className="text-slate-600">Bodega Destino: <strong className="text-slate-800">{selectedOrder.bodega || 'Bodega Principal'}</strong></div>
                  <div className="text-slate-600">Lugar de Entrega: <strong className="text-slate-800">{selectedOrder.deliveryAddress || 'Almacén Central'}</strong></div>
                  <div className="text-slate-600">Condición de Pago: <strong className="text-slate-800">{selectedOrder.paymentType || (selectedOrder.paymentTerm?.includes('Crédito') ? 'Crédito' : 'Contado')} {selectedOrder.creditDays ? `(${selectedOrder.creditDays} días)` : ''}</strong></div>
                  <div className="text-slate-600">Solicitado por: <strong className="text-slate-800">{selectedOrder.buyerName || 'Dpto. de Compras'}</strong></div>
                  <div className="text-slate-600">Moneda Oficial: <strong className="text-slate-800">Córdobas (C$)</strong></div>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-mono text-[10px] uppercase font-bold">
                      <th className="py-2.5 px-3">Ítem</th>
                      <th className="py-2.5 px-3">Código</th>
                      <th className="py-2.5 px-3">Descripción del Producto</th>
                      <th className="py-2.5 px-3 text-center">Cant.</th>
                      <th className="py-2.5 px-3 text-right">Costo Unit.</th>
                      <th className="py-2.5 px-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-150">
                    {selectedOrder.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="py-2 px-3 text-slate-400 font-mono">{idx + 1}</td>
                        <td className="py-2 px-3 font-mono text-slate-600">{item.code}</td>
                        <td className="py-2 px-3 font-bold text-slate-800">{item.name}</td>
                        <td className="py-2 px-3 text-center font-bold text-slate-800">{item.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono text-slate-700">C$ {item.cost.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-850">C$ {item.subtotal.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals Section */}
              <div className="flex justify-between items-start pt-2">
                <div className="max-w-md text-xs text-slate-500 space-y-1">
                  {selectedOrder.notes && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="font-bold text-[10px] text-slate-400 uppercase block">Instrucciones al Proveedor:</span>
                      <p className="mt-0.5">{selectedOrder.notes}</p>
                    </div>
                  )}
                  <div className="text-[10px] text-slate-400 italic pt-1">
                    * Favor adjuntar copia de esta orden junto a su factura fiscal y guía de remisión al momento del despacho.
                  </div>
                </div>

                <div className="w-56 space-y-1.5 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span className="font-mono font-bold">C$ {selectedOrder.subtotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>IVA Total:</span>
                    <span className="font-mono font-bold">C$ {selectedOrder.taxTotal.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-blue-700 font-black text-sm border-t border-slate-200 pt-2">
                    <span>Total Orden:</span>
                    <span className="font-mono">C$ {selectedOrder.total.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

              {/* Signatures Area */}
              <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs text-slate-500">
                <div className="border-t border-slate-300 pt-2">
                  <span className="font-bold block text-slate-700">Elaborado por</span>
                  <span className="text-[10px] text-slate-400">{selectedOrder.buyerName || 'Dpto. Compras'}</span>
                </div>
                <div className="border-t border-slate-300 pt-2">
                  <span className="font-bold block text-slate-700">Autorizado por</span>
                  <span className="text-[10px] text-slate-400">Gerencia de Operaciones</span>
                </div>
                <div className="border-t border-slate-300 pt-2">
                  <span className="font-bold block text-slate-700">Aceptado por Proveedor</span>
                  <span className="text-[10px] text-slate-400">Firma y Sello de Recepción</span>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className={`fixed bottom-5 right-5 z-[90] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold border ${
          toastMsg.type === 'error'
            ? 'bg-rose-950 text-white border-rose-700'
            : 'bg-slate-900 text-white border-slate-700'
        }`}>
          {toastMsg.type === 'error' ? <AlertCircle size={15} className="text-rose-300" /> : <Check size={15} className="text-emerald-400" />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(orderToDelete)}
        title="Eliminar Orden de Compra"
        message={
          orderToDelete
            ? `¿Está seguro de eliminar la orden ${orderToDelete.orderNumber}?\n\nEsta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Sí, Eliminar Orden"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => {
          if (orderToDelete) {
            onDeletePurchaseOrder(orderToDelete.id);
            showToast(`Orden ${orderToDelete.orderNumber} eliminada.`);
            setOrderToDelete(null);
          }
        }}
        onCancel={() => setOrderToDelete(null)}
      />

    </div>
  );
}
