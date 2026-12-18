import React, { useState, useMemo, useEffect } from 'react';
import { 
  ShoppingBag, 
  Search, 
  Plus, 
  Calendar, 
  Truck, 
  ChevronRight, 
  Trash2, 
  X, 
  Check, 
  DollarSign, 
  FileText,
  AlertCircle,
  Clock,
  Printer,
  PackageCheck,
  Building2,
  Warehouse,
  Store,
  Phone,
  MapPin,
  CreditCard,
  Wallet,
  RefreshCw,
  Receipt,
  ShieldCheck,
  User,
  Edit3,
  CheckCircle2,
  Layers,
  ArrowRight,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Percent,
  Calculator,
  ChevronDown,
  ChevronUp,
  Ban,
  AlertTriangle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Purchase,
  Supplier,
  Product,
  ProductTaxType,
  PurchaseItem,
  PurchaseOrder,
  PaymentHistoryItem,
  GastoCompraDetalle,
  PurchaseGastosCompra
} from '../types';
import PurchaseOrdersView from './PurchaseOrdersView';
import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { getSystemBranches, getSystemWarehouses, getSystemReceivers, isRegimenSimplificado, getOperationalBankAccounts } from '../utils/systemOptions';
import { formatMoney, formatCurrency } from '../utils/formatters';
import { hoyLocal } from '../utils/dateUtils';
import { authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import {
  prorratearGastosCompra,
  calcularPrecioVentaItem,
  recalcularUtilidadDesdePrecioFinal,
  inferirUtilidadInicial,
  MetodoProrrateoGasto,
  ModoCalculoUtilidad,
  CalculoPrecioVentaResult
} from '../utils/purchaseCosting';
import {
  validateSupplierForCredit,
  getSupplierPendingDebt,
  isCreditPurchase,
  getPurchasePaidAmount,
  getPurchaseBalance,
  isContadoPorPagar
} from '../utils/supplierCreditValidation';

const STANDARD_PURCHASE_UNITS: Array<{ code: string; name: string }> = [
  { code: 'UND', name: 'Unidad' },
  { code: 'CAJA', name: 'Caja' },
  { code: 'PAQ', name: 'Paquete' },
  { code: 'DOC', name: 'Docena' },
  { code: 'PAR', name: 'Par' },
  { code: 'KG', name: 'Kilogramo' },
  { code: 'LB', name: 'Libra' },
  { code: 'LT', name: 'Litro' },
  { code: 'GAL', name: 'Galón' },
  { code: 'MT', name: 'Metro' },
  { code: 'ROLLO', name: 'Rollo' },
];

interface ProductFichaDraft {
  mode: 'catalog_add' | 'edit';
  existingProductId?: string;
  product: Product;
  code: string;
  name: string;
  quantity: number;
  unit: string;
  customCost: number;
  utilidadPorcentaje: number;
  modoUtilidad: ModoCalculoUtilidad;
  aplicaImpuestoVenta: boolean;
  tasaImpuestoVenta: number;
  taxTypeVenta: ProductTaxType;
  precioFinalOverride?: number;
  actualizarPrecioProducto: boolean;
}

interface PurchasesViewProps {
  purchases: Purchase[];
  purchaseOrders?: PurchaseOrder[];
  suppliers: Supplier[];
  products: Product[];
  onAddPurchase: (purchase: Purchase) => Promise<void> | void;
  onUpdatePurchase?: (purchase: Purchase) => Promise<void> | void;
  onVoidPurchase?: (purchaseId: string, motivo: string) => Promise<void> | void;
  onAddPurchaseOrder?: (order: PurchaseOrder) => void;
  onUpdatePurchaseOrder?: (order: PurchaseOrder) => void;
  onDeletePurchaseOrder?: (orderId: string) => void;
  onUpdateProductStock: (productId: string, newStock: number) => void;
  onUpdateProductsFromPurchase?: (updates: Array<{
    productId: string;
    newStock: number;
    newCost?: number;
    newPrice?: number;
    newTaxRate?: number;
    newTaxType?: ProductTaxType;
  }>) => void;
  onAddSupplier?: (supplier: Supplier) => void;
  initialSubTab?: 'facturas' | 'ordenes';
}

export default function PurchasesView({
  purchases,
  purchaseOrders = [],
  suppliers,
  products,
  onAddPurchase,
  onUpdatePurchase,
  onVoidPurchase,
  onAddPurchaseOrder = () => {},
  onUpdatePurchaseOrder = () => {},
  onDeletePurchaseOrder = () => {},
  onUpdateProductStock,
  onUpdateProductsFromPurchase,
  onAddSupplier,
  initialSubTab = 'facturas'
}: PurchasesViewProps) {
  const { can } = useUserPermissions();
  const canCrearCompra = can('compras.crear');
  const canAnularCompra = can('compras.anular');
  const canOrdenesCompra = can('compras.ordenes');
  const canPagarCompra = canCrearCompra || can('cuentas_por_pagar.pagar');

  const [activeSubTab, setActiveSubTab] = useState<'facturas' | 'ordenes'>(() =>
    initialSubTab === 'ordenes' && !can('compras.ordenes') ? 'facturas' : initialSubTab
  );
  useEffect(() => {
    if (activeSubTab === 'ordenes' && !canOrdenesCompra) {
      setActiveSubTab('facturas');
    }
  }, [activeSubTab, canOrdenesCompra]);
  const [searchQuery, setSearchQuery] = useState('');

  // Active details modal state
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  // Direct payment ("Dar Pago") modal state for Contado "Por Pagar" purchases
  const [purchaseToPay, setPurchaseToPay] = useState<Purchase | null>(null);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payDate, setPayDate] = useState<string>(hoyLocal());
  const [payMethod, setPayMethod] = useState<'Efectivo' | 'Transferencia' | 'Tarjeta' | 'Cheque'>('Efectivo');
  const [payBankCode, setPayBankCode] = useState<string>('');
  const [payReference, setPayReference] = useState<string>('');
  const [payNotes, setPayNotes] = useState<string>('');
  const [payError, setPayError] = useState<string>('');
  const [isSavingPay, setIsSavingPay] = useState<boolean>(false);

  // Void purchase confirmation modal state
  const [purchaseToVoid, setPurchaseToVoid] = useState<Purchase | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

  // New / Edit Purchase modal/state
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);

  // Supplier selection: Registered vs Manual
  const [supplierMode, setSupplierMode] = useState<'registered' | 'manual'>('registered');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [manualSupplierName, setManualSupplierName] = useState('');
  const [manualSupplierRuc, setManualSupplierRuc] = useState('');
  const [manualSupplierPhone, setManualSupplierPhone] = useState('');
  const [manualSupplierAddress, setManualSupplierAddress] = useState('');
  const [saveManualSupplierToDirectory, setSaveManualSupplierToDirectory] = useState(true);

  // Invoice / Document Numbers & Dates
  const [purchaseNumber, setPurchaseNumber] = useState('');
  const [invoiceSeries, setInvoiceSeries] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [receptionDate, setReceptionDate] = useState('');
  const [selectedOrderIdToImport, setSelectedOrderIdToImport] = useState<string>('');
  const [remisionNumber, setRemisionNumber] = useState('');

  // Opciones reales del sistema (sucursales, bodegas y usuarios registrados)
  const branchOptions = useMemo(() => getSystemBranches(), [showAddModal]);
  const warehouseOptions = useMemo(() => getSystemWarehouses(products), [products, showAddModal]);
  const receiverOptions = useMemo(() => getSystemReceivers(), [showAddModal]);

  // Destination & Logistics
  const [sucursal, setSucursal] = useState('');
  const [customSucursal, setCustomSucursal] = useState('');
  const [bodega, setBodega] = useState('');
  const [customBodega, setCustomBodega] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [customReceiverName, setCustomReceiverName] = useState('');

  // Sincronizar selección inicial con las opciones reales del sistema (solo al crear nueva compra)
  useEffect(() => {
    if (showAddModal && !editingPurchase) {
      if (!sucursal || !branchOptions.includes(sucursal)) {
        setSucursal(branchOptions[0] || 'Casa Matriz Managua');
      }
      if (!bodega || !warehouseOptions.includes(bodega)) {
        setBodega(warehouseOptions[0] || 'Bodega Principal');
      }
      if (!receiverName || !receiverOptions.includes(receiverName)) {
        setReceiverName(receiverOptions[0] || 'Usuario Administrador');
      }
    }
  }, [showAddModal, editingPurchase, branchOptions, warehouseOptions, receiverOptions]);

  // Commercial condition & Payment
  const [paymentType, setPaymentType] = useState<'Contado' | 'Crédito'>('Contado');
  const [paymentMethod, setPaymentMethod] = useState<'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Crédito' | 'Cheque'>('Transferencia');
  const [paymentStatus, setPaymentStatus] = useState<'pagado' | 'pendiente' | 'por_pagar'>('pagado');
  const [creditDays, setCreditDays] = useState<number>(30);
  const [expirationDate, setExpirationDate] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  const [availableBankAccounts, setAvailableBankAccounts] = useState(() => getOperationalBankAccounts());

  useEffect(() => {
    const refreshBanks = () => setAvailableBankAccounts(getOperationalBankAccounts());
    window.addEventListener('storage', refreshBanks);
    window.addEventListener('erp_settings_updated', refreshBanks);
    const unsub = accountingEngine.subscribe(refreshBanks);
    return () => {
      window.removeEventListener('storage', refreshBanks);
      window.removeEventListener('erp_settings_updated', refreshBanks);
      unsub();
    };
  }, []);
  const [selectedBankCode, setSelectedBankCode] = useState<string>('');

  // Régimen exclusivo Cuota Fija: no aplica retenciones a proveedores y absorbe 100% del IVA al costo
  const isSimplifiedRegime = true;
  const applyRetencion1 = false;
  const applyRetencion2 = false;
  const alicuotaRetencionIr = 0;
  const retencionComprobante = '';

  // Modo Ventana Completa (Pantalla Completa)
  const [isFullScreenModal, setIsFullScreenModal] = useState<boolean>(true);

  // Stepper para el Modal Lateral de Compras (Paso 1: Factura, Paso 2: Productos, Paso 3: Información de Pago)
  const [purchaseStep, setPurchaseStep] = useState<'invoice_data' | 'products' | 'payment_info'>('invoice_data');
  const [stepValidationError, setStepValidationError] = useState<string>('');
  const [purchaseError, setPurchaseError] = useState<string>('');
  const [creditBlockedAlert, setCreditBlockedAlert] = useState<boolean>(false);
  const [purchasesBanner, setPurchasesBanner] = useState<string>('');

  // Cerrar modal lateral al presionar la tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showAddModal) {
        setShowAddModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAddModal]);

  // Validar Paso 1 (Datos de Factura) antes de avanzar
  const validateStep1Header = (): boolean => {
    setStepValidationError('');
    setPurchaseError('');

    if (supplierMode === 'registered' && !selectedSupplierId) {
      setStepValidationError('Seleccione un proveedor de la lista antes de continuar.');
      return false;
    }
    if (supplierMode === 'manual' && !manualSupplierName.trim()) {
      setStepValidationError('Ingrese el nombre o razón social del proveedor antes de continuar.');
      return false;
    }
    if (!invoiceDate) {
      setStepValidationError('Ingrese la fecha de emisión de la factura fiscal.');
      return false;
    }
    return true;
  };

  // Validar y avanzar de Paso 1 (Datos de Factura) a Paso 2 (Productos)
  const handleNextToProducts = (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    if (!validateStep1Header()) return;
    setPurchaseStep('products');
  };

  // Validar y avanzar de Paso 2 (Productos) a Paso 3 (Información de Pago)
  const handleNextToPayment = (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    setPurchaseError('');
    setStepValidationError('');
    if (cartItems.length === 0) {
      setPurchaseError('Debe agregar al menos un producto del catálogo antes de continuar a la información de pago.');
      return;
    }
    const uncataloged = cartItems.filter(it => !products.some(p => p.id === it.product.id));
    if (uncataloged.length > 0) {
      setPurchaseError(
        `No se permiten productos no catalogados (${uncataloged.map(i => i.product.name).join(', ')}). Regístrelos primero en el módulo de Inventario.`
      );
      return;
    }
    setPurchaseStep('payment_info');
  };

  // Items being purchased builder state
  const [cartItems, setCartItems] = useState<{
    product: Product;
    quantity: number;
    unit: string;
    customCost: number;
    utilidadPorcentaje: number;
    modoUtilidad: ModoCalculoUtilidad;
    aplicaImpuestoVenta: boolean;
    tasaImpuestoVenta: number;
    taxTypeVenta?: ProductTaxType;
    precioFinalOverride?: number;
    actualizarPrecioProducto: boolean;
  }[]>([]);

  // Gastos de compra (Flete, Aduana, Seguro, Acarreo, Otros) & Parámetros globales de precio
  const [gastosCompraDetalle, setGastosCompraDetalle] = useState<GastoCompraDetalle[]>([
    { id: 'gc-init', concepto: 'Flete / Transporte', monto: 0 }
  ]);
  const [metodoProrrateoGastos, setMetodoProrrateoGastos] = useState<MetodoProrrateoGasto>('VALOR');
  const [formaPagoGastos, setFormaPagoGastos] = useState<'POR_PAGAR' | 'CAJA' | 'BANCO' | 'MISMA_FACTURA'>('POR_PAGAR');
  const [gastoBankCode, setGastoBankCode] = useState<string>('');
  const [showGastosCompraPanel, setShowGastosCompraPanel] = useState<boolean>(false);

  useEffect(() => {
    const defBank = accountingEngine.getConfiguredAccountCode('bancos', '');
    const firstBank = availableBankAccounts[0]?.codigo || defBank || '';
    if (!selectedBankCode || (availableBankAccounts.length > 0 && !availableBankAccounts.some(b => b.codigo === selectedBankCode))) {
      setSelectedBankCode(firstBank);
    }
    if (!gastoBankCode || (availableBankAccounts.length > 0 && !availableBankAccounts.some(b => b.codigo === gastoBankCode))) {
      setGastoBankCode(firstBank);
    }
  }, [availableBankAccounts]);
  const [capitalizarGastosEnInventario, setCapitalizarGastosEnInventario] = useState<boolean>(true);
  const [globalUtilidadPct, setGlobalUtilidadPct] = useState<number>(30);
  const [globalModoUtilidad, setGlobalModoUtilidad] = useState<ModoCalculoUtilidad>('SOBRE_COSTO');

  // Search product to add state & Ficha de Ingreso de Producto
  const [productSearch, setProductSearch] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [productFichaDraft, setProductFichaDraft] = useState<ProductFichaDraft | null>(null);
  const [fichaError, setFichaError] = useState('');

  // Catálogo de unidades de medida desde Inventario + estándar
  const availableUnits = useMemo(() => {
    const merged = new Map<string, string>();
    STANDARD_PURCHASE_UNITS.forEach(u => merged.set(u.code.toUpperCase(), u.name));
    try {
      const raw = localStorage.getItem('inv_units');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((u: any) => {
            if (u?.code) {
              merged.set(String(u.code).toUpperCase(), String(u.name || u.code));
            }
          });
        }
      }
    } catch {
      // ignore storage errors
    }
    if (productFichaDraft?.unit && !merged.has(productFichaDraft.unit.toUpperCase())) {
      merged.set(productFichaDraft.unit.toUpperCase(), productFichaDraft.unit);
    }
    return Array.from(merged.entries()).map(([code, name]) => ({ code, name }));
  }, [showAddModal, productFichaDraft?.unit]);

  // Auto-generate purchase invoice number
  const autoNumber = useMemo(() => {
    const nextNum = purchases.length + 1;
    return `COM-2026-${String(nextNum).padStart(4, '0')}`;
  }, [purchases]);

  // Selected registered supplier object
  const currentSelectedSupplier = useMemo(() => {
    if (supplierMode !== 'registered' || !selectedSupplierId) return undefined;
    return suppliers.find(s => s.id === selectedSupplierId);
  }, [suppliers, selectedSupplierId, supplierMode]);

  // Estimated Due Date based on invoice date and credit days
  const estimatedDueDate = useMemo(() => {
    if (paymentType !== 'Crédito' || !invoiceDate) return '';
    try {
      const d = new Date(invoiceDate);
      if (isNaN(d.getTime())) return '';
      d.setDate(d.getDate() + (Number(creditDays) || 0));
      return d.toISOString().split('T')[0];
    } catch {
      return '';
    }
  }, [paymentType, invoiceDate, creditDays]);

  // Handle open creation modal
  const handleOpenAdd = () => {
    if (!canCrearCompra) {
      setPurchasesBanner('Permiso denegado: requiere compras.crear para registrar facturas de compra.');
      return;
    }
    setEditingPurchase(null);
    const today = new Date().toISOString().split('T')[0];
    setInvoiceDate(today);
    setReceptionDate(today);

    if (suppliers.length > 0) {
      setSupplierMode('registered');
      setSelectedSupplierId(suppliers[0]?.id || '');
      const firstCreditCheck = validateSupplierForCredit('registered', suppliers[0]);
      const isCredit = firstCreditCheck.valid;
      setPaymentType(isCredit ? 'Crédito' : 'Contado');
      setPaymentMethod(isCredit ? 'Crédito' : 'Transferencia');
      setPaymentStatus(isCredit ? 'pendiente' : 'pagado');
      setCreditDays(suppliers[0]?.diasCredito || 30);
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId('');
      setPaymentType('Contado');
      setPaymentMethod('Transferencia');
      setPaymentStatus('pagado');
      setCreditDays(30);
    }
    setCreditBlockedAlert(false);

    setManualSupplierName('');
    setManualSupplierRuc('');
    setManualSupplierPhone('');
    setManualSupplierAddress('');
    setSaveManualSupplierToDirectory(true);

    setPurchaseNumber(autoNumber);
    setInvoiceSeries('');
    setRemisionNumber('');
    setPaymentReference('');

    setSucursal(branchOptions[0] || 'Casa Matriz Managua');
    setCustomSucursal('');
    setBodega(warehouseOptions[0] || 'Bodega Principal');
    setCustomBodega('');
    setReceiverName(receiverOptions[0] || 'Usuario Administrador');
    setCustomReceiverName('');

    setNotes('');
    setCartItems([]);
    setGastosCompraDetalle([{ id: `gc-${Date.now()}`, concepto: 'Flete / Transporte', monto: 0 }]);
    setMetodoProrrateoGastos('VALOR');
    setFormaPagoGastos('POR_PAGAR');
    setGastoBankCode(availableBankAccounts[0]?.codigo || accountingEngine.getConfiguredAccountCode('bancos', ''));
    setCapitalizarGastosEnInventario(true);
    setGlobalUtilidadPct(30);
    setGlobalModoUtilidad('SOBRE_COSTO');
    setExpirationDate('');
    setProductSearch('');
    setShowProductDropdown(false);
    setSelectedOrderIdToImport('');
    setProductFichaDraft(null);
    setFichaError('');
    setShowGastosCompraPanel(false);
    setIsFullScreenModal(true);
    setPurchaseStep('invoice_data');
    setStepValidationError('');
    setPurchaseError('');

    setShowAddModal(true);
  };

  // Handle open edit modal for an existing purchase
  const handleOpenEdit = (purchase: Purchase) => {
    if (!canCrearCompra) {
      setPurchasesBanner('Permiso denegado: requiere compras.crear para editar facturas de compra.');
      return;
    }
    if (purchase.status === 'anulada') {
      setPurchasesBanner(`La compra ${getPurchaseNumber(purchase)} está anulada y no puede modificarse.`);
      return;
    }

    setEditingPurchase(purchase);
    const invDate = purchase.date
      ? (purchase.date.includes('T') ? purchase.date.split('T')[0] : purchase.date)
      : new Date().toISOString().split('T')[0];
    setInvoiceDate(invDate);
    setReceptionDate(purchase.receptionDate || invDate);

    const matchedSupplier = suppliers.find(
      s => s.id === purchase.supplier?.id || (purchase.supplier?.name && s.name.toLowerCase() === purchase.supplier.name.toLowerCase())
    );
    if (matchedSupplier) {
      setSupplierMode('registered');
      setSelectedSupplierId(matchedSupplier.id);
      setManualSupplierName('');
      setManualSupplierRuc('');
      setManualSupplierPhone('');
      setManualSupplierAddress('');
      setSaveManualSupplierToDirectory(false);
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId(suppliers[0]?.id || '');
      setManualSupplierName(purchase.supplier?.name || '');
      setManualSupplierRuc(purchase.supplier?.ruc && purchase.supplier.ruc !== 'S/N' ? purchase.supplier.ruc : '');
      setManualSupplierPhone(purchase.supplier?.phone && purchase.supplier.phone !== 'No registrado' ? purchase.supplier.phone : '');
      setManualSupplierAddress(purchase.supplier?.address && purchase.supplier.address !== 'Ubicación no especificada' ? purchase.supplier.address : '');
      setSaveManualSupplierToDirectory(false);
    }

    const isCredit = isCreditPurchase(purchase);
    const isContadoPending = isContadoPorPagar(purchase);
    setPaymentType(isCredit ? 'Crédito' : 'Contado');
    const validCashMethods = ['Efectivo', 'Transferencia', 'Tarjeta', 'Cheque'];
    setPaymentMethod(
      isCredit
        ? 'Crédito'
        : validCashMethods.includes(String(purchase.paymentMethod || ''))
          ? (purchase.paymentMethod as any)
          : 'Transferencia'
    );
    setPaymentStatus(isCredit ? 'pendiente' : isContadoPending ? 'por_pagar' : 'pagado');
    setCreditDays(purchase.creditDays || 30);
    setExpirationDate(purchase.expirationDate || '');
    setPaymentReference(purchase.paymentReference || '');
    setSelectedBankCode(
      purchase.bankAccountCodigo ||
      availableBankAccounts[0]?.codigo ||
      accountingEngine.getConfiguredAccountCode('bancos', '')
    );

    setPurchaseNumber(purchase.number || autoNumber);
    setInvoiceSeries(purchase.invoiceSeries || '');
    setRemisionNumber(purchase.remisionNumber || '');

    setSucursal(purchase.sucursal || branchOptions[0] || 'Casa Matriz Managua');
    setCustomSucursal('');
    setBodega(purchase.bodega || warehouseOptions[0] || 'Bodega Principal');
    setCustomBodega('');
    setReceiverName(purchase.receiverName || receiverOptions[0] || 'Usuario Administrador');
    setCustomReceiverName('');
    setNotes(purchase.notes || '');

    // Gastos de compra
    if (purchase.gastosCompra && purchase.gastosCompra.detalle?.length > 0) {
      setGastosCompraDetalle(purchase.gastosCompra.detalle.map(d => ({ ...d })));
      setMetodoProrrateoGastos(purchase.gastosCompra.metodoProrrateo || 'VALOR');
      setFormaPagoGastos(purchase.gastosCompra.formaPago || 'POR_PAGAR');
      setGastoBankCode(
        purchase.gastosCompra.cuentaPagoCodigo ||
        availableBankAccounts[0]?.codigo ||
        accountingEngine.getConfiguredAccountCode('bancos', '')
      );
      setCapitalizarGastosEnInventario(purchase.gastosCompra.capitalizarEnInventario !== false);
      setShowGastosCompraPanel(purchase.gastosCompra.total > 0);
    } else {
      setGastosCompraDetalle([{ id: `gc-${Date.now()}`, concepto: 'Flete / Transporte', monto: 0 }]);
      setMetodoProrrateoGastos('VALOR');
      setFormaPagoGastos('POR_PAGAR');
      setGastoBankCode(availableBankAccounts[0]?.codigo || accountingEngine.getConfiguredAccountCode('bancos', ''));
      setCapitalizarGastosEnInventario(true);
      setShowGastosCompraPanel(false);
    }

    // Ítems de la factura
    const loadedCart = (purchase.items || []).map(it => {
      const catalogProd = products.find(p => p.id === it.productId || (it.code && p.code === it.code));
      const prod: Product = catalogProd || {
        id: it.productId,
        code: it.code,
        name: it.name,
        price: it.precioVentaBase ?? Number((it.cost * 1.3).toFixed(2)),
        cost: it.cost,
        stock: 0,
        minStock: 0,
        unit: it.unit || 'UND',
        category: 'Insumos / No Catalogado',
        taxRate: it.taxRate ?? 15,
        taxType: it.taxType
      };
      const prodTax = it.tasaImpuestoVenta ?? it.taxRate ?? prod.taxRate ?? 15;
      const aplicaImp =
        it.aplicaImpuestoVenta !== undefined
          ? it.aplicaImpuestoVenta
          : (Number(prodTax) > 0 && it.taxType !== 'sin_iva' && it.taxType !== 'exento');
      const resolvedTaxType: ProductTaxType =
        it.taxType || prod.taxType || (aplicaImp ? 'iva_15' : 'exento');
      const modo: ModoCalculoUtilidad = it.modoUtilidad || 'SOBRE_COSTO';
      const utilPct =
        it.utilidadPorcentaje !== undefined
          ? it.utilidadPorcentaje
          : inferirUtilidadInicial(it.costoPuestoBodega ?? it.cost, prod.price || 0, modo, globalUtilidadPct);

      return {
        product: prod,
        quantity: Math.max(1, Number(it.quantity) || 1),
        unit: (it.unit || prod.unit || 'UND').toUpperCase(),
        customCost: Number(it.cost) || 0,
        utilidadPorcentaje: utilPct,
        modoUtilidad: modo,
        aplicaImpuestoVenta: aplicaImp,
        tasaImpuestoVenta: aplicaImp ? Number(prodTax || 15) : 0,
        taxTypeVenta: resolvedTaxType,
        precioFinalOverride: it.precioVentaFinal,
        actualizarPrecioProducto: Boolean(it.precioActualizadoEnCatalogo)
      };
    });
    setCartItems(loadedCart);

    setProductSearch('');
    setShowProductDropdown(false);
    setSelectedOrderIdToImport(purchase.linkedOrderId || '');
    setProductFichaDraft(null);
    setFichaError('');

    // En Cuota Fija no se practican retenciones a proveedores

    setIsFullScreenModal(true);
    setPurchaseStep('invoice_data');
    setStepValidationError('');
    setPurchaseError('');
    setShowDetailsModal(false);
    setSelectedPurchase(null);
    setShowAddModal(true);
  };

  // Convert / Receive Order from PurchaseOrdersView
  const handleConvertToPurchase = async (
    order: PurchaseOrder, 
    purchaseData: {
      invoiceNumber: string;
      paymentMethod: string;
      paymentStatus: 'pagado' | 'pendiente' | 'por_pagar';
      expirationDate?: string;
      notes?: string;
    }
  ) => {
    if (!canCrearCompra) {
      setPurchasesBanner('Permiso denegado: requiere compras.crear para recepcionar órdenes como compras.');
      return;
    }
    setPurchasesBanner('');
    const targetDate = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(targetDate)) {
      setPurchasesBanner(`Operación bloqueada: El período contable actual (${targetDate.slice(0, 7)}) está cerrado.`);
      return;
    }

    const isCreditOC = purchaseData.paymentMethod === 'Crédito';
    const resolvedOCStatus: 'pagado' | 'pendiente' | 'por_pagar' = isCreditOC
      ? 'pendiente'
      : purchaseData.paymentStatus === 'pagado'
        ? 'pagado'
        : 'por_pagar';

    if (resolvedOCStatus === 'pagado' && !isCreditOC) {
      const isCashOC = purchaseData.paymentMethod === 'Efectivo';
      const origenOC: 'CAJA' | 'BANCO' = isCashOC ? 'CAJA' : 'BANCO';
      const bankCodeOC = !isCashOC ? (availableBankAccounts[0]?.codigo || undefined) : undefined;
      const balCheck = accountingEngine.verificarSaldoDisponible(origenOC, Number(order.total || 0), bankCodeOC);
      if (!balCheck.disponible) {
        setPurchasesBanner(balCheck.error || `Saldo insuficiente en ${origenOC === 'CAJA' ? 'Caja' : 'Banco'} para liquidar la OC ${order.orderNumber}.`);
        return;
      }
    }

    const isCashOrder = purchaseData.paymentMethod === 'Efectivo';
    const purchaseId = `pur-${Date.now()}`;
    const newPurchase: Purchase = {
      id: purchaseId,
      number: purchaseData.invoiceNumber,
      date: new Date().toISOString(),
      supplier: order.supplier,
      items: order.items.map(it => ({
        productId: it.productId,
        code: it.code,
        name: it.name,
        quantity: it.quantity,
        cost: it.cost,
        taxRate: it.taxRate,
        subtotal: it.subtotal
      })),
      subtotal: order.subtotal,
      taxTotal: order.taxTotal,
      total: order.total,
      paymentTerm: isCreditOC ? 'Crédito' : 'Contado',
      paymentStatus: resolvedOCStatus,
      paymentMethod: isCreditOC
        ? 'Crédito'
        : resolvedOCStatus === 'pagado'
          ? purchaseData.paymentMethod
          : 'Contado',
      ...(resolvedOCStatus === 'pagado' && !isCreditOC
        ? {
            origenFondos: isCashOrder ? 'CAJA' : 'BANCO',
            bankAccountCodigo: !isCashOrder ? availableBankAccounts[0]?.codigo : undefined,
            bankAccountName: !isCashOrder ? (availableBankAccounts[0]?.nombre || 'Banco') : undefined,
          }
        : {}),
      notes: purchaseData.notes,
      invoiceSeries: purchaseData.invoiceNumber,
      sucursal: order.sucursal || 'Sucursal Matriz / Central',
      bodega: order.bodega || 'Bodega Principal - Almacén Central',
      receiverName: 'Recepción Central',
      creditDays: isCreditOC ? order.creditDays : undefined,
      payments: resolvedOCStatus === 'pagado' ? [
        {
          id: `pay-pur-${Date.now()}`,
          date: new Date().toISOString(),
          amount: order.total,
          paymentMethod: purchaseData.paymentMethod,
          origenFondos: isCashOrder ? 'CAJA' : 'BANCO',
          bankAccountCodigo: !isCashOrder ? availableBankAccounts[0]?.codigo : undefined,
          bankAccountName: !isCashOrder ? (availableBankAccounts[0]?.nombre || 'Banco') : undefined,
          reference: `Recepción ${order.orderNumber}`
        }
      ] : [],
      expirationDate: isCreditOC ? purchaseData.expirationDate : undefined,
      orderNumber: order.orderNumber,
      linkedOrderId: order.id
    };

    try {
      // 1. Validar y contabilizar compra ANTES de ingresar inventario o cerrar la OC
      await onAddPurchase(newPurchase);

      // 2. Adjust inventory stocks (agregado por producto contra stock vivo)
      const receivedByProd = new Map<string, number>();
      order.items.forEach(item => {
        const prod = products.find(p => p.id === item.productId || p.code === item.code);
        if (prod) {
          receivedByProd.set(prod.id, (receivedByProd.get(prod.id) || 0) + Number(item.quantity || 0));
        }
      });
      receivedByProd.forEach((totalQty, prodId) => {
        const currentProduct = products.find(p => p.id === prodId);
        if (currentProduct) {
          onUpdateProductStock(prodId, Number(currentProduct.stock || 0) + totalQty);
        }
      });

      // 2b. Registrar entrada en Kardex y Movimientos
      try {
        inventoryCostingService.registrarEntradaPorCompra({
          id: newPurchase.id,
          number: newPurchase.number,
          date: newPurchase.date,
          supplierName: newPurchase.supplier?.name,
          items: order.items.map(it => ({
            productId: it.productId,
            name: it.name,
            code: it.code,
            quantity: Number(it.quantity || 0),
            cost: Number(it.cost || 0)
          }))
        }, newPurchase.receiverName || 'Compras y Almacén');
      } catch (kardexErr) {
        console.warn('[KARDEX] Aviso registrando compra desde OC:', kardexErr);
      }

      // 3. Update order status
      onUpdatePurchaseOrder({
        ...order,
        status: 'recibida',
        linkedPurchaseId: purchaseId,
        convertedAt: new Date().toISOString()
      });

      // 4. Switch to facturas subtab and show details
      setActiveSubTab('facturas');
      setSelectedPurchase(newPurchase);
      setShowDetailsModal(true);
    } catch (err: any) {
      setPurchasesBanner(err?.message || `No se puede recepcionar la OC ${order.orderNumber}.`);
    }
  };

  // Import items from an approved / requested order into the Add Purchase modal
  const handleImportOrderIntoModal = (orderId: string) => {
    setSelectedOrderIdToImport(orderId);
    if (!orderId) return;

    const order = purchaseOrders.find(o => o.id === orderId);
    if (!order) return;

    // Supplier resolution
    const existing = suppliers.find(s => s.id === order.supplier.id);
    if (existing) {
      setSupplierMode('registered');
      setSelectedSupplierId(existing.id);
    } else {
      setSupplierMode('manual');
      setSelectedSupplierId('');
      setManualSupplierName(order.supplier.name);
      setManualSupplierRuc(order.supplier.ruc || '');
      setManualSupplierPhone(order.supplier.phone || '');
      setManualSupplierAddress(order.supplier.address || '');
    }

    setPurchaseNumber(`COM-${order.orderNumber.replace('OC-', '')}`);
    setInvoiceSeries(`FAC-${order.supplier.ruc?.slice(-4) || '2026'}-${order.orderNumber.replace('OC-', '')}`);

    if (order.sucursal) {
      setSucursal(order.sucursal);
      setCustomSucursal('');
    }

    if (order.bodega) {
      setBodega(order.bodega);
      setCustomBodega('');
    }

    const orderIsCredit = order.paymentType === 'Crédito' || order.paymentTerm?.toLowerCase().includes('crédito');
    const importedCreditCheck = validateSupplierForCredit(existing ? 'registered' : 'manual', existing || null);
    const isCredit = Boolean(orderIsCredit && importedCreditCheck.valid);
    setPaymentType(isCredit ? 'Crédito' : 'Contado');
    setPaymentMethod(isCredit ? 'Crédito' : 'Transferencia');
    setPaymentStatus(isCredit ? 'pendiente' : 'pagado');
    setCreditBlockedAlert(Boolean(orderIsCredit && !importedCreditCheck.valid));
    if (order.creditDays) setCreditDays(order.creditDays);
    else if (existing?.diasCredito) setCreditDays(existing.diasCredito);

    setNotes(`Ingreso correspondiente a Orden de Compra ${order.orderNumber}. ${order.notes || ''}`);

    const newCart = order.items.map(it => {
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
      const prodTax = prod.taxRate !== undefined ? Number(prod.taxRate) : 15;
      const aplicaImp = prodTax > 0 && prod.taxType !== 'sin_iva' && prod.taxType !== 'exento';
      const resolvedTaxType: ProductTaxType =
        prod.taxType || (aplicaImp ? 'iva_15' : 'exento');
      return {
        product: prod,
        quantity: it.quantity,
        unit: prod.unit || 'UND',
        customCost: it.cost,
        utilidadPorcentaje: inferirUtilidadInicial(it.cost, prod.price || 0, globalModoUtilidad, globalUtilidadPct),
        modoUtilidad: globalModoUtilidad,
        aplicaImpuestoVenta: aplicaImp,
        tasaImpuestoVenta: aplicaImp ? prodTax : 15,
        taxTypeVenta: resolvedTaxType,
        actualizarPrecioProducto: (prod.price || 0) <= 0
      };
    });
    setCartItems(newCart);
  };

  // Product filtering for addition
  const filteredProductsToAdd = useMemo(() => {
    if (!productSearch) return [];
    return products.filter(p => 
      p.name.toLowerCase().includes(productSearch.toLowerCase()) || 
      p.code.toLowerCase().includes(productSearch.toLowerCase())
    );
  }, [products, productSearch]);

  // Abrir Ficha para agregar producto del catálogo (o editarlo si ya está en factura)
  const handleOpenFichaForCatalogProduct = (prod: Product) => {
    setFichaError('');
    setProductSearch('');
    setShowProductDropdown(false);

    const existing = cartItems.find(item => item.product.id === prod.id);
    if (existing) {
      setProductFichaDraft({
        mode: 'edit',
        existingProductId: existing.product.id,
        product: existing.product,
        code: existing.product.code,
        name: existing.product.name,
        quantity: existing.quantity,
        unit: existing.unit || existing.product.unit || 'UND',
        customCost: existing.customCost,
        utilidadPorcentaje: existing.utilidadPorcentaje,
        modoUtilidad: existing.modoUtilidad,
        aplicaImpuestoVenta: existing.aplicaImpuestoVenta,
        tasaImpuestoVenta: existing.tasaImpuestoVenta,
        taxTypeVenta: existing.taxTypeVenta || (existing.aplicaImpuestoVenta ? 'iva_15' : 'exento'),
        precioFinalOverride: existing.precioFinalOverride,
        actualizarPrecioProducto: existing.actualizarPrecioProducto
      });
      return;
    }

    const baseCost = prod.cost || 0;
    const prodTax = prod.taxRate !== undefined ? Number(prod.taxRate) : 15;
    const aplicaImp = prodTax > 0 && prod.taxType !== 'sin_iva' && prod.taxType !== 'exento';
    const resolvedTaxType: ProductTaxType =
      prod.taxType || (aplicaImp ? 'iva_15' : 'exento');

    setProductFichaDraft({
      mode: 'catalog_add',
      product: prod,
      code: prod.code,
      name: prod.name,
      quantity: 1,
      unit: (prod.unit || 'UND').toUpperCase(),
      customCost: baseCost,
      utilidadPorcentaje: inferirUtilidadInicial(baseCost, prod.price || 0, globalModoUtilidad, globalUtilidadPct),
      modoUtilidad: globalModoUtilidad,
      aplicaImpuestoVenta: aplicaImp,
      tasaImpuestoVenta: aplicaImp ? prodTax : 15,
      taxTypeVenta: resolvedTaxType,
      precioFinalOverride: undefined,
      actualizarPrecioProducto: (prod.price || 0) <= 0
    });
  };

  // Abrir Ficha para editar ítem ya agregado en la factura
  const handleOpenFichaForEdit = (item: (typeof cartItems)[number]) => {
    setFichaError('');
    setProductFichaDraft({
      mode: 'edit',
      existingProductId: item.product.id,
      product: item.product,
      code: item.product.code,
      name: item.product.name,
      quantity: item.quantity,
      unit: (item.unit || item.product.unit || 'UND').toUpperCase(),
      customCost: item.customCost,
      utilidadPorcentaje: item.utilidadPorcentaje,
      modoUtilidad: item.modoUtilidad,
      aplicaImpuestoVenta: item.aplicaImpuestoVenta,
      tasaImpuestoVenta: item.tasaImpuestoVenta,
      taxTypeVenta: item.taxTypeVenta || (item.aplicaImpuestoVenta ? 'iva_15' : 'exento'),
      precioFinalOverride: item.precioFinalOverride,
      actualizarPrecioProducto: item.actualizarPrecioProducto
    });
  };

  // Confirmar Ficha (Aceptar) y añadir/actualizar en la lista de productos de la factura
  const handleConfirmProductFicha = () => {
    if (!productFichaDraft) return;
    const catalogProduct = products.find(p => p.id === productFichaDraft.product.id);
    if (!catalogProduct) {
      setFichaError('Solo se permiten productos previamente registrados en el catálogo de Inventario.');
      return;
    }
    if (!productFichaDraft.name.trim()) {
      setFichaError('Ingrese el nombre o descripción del producto.');
      return;
    }
    const cleanCode = catalogProduct.code || productFichaDraft.code.trim();
    const safeQty = Math.max(1, Number(productFichaDraft.quantity) || 1);
    const safeCost = Math.max(0, Number(productFichaDraft.customCost) || 0);
    const safeUtil = Math.max(0, Number(productFichaDraft.utilidadPorcentaje) || 0);
    const safeUnit = (productFichaDraft.unit || 'UND').trim().toUpperCase();

    const updatedProduct: Product = {
      ...productFichaDraft.product,
      code: cleanCode,
      name: productFichaDraft.name.trim(),
      unit: safeUnit,
      taxRate: productFichaDraft.aplicaImpuestoVenta ? productFichaDraft.tasaImpuestoVenta : 0,
      taxType: productFichaDraft.taxTypeVenta
    };

    const nextEntry = {
      product: updatedProduct,
      quantity: safeQty,
      unit: safeUnit,
      customCost: safeCost,
      utilidadPorcentaje: safeUtil,
      modoUtilidad: productFichaDraft.modoUtilidad,
      aplicaImpuestoVenta: productFichaDraft.aplicaImpuestoVenta,
      tasaImpuestoVenta: productFichaDraft.aplicaImpuestoVenta ? productFichaDraft.tasaImpuestoVenta : 0,
      taxTypeVenta: productFichaDraft.taxTypeVenta,
      precioFinalOverride: productFichaDraft.precioFinalOverride,
      actualizarPrecioProducto: productFichaDraft.actualizarPrecioProducto
    };

    if (productFichaDraft.mode === 'edit' && productFichaDraft.existingProductId) {
      setCartItems(prev =>
        prev.map(it => (it.product.id === productFichaDraft.existingProductId ? nextEntry : it))
      );
    } else {
      setCartItems(prev => {
        const idx = prev.findIndex(it => it.product.id === updatedProduct.id);
        if (idx >= 0) {
          return prev.map((it, i) => (i === idx ? nextEntry : it));
        }
        return [...prev, nextEntry];
      });
    }

    setFichaError('');
    setProductFichaDraft(null);
  };

  // Delete item from builder cart
  const handleDeleteCartItem = (prodId: string) => {
    setCartItems(cartItems.filter(item => item.product.id !== prodId));
  };

  // Helpers para Gastos de Compra
  const gastosCompraTotal = useMemo(() => {
    return Number(
      gastosCompraDetalle
        .reduce((acc, g) => acc + Math.max(0, Number(g.monto || 0)), 0)
        .toFixed(2)
    );
  }, [gastosCompraDetalle]);

  const handleAddGastoCompraRow = (conceptoPreset: string = '') => {
    setGastosCompraDetalle(prev => [
      ...prev,
      { id: `gc-${Date.now()}-${prev.length}`, concepto: conceptoPreset || 'Otro Gasto de Compra', monto: 0 }
    ]);
  };

  const handleUpdateGastoCompraRow = (id: string, patch: Partial<GastoCompraDetalle>) => {
    setGastosCompraDetalle(prev => prev.map(g => (g.id === id ? { ...g, ...patch } : g)));
  };

  const handleRemoveGastoCompraRow = (id: string) => {
    setGastosCompraDetalle(prev => {
      if (prev.length <= 1) {
        return [{ id: prev[0]?.id || `gc-${Date.now()}`, concepto: 'Flete / Transporte', monto: 0 }];
      }
      return prev.filter(g => g.id !== id);
    });
  };

  // Prorrateo de gastos + cálculo de precio de venta en tiempo real por ítem
  const itemCostingMap = useMemo(() => {
    const gastosParaProrrateo = capitalizarGastosEnInventario ? gastosCompraTotal : 0;
    const prorrateados = prorratearGastosCompra(
      cartItems.map(it => ({
        id: it.product.id,
        quantity: it.quantity,
        unitCost: it.customCost
      })),
      gastosParaProrrateo,
      metodoProrrateoGastos
    );

    const map = new Map<
      string,
      {
        participacionPct: number;
        gastoLinea: number;
        gastoUnitario: number;
        costoPuestoBodega: number;
        pricing: CalculoPrecioVentaResult;
      }
    >();

    cartItems.forEach((it, idx) => {
      const pRes = prorrateados[idx];
      const costoBodega = pRes ? pRes.costoPuestoBodega : it.customCost;
      const pricing =
        it.precioFinalOverride !== undefined
          ? recalcularUtilidadDesdePrecioFinal({
              costoPuestoBodega: costoBodega,
              precioVentaConIva: it.precioFinalOverride,
              modoUtilidad: it.modoUtilidad,
              aplicaImpuesto: it.aplicaImpuestoVenta,
              tasaImpuesto: it.tasaImpuestoVenta
            })
          : calcularPrecioVentaItem({
              costoPuestoBodega: costoBodega,
              utilidadPorcentaje: it.utilidadPorcentaje,
              modoUtilidad: it.modoUtilidad,
              aplicaImpuesto: it.aplicaImpuestoVenta,
              tasaImpuesto: it.tasaImpuestoVenta
            });

      map.set(it.product.id, {
        participacionPct: pRes?.participacionPct || 0,
        gastoLinea: pRes?.gastoLinea || 0,
        gastoUnitario: pRes?.gastoUnitario || 0,
        costoPuestoBodega: costoBodega,
        pricing
      });
    });

    return map;
  }, [cartItems, gastosCompraTotal, capitalizarGastosEnInventario, metodoProrrateoGastos]);

  // Vista previa en vivo del Costo Agregado prorrateado dentro de la Ficha del producto
  const fichaCostingPreview = useMemo(() => {
    if (!productFichaDraft) return null;
    const gastosParaProrrateo = capitalizarGastosEnInventario ? gastosCompraTotal : 0;
    const targetId = productFichaDraft.existingProductId || productFichaDraft.product.id;
    const draftQty = Math.max(1, Number(productFichaDraft.quantity) || 1);
    const draftCost = Math.max(0, Number(productFichaDraft.customCost) || 0);

    const simulatedItems: Array<{ id: string; quantity: number; unitCost: number }> = [];
    let replaced = false;

    cartItems.forEach(it => {
      if (it.product.id === targetId) {
        simulatedItems.push({ id: targetId, quantity: draftQty, unitCost: draftCost });
        replaced = true;
      } else {
        simulatedItems.push({ id: it.product.id, quantity: it.quantity, unitCost: it.customCost });
      }
    });

    if (!replaced) {
      simulatedItems.push({ id: targetId, quantity: draftQty, unitCost: draftCost });
    }

    const prorrateados = prorratearGastosCompra(
      simulatedItems,
      gastosParaProrrateo,
      metodoProrrateoGastos
    );

    const idx = simulatedItems.findIndex(s => s.id === targetId);
    const pRes = prorrateados[idx];
    const costoBodega = pRes ? pRes.costoPuestoBodega : draftCost;

    const pricing =
      productFichaDraft.precioFinalOverride !== undefined
        ? recalcularUtilidadDesdePrecioFinal({
            costoPuestoBodega: costoBodega,
            precioVentaConIva: productFichaDraft.precioFinalOverride,
            modoUtilidad: productFichaDraft.modoUtilidad,
            aplicaImpuesto: productFichaDraft.aplicaImpuestoVenta,
            tasaImpuesto: productFichaDraft.tasaImpuestoVenta
          })
        : calcularPrecioVentaItem({
            costoPuestoBodega: costoBodega,
            utilidadPorcentaje: productFichaDraft.utilidadPorcentaje,
            modoUtilidad: productFichaDraft.modoUtilidad,
            aplicaImpuesto: productFichaDraft.aplicaImpuestoVenta,
            tasaImpuesto: productFichaDraft.tasaImpuestoVenta
          });

    return {
      participacionPct: pRes?.participacionPct || 0,
      gastoLinea: pRes?.gastoLinea || 0,
      gastoUnitario: pRes?.gastoUnitario || 0,
      costoPuestoBodega: costoBodega,
      pricing
    };
  }, [
    productFichaDraft,
    cartItems,
    gastosCompraTotal,
    capitalizarGastosEnInventario,
    metodoProrrateoGastos
  ]);

  const handleApplyGlobalUtilidad = (pct: number, modo?: ModoCalculoUtilidad) => {
    const safePct = Math.max(0, pct);
    const targetModo = modo || globalModoUtilidad;
    setGlobalUtilidadPct(safePct);
    if (modo) setGlobalModoUtilidad(modo);
    setCartItems(prev =>
      prev.map(it => ({
        ...it,
        utilidadPorcentaje: safePct,
        modoUtilidad: targetModo,
        precioFinalOverride: undefined,
        actualizarPrecioProducto: true
      }))
    );
  };

  const handleToggleAllCatalogPriceSync = (checked: boolean) => {
    setCartItems(prev => prev.map(it => ({ ...it, actualizarPrecioProducto: checked })));
  };

  // Live calculation of totals inside purchase builder
  const builderTotals = useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;

    cartItems.forEach(item => {
      const lineSubtotal = item.quantity * item.customCost;
      const effectiveRate = isSimplifiedRegime
        ? 0
        : (item.product.taxRate !== undefined && item.product.taxRate !== null) 
          ? Number(item.product.taxRate) 
          : 15;
      const lineTax = lineSubtotal * (effectiveRate / 100);
      subtotal += lineSubtotal;
      taxTotal += lineTax;
    });

    const total = subtotal + taxTotal;
    const retencion1Monto = !isSimplifiedRegime && applyRetencion1 ? Number((subtotal * 0.01).toFixed(2)) : 0;
    const retencion2Monto = !isSimplifiedRegime && applyRetencion2 && alicuotaRetencionIr > 0 ? Number((subtotal * alicuotaRetencionIr).toFixed(2)) : 0;
    const totalRetenciones = Number((retencion1Monto + retencion2Monto).toFixed(2));
    const netoAPagar = Number((total - totalRetenciones).toFixed(2));
    const costoTotalBodega = Number((subtotal + (capitalizarGastosEnInventario ? gastosCompraTotal : 0)).toFixed(2));

    return { 
      subtotal, 
      taxTotal, 
      total, 
      retencion1Monto, 
      retencion2Monto, 
      totalRetenciones, 
      netoAPagar,
      gastosCompraTotal,
      costoTotalBodega
    };
  }, [cartItems, applyRetencion1, applyRetencion2, alicuotaRetencionIr, gastosCompraTotal, capitalizarGastosEnInventario, isSimplifiedRegime]);

  // Validación preventiva de proveedor registrado y bien configurado para CRÉDITO
  const selectedSupplierPendingDebt = useMemo(() => {
    if (supplierMode !== 'registered' || !currentSelectedSupplier) return 0;
    return getSupplierPendingDebt(currentSelectedSupplier, purchases, editingPurchase?.id);
  }, [supplierMode, currentSelectedSupplier, purchases, editingPurchase?.id]);

  const supplierCreditCheck = useMemo(() => {
    return validateSupplierForCredit(
      supplierMode,
      supplierMode === 'registered' ? currentSelectedSupplier : null,
      {
        purchaseAmount: builderTotals.netoAPagar,
        currentDebt: selectedSupplierPendingDebt
      }
    );
  }, [supplierMode, currentSelectedSupplier, builderTotals.netoAPagar, selectedSupplierPendingDebt]);

  // Validación preventiva de período contable según fecha de factura/recepción
  const isPurchasePeriodClosed = useMemo(() => {
    const targetDate = invoiceDate || receptionDate || new Date().toISOString().split('T')[0];
    return !accountingEngine.isPeriodoAbierto(targetDate);
  }, [invoiceDate, receptionDate]);

  // Saldo en vivo de la cuenta de salida seleccionada (Caja o Banco)
  const originTreasuryCode = useMemo(() => {
    if (paymentMethod === 'Efectivo') return accountingEngine.getConfiguredAccountCode('caja', 'CAJA');
    return (availableBankAccounts.find(b => b.codigo === selectedBankCode) || availableBankAccounts[0])?.codigo || selectedBankCode || accountingEngine.getConfiguredAccountCode('bancos', 'BANCO');
  }, [paymentMethod, selectedBankCode, availableBankAccounts]);

  const originTreasuryBalance = useMemo(() => {
    try {
      if (paymentMethod === 'Efectivo') return accountingEngine.getSaldoCaja();
      return accountingEngine.getSaldoBanco(originTreasuryCode !== 'BANCO' ? originTreasuryCode : undefined);
    } catch {
      return 0;
    }
  }, [originTreasuryCode, showAddModal, paymentMethod, selectedBankCode, cartItems]);

  // Handle final save of purchase
  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setPurchaseError('');
    if (!canCrearCompra) {
      setPurchaseError('Permiso denegado: requiere compras.crear para registrar compras.');
      return;
    }

    const targetDate = invoiceDate || receptionDate || hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(targetDate)) {
      setPurchaseError(`Operación bloqueada: El período contable de la fecha ${targetDate} (${targetDate.slice(0, 7)}) se encuentra cerrado o no habilitado.`);
      return;
    }
    
    // 1. Resolve Supplier
    let finalSupplier: Supplier;
    if (supplierMode === 'registered') {
      const found = suppliers.find(s => s.id === selectedSupplierId);
      if (!found) {
        setPurchaseError('Por favor, seleccione un proveedor de la lista.');
        return;
      }
      finalSupplier = found;
    } else {
      if (!manualSupplierName.trim()) {
        setPurchaseError('Ingrese el nombre o razón social del proveedor.');
        return;
      }
      if (paymentType === 'Crédito') {
        setCreditBlockedAlert(true);
        setPurchaseError('No se puede registrar una compra al CRÉDITO con ingreso manual. Debe seleccionar un proveedor previamente registrado y configurado para crédito en el módulo de Proveedores.');
        return;
      }
      const newSupplierId = `sup-${Date.now()}`;
      finalSupplier = {
        id: newSupplierId,
        name: manualSupplierName.trim(),
        ruc: manualSupplierRuc.trim() || 'S/N',
        phone: manualSupplierPhone.trim() || 'No registrado',
        address: manualSupplierAddress.trim() || 'Ubicación no especificada',
        email: '',
        tipoCuenta: 'Contado',
        diasCredito: 30
      };
    }

    // 1b. Validación obligatoria de proveedor registrado y bien configurado para compras al CRÉDITO
    if (paymentType === 'Crédito') {
      const creditValidation = validateSupplierForCredit(
        supplierMode,
        supplierMode === 'registered' ? finalSupplier : null,
        {
          purchaseAmount: builderTotals.netoAPagar,
          currentDebt: selectedSupplierPendingDebt
        }
      );
      if (!creditValidation.valid) {
        setCreditBlockedAlert(true);
        const faltantes = creditValidation.missingFields.length > 0
          ? ` Requisitos faltantes: ${creditValidation.missingFields.join(', ')}.`
          : '';
        setPurchaseError(`${creditValidation.reasons[0]}${faltantes}`);
        return;
      }
    }

    if (cartItems.length === 0) {
      setPurchaseError('Debe agregar al menos un producto del catálogo para registrar la compra.');
      return;
    }

    const uncatalogedItems = cartItems.filter(it => !products.some(p => p.id === it.product.id));
    if (uncatalogedItems.length > 0) {
      setPurchaseError(
        `Operación bloqueada: No se permite ingresar productos no catalogados (${uncatalogedItems.map(i => i.product.name).join(', ')}). Regístrelos primero en el módulo de Inventario.`
      );
      return;
    }

    // Validación estricta ANTES de crear proveedor, guardar compra o actualizar stock
    const configuredCaja = accountingEngine.getConfiguredAccountCode('caja', 'CAJA');
    const isMainPaidTreasury = paymentType !== 'Crédito' && paymentStatus === 'pagado';
    const isMainCash = paymentMethod === 'Efectivo';
    const mainOrigenFondos: 'CAJA' | 'BANCO' = isMainCash ? 'CAJA' : 'BANCO';
    const gastoBankAcct =
      availableBankAccounts.find(b => b.codigo === gastoBankCode) || availableBankAccounts[0];
    const resolvedGastoBankCode = gastoBankAcct?.codigo || gastoBankCode || accountingEngine.getConfiguredAccountCode('bancos', 'BANCO');
    const mismoOrigenGastoPrincipal =
      gastosCompraTotal > 0 &&
      isMainPaidTreasury &&
      (formaPagoGastos === 'MISMA_FACTURA' ||
        (formaPagoGastos === 'CAJA' && isMainCash) ||
        (formaPagoGastos === 'BANCO' && !isMainCash && resolvedGastoBankCode === originTreasuryCode));

    // Al editar una compra ya contabilizada y pagada, el asiento previo se reversa antes de descontar el nuevo monto
    const prevWasCounted = Boolean(editingPurchase && editingPurchase.accountingStatus !== 'PENDIENTE_CONTABILIZAR');
    const prevMainCuenta = (() => {
      if (!prevWasCounted || !editingPurchase || editingPurchase.paymentStatus !== 'pagado') return '';
      const pm = String(editingPurchase.paymentMethod || '').toLowerCase();
      const isBank = pm.includes('banco') || pm.includes('transferencia') || pm.includes('tarjeta') || pm.includes('cheque');
      return isBank
        ? (editingPurchase.bankAccountCodigo || accountingEngine.getConfiguredAccountCode('bancos', 'BANCO'))
        : configuredCaja;
    })();
    const prevMainNeto = editingPurchase ? Number(editingPurchase.netoAPagar ?? editingPurchase.total ?? 0) : 0;
    const prevGastoTotal = editingPurchase ? Number(editingPurchase.gastosCompra?.total || 0) : 0;
    const prevGastoForma = editingPurchase?.gastosCompra?.formaPago || 'POR_PAGAR';
    const prevGastoCuenta =
      prevWasCounted && prevGastoTotal > 0
        ? (prevGastoForma === 'CAJA'
            ? configuredCaja
            : prevGastoForma === 'BANCO'
              ? (editingPurchase?.gastosCompra?.cuentaPagoCodigo || accountingEngine.getConfiguredAccountCode('bancos', 'BANCO'))
              : prevGastoForma === 'MISMA_FACTURA'
                ? prevMainCuenta
                : '')
        : '';

    const creditedBackForCuenta = (cuenta: string) => {
      if (!cuenta) return 0;
      let sum = 0;
      if (prevMainCuenta === cuenta) sum += prevMainNeto;
      if (prevGastoCuenta === cuenta) sum += prevGastoTotal;
      return sum;
    };

    if (isMainPaidTreasury) {
      const montoCheck = mismoOrigenGastoPrincipal
        ? builderTotals.netoAPagar + gastosCompraTotal
        : builderTotals.netoAPagar;
      const netoAdicional = Math.max(0, montoCheck - creditedBackForCuenta(originTreasuryCode));
      if (netoAdicional > 0.005) {
        const balCheck = accountingEngine.verificarSaldoDisponible(
          mainOrigenFondos,
          netoAdicional,
          !isMainCash && originTreasuryCode !== 'BANCO' ? originTreasuryCode : undefined
        );
        if (!balCheck.disponible) {
          setPurchaseError(balCheck.error || `Saldo insuficiente en ${mainOrigenFondos === 'CAJA' ? 'Caja' : 'Banco'} para pagar esta compra al contado.`);
          return;
        }
      }
    }

    if (gastosCompraTotal > 0 && !mismoOrigenGastoPrincipal && (formaPagoGastos === 'CAJA' || formaPagoGastos === 'BANCO')) {
      const gastoCuenta = formaPagoGastos === 'CAJA' ? configuredCaja : resolvedGastoBankCode;
      const netoGastoAdicional = Math.max(0, gastosCompraTotal - creditedBackForCuenta(gastoCuenta));
      if (netoGastoAdicional > 0.005) {
        const gBalCheck = accountingEngine.verificarSaldoDisponible(
          formaPagoGastos,
          netoGastoAdicional,
          formaPagoGastos === 'BANCO' && resolvedGastoBankCode !== 'BANCO' ? resolvedGastoBankCode : undefined
        );
        if (!gBalCheck.disponible) {
          setPurchaseError(gBalCheck.error || `Saldo insuficiente en ${formaPagoGastos === 'CAJA' ? 'Caja' : 'Banco'} para cubrir los gastos de compra.`);
          return;
        }
      }
    }

    // Build items payload con costeo puesto en bodega y precio de venta calculado
    const itemsPayload: PurchaseItem[] = cartItems.map(item => {
      const sub = item.quantity * item.customCost;
      const costing = itemCostingMap.get(item.product.id);
      const pricing = costing?.pricing;
      return {
        productId: item.product.id,
        code: item.product.code,
        name: item.product.name,
        quantity: item.quantity,
        unit: item.unit || item.product.unit || 'UND',
        cost: item.customCost,
        taxRate: item.product.taxRate ?? 15,
        taxType: item.product.taxType,
        subtotal: sub,
        gastoAsignadoLinea: costing?.gastoLinea ?? 0,
        gastoAsignadoUnitario: costing?.gastoUnitario ?? 0,
        costoPuestoBodega: costing?.costoPuestoBodega ?? item.customCost,
        utilidadPorcentaje: pricing?.utilidadPorcentaje ?? item.utilidadPorcentaje,
        modoUtilidad: item.modoUtilidad,
        aplicaImpuestoVenta: item.aplicaImpuestoVenta,
        tasaImpuestoVenta: item.aplicaImpuestoVenta ? item.tasaImpuestoVenta : 0,
        precioVentaBase: pricing?.precioVentaSinIva,
        precioVentaFinal: pricing?.precioVentaConIva,
        precioActualizadoEnCatalogo: item.actualizarPrecioProducto
      };
    });

    const cleanGastosDetalle = gastosCompraDetalle
      .filter(g => Number(g.monto || 0) > 0)
      .map(g => ({
        id: g.id,
        concepto: g.concepto.trim() || 'Gasto de compra',
        monto: Number(Number(g.monto || 0).toFixed(2))
      }));

    const gastosCompraPayload: PurchaseGastosCompra | undefined =
      gastosCompraTotal > 0
        ? {
            total: gastosCompraTotal,
            detalle: cleanGastosDetalle,
            metodoProrrateo: metodoProrrateoGastos,
            formaPago: formaPagoGastos,
            cuentaPagoCodigo:
              formaPagoGastos === 'CAJA'
                ? configuredCaja
                : formaPagoGastos === 'BANCO'
                  ? resolvedGastoBankCode
                  : undefined,
            cuentaPagoNombre:
              formaPagoGastos === 'CAJA'
                ? 'Caja Moneda Nacional (Efectivo)'
                : formaPagoGastos === 'BANCO'
                  ? gastoBankAcct?.nombre || 'Banco'
                  : undefined,
            capitalizarEnInventario: capitalizarGastosEnInventario
          }
        : undefined;

    const finalSucursal = sucursal || (branchOptions[0] || 'Casa Matriz Managua');
    const finalBodega = bodega || (warehouseOptions[0] || 'Bodega Principal');
    const finalReceiver = receiverName || (receiverOptions[0] || 'Usuario Administrador');

    const isPaidImmediateContado = paymentType === 'Contado' && paymentStatus === 'pagado';
    const resolvedBankCode =
      isPaidImmediateContado && (paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque')
        ? ((availableBankAccounts.find(b => b.codigo === selectedBankCode) || availableBankAccounts[0])?.codigo || selectedBankCode)
        : undefined;
    const resolvedBankName =
      isPaidImmediateContado && (paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque')
        ? ((availableBankAccounts.find(b => b.codigo === selectedBankCode) || availableBankAccounts[0])?.nombre || 'Banco')
        : undefined;

    const preservedCreditPayments = editingPurchase
      ? (editingPurchase.payments || []).filter(p => !String(p.id).startsWith('pay-pur-'))
      : [];
    const totalAbonadoPrevio = preservedCreditPayments.reduce(
      (acc, p) => acc + (p.type === 'nota_debito' ? -Number(p.amount || 0) : Number(p.amount || 0)),
      0
    );

    const resolvedPaymentStatus: 'pagado' | 'pendiente' | 'por_pagar' =
      paymentType === 'Crédito'
        ? (totalAbonadoPrevio >= builderTotals.netoAPagar - 0.01 && totalAbonadoPrevio > 0 ? 'pagado' : 'pendiente')
        : paymentStatus === 'pagado'
          ? 'pagado'
          : (totalAbonadoPrevio >= builderTotals.netoAPagar - 0.01 && totalAbonadoPrevio > 0 ? 'pagado' : 'por_pagar');

    const resolvedPayments =
      isPaidImmediateContado
        ? [
            {
              id: `pay-pur-${Date.now()}`,
              date: new Date().toISOString(),
              amount: builderTotals.netoAPagar,
              paymentMethod: paymentMethod,
              origenFondos: (paymentMethod === 'Efectivo' ? 'CAJA' : 'BANCO') as 'CAJA' | 'BANCO',
              reference: paymentReference.trim() || 'Pago de contado contra entrega',
              bankAccountCodigo: resolvedBankCode,
              bankAccountName: resolvedBankName,
            }
          ]
        : preservedCreditPayments;

    // Create or update purchase object
    const newPurchase: Purchase = {
      ...(editingPurchase || {}),
      id: editingPurchase ? editingPurchase.id : `pur-${Date.now()}`,
      number: purchaseNumber || autoNumber,
      date: invoiceDate ? `${invoiceDate}T12:00:00.000Z` : (editingPurchase?.date || new Date().toISOString()),
      supplier: finalSupplier,
      items: itemsPayload,
      subtotal: builderTotals.subtotal,
      taxTotal: builderTotals.taxTotal,
      total: builderTotals.total,
      gastosCompra: gastosCompraPayload,
      costoTotalBodega: builderTotals.costoTotalBodega,
      paymentTerm: paymentType,
      paymentStatus: resolvedPaymentStatus,
      paymentMethod:
        paymentType === 'Crédito'
          ? 'Crédito'
          : isPaidImmediateContado
            ? paymentMethod
            : 'Contado',
      origenFondos: isPaidImmediateContado
        ? (paymentMethod === 'Efectivo' ? 'CAJA' : 'BANCO')
        : undefined,
      notes,
      invoiceSeries: invoiceSeries.trim() || undefined,
      sucursal: finalSucursal,
      bodega: finalBodega,
      receptionDate: receptionDate || undefined,
      receiverName: finalReceiver,
      remisionNumber: remisionNumber.trim() || undefined,
      creditDays: paymentType === 'Crédito' ? creditDays : undefined,
      paymentReference: isPaidImmediateContado ? (paymentReference.trim() || undefined) : undefined,
      linkedOrderId: selectedOrderIdToImport || editingPurchase?.linkedOrderId || undefined,
      orderNumber: selectedOrderIdToImport
        ? purchaseOrders.find(o => o.id === selectedOrderIdToImport)?.orderNumber
        : editingPurchase?.orderNumber,
      applyRetencion1: false,
      applyRetencion2: false,
      tipoRetencionDgi: 'EXENTO',
      alicuotaRetencionIr: 0,
      retencion1Monto: 0,
      retencion2Monto: 0,
      totalRetenciones: 0,
      retencionComprobante: undefined,
      netoAPagar: builderTotals.total,
      bankAccountCodigo: resolvedBankCode,
      bankAccountName: resolvedBankName,
      payments: resolvedPayments,
      expirationDate: paymentType === 'Crédito'
        ? (expirationDate || estimatedDueDate || new Date(Date.now() + creditDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0])
        : undefined
    };

    try {
      // 1. Guardar compra y registrar en libro financiero simplificado
      if (editingPurchase && onUpdatePurchase) {
        await onUpdatePurchase(newPurchase);
      } else {
        await onAddPurchase(newPurchase);
      }

      if (supplierMode === 'manual' && saveManualSupplierToDirectory && onAddSupplier) {
        onAddSupplier(finalSupplier);
      }

      // 2. Adjust products inventory stocks (diferencial si es edición), landed cost & updated selling price
      const prevQtyByProdId = new Map<string, number>();
      if (editingPurchase) {
        (editingPurchase.items || []).forEach(prevIt => {
          const matchedProd = products.find(p => p.id === prevIt.productId || (prevIt.code && p.code === prevIt.code));
          if (matchedProd) {
            prevQtyByProdId.set(
              matchedProd.id,
              (prevQtyByProdId.get(matchedProd.id) || 0) + Number(prevIt.quantity || 0)
            );
          }
        });
      }

      const purchasedByProd = new Map<string, {
        totalQty: number;
        newCost?: number;
        newPrice?: number;
        newTaxRate?: number;
        newTaxType?: ProductTaxType;
      }>();
      cartItems.forEach(item => {
        const currentProduct = products.find(p => p.id === item.product.id || p.code === item.product.code);
        if (currentProduct) {
          const prevEntry = purchasedByProd.get(currentProduct.id);
          const costing = itemCostingMap.get(item.product.id);
          const landedCost = costing?.costoPuestoBodega ?? item.customCost;
          const shouldUpdateCost = (capitalizarGastosEnInventario && gastosCompraTotal > 0) || item.actualizarPrecioProducto || Boolean(editingPurchase);
          const nextCost = shouldUpdateCost ? Number(landedCost.toFixed(2)) : prevEntry?.newCost;
          const nextPrice = item.actualizarPrecioProducto && costing?.pricing
            ? costing.pricing.precioVentaSinIva
            : prevEntry?.newPrice;
          const nextTax = item.actualizarPrecioProducto
            ? (item.aplicaImpuestoVenta ? item.tasaImpuestoVenta : 0)
            : prevEntry?.newTaxRate;
          const nextTaxType: ProductTaxType | undefined = item.actualizarPrecioProducto
            ? (item.aplicaImpuestoVenta ? 'iva_15' : (item.taxTypeVenta === 'sin_iva' ? 'sin_iva' : 'exento'))
            : prevEntry?.newTaxType;

          purchasedByProd.set(currentProduct.id, {
            totalQty: (prevEntry?.totalQty || 0) + Number(item.quantity || 0),
            newCost: nextCost,
            newPrice: nextPrice,
            newTaxRate: nextTax,
            newTaxType: nextTaxType
          });
        }
      });

      const affectedProdIds = new Set<string>([
        ...Array.from(prevQtyByProdId.keys()),
        ...Array.from(purchasedByProd.keys())
      ]);

      if (onUpdateProductsFromPurchase) {
        const batchUpdates: Array<{
          productId: string;
          newStock: number;
          newCost?: number;
          newPrice?: number;
          newTaxRate?: number;
          newTaxType?: ProductTaxType;
        }> = [];
        affectedProdIds.forEach(prodId => {
          const currentProduct = products.find(p => p.id === prodId);
          if (currentProduct) {
            const prevQty = prevQtyByProdId.get(prodId) || 0;
            const newData = purchasedByProd.get(prodId);
            const qtyDelta = (newData?.totalQty || 0) - prevQty;
            batchUpdates.push({
              productId: prodId,
              newStock: Math.max(0, Number(currentProduct.stock || 0) + qtyDelta),
              newCost: newData?.newCost,
              newPrice: newData?.newPrice,
              newTaxRate: newData?.newTaxRate,
              newTaxType: newData?.newTaxType
            });
          }
        });
        if (batchUpdates.length > 0) {
          onUpdateProductsFromPurchase(batchUpdates);
        }
      } else {
        affectedProdIds.forEach(prodId => {
          const currentProduct = products.find(p => p.id === prodId);
          if (currentProduct) {
            const prevQty = prevQtyByProdId.get(prodId) || 0;
            const newData = purchasedByProd.get(prodId);
            const qtyDelta = (newData?.totalQty || 0) - prevQty;
            onUpdateProductStock(prodId, Math.max(0, Number(currentProduct.stock || 0) + qtyDelta));
          }
        });
      }

      // 2b. Registrar o actualizar entrada en Kardex y Movimientos usando costo puesto en bodega
      try {
        const kardexPayload = {
          id: newPurchase.id,
          number: newPurchase.number,
          date: newPurchase.date,
          supplierName: newPurchase.supplier?.name,
          items: cartItems.map(it => {
            const costing = itemCostingMap.get(it.product.id);
            const unitCostForKardex = capitalizarGastosEnInventario
              ? Number((costing?.costoPuestoBodega ?? it.customCost) || 0)
              : Number(it.customCost || 0);
            return {
              productId: it.product.id,
              name: it.product.name,
              code: it.product.code,
              quantity: Number(it.quantity || 0),
              cost: unitCostForKardex
            };
          })
        };
        if (editingPurchase) {
          inventoryCostingService.actualizarEntradaPorCompra(kardexPayload, newPurchase.receiverName || 'Compras y Almacén');
        } else {
          inventoryCostingService.registrarEntradaPorCompra(kardexPayload, newPurchase.receiverName || 'Compras y Almacén');
        }
      } catch (kardexErr) {
        console.warn('[KARDEX] Aviso registrando/actualizando compra en kardex:', kardexErr);
      }

      // 3. Mark linked order as received if imported
      if (selectedOrderIdToImport) {
        const orderToUpdate = purchaseOrders.find(o => o.id === selectedOrderIdToImport);
        if (orderToUpdate) {
          onUpdatePurchaseOrder({
            ...orderToUpdate,
            status: 'recibida',
            linkedPurchaseId: newPurchase.id,
            convertedAt: new Date().toISOString()
          });
        }
      }

      setEditingPurchase(null);
      setShowAddModal(false);
    } catch (err: any) {
      setPurchaseError(err?.message || `No se puede ${editingPurchase ? 'actualizar' : 'registrar'} la compra ${newPurchase.number}.`);
    }
  };

  const handleOpenVoidModal = (purchase: Purchase) => {
    if (!canAnularCompra || !onVoidPurchase) {
      setPurchasesBanner('Permiso denegado: requiere compras.anular para anular compras.');
      return;
    }
    if (purchase.status === 'anulada') return;
    setPurchaseToVoid(purchase);
    setVoidReason('');
    setVoidError('');
  };

  const handleConfirmVoid = async () => {
    if (!purchaseToVoid || !onVoidPurchase) return;
    const cleanMotivo = voidReason.trim();
    if (cleanMotivo.length < 3) {
      setVoidError('Debe indicar el motivo de la anulación (mínimo 3 caracteres).');
      return;
    }
    setVoidError('');
    setIsVoiding(true);
    try {
      await onVoidPurchase(purchaseToVoid.id, cleanMotivo);
      if (selectedPurchase?.id === purchaseToVoid.id) {
        setShowDetailsModal(false);
        setSelectedPurchase(null);
      }
      setPurchaseToVoid(null);
      setVoidReason('');
    } catch (err: any) {
      setVoidError(err?.message || `No se pudo anular la compra ${getPurchaseNumber(purchaseToVoid)}.`);
    } finally {
      setIsVoiding(false);
    }
  };

  const handleOpenPayModal = (purchase: Purchase) => {
    if (!canPagarCompra || !onUpdatePurchase) {
      setPurchasesBanner('Permiso denegado: no cuenta con permisos para registrar pagos en compras.');
      return;
    }
    if (purchase.status === 'anulada' || !isContadoPorPagar(purchase)) return;
    const balance = getPurchaseBalance(purchase);
    setPurchaseToPay(purchase);
    setPayAmount(balance.toFixed(2));
    setPayDate(hoyLocal());
    setPayMethod('Efectivo');
    setPayBankCode(
      availableBankAccounts[0]?.codigo ||
      accountingEngine.getConfiguredAccountCode('bancos', '')
    );
    setPayReference('');
    setPayNotes('');
    setPayError('');
  };

  const payModalTreasuryInfo = useMemo(() => {
    const isCash = payMethod === 'Efectivo';
    const bankAcc = availableBankAccounts.find(b => b.codigo === payBankCode) || availableBankAccounts[0];
    const bankId = !isCash ? (bankAcc?.codigo || payBankCode || undefined) : undefined;
    const origen: 'CAJA' | 'BANCO' = isCash ? 'CAJA' : 'BANCO';
    const label = isCash ? 'Caja General' : (bankAcc?.nombre || 'Banco');
    const available = isCash
      ? accountingEngine.getSaldoCaja()
      : accountingEngine.getSaldoBanco(bankId && bankId !== 'BANCO' ? bankId : undefined);
    return { isCash, origen, bankId, bankName: bankAcc?.nombre || 'Banco', label, available };
  }, [payMethod, payBankCode, availableBankAccounts, purchaseToPay]);

  const handleConfirmDirectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseToPay || !onUpdatePurchase) return;

    const balance = getPurchaseBalance(purchaseToPay);
    const amountNum = Number(Number(payAmount || 0).toFixed(2));

    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setPayError('Ingrese un monto de pago mayor a cero.');
      return;
    }
    if (amountNum > balance + 0.01) {
      setPayError(`El monto ingresado (C$ ${formatMoney(amountNum)}) supera el saldo pendiente (C$ ${formatMoney(balance)}).`);
      return;
    }

    const effectiveDate = payDate || hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(effectiveDate)) {
      setPayError(`Operación bloqueada: El período contable ${effectiveDate.slice(0, 7)} se encuentra cerrado.`);
      return;
    }

    const balCheck = accountingEngine.verificarSaldoDisponible(
      payModalTreasuryInfo.origen,
      amountNum,
      payModalTreasuryInfo.bankId
    );
    if (!balCheck.disponible) {
      setPayError(balCheck.error || `Saldo insuficiente en ${payModalTreasuryInfo.label} para registrar este pago.`);
      return;
    }

    const newPayment: PaymentHistoryItem = {
      id: `pay-cont-${Date.now()}`,
      date: effectiveDate,
      amount: amountNum,
      type: 'abono',
      paymentMethod: payMethod,
      origenFondos: payModalTreasuryInfo.origen,
      bankAccountCodigo: payModalTreasuryInfo.isCash ? undefined : payModalTreasuryInfo.bankId,
      bankAccountName: payModalTreasuryInfo.isCash ? undefined : payModalTreasuryInfo.bankName,
      reference: payReference.trim() || `Pago compra ${getPurchaseNumber(purchaseToPay)}`,
      notes: payNotes.trim() || undefined,
    };

    const existingPayments = Array.isArray(purchaseToPay.payments) ? purchaseToPay.payments : [];
    const nextPayments = [...existingPayments, newPayment];
    const invoiceBase = Number(purchaseToPay.netoAPagar ?? purchaseToPay.total ?? 0);
    const nextPaidTotal = nextPayments.reduce((acc, item) => {
      if (item.type === 'nota_debito' || item.paymentMethod === 'Nota de Débito') {
        return acc - Number(item.amount || 0);
      }
      return acc + Number(item.amount || 0);
    }, 0);
    const nextBalance = Math.max(0, Number((invoiceBase - nextPaidTotal).toFixed(2)));
    const isNowFullyPaid = nextBalance <= 0.01;

    const updatedPurchase: Purchase = {
      ...purchaseToPay,
      paymentTerm: 'Contado',
      paymentStatus: isNowFullyPaid ? 'pagado' : 'por_pagar',
      paymentMethod: isNowFullyPaid && existingPayments.length === 0 ? payMethod : (purchaseToPay.paymentMethod || 'Contado'),
      payments: nextPayments,
    };

    setPayError('');
    setIsSavingPay(true);
    try {
      await onUpdatePurchase(updatedPurchase);
      if (selectedPurchase?.id === updatedPurchase.id) {
        setSelectedPurchase(updatedPurchase);
      }
      setPurchaseToPay(null);
    } catch (err: any) {
      setPayError(err?.message || `No se pudo registrar el pago para la compra ${getPurchaseNumber(purchaseToPay)}.`);
    } finally {
      setIsSavingPay(false);
    }
  };

  // Helpers defensivos para compras hidratadas desde PostgreSQL o caché legada
  const getPurchaseNumber = (p: Purchase): string =>
    String(p?.number ?? (p as any)?.invoiceNumber ?? p?.id ?? '');

  const getPurchasePaymentStatus = (p: Purchase): 'pagado' | 'por_pagar' | 'pendiente_cxp' => {
    const balance = getPurchaseBalance(p);
    if (isCreditPurchase(p)) {
      return balance <= 0.01 || p?.paymentStatus === 'pagado' ? 'pagado' : 'pendiente_cxp';
    }
    if (isContadoPorPagar(p)) {
      return 'por_pagar';
    }
    return 'pagado';
  };

  // Filter purchases
  const filteredPurchases = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return (Array.isArray(purchases) ? purchases : []).filter(p => {
      if (!p) return false;
      const num = getPurchaseNumber(p).toLowerCase();
      const supName = String(p.supplier?.name || '').toLowerCase();
      const supRuc = String(p.supplier?.ruc || '').toLowerCase();
      const notesStr = String(p.notes || '').toLowerCase();
      return num.includes(q) || supName.includes(q) || supRuc.includes(q) || notesStr.includes(q);
    });
  }, [purchases, searchQuery]);

  // Overall statistics (excluye compras anuladas)
  const statistics = useMemo(() => {
    const list = Array.isArray(purchases)
      ? purchases.filter(p => Boolean(p) && p.status !== 'anulada')
      : [];
    const total = list.reduce((acc, curr) => acc + (Number(curr.total) || 0), 0);
    const paid = list.reduce((acc, curr) => {
      const invTotal = Number(curr.netoAPagar ?? curr.total ?? 0);
      const paidAmt = getPurchasePaidAmount(curr);
      return acc + Math.min(invTotal, paidAmt);
    }, 0);
    const pendingCxP = list
      .filter(p => isCreditPurchase(p))
      .reduce((acc, curr) => acc + getPurchaseBalance(curr), 0);
    const porPagarContado = list
      .filter(p => isContadoPorPagar(p))
      .reduce((acc, curr) => acc + getPurchaseBalance(curr), 0);
    return { total, paid, pendingCxP, porPagarContado };
  }, [purchases]);

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-2.5">
      {purchasesBanner && (
        <div className="px-3.5 py-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2 shadow-2xs shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="text-rose-600 shrink-0" />
            <span className="font-semibold">{purchasesBanner}</span>
          </div>
          <button type="button" onClick={() => setPurchasesBanner('')} className="text-rose-600 hover:text-rose-900 font-bold text-xs cursor-pointer">
            Cerrar
          </button>
        </div>
      )}
      
      {/* 0. SUB-MODULE TABS HEADER + ACCIÓN PRINCIPAL */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('facturas')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeSubTab === 'facturas'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <ShoppingBag size={14} />
            <span>Facturas de Compra / Abastecimiento</span>
            <span className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeSubTab === 'facturas' ? 'bg-blue-800 text-blue-100' : 'bg-slate-200 text-slate-700'
            }`}>
              {purchases.length}
            </span>
          </button>

          {canOrdenesCompra && (
            <button
              type="button"
              onClick={() => setActiveSubTab('ordenes')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeSubTab === 'ordenes'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <FileText size={14} />
              <span>Órdenes de Compra (OC)</span>
              <span className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeSubTab === 'ordenes' ? 'bg-blue-800 text-blue-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {purchaseOrders.length}
              </span>
              {purchaseOrders.filter(o => o.status === 'solicitada' || o.status === 'aprobada').length > 0 && (
                <span className="bg-amber-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold animate-pulse">
                  {purchaseOrders.filter(o => o.status === 'solicitada' || o.status === 'aprobada').length} pendientes
                </span>
              )}
            </button>
          )}
        </div>

        {activeSubTab === 'facturas' && canCrearCompra ? (
          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs shrink-0"
          >
            <Plus size={14} />
            <span>Registrar Compra / Restablecer Stock</span>
          </button>
        ) : (
          <div className="text-[11px] text-slate-400 font-mono hidden md:flex items-center gap-1.5 px-2">
            <Truck size={13} className="text-slate-400" />
            <span>Gestión de Aprovisionamiento & Proveedores</span>
          </div>
        )}
      </div>

      {/* RENDER ACTIVE SUBMODULE */}
      {activeSubTab === 'ordenes' && canOrdenesCompra ? (
        <PurchaseOrdersView
          purchaseOrders={purchaseOrders}
          suppliers={suppliers}
          products={products}
          onAddPurchaseOrder={onAddPurchaseOrder}
          onUpdatePurchaseOrder={onUpdatePurchaseOrder}
          onDeletePurchaseOrder={onDeletePurchaseOrder}
          onConvertToPurchase={handleConvertToPurchase}
          onAddSupplier={onAddSupplier}
          onViewPurchaseDetail={(purId) => {
            const found = purchases.find(p => p.id === purId);
            if (found) {
              setActiveSubTab('facturas');
              setSelectedPurchase(found);
              setShowDetailsModal(true);
            }
          }}
        />
      ) : (
        <>
          <div className="flex-1 flex flex-col min-h-0 space-y-2.5">
            {/* 1. COMPACT SUMMARY METRIC CARDS */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
              <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Total Compras</span>
                  <span className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight block">
                    C$ {formatMoney(statistics.total)}
                  </span>
                </div>
                <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
                  <ShoppingBag size={16} />
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Compras Pagadas</span>
                  <span className="text-base sm:text-lg font-extrabold text-emerald-600 font-mono leading-tight block">
                    C$ {formatMoney(statistics.paid)}
                  </span>
                </div>
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
                  <Check size={16} />
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Compras a Crédito (CxP)</span>
                  <span className="text-base sm:text-lg font-extrabold text-amber-600 font-mono leading-tight block">
                    C$ {formatMoney(statistics.pendingCxP)}
                  </span>
                  {statistics.porPagarContado > 0.01 && (
                    <span className="text-[10px] font-semibold text-orange-600 font-mono block truncate">
                      Por pagar (contado): C$ {formatMoney(statistics.porPagarContado)}
                    </span>
                  )}
                </div>
                <div className="p-2 bg-amber-50 text-amber-500 rounded-lg shrink-0">
                  <AlertCircle size={16} />
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-2xs flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block truncate">Proveedores Activos</span>
                  <span className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight block">
                    {suppliers.length}
                  </span>
                </div>
                <div className="p-2 bg-slate-100 text-slate-500 rounded-lg shrink-0">
                  <Truck size={16} />
                </div>
              </div>
            </div>

            {/* 2. UNIFIED SEARCH BAR + PURCHASES TABLE RECORDS LIST */}
            <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs min-h-[260px] md:min-h-[420px]">
              {/* Slim Integrated Search Toolbar */}
              <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="relative max-w-sm w-full">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Buscar compra por N° registro, factura, OC # o proveedor..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                  />
                </div>
                <span className="text-[11px] font-semibold text-slate-400 font-mono">
                  {filteredPurchases.length} {filteredPurchases.length === 1 ? 'registro' : 'registros'}
                </span>
              </div>

              <div className="overflow-auto flex-1 min-h-0">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                    <tr className="text-slate-500 font-mono text-[9.5px] uppercase font-bold tracking-wider">
                      <th className="py-2 px-3.5 font-semibold">N° Registro / Factura</th>
                      <th className="py-2 px-3.5 font-semibold">Fecha Emisión</th>
                      <th className="py-2 px-3.5 font-semibold">Proveedor & Destino</th>
                      <th className="py-2 px-3.5 font-semibold">Condición de Pago</th>
                      <th className="py-2 px-3.5 font-semibold">Estado Pago</th>
                      <th className="py-2 px-3.5 font-semibold text-right">Total Factura</th>
                      <th className="py-2 px-3.5 font-semibold text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredPurchases.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-20 text-center">
                          <div className="flex flex-col items-center justify-center text-slate-400 space-y-2">
                            <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                              <ShoppingBag size={22} className="stroke-[1.5]" />
                            </div>
                            <span className="font-bold text-slate-700 text-sm">No se encontraron compras registradas</span>
                            <p className="text-xs text-slate-400 max-w-sm text-center">
                              No hay facturas de compra registradas en este período o que coincidan con la búsqueda. Haga clic en "Registrar Compra" para agregar una nueva entrada.
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                filteredPurchases.map(p => {
                  const pNumber = getPurchaseNumber(p);
                  const pStatus = getPurchasePaymentStatus(p);
                  const isVoided = p.status === 'anulada';
                  const isCreditRow = isCreditPurchase(p);
                  const isContadoPendingRow = !isVoided && isContadoPorPagar(p);
                  const paidAmt = getPurchasePaidAmount(p);
                  const remainingBalance = getPurchaseBalance(p);
                  const parsedDate = p.date ? new Date(p.date) : null;
                  const dateLabel = parsedDate && !isNaN(parsedDate.getTime())
                    ? parsedDate.toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: '2-digit' })
                    : '—';
                  const conditionLabel = isCreditRow
                    ? 'Crédito'
                    : pStatus === 'por_pagar'
                      ? 'Contado'
                      : (p.paymentMethod && p.paymentMethod !== 'Contado'
                          ? p.paymentMethod
                          : ((p.payments?.length || 0) === 1 ? p.payments![0].paymentMethod : 'Contado'));
                  return (
                  <tr key={p.id} className={isVoided ? 'bg-rose-50/35 hover:bg-rose-50/55 transition-colors' : 'hover:bg-slate-50/60 transition-colors'}>
                    <td className="py-2 px-3.5">
                      <div className={`font-mono font-bold flex items-center gap-1.5 ${isVoided ? 'text-slate-400 line-through' : 'text-blue-600'}`}>
                        <span>{pNumber || 'S/N'}</span>
                      </div>
                      {p.invoiceSeries && (
                        <div className="text-[10px] font-mono text-slate-500">
                          Fac: <strong className={isVoided ? 'text-slate-400 line-through' : 'text-slate-700'}>{p.invoiceSeries}</strong>
                        </div>
                      )}
                      {p.orderNumber && (
                        <div className="text-[9.5px] font-mono text-purple-600">
                          OC: {p.orderNumber}
                        </div>
                      )}
                    </td>
                    <td className={`py-2 px-3.5 whitespace-nowrap ${isVoided ? 'text-slate-400' : 'text-slate-600'}`}>
                      <div className="flex items-center gap-1.5 font-medium">
                        <Calendar size={12} className="text-slate-400" />
                        <span>{dateLabel}</span>
                      </div>
                    </td>
                    <td className="py-2 px-3.5">
                      <div>
                        <span className={`font-bold block ${isVoided ? 'text-slate-500 line-through' : 'text-slate-800'}`}>{p.supplier?.name || 'Proveedor'}</span>
                        <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                          <span>RUC: {p.supplier?.ruc || 'S/N'}</span>
                          {p.bodega && (
                            <>
                              <span>•</span>
                              <span className={isVoided ? 'text-slate-400 font-sans' : 'text-emerald-700 font-sans font-medium'}>{String(p.bodega).split(' - ')[0]}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className={`py-2 px-3.5 font-medium whitespace-nowrap ${isVoided ? 'text-slate-400' : 'text-slate-600'}`}>
                      <div>{conditionLabel}</div>
                      {p.creditDays && isCreditRow && (
                        <div className={`text-[10px] font-semibold ${isVoided ? 'text-slate-400' : 'text-blue-700'}`}>{p.creditDays} días plazo</div>
                      )}
                      {!isVoided && !isCreditRow && paidAmt > 0.01 && remainingBalance > 0.01 && (
                        <div className="text-[10px] font-mono text-emerald-700 font-semibold">
                          Abonado: C$ {formatMoney(paidAmt)}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3.5 whitespace-nowrap">
                      {isVoided ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                          <Ban size={10} />
                          <span>ANULADA</span>
                        </span>
                      ) : pStatus === 'pagado' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          PAGADO
                        </span>
                      ) : pStatus === 'por_pagar' ? (
                        <div className="inline-flex flex-col items-start gap-0.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-orange-50 text-orange-700 border border-orange-200">
                            POR PAGAR
                          </span>
                          {paidAmt > 0.01 && remainingBalance > 0.01 && (
                            <span className="text-[10px] font-mono font-bold text-orange-700">
                              Saldo: C$ {formatMoney(remainingBalance)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-start gap-0.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                            PENDIENTE (CxP)
                          </span>
                          {paidAmt > 0.01 && remainingBalance > 0.01 && (
                            <span className="text-[10px] font-mono font-bold text-amber-700">
                              Saldo: C$ {formatMoney(remainingBalance)}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`py-2 px-3.5 text-right font-mono font-bold whitespace-nowrap ${isVoided ? 'text-slate-400 line-through' : 'text-slate-800'}`}>
                      C$ {formatMoney(Number(p.total) || 0)}
                    </td>
                    <td className="py-2 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 justify-end">
                        {isContadoPendingRow && canPagarCompra && onUpdatePurchase && (
                          <button
                            type="button"
                            onClick={() => handleOpenPayModal(p)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[10.5px] transition flex items-center gap-1 cursor-pointer shadow-2xs"
                            title="Registrar pago o abono a esta compra al contado"
                          >
                            <DollarSign size={11} />
                            <span>Dar Pago</span>
                          </button>
                        )}
                        {!isVoided && canCrearCompra && onUpdatePurchase && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(p)}
                            className="px-2 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-lg font-bold text-[10.5px] transition flex items-center gap-1 cursor-pointer"
                            title="Editar factura de compra"
                          >
                            <Edit3 size={11} />
                            <span>Editar</span>
                          </button>
                        )}
                        {!isVoided && canAnularCompra && onVoidPurchase && (
                          <button
                            type="button"
                            onClick={() => handleOpenVoidModal(p)}
                            className="px-2 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg font-bold text-[10.5px] transition flex items-center gap-1 cursor-pointer"
                            title="Anular factura de compra"
                          >
                            <Ban size={11} />
                            <span>Anular</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => { setSelectedPurchase(p); setShowDetailsModal(true); }}
                          className="px-2 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-bold text-[10.5px] transition flex items-center gap-1 cursor-pointer"
                        >
                          <span>Detalles</span>
                          <ChevronRight size={11} />
                        </button>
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
          </div>

      {/* =========================================================================
          REGISTRAR COMPRA / RESTOCK MODAL (MODAL LATERAL DERECHO CON PASOS 1 & 2)
          ========================================================================= */}
      <AnimatePresence>
        {showAddModal && (
          <div 
            onClick={() => setShowAddModal(false)}
            className="fixed inset-0 bg-slate-950/65 flex justify-end z-50 overflow-hidden"
          >
            <motion.aside 
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-55 w-full max-w-[760px] h-full bg-white shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden text-slate-900"
            >
              
              {/* 1. ENCABEZADO EDITORIAL DEL COMPROBANTE */}
              <div className="bg-white px-5 sm:px-7 pt-4 pb-3.5 flex items-center justify-between gap-4 border-b border-slate-200 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500">
                    <span>Compras</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>{editingPurchase ? 'Edición de factura registrada' : 'Nuevo ingreso a almacén'}</span>
                  </div>
                  <h3 className="font-bold text-slate-950 text-lg sm:text-xl tracking-tight leading-snug mt-0.5 truncate">
                    {editingPurchase ? 'Editar Factura de Compra' : 'Registrar Factura de Compra'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {editingPurchase
                      ? 'Modificar datos de factura, productos, costos y actualizar inventario'
                      : 'Entrada física de existencias a almacén y costeo comercial'}
                  </p>
                </div>

                {/* Referencia documental y cierre */}
                <div className="flex items-center gap-3 shrink-0">
                  <div className="hidden sm:flex flex-col items-end">
                    <span className="text-[11px] font-medium text-slate-400 leading-none mb-1">
                      N° de registro
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono tabular-nums font-semibold text-slate-900 text-sm tracking-tight">
                        {purchaseNumber || autoNumber}
                      </span>
                      {!editingPurchase && (
                        <button
                          type="button"
                          onClick={() => setPurchaseNumber(autoNumber)}
                          title="Recalcular consecutivo"
                          className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                        >
                          <RefreshCw size={12} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="h-8 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    aria-label="Cerrar panel"
                    title="Cerrar panel (Esc)"
                    className="w-9 h-9 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* 2. STEPPER ARQUITECTÓNICO DE 3 PASOS */}
              <nav
                aria-label="Pasos del registro de compra"
                className="bg-slate-50/75 px-4 sm:px-7 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0"
              >
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                  <button
                    type="button"
                    onClick={() => setPurchaseStep('invoice_data')}
                    className={`py-3 border-b-2 text-xs sm:text-[13px] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                      purchaseStep === 'invoice_data'
                        ? 'border-slate-950 text-slate-950 font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    <span className={`font-mono text-[11px] tabular-nums ${
                      purchaseStep === 'invoice_data' ? 'text-slate-950 font-bold' : 'text-slate-400'
                    }`}>
                      01
                    </span>
                    <span>Datos de Factura</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (purchaseStep === 'invoice_data') {
                        handleNextToProducts();
                      } else {
                        setPurchaseStep('products');
                      }
                    }}
                    className={`py-3 border-b-2 text-xs sm:text-[13px] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                      purchaseStep === 'products'
                        ? 'border-slate-950 text-slate-950 font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    <span className={`font-mono text-[11px] tabular-nums ${
                      purchaseStep === 'products' ? 'text-slate-950 font-bold' : 'text-slate-400'
                    }`}>
                      02
                    </span>
                    <span>Ingreso de Productos</span>
                    {cartItems.length > 0 && (
                      <span className="font-mono text-[11px] tabular-nums text-slate-400 font-normal">
                        ({cartItems.length})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (purchaseStep === 'invoice_data') {
                        if (!validateStep1Header()) return;
                        if (cartItems.length === 0) {
                          setPurchaseStep('products');
                          setPurchaseError('Agregue al menos un producto antes de configurar la información de pago.');
                          return;
                        }
                        setPurchaseStep('payment_info');
                      } else if (purchaseStep === 'products') {
                        handleNextToPayment();
                      }
                    }}
                    className={`py-3 border-b-2 text-xs sm:text-[13px] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                      purchaseStep === 'payment_info'
                        ? 'border-slate-950 text-slate-950 font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    <span className={`font-mono text-[11px] tabular-nums ${
                      purchaseStep === 'payment_info' ? 'text-slate-950 font-bold' : 'text-slate-400'
                    }`}>
                      03
                    </span>
                    <span>Información de Pago</span>
                  </button>
                </div>

                <div className="hidden md:block shrink-0">
                  <span className="text-xs text-slate-400 font-medium tabular-nums">
                    {purchaseStep === 'invoice_data'
                      ? 'Paso 1 de 3'
                      : purchaseStep === 'products'
                        ? 'Paso 2 de 3'
                        : 'Paso 3 de 3'}
                  </span>
                </div>
              </nav>

              {/* 3. FORM BODY */}
              <form onSubmit={handleSubmitPurchase} className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-100/40">
                
                {/* =====================================================================
                    PASO 1: DATOS DE FACTURA, PROVEEDOR Y LOGÍSTICA
                    ===================================================================== */}
                {purchaseStep === 'invoice_data' && (
                  <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
                    <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 divide-y divide-slate-200/80 custom-scrollbar">

                      {/* Alerta de validación si existe */}
                      {stepValidationError && (
                        <div className="pb-5">
                          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-xs flex items-center gap-2.5">
                            <AlertCircle size={16} className="text-rose-600 shrink-0" />
                            <span className="font-medium leading-relaxed">{stepValidationError}</span>
                          </div>
                        </div>
                      )}

                      {/* SECCIÓN 0: VINCULAR CON ORDEN DE COMPRA (OPCIONAL) */}
                      {purchaseOrders.length > 0 && (
                        <section className="pb-5 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <h4 className="text-sm font-semibold text-slate-900">Orden de compra</h4>
                              <p className="text-xs text-slate-500 mt-0.5">Opcional: precargue proveedor, productos y costos desde una OC pendiente.</p>
                            </div>
                            {selectedOrderIdToImport && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrderIdToImport('');
                                  setPurchaseNumber(autoNumber);
                                }}
                                className="text-xs text-rose-600 hover:text-rose-700 font-medium hover:underline cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Desvincular OC
                              </button>
                            )}
                          </div>

                          <select
                            value={selectedOrderIdToImport}
                            onChange={(e) => handleImportOrderIntoModal(e.target.value)}
                            className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors cursor-pointer"
                          >
                            <option value="">Ingreso manual libre (o seleccione una orden de compra)</option>
                            {purchaseOrders.filter(o => o.status !== 'recibida').map(o => (
                              <option key={o.id} value={o.id}>
                                {o.orderNumber} · {o.supplier.name} · C$ {o.total.toFixed(2)} ({o.status.toUpperCase()})
                              </option>
                            ))}
                          </select>

                          {selectedOrderIdToImport && (
                            <div className="px-3 py-2 bg-emerald-50/80 rounded-lg border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2 font-medium">
                              <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                              <span>Datos, productos, costos y proveedor precargados desde la OC.</span>
                            </div>
                          )}
                        </section>
                      )}

                      {/* SECCIÓN 1: PROVEEDOR (REGISTRADO O INGRESO MANUAL) */}
                      <section className={`${purchaseOrders.length > 0 ? 'py-5' : 'pb-5'} space-y-4`}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-semibold text-slate-900">Proveedor abastecedor *</h4>
                            <p className="text-xs text-slate-500 mt-0.5">Seleccione un proveedor registrado o ingrese uno ocasional al contado.</p>
                          </div>

                          {/* Control segmentado limpio */}
                          <div className="inline-flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200/80 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSupplierMode('registered');
                                setCreditBlockedAlert(false);
                                if (suppliers.length > 0 && !selectedSupplierId) {
                                  setSelectedSupplierId(suppliers[0].id);
                                }
                              }}
                              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                supplierMode === 'registered'
                                  ? 'bg-white text-slate-950 font-semibold shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Registrado
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSupplierMode('manual');
                                setCreditBlockedAlert(false);
                                if (paymentType === 'Crédito') {
                                  setPaymentType('Contado');
                                  setPaymentMethod('Transferencia');
                                  setPaymentStatus('pagado');
                                }
                              }}
                              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                supplierMode === 'manual'
                                  ? 'bg-white text-slate-950 font-semibold shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Ingreso manual
                            </button>
                          </div>
                        </div>

                        {/* MODE 1: PROVEEDOR REGISTRADO */}
                        {supplierMode === 'registered' ? (
                          suppliers.length === 0 ? (
                            <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
                              <div className="font-semibold flex items-center gap-1.5">
                                <AlertCircle size={14} className="text-amber-600 shrink-0" />
                                <span>No hay proveedores en el directorio</span>
                              </div>
                              <p className="text-amber-800 leading-relaxed">
                                Use <strong>Ingreso manual</strong> para compras al contado, o registre primero el proveedor en el módulo de <strong>Proveedores</strong> para habilitar compras al crédito.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <select
                                value={selectedSupplierId}
                                onChange={(e) => {
                                  const supId = e.target.value;
                                  setSelectedSupplierId(supId);
                                  setCreditBlockedAlert(false);
                                  setPurchaseError('');
                                  const found = suppliers.find(s => s.id === supId);
                                  if (found) {
                                    const supCheck = validateSupplierForCredit('registered', found);
                                    const isCred = supCheck.valid;
                                    setPaymentType(isCred ? 'Crédito' : 'Contado');
                                    setPaymentMethod(isCred ? 'Crédito' : 'Transferencia');
                                    setPaymentStatus(isCred ? 'pendiente' : 'pagado');
                                    if (isCred && found.diasCredito) {
                                      setCreditDays(found.diasCredito);
                                    }
                                  }
                                }}
                                required
                                className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors cursor-pointer"
                              >
                                {suppliers.map(s => {
                                  const sCheck = validateSupplierForCredit('registered', s);
                                  return (
                                    <option key={s.id} value={s.id}>
                                      {s.name} — RUC: {s.ruc || 'S/N'} {sCheck.valid ? `(Crédito ${s.diasCredito}d · Lím C$ ${formatMoney(s.limiteCredito || 0)})` : s.tipoCuenta === 'Crédito' ? '(Crédito — Config. incompleta)' : '(Contado)'}
                                    </option>
                                  );
                                })}
                              </select>

                              {/* Resumen sobrio del proveedor */}
                              {currentSelectedSupplier && (
                                <div className="rounded-lg border border-slate-200 bg-slate-50/75 px-4 py-3 text-xs space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-900 text-[13px] truncate">
                                      {currentSelectedSupplier.name}
                                    </span>
                                    <span className="font-mono tabular-nums text-xs text-slate-600 shrink-0">
                                      RUC: <strong className="font-semibold text-slate-900">{currentSelectedSupplier.ruc || 'Sin RUC'}</strong>
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                                    <span className="truncate">{currentSelectedSupplier.address || 'Dirección no especificada'}</span>
                                    <span aria-hidden="true" className="text-slate-300">·</span>
                                    <span className="font-mono tabular-nums">{currentSelectedSupplier.phone || 'Sin teléfono'}</span>
                                    <span aria-hidden="true" className="text-slate-300">·</span>
                                    <span>Contacto: {currentSelectedSupplier.contactName || 'Ventas'}</span>
                                  </div>

                                  <div className="pt-2 border-t border-slate-200/80">
                                    {supplierCreditCheck.valid ? (
                                      <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                                        <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                                        <span>Habilitado para crédito · Plazo {supplierCreditCheck.creditDays} días · Límite C$ {formatMoney(supplierCreditCheck.creditLimit)}</span>
                                      </span>
                                    ) : (
                                      <span className="text-xs font-medium text-amber-800 inline-flex items-center gap-1.5">
                                        <AlertCircle size={14} className="text-amber-600 shrink-0" />
                                        <span>Solo contado — Para crédito falta: {supplierCreditCheck.missingFields.join(', ')}</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        ) : (
                          /* MODE 2: INGRESO MANUAL DE PROVEEDOR */
                          <div className="space-y-3.5">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Nombre o razón social *
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="Ej. Distribuidora Central S.A."
                                value={manualSupplierName}
                                onChange={(e) => setManualSupplierName(e.target.value)}
                                className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                  RUC / Cédula
                                </label>
                                <input
                                  type="text"
                                  placeholder="Ej. J0310000123456"
                                  value={manualSupplierRuc}
                                  onChange={(e) => setManualSupplierRuc(e.target.value)}
                                  className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                  Teléfono / Contacto *
                                </label>
                                <input
                                  type="text"
                                  required
                                  placeholder="Ej. +505 2244-5566"
                                  value={manualSupplierPhone}
                                  onChange={(e) => setManualSupplierPhone(e.target.value)}
                                  className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Dirección del proveedor *
                              </label>
                              <input
                                type="text"
                                required
                                placeholder="Ej. Km 4 Carretera Norte, Managua"
                                value={manualSupplierAddress}
                                onChange={(e) => setManualSupplierAddress(e.target.value)}
                                className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                              />
                            </div>

                            <label className="inline-flex items-center gap-2 pt-0.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={saveManualSupplierToDirectory}
                                onChange={(e) => setSaveManualSupplierToDirectory(e.target.checked)}
                                className="w-4 h-4 text-slate-900 rounded border-slate-300 focus:ring-slate-900/20 cursor-pointer"
                              />
                              <span className="text-xs font-medium text-slate-700">
                                Guardar este proveedor en mi directorio permanente
                              </span>
                            </label>

                            <div className="p-3 bg-amber-50/75 border border-amber-200/90 rounded-lg text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
                              <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                              <span>
                                <strong>Solo compras al contado:</strong> Para comprar al crédito, el proveedor debe estar registrado con RUC, contacto, dirección, plazo y límite en <strong>Proveedores</strong>.
                              </span>
                            </div>
                          </div>
                        )}
                      </section>

                      {/* SECCIÓN 2: DOCUMENTO FISCAL Y FECHAS */}
                      <section className="py-5 space-y-4">
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">Documento fiscal y fechas</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Referencia del comprobante del proveedor y fechas de ingreso.</p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              N° de factura fiscal / serie
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. FAC-001-09823 / A-449"
                              value={invoiceSeries}
                              onChange={(e) => setInvoiceSeries(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums font-medium text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Guía de remisión / flete
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. GUIA-8899 / Transportes Sol"
                              value={remisionNumber}
                              onChange={(e) => setRemisionNumber(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Fecha de emisión *
                            </label>
                            <input
                              type="date"
                              required
                              value={invoiceDate}
                              onChange={(e) => setInvoiceDate(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Fecha de entrada a bodega *
                            </label>
                            <input
                              type="date"
                              required
                              value={receptionDate}
                              onChange={(e) => setReceptionDate(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-mono tabular-nums font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors"
                            />
                          </div>
                        </div>
                      </section>

                      {/* SECCIÓN 3: DESTINO Y RECEPCIÓN EN ALMACÉN */}
                      <section className="pt-5 pb-2 space-y-4">
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">Destino y recepción en almacén</h4>
                          <p className="text-xs text-slate-500 mt-0.5">Sucursal, bodega donde ingresarán las existencias y responsable.</p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Sucursal receptora *
                            </label>
                            <select
                              value={sucursal}
                              onChange={(e) => setSucursal(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors cursor-pointer"
                            >
                              {branchOptions.map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Bodega de entrada (Stock) *
                            </label>
                            <select
                              value={bodega}
                              onChange={(e) => setBodega(e.target.value)}
                              className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors cursor-pointer"
                            >
                              {warehouseOptions.map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                            Responsable de recepción *
                          </label>
                          <select
                            value={receiverName}
                            onChange={(e) => setReceiverName(e.target.value)}
                            className="w-full h-10 px-3 bg-white border border-slate-300/90 rounded-lg text-[13px] font-medium text-slate-900 focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-colors cursor-pointer"
                          >
                            {receiverOptions.map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </div>
                      </section>

                    </div>

                    {/* Sticky Footer Paso 1 */}
                    <div className="px-5 sm:px-7 py-3.5 bg-slate-50/80 border-t border-slate-200 shrink-0 flex items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => setShowAddModal(false)}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-950 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>

                      <div className="flex items-center gap-4">
                        <span className="text-xs text-slate-500 font-medium hidden sm:inline">Paso 1 de 3 · Cabecera</span>
                        <button
                          type="button"
                          onClick={handleNextToProducts}
                          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white text-xs sm:text-[13px] font-semibold rounded-lg transition flex items-center gap-2 cursor-pointer whitespace-nowrap"
                        >
                          <span>Siguiente: Ingreso de Productos</span>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* =====================================================================
                    PASO 2: BUSCADOR, ÍTEMS Y TOTALES FINANCIEROS
                    ===================================================================== */}
                {purchaseStep === 'products' && (
                  <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
                    
                    {/* Resumen Superior de la Factura */}
                    <div className="px-5 sm:px-7 py-2.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 flex-wrap">
                      <div className="flex items-center gap-2 text-xs text-slate-600 flex-wrap">
                        <span>
                          Proveedor: <strong className="font-semibold text-slate-900">{supplierMode === 'registered' ? (currentSelectedSupplier?.name || 'Seleccionado') : (manualSupplierName || 'Manual')}</strong>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>
                          Factura: <strong className="font-mono tabular-nums font-semibold text-slate-900">{invoiceSeries || 'S/N'}</strong>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>
                          Bodega: <strong className="font-medium text-slate-800">{bodega}</strong>
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setPurchaseStep('invoice_data')}
                        className="text-xs font-semibold text-slate-700 hover:text-slate-950 flex items-center gap-1.5 cursor-pointer hover:underline whitespace-nowrap shrink-0"
                      >
                        <Edit3 size={12} />
                        <span>Modificar cabecera</span>
                      </button>
                    </div>

                    {/* Body de Productos: Barra de acciones compacta + Tabla de Factura limpia y legible */}
                    <div className="flex-1 p-4 sm:p-5 flex flex-col overflow-y-auto custom-scrollbar min-w-0 bg-slate-50/40 space-y-3">

                      {/* Barra Superior: Buscador (abre Ficha) + Botón Ítem Libre + Botón Gastos de Compra */}
                      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 shrink-0">
                        <div className="relative flex-1">
                          <Search className="absolute left-3.5 top-2.5 text-slate-400" size={17} />
                          <input
                            type="text"
                            placeholder="Buscar producto por nombre, SKU o código de barras para abrir ficha..."
                            value={productSearch}
                            onChange={(e) => {
                              setProductSearch(e.target.value);
                              setShowProductDropdown(true);
                            }}
                            onFocus={() => setShowProductDropdown(true)}
                            className="w-full h-10 pl-10 pr-8 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-slate-900 font-medium shadow-3xs"
                          />
                          {productSearch && (
                            <button
                              type="button"
                              onClick={() => { setProductSearch(''); setShowProductDropdown(false); }}
                              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X size={15} />
                            </button>
                          )}

                          {/* Dropdown de sugerencias al escribir -> clic abre la Ficha */}
                          {showProductDropdown && productSearch && (
                            <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl z-30 max-h-64 overflow-y-auto divide-y divide-slate-100">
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
                                    onClick={() => handleOpenFichaForCatalogProduct(p)}
                                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 transition flex justify-between items-center text-xs cursor-pointer group"
                                  >
                                    <div className="min-w-0 pr-3">
                                      <div className="font-bold text-slate-900 group-hover:text-emerald-700 truncate">{p.name}</div>
                                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                        SKU: {p.code} • Stock: <strong className="text-slate-700">{p.stock}</strong> {p.unit || 'UND'} • {p.taxType === 'sin_iva' ? 'SIN IVA' : p.taxType === 'exento' || p.taxRate === 0 ? 'EXENTO 0%' : `IVA ${p.taxRate ?? 15}%`}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <span className="font-bold font-mono text-slate-700 bg-slate-100 px-2 py-0.5 rounded-lg text-[11px] block">
                                        Costo: C$ {formatMoney(p.cost || 0)}
                                      </span>
                                      <span className="text-[10px] text-emerald-600 font-bold mt-0.5 block">
                                        Abrir Ficha →
                                      </span>
                                    </div>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setShowGastosCompraPanel(prev => !prev)}
                            className={`h-10 px-3.5 text-xs font-bold rounded-xl border transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                              showGastosCompraPanel || gastosCompraTotal > 0
                                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            <Truck size={14} />
                            <span>Gastos Compra:</span>
                            <span className="font-mono tabular-nums">C$ {formatMoney(gastosCompraTotal)}</span>
                            {showGastosCompraPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </div>
                      </div>

                      {/* Panel Colapsable de Gastos de Compra */}
                      {showGastosCompraPanel && (
                        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 shrink-0 shadow-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                            <div className="flex items-center gap-2">
                              <Truck size={15} className="text-blue-600 shrink-0" />
                              <div>
                                <span className="text-xs font-bold text-slate-900 block">
                                  Gastos de Compra (Flete, Aduana, Acarreo, Seguros)
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  Se prorratean automáticamente entre todos los productos como Costo Agregado
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddGastoCompraRow('')}
                              className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition flex items-center gap-1 cursor-pointer"
                            >
                              <Plus size={13} />
                              <span>Agregar Gasto</span>
                            </button>
                          </div>

                          <div className="space-y-1.5">
                            {gastosCompraDetalle.map((gRow, idx) => (
                              <div key={gRow.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                <div className="sm:col-span-7">
                                  <input
                                    type="text"
                                    list="gastos-compra-presets"
                                    placeholder={`Concepto gasto #${idx + 1} (Ej. Flete, Aduana, Acarreo)`}
                                    value={gRow.concepto}
                                    onChange={(e) => handleUpdateGastoCompraRow(gRow.id, { concepto: e.target.value })}
                                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 font-medium focus:outline-none focus:border-blue-500"
                                  />
                                </div>
                                <div className="sm:col-span-4 flex items-center bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus-within:border-blue-500">
                                  <span className="text-xs font-mono font-semibold text-slate-500 mr-1.5">C$</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0.00"
                                    value={gRow.monto || ''}
                                    onChange={(e) => handleUpdateGastoCompraRow(gRow.id, { monto: parseFloat(e.target.value) || 0 })}
                                    className="w-full bg-transparent text-xs font-mono tabular-nums font-bold text-slate-900 text-right focus:outline-none"
                                  />
                                </div>
                                <div className="sm:col-span-1 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveGastoCompraRow(gRow.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                    title="Limpiar o quitar gasto"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            ))}
                            <datalist id="gastos-compra-presets">
                              <option value="Flete / Transporte" />
                              <option value="Aduana / Desaduanaje" />
                              <option value="Seguro de Mercadería" />
                              <option value="Acarreo y Estiba" />
                              <option value="Embalaje y Empaque" />
                            </datalist>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 items-center text-xs">
                            <div>
                              <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                Método de Prorrateo
                              </span>
                              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                                <button
                                  type="button"
                                  onClick={() => setMetodoProrrateoGastos('VALOR')}
                                  className={`flex-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                                    metodoProrrateoGastos === 'VALOR'
                                      ? 'bg-white text-slate-900 shadow-3xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Por Valor (C$)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMetodoProrrateoGastos('UNIDADES')}
                                  className={`flex-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                                    metodoProrrateoGastos === 'UNIDADES'
                                      ? 'bg-white text-slate-900 shadow-3xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  Por Unidades
                                </button>
                              </div>
                            </div>

                            <div>
                              <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                Pago de Gastos de Compra
                              </span>
                              <div className="flex gap-1.5">
                                <select
                                  value={formaPagoGastos}
                                  onChange={(e) => setFormaPagoGastos(e.target.value as any)}
                                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                                >
                                  <option value="POR_PAGAR">Por Pagar (Flete / Tercero CxP)</option>
                                  <option value="CAJA">Efectivo (Caja General)</option>
                                  <option value="BANCO">Banco / Transferencia</option>
                                  <option value="MISMA_FACTURA">Incluido en Factura Proveedor</option>
                                </select>
                                {formaPagoGastos === 'BANCO' && (
                                  <select
                                    value={gastoBankCode}
                                    onChange={(e) => setGastoBankCode(e.target.value)}
                                    className="w-40 px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                                  >
                                    {availableBankAccounts.map(b => (
                                      <option key={b.codigo} value={b.codigo}>{b.nombre}</option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center md:justify-end pt-2 md:pt-0">
                              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 select-none">
                                <input
                                  type="checkbox"
                                  checked={capitalizarGastosEnInventario}
                                  onChange={(e) => setCapitalizarGastosEnInventario(e.target.checked)}
                                  className="h-4 w-4 rounded text-blue-600 border-slate-300 cursor-pointer"
                                />
                                <span>Capitalizar al costo en bodega</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Barra compacta de Resumen de Lista y Margen Global */}
                      <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 shrink-0 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-900 uppercase tracking-wider text-[11px]">
                            Detalle de Factura
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            {cartItems.length} {cartItems.length === 1 ? 'ítem' : 'ítems'} · {cartItems.reduce((acc, i) => acc + i.quantity, 0)} uds
                          </span>
                        </div>

                        {cartItems.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-500 font-semibold hidden md:inline">Margen global:</span>
                            <div className="flex items-center border border-slate-200 rounded-lg bg-slate-50 px-2 py-0.5">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={globalUtilidadPct}
                                onChange={(e) => setGlobalUtilidadPct(parseFloat(e.target.value) || 0)}
                                className="w-11 bg-transparent font-mono tabular-nums font-bold text-slate-900 text-right focus:outline-none text-xs"
                              />
                              <span className="font-mono text-slate-500 ml-0.5 text-xs">%</span>
                            </div>
                            <select
                              value={globalModoUtilidad}
                              onChange={(e) => setGlobalModoUtilidad(e.target.value as ModoCalculoUtilidad)}
                              className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              <option value="SOBRE_COSTO">Sobre Costo</option>
                              <option value="MARGEN_VENTA">Margen s/ Venta</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => handleApplyGlobalUtilidad(globalUtilidadPct, globalModoUtilidad)}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-lg transition whitespace-nowrap cursor-pointer"
                            >
                              Aplicar a todos
                            </button>
                            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-slate-700 select-none pl-1 border-l border-slate-200">
                              <input
                                type="checkbox"
                                checked={cartItems.length > 0 && cartItems.every(i => i.actualizarPrecioProducto)}
                                onChange={(e) => handleToggleAllCatalogPriceSync(e.target.checked)}
                                className="h-3.5 w-3.5 rounded text-emerald-600 border-slate-300 cursor-pointer"
                              />
                              <span>Act. catálogo ({cartItems.filter(i => i.actualizarPrecioProducto).length}/{cartItems.length})</span>
                            </label>
                          </div>
                        )}
                      </div>

                      {/* Tabla Limpia y Legible Tipo Factura */}
                      <div className="flex-1 overflow-auto border border-slate-200 rounded-xl min-h-[240px] bg-white shadow-3xs">
                        {cartItems.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center p-8 text-slate-400">
                            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                              <ShoppingBag size={24} />
                            </div>
                            <span className="text-xs font-bold text-slate-700">La factura aún no tiene productos</span>
                            <span className="text-[11px] text-slate-400 text-center max-w-sm mt-1">
                              Busque y seleccione un producto registrado en el catálogo arriba para abrir su ficha e ingresarlo a la lista.
                            </span>
                          </div>
                        ) : (
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-100/90 border-b border-slate-200 sticky top-0 z-10 text-[10px] font-extrabold text-slate-600 uppercase tracking-wider">
                              <tr>
                                <th className="py-2.5 px-3 w-10 text-center">#</th>
                                <th className="py-2.5 px-3 min-w-[210px]">Producto / Código</th>
                                <th className="py-2.5 px-3 text-center whitespace-nowrap">Cant. / Und</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Costo Unit.</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">+ Costo Agreg.</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Costo Bodega</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Utilidad / P. Venta</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">Subtotal</th>
                                <th className="py-2.5 px-3 text-center w-20">Acción</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {cartItems.map((item, idx) => {
                                const costing = itemCostingMap.get(item.product.id);
                                const gastoUnit = costing?.gastoUnitario || 0;
                                const costoBodega = costing?.costoPuestoBodega ?? item.customCost;
                                const pricing = costing?.pricing;
                                const unitLabel = item.unit || item.product.unit || 'UND';

                                return (
                                  <tr
                                    key={item.product.id}
                                    onClick={() => handleOpenFichaForEdit(item)}
                                    className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                                    title="Clic para editar en ficha"
                                  >
                                    <td className="py-2.5 px-3 text-center font-mono text-slate-400 font-semibold">
                                      {idx + 1}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <div className="font-bold text-slate-900 group-hover:text-blue-700 leading-snug">
                                        {item.product.name}
                                      </div>
                                      <div className="text-[10.5px] text-slate-500 font-mono flex items-center gap-2 mt-0.5 flex-wrap">
                                        <span>SKU: {item.product.code}</span>
                                        <span className="text-slate-300">•</span>
                                        <span>
                                          Stock: {item.product.stock || 0} → <strong className="text-emerald-700">{(item.product.stock || 0) + item.quantity}</strong>
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                      <span className="inline-flex items-center gap-1 font-mono tabular-nums font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">
                                        {item.quantity} <span className="text-[10px] text-slate-600">{unitLabel}</span>
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                                      C$ {formatMoney(item.customCost)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                      <span className={gastoUnit > 0 ? 'font-semibold text-blue-700' : 'text-slate-400'}>
                                        + C$ {formatMoney(gastoUnit)}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-blue-900 whitespace-nowrap">
                                      C$ {formatMoney(costoBodega)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                      {pricing ? (
                                        <div>
                                          <div className="font-bold text-emerald-700">
                                            C$ {formatMoney(pricing.precioVentaConIva)}
                                          </div>
                                          <div className="text-[10px] text-slate-500">
                                            +{pricing.utilidadPorcentaje.toFixed(1)}% {item.actualizarPrecioProducto ? '· Cat.' : ''}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-slate-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-extrabold text-slate-900 whitespace-nowrap">
                                      C$ {formatMoney(item.quantity * item.customCost)}
                                    </td>
                                    <td
                                      className="py-2.5 px-3 text-center whitespace-nowrap"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenFichaForEdit(item)}
                                          className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-100/70 rounded-lg transition cursor-pointer"
                                          title="Editar producto en ficha"
                                        >
                                          <Edit3 size={14} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteCartItem(item.product.id)}
                                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                          title="Quitar producto de la compra"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>

                {/* 3. RESUMEN FINANCIERO DE LA COMPRA */}
                <div className="bg-white border border-slate-200 p-4 sm:p-5 rounded-xl shrink-0">
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5 items-center">
                    <div>
                      <span className="text-slate-500 font-bold block text-[10px] uppercase tracking-wider mb-1">Subtotal Compra</span>
                      <span className="font-bold font-mono tabular-nums text-slate-800 text-sm whitespace-nowrap">
                        C$ {formatMoney(builderTotals.subtotal)}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 font-bold block text-[10px] uppercase tracking-wider mb-1">IVA Compras</span>
                      <span className="font-bold font-mono tabular-nums text-slate-800 text-sm whitespace-nowrap">
                        C$ {formatMoney(builderTotals.taxTotal)}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-600 font-bold block text-[10px] uppercase tracking-wider mb-1">Total Factura</span>
                      <span className="font-bold font-mono tabular-nums text-slate-900 text-sm whitespace-nowrap">
                        C$ {formatMoney(builderTotals.total)}
                      </span>
                    </div>

                    <div>
                      <span className="text-blue-700 font-bold block text-[10px] uppercase tracking-wider mb-1">+ Gastos Compra</span>
                      <span className="font-bold font-mono tabular-nums text-blue-800 text-sm whitespace-nowrap">
                        C$ {formatMoney(builderTotals.gastosCompraTotal)}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-600 font-bold block text-[10px] uppercase tracking-wider mb-1">Costo Total Bodega</span>
                      <span className="font-bold font-mono tabular-nums text-slate-900 text-sm whitespace-nowrap">
                        C$ {formatMoney(builderTotals.costoTotalBodega)}
                      </span>
                    </div>

                    <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl">
                      <span className="text-emerald-800 font-bold block text-[10px] uppercase tracking-wider mb-0.5">
                        {(applyRetencion1 || applyRetencion2) ? 'Neto a Pagar Factura' : 'Total a Pagar Factura'}
                      </span>
                      <span className="font-extrabold font-mono tabular-nums text-emerald-700 text-base whitespace-nowrap">
                        C$ {formatMoney(builderTotals.netoAPagar)}
                      </span>
                    </div>
                  </div>
                </div>

              </div>

              {/* 4. STICKY FOOTER ACCIONES PASO 2 */}
              <div className="p-4 sm:p-5 bg-white border-t border-slate-200 shrink-0 shadow-lg space-y-3">
                {purchaseError && (
                  <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertCircle size={16} className="text-rose-600 shrink-0" />
                      <span className="font-semibold">{purchaseError}</span>
                    </div>
                    <button type="button" onClick={() => setPurchaseError('')} className="text-rose-700 hover:text-rose-950 font-bold cursor-pointer">✕</button>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPurchaseStep('invoice_data')}
                    className="px-4 py-2.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition flex items-center gap-2 cursor-pointer shadow-3xs active:scale-95"
                  >
                    <ArrowLeft size={15} />
                    <span>Volver a Datos de Factura</span>
                  </button>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowAddModal(false)}
                      className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Cancelar
                    </button>

                    <span className="text-xs text-slate-500 font-medium hidden md:inline">Paso 2 de 3 · Productos y costeo</span>

                    <button
                      type="button"
                      onClick={handleNextToPayment}
                      disabled={cartItems.length === 0}
                      className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-95 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl transition flex items-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
                    >
                      <span>Siguiente: Información de Pago</span>
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </div>
              </div>

            </div>
          )}

                {/* =====================================================================
                    PASO 3: INFORMACIÓN DE PAGO, RETENCIONES Y CONFIRMACIÓN
                    ===================================================================== */}
                {purchaseStep === 'payment_info' && (
                  <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-50/70">
                    {/* Resumen Superior de Factura y Productos */}
                    <div className="px-5 sm:px-7 py-2.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 flex-wrap">
                      <div className="flex items-center gap-2 text-xs text-slate-600 flex-wrap">
                        <span>
                          Proveedor: <strong className="font-semibold text-slate-900">{supplierMode === 'registered' ? (currentSelectedSupplier?.name || 'Seleccionado') : (manualSupplierName || 'Manual')}</strong>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>
                          Factura: <strong className="font-mono tabular-nums font-semibold text-slate-900">{invoiceSeries || 'S/N'}</strong>
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="tabular-nums">
                          {cartItems.length} {cartItems.length === 1 ? 'ítem' : 'ítems'} ({cartItems.reduce((a, c) => a + c.quantity, 0)} uds)
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span>
                          Total factura: <strong className="font-mono tabular-nums font-semibold text-slate-950">C$ {formatMoney(builderTotals.total)}</strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPurchaseStep('invoice_data')}
                          className="text-xs font-semibold text-slate-600 hover:text-slate-950 flex items-center gap-1 cursor-pointer hover:underline whitespace-nowrap"
                        >
                          <Edit3 size={12} />
                          <span>Factura</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPurchaseStep('products')}
                          className="text-xs font-semibold text-slate-600 hover:text-slate-950 flex items-center gap-1 cursor-pointer hover:underline whitespace-nowrap"
                        >
                          <Edit3 size={12} />
                          <span>Productos</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 sm:p-5 lg:p-6 space-y-4 custom-scrollbar">
                      {/* -------------------------------------------------------------
                          SECCIÓN 1: CONDICIONES COMERCIALES & FORMA DE PAGO
                          ------------------------------------------------------------- */}
                      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-3">
                        <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                          <CreditCard size={13} className="text-amber-600" />
                          <span>Condición Comercial & Forma de Pago *</span>
                        </label>

                        {/* TIPO: CONTADO O CRÉDITO */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentType('Contado');
                              setPaymentMethod('Transferencia');
                              setPaymentStatus('pagado');
                              setCreditBlockedAlert(false);
                              setPurchaseError('');
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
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
                              if (!supplierCreditCheck.valid) {
                                setCreditBlockedAlert(true);
                                setPurchaseError(supplierCreditCheck.reasons[0]);
                                return;
                              }
                              setCreditBlockedAlert(false);
                              setPurchaseError('');
                              setPaymentType('Crédito');
                              setPaymentMethod('Crédito');
                              setPaymentStatus('pendiente');
                              if (currentSelectedSupplier?.diasCredito && currentSelectedSupplier.diasCredito > 0) {
                                setCreditDays(currentSelectedSupplier.diasCredito);
                              }
                            }}
                            title={
                              supplierCreditCheck.valid
                                ? 'Seleccionar compra al crédito'
                                : supplierCreditCheck.reasons[0]
                            }
                            className={`p-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              paymentType === 'Crédito'
                                ? supplierCreditCheck.valid
                                  ? 'bg-blue-50 border-blue-500 text-blue-800 ring-1 ring-blue-500 shadow-xs'
                                  : 'bg-rose-50 border-rose-400 text-rose-800 ring-1 ring-rose-400 shadow-xs'
                                : supplierCreditCheck.valid
                                  ? 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                  : 'bg-slate-100/80 border-amber-300 text-slate-500 hover:bg-amber-50/70'
                            }`}
                          >
                            {supplierCreditCheck.valid ? (
                              <CreditCard size={14} className={paymentType === 'Crédito' ? 'text-blue-600' : 'text-slate-400'} />
                            ) : (
                              <AlertCircle size={14} className="text-amber-600" />
                            )}
                            <span>CRÉDITO</span>
                            {!supplierCreditCheck.valid && (
                              <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-md">
                                No habilitado
                              </span>
                            )}
                          </button>
                        </div>

                        {/* ALERTA DE VALIDACIÓN CUANDO EL PROVEEDOR NO ESTÁ REGISTRADO O CONFIGURADO PARA CRÉDITO */}
                        {(!supplierCreditCheck.valid && (creditBlockedAlert || paymentType === 'Crédito')) && (
                          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-900">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2">
                                <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                                <div className="space-y-1">
                                  <div className="font-extrabold text-rose-900">
                                    No se puede aplicar CRÉDITO con el proveedor actual
                                  </div>
                                  <p className="text-[11px] text-rose-800 leading-relaxed">
                                    {supplierCreditCheck.reasons[0]}
                                  </p>
                                </div>
                              </div>
                            </div>

                            {supplierCreditCheck.missingFields.length > 0 && (
                              <div className="pl-6 space-y-1">
                                <div className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700">
                                  Requisitos faltantes para habilitar crédito:
                                </div>
                                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-800">
                                  {supplierCreditCheck.missingFields.map((field) => (
                                    <li key={field}>{field}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <div className="pl-6 pt-1 flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setPurchaseStep('invoice_data')}
                                className="px-3 py-1.5 bg-white hover:bg-rose-100/60 border border-rose-300 text-rose-800 rounded-lg text-[11px] font-bold transition cursor-pointer flex items-center gap-1.5"
                              >
                                <ArrowLeft size={12} />
                                <span>Cambiar proveedor en Paso 1</span>
                              </button>
                              {paymentType === 'Crédito' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPaymentType('Contado');
                                    setPaymentMethod('Transferencia');
                                    setPaymentStatus('pagado');
                                    setCreditBlockedAlert(false);
                                    setPurchaseError('');
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                                >
                                  Cambiar a CONTADO
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* DETALLES DE PAGO SEGÚN TIPO */}
                        {paymentType === 'Crédito' ? (
                          <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 space-y-2.5">
                            {currentSelectedSupplier && supplierCreditCheck.valid && (
                              <div className="p-2.5 bg-white border border-blue-200/80 rounded-xl text-[11px] flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-slate-800 font-bold">
                                  <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                                  <span>Proveedor verificado: {currentSelectedSupplier.name}</span>
                                  <span className="font-mono text-[10px] text-slate-500">({currentSelectedSupplier.ruc})</span>
                                </div>
                                <div className="flex items-center gap-3 font-mono text-[10.5px]">
                                  <span className="text-slate-600">
                                    Límite: <strong className="text-slate-900">C$ {formatMoney(supplierCreditCheck.creditLimit)}</strong>
                                  </span>
                                  <span className="text-slate-600">
                                    CxP actual: <strong className="text-slate-900">C$ {formatMoney(supplierCreditCheck.currentDebt)}</strong>
                                  </span>
                                  <span className={supplierCreditCheck.exceedsLimit ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold'}>
                                    Disponible: C$ {formatMoney(supplierCreditCheck.availableCredit)}
                                  </span>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center justify-between">
                              <label className="text-[10px] font-bold text-blue-900 uppercase tracking-wider">
                                Días de Crédito Otorgados *
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  max="365"
                                  required
                                  value={creditDays}
                                  onChange={(e) => setCreditDays(Math.max(1, parseInt(e.target.value) || 1))}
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
                                  onClick={() => setCreditDays(days)}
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
                                <span>Fecha de Vencimiento de Factura:</span>
                                <span className="font-mono font-bold text-blue-900">{estimatedDueDate}</span>
                              </div>
                            )}

                            {supplierCreditCheck.exceedsLimit && !currentSelectedSupplier?.aplicarLimiteCredito && (
                              <div className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200 p-2 rounded-lg flex items-center gap-1.5">
                                <AlertCircle size={13} className="text-amber-600 shrink-0" />
                                <span>
                                  Aviso: Esta factura supera el cupo de crédito disponible del proveedor (C$ {formatMoney(supplierCreditCheck.availableCredit)}).
                                </span>
                              </div>
                            )}

                            <div className="text-[10.5px] text-blue-700 bg-blue-100/60 p-2 rounded-lg">
                              Esta compra quedará registrada con estado <strong>PENDIENTE</strong> en Cuentas por Pagar (CxP).
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                                Estado de Pago (Compra de Contado) *
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPaymentStatus('pagado');
                                    if (paymentMethod === 'Crédito') setPaymentMethod('Transferencia');
                                  }}
                                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                    paymentStatus === 'pagado'
                                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  <Check size={13} />
                                  <span>PAGADO</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPaymentStatus('por_pagar')}
                                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                                    paymentStatus === 'por_pagar'
                                      ? 'bg-orange-600 border-orange-600 text-white shadow-xs'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  <Clock size={13} />
                                  <span>POR PAGAR</span>
                                </button>
                              </div>
                            </div>

                            {paymentStatus === 'pagado' ? (
                              <div className="space-y-2.5 pt-1 border-t border-slate-200/80">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                      Forma de Pago *
                                    </label>
                                    <select
                                      value={paymentMethod}
                                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                                      className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400 cursor-pointer"
                                    >
                                      <option value="Efectivo">Efectivo (Caja General)</option>
                                      <option value="Transferencia">Transferencia Bancaria</option>
                                      <option value="Tarjeta">Tarjeta Débito/Crédito</option>
                                      <option value="Cheque">Cheque Comercial</option>
                                    </select>
                                  </div>

                                  {(paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque') ? (
                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                        Cuenta Bancaria Origen *
                                      </label>
                                      <select
                                        value={selectedBankCode}
                                        onChange={(e) => setSelectedBankCode(e.target.value)}
                                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-slate-400 cursor-pointer"
                                      >
                                        <optgroup label="Cuentas Bancarias en Moneda Nacional (NIO)">
                                          {availableBankAccounts.filter(b => b.moneda !== 'USD').map((b) => (
                                            <option key={b.codigo} value={b.codigo}>
                                              {b.nombre} ({b.moneda || 'NIO'})
                                            </option>
                                          ))}
                                        </optgroup>
                                        <optgroup label="Cuentas Bancarias en Moneda Extranjera (USD)">
                                          {availableBankAccounts.filter(b => b.moneda === 'USD').map((b) => (
                                            <option key={b.codigo} value={b.codigo}>
                                              {b.nombre} (USD)
                                            </option>
                                          ))}
                                        </optgroup>
                                      </select>
                                    </div>
                                  ) : (
                                    <div>
                                      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                        N° Comprobante / Recibo
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="Ej. REC-00145"
                                        value={paymentReference}
                                        onChange={(e) => setPaymentReference(e.target.value)}
                                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono"
                                      />
                                    </div>
                                  )}
                                </div>

                                {(paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque') && (
                                  <div>
                                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                                      N° Comprobante / Referencia Bancaria
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="Ej. TRANSF-0992384 / Cheque #881"
                                      value={paymentReference}
                                      onChange={(e) => setPaymentReference(e.target.value)}
                                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-mono"
                                    />
                                  </div>
                                )}

                                <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                                  builderTotals.netoAPagar > originTreasuryBalance + 0.005
                                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                }`}>
                                  <span className="font-bold">
                                    Saldo disponible ({paymentMethod === 'Efectivo'
                                      ? 'Caja General'
                                      : (availableBankAccounts.find(b => b.codigo === originTreasuryCode)?.nombre || 'Banco')}):
                                  </span>
                                  <span className="font-black font-mono">
                                    C$ {formatMoney(originTreasuryBalance)}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="p-3 bg-orange-50/80 border border-orange-200 rounded-xl text-[11.5px] text-orange-950 space-y-1">
                                <div className="font-bold flex items-center gap-1.5 text-orange-800">
                                  <Clock size={14} className="text-orange-600 shrink-0" />
                                  <span>Compra al Contado — Quedará en estado POR PAGAR</span>
                                </div>
                                <p className="text-orange-900/90 leading-relaxed">
                                  Esta factura permanecerá en el <strong>Historial de Compras</strong> con estado <strong>POR PAGAR</strong> y opción para <strong>Dar Pago</strong> cuando se realice el desembolso. <strong>No</strong> se enviará al módulo de Proveedores / Cuentas por Pagar (CxP).
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* En Régimen Simplificado Cuota Fija no se practican retenciones a proveedores */}
                      <div className="rounded-xl p-3.5 border border-emerald-200 bg-emerald-50/70 text-xs text-emerald-900">
                        <div className="font-semibold">Régimen Cuota Fija — Sin retenciones a proveedores</div>
                        <p className="text-[11px] text-emerald-800 mt-0.5">
                          El 100% del monto de la compra (incluyendo impuestos facturados por el proveedor y fletes) se integra directamente al costo de inventario.
                        </p>
                      </div>

                      {/* -------------------------------------------------------------
                          SECCIÓN 3: OBSERVACIONES / NOTAS DE COMPRA
                          ------------------------------------------------------------- */}
                      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs space-y-1.5">
                        <label className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider block">
                          Observaciones & Notas de Compra
                        </label>
                        <textarea
                          placeholder="Escriba comentarios, número de flete, condiciones de garantía o entrega..."
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          rows={2}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 resize-none"
                        />
                      </div>

                      {/* -------------------------------------------------------------
                          SECCIÓN 4: RESUMEN FINAL DE LIQUIDACIÓN Y PAGO
                          ------------------------------------------------------------- */}
                      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-3xs">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-center">
                          <div>
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-0.5">Total Factura</span>
                            <span className="font-mono font-bold text-slate-900 text-sm">C$ {formatMoney(builderTotals.total)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider block mb-0.5">- Retenciones (1%/2%)</span>
                            <span className="font-mono font-bold text-indigo-700 text-sm">C$ {formatMoney(builderTotals.totalRetenciones)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider block mb-0.5">+ Gastos Compra</span>
                            <span className="font-mono font-bold text-blue-800 text-sm">C$ {formatMoney(builderTotals.gastosCompraTotal)}</span>
                          </div>
                          <div className={`rounded-xl p-2.5 border ${
                            paymentType === 'Crédito'
                              ? 'bg-blue-50 border-blue-200'
                              : paymentStatus === 'por_pagar'
                                ? 'bg-orange-50 border-orange-200'
                                : 'bg-emerald-50 border-emerald-200'
                          }`}>
                            <span className={`text-[10px] font-bold uppercase tracking-wider block mb-0.5 ${
                              paymentType === 'Crédito'
                                ? 'text-blue-800'
                                : paymentStatus === 'por_pagar'
                                  ? 'text-orange-800'
                                  : 'text-emerald-800'
                            }`}>
                              {paymentType === 'Crédito'
                                ? 'Saldo CxP a Registrar'
                                : paymentStatus === 'por_pagar'
                                  ? 'Saldo Por Pagar'
                                  : 'Neto a Desembolsar'}
                            </span>
                            <span className={`font-mono font-black text-base ${
                              paymentType === 'Crédito'
                                ? 'text-blue-700'
                                : paymentStatus === 'por_pagar'
                                  ? 'text-orange-700'
                                  : 'text-emerald-700'
                            }`}>
                              C$ {formatMoney(builderTotals.netoAPagar)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* STICKY FOOTER PASO 3 */}
                    <div className="p-4 sm:p-5 bg-white border-t border-slate-200 shrink-0 shadow-lg space-y-3">
                      {purchaseError && (
                        <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AlertCircle size={16} className="text-rose-600 shrink-0" />
                            <span className="font-semibold">{purchaseError}</span>
                          </div>
                          <button type="button" onClick={() => setPurchaseError('')} className="text-rose-700 hover:text-rose-950 font-bold cursor-pointer">✕</button>
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 flex-wrap">
                        {isPurchasePeriodClosed ? (
                          <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-xs flex items-center gap-2">
                            <AlertCircle size={16} className="text-rose-600 shrink-0" />
                            <span><strong>Período Cerrado:</strong> El período contable de la fecha seleccionada está cerrado.</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPurchaseStep('products')}
                            className="px-4 py-2.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition flex items-center gap-2 cursor-pointer shadow-3xs active:scale-95"
                          >
                            <ArrowLeft size={15} />
                            <span>Volver a Productos</span>
                          </button>
                        )}

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setShowAddModal(false)}
                            className="px-5 py-2.5 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                          >
                            Cancelar
                          </button>

                          <button
                            type="submit"
                            disabled={cartItems.length === 0 || isPurchasePeriodClosed || (paymentType === 'Crédito' && !supplierCreditCheck.valid)}
                            className={`px-6 py-2.5 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-2 shadow-md ${
                              isPurchasePeriodClosed || (paymentType === 'Crédito' && !supplierCreditCheck.valid)
                                ? 'bg-rose-100 text-rose-500 border border-rose-300 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 text-white cursor-pointer shadow-emerald-600/20'
                            }`}
                            title={
                              isPurchasePeriodClosed
                                ? 'Período contable cerrado. No se puede ingresar la compra.'
                                : paymentType === 'Crédito' && !supplierCreditCheck.valid
                                  ? supplierCreditCheck.reasons[0]
                                  : ''
                            }
                          >
                            <PackageCheck size={18} />
                            <span>{editingPurchase ? 'Guardar Cambios en Compra' : 'Ingresar Compra y Actualizar Stock'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-2.5 bg-emerald-50/80 border border-emerald-200/70 rounded-xl text-xs text-emerald-900 flex items-center gap-2">
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                        <span>
                          {editingPurchase ? (
                            <><strong>Actualización de Compra:</strong> Al guardar los cambios, se ajustarán automáticamente las existencias, el Kardex y el asiento contable.</>
                          ) : (
                            <><strong>Actualización Inmediata:</strong> Al confirmar la compra, las existencias físicas se aumentarán en inventario y se registrará la cuenta por pagar o egreso contable.</>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
        </form>
      </motion.aside>
    </div>
  )}
</AnimatePresence>

      {/* =========================================================================
          FICHA DE INGRESO / EDICIÓN DE PRODUCTO EN COMPRA (FUERA DEL FORM)
          ========================================================================= */}
      {productFichaDraft && (
        <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 z-[70] overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Header Ficha */}
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                  <PackageCheck size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm leading-tight truncate">
                    {productFichaDraft.mode === 'edit'
                      ? 'Editar Producto en Factura'
                      : 'Ficha de Ingreso de Producto'}
                  </h3>
                  <p className="text-[11px] text-slate-300 truncate">
                    Complete cantidad, unidad, costo, margen y revise el costo agregado automático.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setProductFichaDraft(null); setFichaError(''); }}
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Cuerpo Ficha */}
            <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
              {fichaError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center gap-2">
                  <AlertCircle size={15} className="text-rose-600 shrink-0" />
                  <span className="font-semibold">{fichaError}</span>
                </div>
              )}

              {/* Producto y Código */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-extrabold text-slate-900 text-sm">{productFichaDraft.name}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                    SKU: <strong className="text-slate-700">{productFichaDraft.code}</strong> · Stock actual: <strong className="text-slate-700">{productFichaDraft.product.stock || 0}</strong> → <strong className="text-emerald-700">{(productFichaDraft.product.stock || 0) + Math.max(1, Number(productFichaDraft.quantity) || 1)}</strong>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Precio actual</span>
                  <span className="font-mono font-bold text-xs text-slate-800">C$ {formatMoney(productFichaDraft.product.price || 0)}</span>
                </div>
              </div>

              {/* Fila Principal: Cantidad, Unidad de Medida, Costo Compra */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                    Cantidad *
                  </label>
                  <input
                    type="number"
                    min="1"
                    autoFocus
                    value={productFichaDraft.quantity}
                    onChange={(e) =>
                      setProductFichaDraft(prev =>
                        prev ? { ...prev, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) } : null
                      )
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-mono tabular-nums font-bold text-slate-900 text-center focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                    Unidad de Medida *
                  </label>
                  <select
                    value={productFichaDraft.unit}
                    onChange={(e) =>
                      setProductFichaDraft(prev => prev ? { ...prev, unit: e.target.value } : null)
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500 cursor-pointer h-[38px]"
                  >
                    {availableUnits.map(u => (
                      <option key={u.code} value={u.code}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1">
                    Costo Compra Unit. (C$) *
                  </label>
                  <div className="flex items-center bg-white border border-slate-300 rounded-xl px-3 py-2 focus-within:border-blue-500 h-[38px]">
                    <span className="text-slate-500 font-mono font-bold text-xs mr-1.5">C$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={productFichaDraft.customCost || ''}
                      placeholder="0.00"
                      onChange={(e) =>
                        setProductFichaDraft(prev =>
                          prev
                            ? {
                                ...prev,
                                customCost: parseFloat(e.target.value) || 0,
                                precioFinalOverride: undefined
                              }
                            : null
                        )
                      }
                      className="w-full bg-transparent text-sm font-mono tabular-nums font-bold text-slate-900 text-right focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bloque Automático: Costo Agregado Prorrateado */}
              {fichaCostingPreview && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Truck size={14} className="text-blue-700" />
                      <span className="text-[11px] font-extrabold text-blue-950 uppercase tracking-wide">
                        Costo Agregado (Prorrateo Automático)
                      </span>
                    </div>
                    <span className="text-[10.5px] font-semibold text-blue-800">
                      {gastosCompraTotal > 0 && capitalizarGastosEnInventario
                        ? `Gastos factura: C$ ${formatMoney(gastosCompraTotal)} (${metodoProrrateoGastos === 'VALOR' ? 'Por Valor' : 'Por Unidades'})`
                        : 'Sin gastos de compra asignados'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="bg-white border border-blue-100 rounded-lg px-2.5 py-2">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">Costo Agreg. / u</span>
                      <span className="font-mono tabular-nums font-bold text-blue-700 text-sm">
                        + C$ {formatMoney(fichaCostingPreview.gastoUnitario)}
                      </span>
                    </div>
                    <div className="bg-white border border-blue-100 rounded-lg px-2.5 py-2">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">
                        Total Línea ({fichaCostingPreview.participacionPct.toFixed(1)}%)
                      </span>
                      <span className="font-mono tabular-nums font-bold text-slate-800 text-sm">
                        C$ {formatMoney(fichaCostingPreview.gastoLinea)}
                      </span>
                    </div>
                    <div className="bg-blue-900 text-white rounded-lg px-2.5 py-2">
                      <span className="text-[10px] font-bold text-blue-200 uppercase block">Costo Real Bodega</span>
                      <span className="font-mono tabular-nums font-extrabold text-sm">
                        C$ {formatMoney(fichaCostingPreview.costoPuestoBodega)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Margen de Utilidad, Impuesto y Precio de Venta */}
              {fichaCostingPreview && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5 space-y-1">
                      <label className="block text-[10px] font-extrabold text-slate-600 uppercase">
                        Margen de Utilidad (%)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 w-24 focus-within:border-blue-500">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max={productFichaDraft.modoUtilidad === 'MARGEN_VENTA' ? '99' : undefined}
                            value={fichaCostingPreview.pricing.utilidadPorcentaje}
                            onChange={(e) =>
                              setProductFichaDraft(prev =>
                                prev
                                  ? {
                                      ...prev,
                                      utilidadPorcentaje: parseFloat(e.target.value) || 0,
                                      precioFinalOverride: undefined,
                                      actualizarPrecioProducto: true
                                    }
                                  : null
                              )
                            }
                            className="w-full bg-transparent text-xs font-mono tabular-nums font-bold text-slate-900 text-right focus:outline-none"
                          />
                          <span className="text-slate-500 font-mono text-xs ml-0.5">%</span>
                        </div>
                        <select
                          value={productFichaDraft.modoUtilidad}
                          onChange={(e) =>
                            setProductFichaDraft(prev =>
                              prev
                                ? {
                                    ...prev,
                                    modoUtilidad: e.target.value as ModoCalculoUtilidad,
                                    precioFinalOverride: undefined,
                                    actualizarPrecioProducto: true
                                  }
                                : null
                            )
                          }
                          className="flex-1 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          <option value="SOBRE_COSTO">Sobre costo</option>
                          <option value="MARGEN_VENTA">Margen venta</option>
                        </select>
                      </div>
                    </div>

                    <div className="sm:col-span-3 space-y-1">
                      <label className="block text-[10px] font-extrabold text-slate-600 uppercase">
                        Impuesto Venta
                      </label>
                      <select
                        value={
                          productFichaDraft.aplicaImpuestoVenta
                            ? 'iva_15'
                            : productFichaDraft.taxTypeVenta === 'sin_iva'
                              ? 'sin_iva'
                              : 'exento'
                        }
                        onChange={(e) => {
                          const selected = e.target.value as ProductTaxType;
                          setProductFichaDraft(prev =>
                            prev
                              ? {
                                  ...prev,
                                  aplicaImpuestoVenta: selected === 'iva_15',
                                  tasaImpuestoVenta: selected === 'iva_15' ? 15 : 0,
                                  taxTypeVenta: selected,
                                  precioFinalOverride: undefined,
                                  actualizarPrecioProducto: true
                                }
                              : null
                          );
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer"
                      >
                        <option value="iva_15">IVA 15%</option>
                        <option value="sin_iva">SIN IVA</option>
                        <option value="exento">EXENTO 0%</option>
                      </select>
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-extrabold text-emerald-800 uppercase">
                          Precio Venta {fichaCostingPreview.pricing.aplicaImpuesto ? '(Con IVA)' : '(Final)'}
                        </label>
                        {productFichaDraft.precioFinalOverride !== undefined && (
                          <button
                            type="button"
                            onClick={() =>
                              setProductFichaDraft(prev =>
                                prev ? { ...prev, precioFinalOverride: undefined } : null
                              )
                            }
                            className="text-[10px] text-blue-600 hover:underline font-semibold cursor-pointer"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                      <div className="flex items-center bg-emerald-50 border border-emerald-300 rounded-lg px-2.5 py-1.5 focus-within:border-emerald-600">
                        <span className="text-emerald-700 font-mono font-bold text-xs mr-1">C$</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={fichaCostingPreview.pricing.precioVentaConIva}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            const rev = recalcularUtilidadDesdePrecioFinal({
                              costoPuestoBodega: fichaCostingPreview.costoPuestoBodega,
                              precioVentaConIva: val,
                              modoUtilidad: productFichaDraft.modoUtilidad,
                              aplicaImpuesto: productFichaDraft.aplicaImpuestoVenta,
                              tasaImpuesto: productFichaDraft.tasaImpuestoVenta
                            });
                            setProductFichaDraft(prev =>
                              prev
                                ? {
                                    ...prev,
                                    precioFinalOverride: val,
                                    utilidadPorcentaje: rev.utilidadPorcentaje,
                                    actualizarPrecioProducto: true
                                  }
                                : null
                            );
                          }}
                          className="w-full bg-transparent text-emerald-900 text-sm font-mono tabular-nums font-extrabold text-right focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Presets rápidos de utilidad + Actualizar catálogo */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-500 font-semibold">Rápido:</span>
                      {[20, 25, 30, 40, 50].map(pct => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() =>
                            setProductFichaDraft(prev =>
                              prev
                                ? {
                                    ...prev,
                                    utilidadPorcentaje: pct,
                                    precioFinalOverride: undefined,
                                    actualizarPrecioProducto: true
                                  }
                                : null
                            )
                          }
                          className="px-2 py-0.5 font-mono font-bold bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 rounded-md cursor-pointer"
                        >
                          {pct}%
                        </button>
                      ))}
                      <span className="text-slate-500 ml-1 font-mono">
                        Ganancia: <strong className="text-emerald-700">+C$ {formatMoney(fichaCostingPreview.pricing.utilidadUnitaria)}</strong>
                      </span>
                    </div>

                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 select-none">
                      <input
                        type="checkbox"
                        checked={productFichaDraft.actualizarPrecioProducto}
                        onChange={(e) =>
                          setProductFichaDraft(prev =>
                            prev ? { ...prev, actualizarPrecioProducto: e.target.checked } : null
                          )
                        }
                        className="h-3.5 w-3.5 rounded text-emerald-600 border-slate-300 cursor-pointer"
                      />
                      <span>Actualizar precio en catálogo</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Subtotal de línea */}
              <div className="flex items-center justify-between bg-slate-100/80 border border-slate-200 rounded-xl px-4 py-2.5 text-xs">
                <span className="font-bold text-slate-600 uppercase">Subtotal Compra de esta línea</span>
                <span className="font-mono tabular-nums font-black text-base text-slate-900">
                  C$ {formatMoney(Math.max(1, Number(productFichaDraft.quantity) || 1) * Math.max(0, Number(productFichaDraft.customCost) || 0))}
                </span>
              </div>
            </div>

            {/* Footer Ficha */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => { setProductFichaDraft(null); setFichaError(''); }}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmProductFicha}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer"
              >
                <Check size={15} />
                <span>{productFichaDraft.mode === 'edit' ? 'Guardar Cambios' : 'Aceptar y Añadir a Lista'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PURCHASE INSPECTION DETAILS MODAL (DETALLE EJECUTIVO ENRIQUECIDO)
          ========================================================================= */}
      {showDetailsModal && selectedPurchase && (
        <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-150 shadow-2xl flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-blue-600" />
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-2">
                    <span>Detalle de Factura de Compra: {selectedPurchase.number}</span>
                    {selectedPurchase.status === 'anulada' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                        <Ban size={10} />
                        <span>ANULADA</span>
                      </span>
                    ) : (() => {
                      const detStatus = getPurchasePaymentStatus(selectedPurchase);
                      return (
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          detStatus === 'pagado'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : detStatus === 'por_pagar'
                              ? 'bg-orange-50 text-orange-700 border border-orange-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {detStatus === 'pagado' ? 'PAGADO' : detStatus === 'por_pagar' ? 'POR PAGAR' : 'PENDIENTE (CxP)'}
                        </span>
                      );
                    })()}
                  </h3>
                  <span className="text-[10.5px] text-slate-400">
                    Registrada el {new Date(selectedPurchase.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setSelectedPurchase(null); setShowDetailsModal(false); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto space-y-4">
              {selectedPurchase.status === 'anulada' && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                  <div className="font-extrabold flex items-center gap-1.5 text-rose-800">
                    <Ban size={14} />
                    <span>Esta factura de compra fue ANULADA</span>
                  </div>
                  <div className="text-[11px] text-rose-800/90 flex flex-wrap gap-x-4 gap-y-0.5">
                    {selectedPurchase.anuladaEn && (
                      <span>
                        <strong>Fecha:</strong> {new Date(selectedPurchase.anuladaEn).toLocaleString('es-ES')}
                      </span>
                    )}
                    {selectedPurchase.anuladaPor && (
                      <span>
                        <strong>Responsable:</strong> {selectedPurchase.anuladaPor}
                      </span>
                    )}
                  </div>
                  {selectedPurchase.motivoAnulacion && (
                    <div className="text-[11px] text-rose-900 pt-0.5">
                      <strong>Motivo:</strong> {selectedPurchase.motivoAnulacion}
                    </div>
                  )}
                </div>
              )}

              {/* Profile Card Header */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-150 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5 text-slate-600">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Proveedor Abastecedor</span>
                  <div className="font-bold text-slate-850 text-sm">{selectedPurchase.supplier?.name || 'Proveedor'}</div>
                  <div><strong className="text-slate-800">RUC/NIT:</strong> {selectedPurchase.supplier?.ruc || 'S/N'}</div>
                  <div><strong className="text-slate-800">Teléfono:</strong> {selectedPurchase.supplier?.phone || 'No registrado'}</div>
                  <div><strong className="text-slate-800">Dirección:</strong> {selectedPurchase.supplier?.address || 'Ubicación no especificada'}</div>
                </div>

                <div className="space-y-1.5 text-slate-600">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Datos de Factura & Destino</span>
                  {selectedPurchase.invoiceSeries && (
                    <div><strong className="text-slate-800">N° Factura Fiscal:</strong> <span className="font-mono font-bold text-blue-700">{selectedPurchase.invoiceSeries}</span></div>
                  )}
                  {selectedPurchase.orderNumber && (
                    <div><strong className="text-slate-800">Orden de Compra:</strong> <span className="font-mono text-slate-700">{selectedPurchase.orderNumber}</span></div>
                  )}
                  <div><strong className="text-slate-800">Sucursal:</strong> {selectedPurchase.sucursal || 'Sucursal Matriz / Central'}</div>
                  <div><strong className="text-slate-800">Bodega de Entrada:</strong> {selectedPurchase.bodega || 'Bodega Principal'}</div>
                  {selectedPurchase.receiverName && (
                    <div><strong className="text-slate-800">Responsable de Recepción:</strong> {selectedPurchase.receiverName}</div>
                  )}
                  {selectedPurchase.remisionNumber && (
                    <div><strong className="text-slate-800">Guía de Remisión:</strong> {selectedPurchase.remisionNumber}</div>
                  )}
                  <div><strong className="text-slate-800">Condición de Pago:</strong> {selectedPurchase.paymentMethod || 'Efectivo'} {selectedPurchase.creditDays ? `(${selectedPurchase.creditDays} días de crédito)` : ''}</div>
                  {selectedPurchase.expirationDate && (
                    <div><strong className="text-slate-800">Vencimiento CxP:</strong> <span className="font-mono font-bold text-amber-700">{selectedPurchase.expirationDate}</span></div>
                  )}
                  {selectedPurchase.paymentReference && (
                    <div><strong className="text-slate-800">Referencia de Pago:</strong> {selectedPurchase.paymentReference}</div>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Productos Ingresados al Inventario</h4>
                <div className="border border-slate-150 rounded-xl overflow-x-auto text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-150 text-slate-400 text-[9.5px] font-mono uppercase font-bold tracking-wider">
                        <th className="p-2.5 px-3">Código</th>
                        <th className="p-2.5 px-3">Producto / Descripción</th>
                        <th className="p-2.5 px-3 text-center">Cant.</th>
                        <th className="p-2.5 px-3 text-right">Costo Compra</th>
                        <th className="p-2.5 px-3 text-right">+ Gasto / u</th>
                        <th className="p-2.5 px-3 text-right">Costo Bodega</th>
                        <th className="p-2.5 px-3 text-right">P. Venta Final</th>
                        <th className="p-2.5 px-3 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(Array.isArray(selectedPurchase.items) ? selectedPurchase.items : []).map((it, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="p-2.5 px-3 font-mono text-slate-500">{it.code || '—'}</td>
                          <td className="p-2.5 px-3 font-bold text-slate-800">
                            <div>{it.name || 'Producto'}</div>
                            {it.utilidadPorcentaje !== undefined && (
                              <div className="text-[10px] font-normal text-slate-500">
                                Utilidad: {it.utilidadPorcentaje}% · {it.aplicaImpuestoVenta ? `IVA ${it.tasaImpuestoVenta ?? 15}%` : 'Exento'}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 px-3 text-center font-bold font-mono tabular-nums text-slate-700">{Number(it.quantity) || 0}</td>
                          <td className="p-2.5 px-3 text-right font-mono tabular-nums text-slate-650">C$ {(Number(it.cost) || 0).toFixed(2)}</td>
                          <td className="p-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                            C$ {(Number(it.gastoAsignadoUnitario) || 0).toFixed(2)}
                          </td>
                          <td className="p-2.5 px-3 text-right font-mono tabular-nums font-semibold text-blue-800">
                            C$ {(Number(it.costoPuestoBodega ?? it.cost) || 0).toFixed(2)}
                          </td>
                          <td className="p-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {it.precioVentaFinal ? `C$ ${Number(it.precioVentaFinal).toFixed(2)}` : '—'}
                          </td>
                          <td className="p-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-850">C$ {(Number(it.subtotal) || 0).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Desglose Gastos de Compra si aplican */}
              {selectedPurchase.gastosCompra && selectedPurchase.gastosCompra.total > 0 && (
                <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200/70 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-blue-950">
                    <span>
                      Gastos de Compra ({selectedPurchase.gastosCompra.metodoProrrateo === 'UNIDADES' ? 'Prorrateo por Unidades' : 'Prorrateo por Valor'})
                    </span>
                    <span className="font-mono tabular-nums">C$ {formatMoney(selectedPurchase.gastosCompra.total)}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                    {selectedPurchase.gastosCompra.detalle.map(d => (
                      <span key={d.id} className="font-mono tabular-nums">
                        {d.concepto}: <strong>C$ {formatMoney(d.monto)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Historial de Pagos Registrados */}
              {Array.isArray(selectedPurchase.payments) && selectedPurchase.payments.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Pagos Registrados</h4>
                  <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 text-[9.5px] font-mono uppercase font-bold">
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Forma de Pago</th>
                          <th className="py-2 px-3">Referencia</th>
                          <th className="py-2 px-3 text-right">Monto</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedPurchase.payments.map((pay, i) => (
                          <tr key={pay.id || i}>
                            <td className="py-2 px-3 font-mono text-slate-600">
                              {pay.date ? new Date(pay.date).toLocaleDateString('es-ES') : '—'}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-800">
                              {pay.paymentMethod || 'Pago'}
                              {pay.bankAccountName ? ` · ${pay.bankAccountName}` : ''}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-500">
                              {pay.reference || '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                              C$ {formatMoney(Number(pay.amount || 0))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Notes */}
              {selectedPurchase.notes && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700">
                  <span className="font-bold block text-[10px] text-slate-400 uppercase mb-0.5">Observaciones:</span>
                  <p>{selectedPurchase.notes}</p>
                </div>
              )}

              {/* Calculations Block */}
              <div className="flex justify-end pt-2">
                <div className="w-72 space-y-1.5 text-xs border-t border-slate-150 pt-3">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal:</span>
                    <span className="font-mono tabular-nums font-semibold">C$ {(Number(selectedPurchase.subtotal) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>IVA Total (15%):</span>
                    <span className="font-mono tabular-nums font-semibold">C$ {(Number(selectedPurchase.taxTotal) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  {selectedPurchase.gastosCompra && Number(selectedPurchase.gastosCompra.total) > 0 && (
                    <>
                      <div className="flex justify-between text-blue-700">
                        <span>Gastos de Compra:</span>
                        <span className="font-mono tabular-nums font-semibold">C$ {(Number(selectedPurchase.gastosCompra.total) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between text-slate-700 font-semibold">
                        <span>Costo Total en Bodega:</span>
                        <span className="font-mono tabular-nums">C$ {(Number(selectedPurchase.costoTotalBodega ?? ((Number(selectedPurchase.subtotal) || 0) + (Number(selectedPurchase.gastosCompra.total) || 0))) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                    </>
                  )}
                  {/* Retenciones de Ley si aplican */}
                  {(selectedPurchase.applyRetencion1 || selectedPurchase.applyRetencion2 || (selectedPurchase.totalRetenciones && selectedPurchase.totalRetenciones > 0)) && (
                    <div className="bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-150 space-y-1 text-[11px] my-1">
                      <div className="font-bold text-indigo-900 flex items-center justify-between">
                        <span>Retenciones Fiscales de Ley:</span>
                        {selectedPurchase.retencionComprobante && (
                          <span className="font-mono text-[10px] text-indigo-700 bg-white px-1.5 py-0.2 rounded border border-indigo-200">
                            {selectedPurchase.retencionComprobante}
                          </span>
                        )}
                      </div>
                      {selectedPurchase.applyRetencion1 && (
                        <div className="flex justify-between text-indigo-700">
                          <span>• Retención 1% Alcaldía (IMI):</span>
                          <span className="font-mono font-semibold">
                            C$ {(Number(selectedPurchase.retencion1Monto) || (Number(selectedPurchase.subtotal) || 0) * 0.01).toFixed(2)}
                          </span>
                        </div>
                      )}
                      {selectedPurchase.applyRetencion2 && (
                        <div className="flex justify-between text-indigo-700">
                          <span>• Retención 2% DGI (IR):</span>
                          <span className="font-mono font-semibold">
                            C$ {(Number(selectedPurchase.retencion2Monto) || (Number(selectedPurchase.subtotal) || 0) * 0.02).toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-indigo-950 border-t border-indigo-200/60 pt-1">
                        <span>Total Retenido:</span>
                        <span className="font-mono">
                          C$ {(Number(selectedPurchase.totalRetenciones) || ((selectedPurchase.applyRetencion1 ? (Number(selectedPurchase.subtotal) || 0) * 0.01 : 0) + (selectedPurchase.applyRetencion2 ? (Number(selectedPurchase.subtotal) || 0) * 0.02 : 0))).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between font-bold text-slate-850 text-sm border-t border-slate-100 pt-1.5">
                    <span>Total Factura:</span>
                    <span className="font-mono text-slate-800">C$ {(Number(selectedPurchase.total) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>

                  {(selectedPurchase.applyRetencion1 || selectedPurchase.applyRetencion2 || (selectedPurchase.totalRetenciones && selectedPurchase.totalRetenciones > 0)) && (
                    <div className="flex justify-between font-black text-emerald-700 text-sm border-t border-emerald-100 pt-1 bg-emerald-50/50 p-1.5 rounded-lg">
                      <span>Neto Desembolsado:</span>
                      <span className="font-mono">
                        C$ {(Number(selectedPurchase.netoAPagar) || ((Number(selectedPurchase.total) || 0) - (Number(selectedPurchase.totalRetenciones) || 0))).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-150 bg-slate-50 flex items-center justify-between gap-2.5 rounded-b-2xl">
              <div>
                {selectedPurchase.status !== 'anulada' && canAnularCompra && onVoidPurchase && (
                  <button
                    type="button"
                    onClick={() => handleOpenVoidModal(selectedPurchase)}
                    className="px-4 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ban size={14} />
                    <span>Anular Compra</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {selectedPurchase.status !== 'anulada' && isContadoPorPagar(selectedPurchase) && canPagarCompra && onUpdatePurchase && (
                  <button
                    type="button"
                    onClick={() => handleOpenPayModal(selectedPurchase)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <DollarSign size={14} />
                    <span>Dar Pago</span>
                  </button>
                )}
                {selectedPurchase.status !== 'anulada' && canCrearCompra && onUpdatePurchase && (
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(selectedPurchase)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Edit3 size={14} />
                    <span>Editar Compra</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { setSelectedPurchase(null); setShowDetailsModal(false); }}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Cerrar Detalle
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL "DAR PAGO" PARA COMPRAS DE CONTADO EN ESTADO POR PAGAR
          ========================================================================= */}
      {purchaseToPay && (() => {
        const invoiceTotal = Number(purchaseToPay.netoAPagar ?? purchaseToPay.total ?? 0);
        const alreadyPaid = getPurchasePaidAmount(purchaseToPay);
        const remainingBalance = getPurchaseBalance(purchaseToPay);
        const enteredAmount = Number(payAmount || 0);
        const insufficientFunds = Number.isFinite(enteredAmount) && enteredAmount > payModalTreasuryInfo.available + 0.005;

        return (
          <div
            onClick={() => { if (!isSavingPay) { setPurchaseToPay(null); setPayError(''); } }}
            className="fixed inset-0 bg-slate-950/65 flex items-center justify-center p-4 z-[65] overflow-y-auto"
          >
            <form
              onSubmit={handleConfirmDirectPayment}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <DollarSign size={18} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-sm">
                      Registrar Pago de Compra
                    </h3>
                    <p className="text-[11px] text-slate-600 font-mono font-semibold">
                      {getPurchaseNumber(purchaseToPay)} · {purchaseToPay.supplier?.name || 'Proveedor'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSavingPay}
                  onClick={() => { setPurchaseToPay(null); setPayError(''); }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white rounded-lg transition cursor-pointer disabled:opacity-50"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {/* Resumen financiero compacto */}
                <div className="grid grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Factura</span>
                    <span className="font-mono font-bold text-slate-800 text-sm">
                      C$ {formatMoney(invoiceTotal)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Abonado</span>
                    <span className="font-mono font-bold text-emerald-700 text-sm">
                      C$ {formatMoney(alreadyPaid)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-orange-600 block">Saldo Por Pagar</span>
                    <span className="font-mono font-black text-orange-700 text-sm">
                      C$ {formatMoney(remainingBalance)}
                    </span>
                  </div>
                </div>

                {/* Monto + Fecha */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10.5px] font-bold text-slate-700 uppercase tracking-wider">
                        Monto a Pagar (C$) *
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPayAmount((remainingBalance / 2).toFixed(2))}
                          className="px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        >
                          50%
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayAmount(remainingBalance.toFixed(2))}
                          className="px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer"
                        >
                          Total
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={remainingBalance + 0.01}
                      required
                      value={payAmount}
                      onChange={(e) => { setPayAmount(e.target.value); if (payError) setPayError(''); }}
                      className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Fecha de Pago *
                    </label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => { setPayDate(e.target.value); if (payError) setPayError(''); }}
                      className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                    />
                  </div>
                </div>

                {/* Forma de Pago + Cuenta Bancaria */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Forma de Pago *
                    </label>
                    <select
                      value={payMethod}
                      onChange={(e) => { setPayMethod(e.target.value as any); if (payError) setPayError(''); }}
                      className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600 cursor-pointer"
                    >
                      <option value="Efectivo">Efectivo (Caja General)</option>
                      <option value="Transferencia">Transferencia Bancaria</option>
                      <option value="Tarjeta">Tarjeta Débito/Crédito</option>
                      <option value="Cheque">Cheque Comercial</option>
                    </select>
                  </div>

                  {!payModalTreasuryInfo.isCash ? (
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Cuenta Bancaria Origen *
                      </label>
                      <select
                        value={payBankCode}
                        onChange={(e) => { setPayBankCode(e.target.value); if (payError) setPayError(''); }}
                        className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600 cursor-pointer"
                      >
                        <optgroup label="Moneda Nacional (NIO)">
                          {availableBankAccounts.filter(b => b.moneda !== 'USD').map((b) => (
                            <option key={b.codigo} value={b.codigo}>
                              {b.nombre} ({b.moneda || 'NIO'})
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Moneda Extranjera (USD)">
                          {availableBankAccounts.filter(b => b.moneda === 'USD').map((b) => (
                            <option key={b.codigo} value={b.codigo}>
                              {b.nombre} (USD)
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        N° de Recibo / Referencia
                      </label>
                      <input
                        type="text"
                        placeholder="Ej. REC-00125"
                        value={payReference}
                        onChange={(e) => setPayReference(e.target.value)}
                        className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-600"
                      />
                    </div>
                  )}
                </div>

                {!payModalTreasuryInfo.isCash && (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      N° de Referencia Bancaria / Cheque
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. TRANSF-009218 / Cheque #412"
                      value={payReference}
                      onChange={(e) => setPayReference(e.target.value)}
                      className="w-full h-10 px-3 bg-white border border-slate-300 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                )}

                {/* Saldo disponible en Caja/Banco */}
                <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                  insufficientFunds
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}>
                  <span className="font-bold">
                    Saldo disponible ({payModalTreasuryInfo.label}):
                  </span>
                  <span className="font-black font-mono">
                    C$ {formatMoney(payModalTreasuryInfo.available)}
                  </span>
                </div>

                {/* Notas */}
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Observaciones (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Comentario sobre este pago..."
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {/* Historial previo si ya tiene abonos */}
                {Array.isArray(purchaseToPay.payments) && purchaseToPay.payments.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Pagos anteriores ({purchaseToPay.payments.length})
                    </span>
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {purchaseToPay.payments.map((pItem, idx) => (
                        <div key={pItem.id || idx} className="flex items-center justify-between text-[11px] text-slate-700">
                          <span>
                            {pItem.date ? new Date(pItem.date).toLocaleDateString('es-ES') : '—'} · <strong>{pItem.paymentMethod}</strong>
                            {pItem.reference ? ` (${pItem.reference})` : ''}
                          </span>
                          <span className="font-mono font-bold text-emerald-700">
                            C$ {formatMoney(Number(pItem.amount || 0))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {payError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[11.5px] font-semibold flex items-start gap-2">
                    <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                    <span>{payError}</span>
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSavingPay}
                  onClick={() => { setPurchaseToPay(null); setPayError(''); }}
                  className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingPay || insufficientFunds}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} />
                  <span>{isSavingPay ? 'Registrando...' : 'Confirmar Pago'}</span>
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL DE CONFIRMACIÓN PARA ANULAR COMPRA
          ========================================================================= */}
      {purchaseToVoid && (
        <div
          onClick={() => { if (!isVoiding) { setPurchaseToVoid(null); setVoidError(''); } }}
          className="fixed inset-0 bg-slate-950/65 flex items-center justify-center p-4 z-[60] overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-rose-100 bg-rose-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">
                    Anular Factura de Compra
                  </h3>
                  <p className="text-[11px] text-rose-700 font-mono font-semibold">
                    {getPurchaseNumber(purchaseToVoid)} · {purchaseToVoid.supplier?.name || 'Proveedor'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isVoiding}
                onClick={() => { setPurchaseToVoid(null); setVoidError(''); }}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white rounded-lg transition cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 grid grid-cols-2 gap-3">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Monto Total</span>
                  <span className="font-mono font-extrabold text-slate-900 text-sm">
                    C$ {formatMoney(Number(purchaseToVoid.total) || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Condición / Productos</span>
                  <span className="font-bold text-slate-700">
                    {purchaseToVoid.paymentMethod || 'Contado'} · {(purchaseToVoid.items || []).length} ítem(s)
                  </span>
                </div>
              </div>

              <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-[11.5px] text-amber-950 space-y-1">
                <div className="font-bold">Al confirmar la anulación el sistema ejecutará automáticamente:</div>
                <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                  <li>Descuento de las unidades ingresadas en el inventario y registro de reversión en Kardex.</li>
                  <li>Anulación del movimiento en el Libro de Operaciones y tesorería (Caja/Banco).</li>
                  <li>Eliminación del saldo pendiente en Cuentas por Pagar (CxP){(purchaseToVoid.payments?.length || 0) > 0 ? ` y reversión de ${purchaseToVoid.payments?.length} abono(s) aplicado(s)` : ''}.</li>
                </ul>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700">
                  Motivo de la anulación <span className="text-rose-600">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5 pb-1">
                  {[
                    'Error de digitación',
                    'Factura duplicada',
                    'Devolución total al proveedor',
                    'Cancelación de pedido'
                  ].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => { setVoidReason(preset); setVoidError(''); }}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold border transition cursor-pointer ${
                        voidReason === preset
                          ? 'bg-rose-100 border-rose-300 text-rose-800'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-600'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={voidReason}
                  onChange={(e) => { setVoidReason(e.target.value); if (voidError) setVoidError(''); }}
                  placeholder="Describa el motivo de la anulación para el registro de auditoría..."
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-400 resize-none"
                />
              </div>

              {voidError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[11.5px] font-semibold flex items-start gap-2">
                  <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                  <span>{voidError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isVoiding}
                onClick={() => { setPurchaseToVoid(null); setVoidError(''); }}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isVoiding}
                onClick={handleConfirmVoid}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                <Ban size={14} />
                <span>{isVoiding ? 'Anulando...' : 'Confirmar Anulación'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

    </div>
  );
}
