import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  User, 
  Search, 
  Plus, 
  Trash2, 
  Minus, 
  FileText, 
  CreditCard, 
  DollarSign, 
  RotateCcw, 
  Check, 
  AlertCircle,
  FileDown,
  Printer,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Users,
  TrendingDown,
  Percent,
  RefreshCw,
  PlusCircle,
  UserPlus,
  Wallet,
  Lock,
  Unlock,
  KeyRound,
  ShieldCheck,
  Delete,
  AlertTriangle,
  LogOut,
  Tag,
  Calendar,
  Clock,
  Truck,
  Edit,
  Landmark,
  Home,
  Package,
  X,
  ArrowRight,
  LayoutGrid,
  List,
  Columns2,
  Maximize2,
  Minimize2,
  Barcode,
  SlidersHorizontal,
  Gift,
  Sparkles
} from 'lucide-react';
import { Product, Client, CartItem, Invoice, InvoiceItem, Bodega, AutorizacionStockNegativo } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { hoyLocal, r2 } from '../utils/dateUtils';
import { formatMoney, formatCurrency, formatAccounting } from '../utils/formatters';
import PinLockScreen from './PinLockScreen';
import { TicketComprobante } from './TicketComprobante';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import { DEFAULT_GENERIC_CLIENT, isDefaultGenericClient } from '../initialData';
import { isRegimenSimplificado, getOperationalBankAccounts } from '../utils/systemOptions';
import { siroApiFetch } from '../lib/siroApi';

interface POSSalesViewProps {
  products: Product[];
  clients: Client[];
  categories: string[];
  invoicesCount: number;
  onAddInvoice: (invoice: Invoice) => Promise<void> | void;
  onUpdateInvoice?: (invoice: Invoice, options?: { isEditorSave?: boolean }) => Promise<void> | void;
  onAddClient: (client: Client) => void;
  onUpdateProductStock: (productId: string, newStock: number) => void;
  temporarySales: any[];
  setTemporarySales: React.Dispatch<React.SetStateAction<any[]>>;
  restoreSaleRequest: any | null;
  onClearRestoreSaleRequest: () => void;
  isUnlocked?: boolean;
  setIsUnlocked?: (unlocked: boolean) => void;
  onLockSalesModule?: () => void;
}

export default function POSSalesView({
  products,
  clients,
  categories,
  invoicesCount,
  onAddInvoice,
  onUpdateInvoice,
  onAddClient,
  onUpdateProductStock,
  temporarySales,
  setTemporarySales,
  restoreSaleRequest,
  onClearRestoreSaleRequest,
  isUnlocked: propsIsUnlocked,
  setIsUnlocked: propsSetIsUnlocked,
  onLockSalesModule
}: POSSalesViewProps) {
  
  // 1. Client & Invoice Info State (Upper Section)
  const [posToast, setPosToast] = useState<{ type: 'error' | 'warning' | 'success'; text: string } | null>(null);
  const showPosToast = (text: string, type: 'error' | 'warning' | 'success' = 'warning') => {
    setPosToast({ text, type });
    setTimeout(() => setPosToast(prev => (prev?.text === text ? null : prev)), 4500);
  };
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    onConfirm: () => void;
  } | null>(null);

  const EMPTY_CLIENT: Client = {
    id: '',
    name: '',
    ruc: '',
    phone: '',
    email: '',
    address: ''
  };

  const defaultGenericClient = useMemo<Client>(() => {
    return clients.find(c => isDefaultGenericClient(c)) || DEFAULT_GENERIC_CLIENT;
  }, [clients]);

  const [selectedClient, setSelectedClient] = useState<Client>(() => {
    return clients.find(c => isDefaultGenericClient(c)) || DEFAULT_GENERIC_CLIENT;
  });
  const [showClientSearch, setShowClientSearch] = useState(false);
  const [clientSearchQuery, setClientSearchQuery] = useState('');
  
  // Manual client input states
  const [isManualClient, setIsManualClient] = useState(false);
  const [manualClientName, setManualClientName] = useState('');
  const [manualClientRuc, setManualClientRuc] = useState('');
  const [manualClientPhone, setManualClientPhone] = useState('');
  const [manualClientAddress, setManualClientAddress] = useState('');

  const activeClient = useMemo<Client>(() => {
    if (isManualClient) {
      return {
        id: 'cli-manual',
        name: manualClientName.trim(),
        ruc: manualClientRuc.trim() || 'S/N',
        phone: manualClientPhone.trim(),
        email: '',
        address: manualClientAddress.trim() || 'Ventas de Mostrador'
      };
    }
    return selectedClient;
  }, [isManualClient, manualClientName, manualClientRuc, manualClientPhone, manualClientAddress, selectedClient]);

  const hasValidSelectedClient = isManualClient
    ? manualClientName.trim().length > 0
    : Boolean(selectedClient?.id && selectedClient?.name?.trim());

  // Quick Client Add state
  const [showQuickClientAdd, setShowQuickClientAdd] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientRuc, setNewClientRuc] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');

  const { can, currentUser } = useUserPermissions();
  const canCrearVenta = can('ventas.crear');
  const canDescuentos = can('ventas.descuentos');
  const canCredito = can('ventas.credito');
  const canCrearCliente = can('clientes.crear');

  const isCreditClient = (client: Client): boolean =>
    client.tipoCuenta === 'Crédito' ||
    (client.tipoCuenta !== 'Contado' && client.limiteCredito !== undefined && Number(client.limiteCredito) > 0);

  // Invoice parameters (vinculado estrictamente al usuario autenticado actual)
  const [paymentTerm, setPaymentTerm] = useState<'Contado' | 'Crédito'>('Contado');
  const connectedUserDisplay = useMemo(() => {
    const name = currentUser?.name?.trim() || currentUser?.username?.trim() || 'Usuario Conectado';
    const identifier = currentUser?.email?.trim() || (currentUser?.username ? `@${currentUser.username}` : '');
    const roleLabel = currentUser?.role || '';
    const words = name.split(/\s+/).filter(Boolean);
    const initials =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : name.substring(0, 2).toUpperCase();
    return { name, identifier, roleLabel, initials };
  }, [currentUser]);
  const sellerName = connectedUserDisplay.name;
  const [invoiceNotes, setInvoiceNotes] = useState('');

  useEffect(() => {
    if (!canCredito && paymentTerm === 'Crédito') {
      setPaymentTerm('Contado');
    }
  }, [canCredito, paymentTerm]);

  useEffect(() => {
    if (paymentTerm === 'Crédito') {
      if (isManualClient) {
        setIsManualClient(false);
      }
      if (selectedClient?.id && !isCreditClient(selectedClient)) {
        setSelectedClient(EMPTY_CLIENT);
      }
    } else if (
      !isManualClient &&
      (!selectedClient?.id ||
        (isDefaultGenericClient(selectedClient) &&
          (selectedClient.id !== defaultGenericClient.id ||
            selectedClient.code !== defaultGenericClient.code ||
            selectedClient.name !== defaultGenericClient.name)))
    ) {
      setSelectedClient(defaultGenericClient);
    }
  }, [paymentTerm, clients, isManualClient, selectedClient, defaultGenericClient]);

  // Lock / PIN authentication state for Sales module
  const [isUnlockedState, setIsUnlockedState] = useState<boolean>(() => {
    return sessionStorage.getItem('pos_is_unlocked') === 'true';
  });

  const isUnlocked = propsIsUnlocked !== undefined ? propsIsUnlocked : isUnlockedState;
  const setIsUnlocked = (val: boolean) => {
    setIsUnlockedState(val);
    if (propsSetIsUnlocked) {
      propsSetIsUnlocked(val);
    }
  };

  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  
  // Retractable/Collapsible client details state
  const [showClientDetails, setShowClientDetails] = useState(false);

  // Right-click discount panel states
  const [discountMenuProduct, setDiscountMenuProduct] = useState<CartItem | null>(null);
  const [discountMenuCoords, setDiscountMenuCoords] = useState<{ x: number, y: number } | null>(null);

  // Temporary discount and price states for editing
  const [tempDiscountType, setTempDiscountType] = useState<'percent' | 'amount'>('percent');
  const [tempDiscountValue, setTempDiscountValue] = useState<number>(0);
  const [tempCustomPrice, setTempCustomPrice] = useState<number>(0);

  // Retenciones fiscales aplicadas sobre ventas (Agente de retención cliente)
  const [applyRetencion1, setApplyRetencion1] = useState<boolean>(false); // 1% Alcaldía / IMI
  const [applyRetencion2, setApplyRetencion2] = useState<boolean>(false); // 2% IR DGI
  const [retencionComprobante, setRetencionComprobante] = useState<string>('');
  const [retencionFechaConstancia, setRetencionFechaConstancia] = useState<string>(() => hoyLocal());
  const [retencionClienteRuc, setRetencionClienteRuc] = useState<string>('');

  // General Parameters Tax Configuration State
  const [taxSettings, setTaxSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('erp_parametros_generales');
      if (saved) {
        const parsed = JSON.parse(saved);
        const simplified = isRegimenSimplificado(parsed);
        if (simplified) {
          return { aplicarIva: false, ivaTasa: 0, nombreImpuesto: 'Exento (Cuota Fija)', isSimplified: true };
        }
        const tasa = typeof parsed.ivaConfig?.tasaGeneral === 'number'
          ? parsed.ivaConfig.tasaGeneral
          : (typeof parsed.iva?.tasaPorcentaje === 'number'
              ? parsed.iva.tasaPorcentaje
              : (Number(parsed.tasaIva || parsed.ivaTasa) || 15));
        return {
          aplicarIva: parsed.aplicarIva !== false && parsed.ivaConfig?.aplicarIva !== false,
          ivaTasa: tasa,
          nombreImpuesto: parsed.ivaConfig?.nombreImpuesto || parsed.nombreImpuesto || 'IVA',
          isSimplified: false
        };
      }
    } catch (e) {}
    return { aplicarIva: true, ivaTasa: 15, nombreImpuesto: 'IVA', isSimplified: false };
  });

  useEffect(() => {
    const syncSettings = () => {
      try {
        const saved = localStorage.getItem('erp_parametros_generales');
        if (saved) {
          const parsed = JSON.parse(saved);
          const simplified = isRegimenSimplificado(parsed);
          if (simplified) {
            setTaxSettings({ aplicarIva: false, ivaTasa: 0, nombreImpuesto: 'Exento (Cuota Fija)', isSimplified: true });
            return;
          }
          const tasa = typeof parsed.ivaConfig?.tasaGeneral === 'number'
            ? parsed.ivaConfig.tasaGeneral
            : (typeof parsed.iva?.tasaPorcentaje === 'number'
                ? parsed.iva.tasaPorcentaje
                : (Number(parsed.tasaIva || parsed.ivaTasa) || 15));
          setTaxSettings({
            aplicarIva: parsed.aplicarIva !== false && parsed.ivaConfig?.aplicarIva !== false,
            ivaTasa: tasa,
            nombreImpuesto: parsed.ivaConfig?.nombreImpuesto || parsed.nombreImpuesto || 'IVA',
            isSimplified: false
          });
        }
      } catch (e) {}
    };

    window.addEventListener('erp_settings_updated', syncSettings);
    window.addEventListener('storage', syncSettings);
    return () => {
      window.removeEventListener('erp_settings_updated', syncSettings);
      window.removeEventListener('storage', syncSettings);
    };
  }, []);

  useEffect(() => {
    if (discountMenuProduct) {
      setTempDiscountType(discountMenuProduct.discountType || 'percent');
      const val = discountMenuProduct.discountValue !== undefined 
        ? discountMenuProduct.discountValue 
        : (discountMenuProduct.discountPercent || 0);
      setTempDiscountValue(val);
      setTempCustomPrice(
        discountMenuProduct.customPrice !== undefined 
          ? discountMenuProduct.customPrice 
          : discountMenuProduct.product.price
      );
    }
  }, [discountMenuProduct]);

  // Auto expand when a specific non-generic client is selected, or when manual input is enabled
  useEffect(() => {
    if (isManualClient || (selectedClient?.id && !isDefaultGenericClient(selectedClient))) {
      setShowClientDetails(true);
    } else {
      setShowClientDetails(false);
    }
  }, [selectedClient, isManualClient]);
  
  const nextInvoiceNumber = useMemo(() => {
    const sequence = (invoicesCount + 1).toString().padStart(5, '0');
    return `FAC-${sequence}`;
  }, [invoicesCount]);

  // 2. Selected Products & Quick Add State (Central Section)
  const [cart, setCart] = useState<CartItem[]>([]);
  const [showProductSearchModal, setShowProductSearchModal] = useState(false);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const [showQuickSuggestions, setShowQuickSuggestions] = useState(false);
  const [highlightedSuggestionIdx, setHighlightedSuggestionIdx] = useState(0);
  const quickSearchContainerRef = useRef<HTMLDivElement>(null);
  const [modalSelectedCategory, setModalSelectedCategory] = useState<string>('Todas');
  const [modalSelectedSubcategory, setModalSelectedSubcategory] = useState<string>('Todas');
  const [modalSelectedBodega, setModalSelectedBodega] = useState<string>('TODAS');
  const [useWholesalePriceInModal, setUseWholesalePriceInModal] = useState<boolean>(false);
  const [productDetailModal, setProductDetailModal] = useState<Product | null>(null);
  const [priceContextMenu, setPriceContextMenu] = useState<{ x: number; y: number; product: Product } | null>(null);

  const quickSearchSuggestions = useMemo(() => {
    const q = quickSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches = (Array.isArray(products) ? products : []).filter(p =>
      p && (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.code || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.subcategory || '').toLowerCase().includes(q)
      )
    );
    matches.sort((a, b) => {
      const aCode = String(a.code || '').toLowerCase();
      const bCode = String(b.code || '').toLowerCase();
      const aName = String(a.name || '').toLowerCase();
      const bName = String(b.name || '').toLowerCase();
      const aCodeExact = aCode === q ? 0 : aCode.startsWith(q) ? 1 : 2;
      const bCodeExact = bCode === q ? 0 : bCode.startsWith(q) ? 1 : 2;
      if (aCodeExact !== bCodeExact) return aCodeExact - bCodeExact;
      const aNameStarts = aName.startsWith(q) ? 0 : 1;
      const bNameStarts = bName.startsWith(q) ? 0 : 1;
      if (aNameStarts !== bNameStarts) return aNameStarts - bNameStarts;
      return aName.localeCompare(bName);
    });
    return matches.slice(0, 10);
  }, [products, quickSearchQuery]);

  useEffect(() => {
    setHighlightedSuggestionIdx(0);
  }, [quickSearchQuery]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (quickSearchContainerRef.current && !quickSearchContainerRef.current.contains(e.target as Node)) {
        setShowQuickSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Siempre inicia en modo Solo Ticket al ingresar a Ventas; el usuario decide pasar a Dividido
  const [posLayoutMode, setPosLayoutMode] = useState<'split' | 'cart_only'>('cart_only');
  const [catalogDisplayMode, setCatalogDisplayMode] = useState<'grid' | 'table'>('grid');

  // Load bodegas dynamically created from Inventory module
  const createdBodegas = useMemo<Bodega[]>(() => {
    try {
      const saved = localStorage.getItem('inv_bodegas');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {}
    return [
      { id: 'bod-1', code: 'BOD-01', name: 'Bodega Principal - Central', location: 'Planta Baja, Sección A', manager: 'Carlos Martínez', isDefault: true, status: 'Activa' },
      { id: 'bod-2', code: 'BOD-02', name: 'Bodega Sucursal Norte', location: 'Edificio Norte, Bodega 4', manager: 'Ana Lucía Gómez', isDefault: false, status: 'Activa' },
      { id: 'bod-3', code: 'BOD-03', name: 'Almacén de Tránsito / Cuarto Frío', location: 'Área de Despacho Rápido', manager: 'Mario Valdivia', isDefault: false, status: 'Activa' }
    ];
  }, [showProductSearchModal]);

  // Dynamic list of unique categories
  const categoriesList = useMemo(() => {
    const cats = new Set<string>();
    if (categories && Array.isArray(categories)) {
      categories.forEach(c => {
        if (c && c !== 'Todos' && c !== 'Todas') cats.add(c);
      });
    }
    products.forEach(p => {
      if (p.category) cats.add(p.category);
    });
    return Array.from(cats).sort();
  }, [categories, products]);

  // Dynamic list of unique subcategories
  const subcategoriesList = useMemo(() => {
    const subcats = new Set<string>();
    products.forEach(p => {
      if (p.subcategory) subcats.add(p.subcategory);
    });
    return Array.from(subcats).sort();
  }, [products]);

  // Filter products inside the search modal - BY DEFAULT SHOW ALL PRODUCTS WITHOUT FILTERING
  const filteredModalProducts = useMemo(() => {
    return (Array.isArray(products) ? products : []).filter(p => {
      if (!p) return false;
      // 1. Dynamic Search Query (Name, SKU/Code, Category, Subcategory)
      const query = modalSearchQuery.toLowerCase().trim();
      if (query) {
        const matchesSearch = 
          String(p.name || '').toLowerCase().includes(query) || 
          String(p.code || '').toLowerCase().includes(query) ||
          String(p.category || '').toLowerCase().includes(query) ||
          String(p.subcategory || '').toLowerCase().includes(query) ||
          String(p.bodega || '').toLowerCase().includes(query);

        if (!matchesSearch) return false;
      }

      // 2. Bodega Filter
      if (modalSelectedBodega !== 'TODAS') {
        const targetBodega = createdBodegas.find(b => b.id === modalSelectedBodega);
        if (targetBodega) {
          const pBodega = String(p.bodega || '').toLowerCase();
          const pUbicacion = String(p.ubicacionBodega || '').toLowerCase();
          const bName = String(targetBodega.name || '').toLowerCase();
          const bCode = String(targetBodega.code || '').toLowerCase();
          const bId = String(targetBodega.id || '').toLowerCase();

          const matchesBodega =
            (bName && pBodega.includes(bName)) || 
            (bCode && pBodega.includes(bCode)) || 
            (bId && pBodega.includes(bId)) || 
            (bName && pUbicacion.includes(bName)) || 
            (bCode && pUbicacion.includes(bCode)) ||
            (!p.bodega && targetBodega.isDefault);

          if (!matchesBodega) return false;
        }
      }

      // 3. Category Filter
      if (modalSelectedCategory !== 'Todas' && modalSelectedCategory !== 'Todos') {
        if (p.category !== modalSelectedCategory) return false;
      }

      // 4. Subcategory Filter
      if (modalSelectedSubcategory !== 'Todas' && modalSelectedSubcategory !== 'Todos') {
        if (p.subcategory !== modalSelectedSubcategory) return false;
      }

      return true;
    });
  }, [products, modalSearchQuery, modalSelectedBodega, modalSelectedCategory, modalSelectedSubcategory, createdBodegas]);

  const [bankAccountsVersion, setBankAccountsVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setBankAccountsVersion(v => v + 1);
    const unsub = accountingEngine.subscribe(refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('erp_settings_updated', refresh);
    return () => {
      unsub();
      window.removeEventListener('storage', refresh);
      window.removeEventListener('erp_settings_updated', refresh);
    };
  }, []);

  // Cuentas bancarias operativas directas del módulo de Bancos (sin catálogo de cuentas)
  const availableBankAccounts = useMemo(() => {
    void bankAccountsVersion;
    return getOperationalBankAccounts();
  }, [bankAccountsVersion]);

  // 3. Totals & Payment panel (Right Section)
  const [paymentMethod, setPaymentMethod] = useState<'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Cheque'>('Efectivo');
  const [selectedBank, setSelectedBank] = useState<string>('');

  useEffect(() => {
    const defBank = accountingEngine.getConfiguredAccountCode('bancos', '');
    if (!selectedBank || (availableBankAccounts.length > 0 && !availableBankAccounts.some(b => b.codigo === selectedBank))) {
      setSelectedBank(availableBankAccounts[0]?.codigo || defBank || '');
    }
  }, [availableBankAccounts]);
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [globalDiscountType, setGlobalDiscountType] = useState<'percent' | 'amount'>('percent');
  const [globalDiscountInput, setGlobalDiscountInput] = useState<string>('0');
  const [siroClubInput, setSiroClubInput] = useState<string>('');
  const [siroClubLoading, setSiroClubLoading] = useState<boolean>(false);
  const [siroClubError, setSiroClubError] = useState<string | null>(null);
  const [appliedSiroClub, setAppliedSiroClub] = useState<{
    code: string;
    status: string;
    prizeName?: string;
    prizeType?: string;
    discountPercent: number;
  } | null>(null);
  const [issueSiroClubOnSale, setIssueSiroClubOnSale] = useState<boolean>(() => {
    try {
      return localStorage.getItem('erp_siro_club_auto_issue') !== 'false';
    } catch {
      return true;
    }
  });
  const [siroClubIssueDays, setSiroClubIssueDays] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('erp_siro_club_issue_days'));
      return Number.isFinite(saved) && saved >= 0 ? saved : 30;
    } catch {
      return 30;
    }
  });

  useEffect(() => {
    if (!canDescuentos && Number(globalDiscountInput || 0) > 0) {
      setGlobalDiscountInput('0');
    }
  }, [canDescuentos, globalDiscountInput]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [amountPaid, setAmountPaid] = useState<string>('');
  const [isMultiCurrency, setIsMultiCurrency] = useState<boolean>(true);
  const [amountPaidUSD, setAmountPaidUSD] = useState<string>('');
  const [amountPaidNIO, setAmountPaidNIO] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState<number>(36.50);
  const [registerSoporteLater, setRegisterSoporteLater] = useState<boolean>(false);

  // Payment Status & Delivery Details (for PP or De Envío)
  const [showPaymentModal, setShowPaymentModal] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isProcessingCheckout, setIsProcessingCheckout] = useState<boolean>(false);
  const [isPendingPayment, setIsPendingPayment] = useState<boolean>(false);
  const [isDelivery, setIsDelivery] = useState<boolean>(false);
  const [showDeliveryModal, setShowDeliveryModal] = useState<boolean>(false);
  const [deliveryModalError, setDeliveryModalError] = useState<string | null>(null);

  const paymentStatus = useMemo<'pagado' | 'cancelada_y_envio' | 'pendiente_y_envio' | 'pendiente'>(() => {
    if (paymentTerm === 'Crédito') {
      return isDelivery ? 'pendiente_y_envio' : 'pendiente';
    }
    return isDelivery ? 'cancelada_y_envio' : 'pagado';
  }, [paymentTerm, isDelivery]);

  const [deliveryPhone, setDeliveryPhone] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState<string>('');
  const [deliveryNotes, setDeliveryNotes] = useState<string>('');

  // Document Type selection (Factura vs Proforma)
  const [documentType, setDocumentType] = useState<'factura' | 'proforma'>('factura');
  const [expirationDate, setExpirationDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15); // Default 15 days from now
    return d.toISOString().split('T')[0];
  });

  // Validación preventiva de período contable (CERRADO vs ABIERTO)
  const isPeriodClosed = useMemo(() => {
    return !accountingEngine.isPeriodoAbierto(hoyLocal());
  }, []);

  // Detección preventiva de margen negativo (Precio de venta < Costo unitario)
  const itemsWithLoss = useMemo(() => {
    return cart.filter(item => {
      const activePrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
      const cost = item.product.cost || 0;
      return cost > 0 && activePrice < cost;
    });
  }, [cart]);

  // Update delivery defaults when activeClient changes while Envío is active
  useEffect(() => {
    if (!isDelivery) return;
    setDeliveryPhone(activeClient.phone || '');
    setDeliveryAddress(activeClient.address && activeClient.address !== 'Ventas de Mostrador' ? activeClient.address : '');
  }, [activeClient, isDelivery]);

  // Clean helper to reset checkout completely for a new customer
  const handleClearCheckoutFields = () => {
    setCart([]);
    setSelectedClient(paymentTerm === 'Crédito' ? EMPTY_CLIENT : defaultGenericClient);
    setIsManualClient(false);
    setManualClientName('');
    setManualClientRuc('');
    setManualClientPhone('');
    setManualClientAddress('');
    setInvoiceNotes('');
    setAmountPaid('');
    setIsMultiCurrency(true);
    setAmountPaidUSD('');
    setAmountPaidNIO('');
    setSelectedBank('BAC Credomatic');
    setPaymentReference('');
    setGlobalDiscountInput('0');
    setGlobalDiscountType('percent');
    setSiroClubInput('');
    setSiroClubError(null);
    setAppliedSiroClub(null);
    setRegisterSoporteLater(false);
    setIsPendingPayment(false);
    setIsDelivery(false);
    setDeliveryPhone('');
    setDeliveryAddress('');
    setDeliveryNotes('');
    setDocumentType('factura');
    setApplyRetencion1(false);
    setApplyRetencion2(false);
    setRetencionComprobante('');
    setRetencionFechaConstancia(hoyLocal());
    setRetencionClienteRuc('');
    setShowPaymentModal(false);
    const d = new Date();
    d.setDate(d.getDate() + 15);
    setExpirationDate(d.toISOString().split('T')[0]);
  };

  const handleValidateSiroClubCode = async () => {
    const clean = siroClubInput.trim().toUpperCase();
    if (!clean) {
      setSiroClubError('Ingresa un código SIRO-XXXX-XXXX.');
      return;
    }
    setSiroClubLoading(true);
    setSiroClubError(null);
    try {
      const res = await siroApiFetch<{ valid: boolean; reason?: string; code?: any }>('/api/siro/club/validate', {
        method: 'POST',
        body: JSON.stringify({ code: clean }),
      });
      if (!res.valid || !res.code) {
        setAppliedSiroClub(null);
        setSiroClubError(res.reason || 'Código SIRO CLUB no válido.');
      } else {
        setAppliedSiroClub({
          code: String(res.code.code || clean),
          status: String(res.code.status || 'DISPONIBLE'),
          prizeName:
            res.code.prizeName ||
            (res.code.status === 'DISPONIBLE' || res.code.status === 'HABILITADO'
              ? 'Pendiente de girar ruleta'
              : 'Beneficio SIRO CLUB'),
          prizeType: res.code.prizeType,
          discountPercent: Number(res.code.discountPercent || 0),
        });
      }
    } catch (err: any) {
      setAppliedSiroClub(null);
      setSiroClubError(err?.message || 'Error validando código SIRO CLUB.');
    } finally {
      setSiroClubLoading(false);
    }
  };

  const handleSpinSiroClubCode = async () => {
    const targetCode = appliedSiroClub?.code || siroClubInput.trim().toUpperCase();
    if (!targetCode) return;
    setSiroClubLoading(true);
    setSiroClubError(null);
    try {
      const res = await siroApiFetch<{ code: any; prize?: any }>('/api/siro/club/spin', {
        method: 'POST',
        body: JSON.stringify({ code: targetCode }),
      });
      setAppliedSiroClub({
        code: String(res.code?.code || targetCode),
        status: 'RECLAMADO',
        prizeName: String(res.prize?.name || res.code?.prizeName || 'Premio SIRO CLUB'),
        prizeType: res.prize?.prizeType || res.code?.prizeType,
        discountPercent: Number(res.prize?.discountPercent ?? res.code?.discountPercent ?? 0),
      });
    } catch (err: any) {
      setSiroClubError(err?.message || 'No se pudo girar la ruleta con este código.');
    } finally {
      setSiroClubLoading(false);
    }
  };

  const handlePauseAndNewSale = () => {
    if (cart.length === 0) {
      showPosToast("El carrito actual está vacío. No hay información para pausar.", 'warning');
      return;
    }

    const clientDisplayName = isManualClient 
      ? (manualClientName.trim() || 'CLIENTES VARIOS')
      : activeClient.name;

    const totalQuantity = cart.reduce((sum, item) => sum + item.quantity, 0);

    const descriptionForList = `${clientDisplayName} (${totalQuantity} uds) - C$ ${calculations.total.toFixed(2)}`;

    const newHoldSale = {
      id: `hold-${Date.now()}`,
      holdTime: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      cart: [...cart],
      selectedClient: { ...selectedClient },
      isManualClient,
      manualClientName,
      manualClientRuc,
      manualClientPhone,
      manualClientAddress,
      paymentTerm,
      sellerName,
      invoiceNotes,
      amountPaid,
      isMultiCurrency,
      amountPaidUSD,
      amountPaidNIO,
      exchangeRate,
      paymentReference,
      paymentMethod,
      paymentStatus,
      globalDiscountInput,
      globalDiscountType,
      registerSoporteLater,
      descriptionForList,
      calculationsTotal: calculations.total,
      cartCount: totalQuantity
    };

    setTemporarySales(prev => [newHoldSale, ...prev]);
    handleClearCheckoutFields();
  };

  const handleRestoreSale = (sale: any) => {
    // If the active cart has products, automatically stash the current sale so they don't lose it
    let currentSaleToHold: any = null;

    if (cart.length > 0) {
      const activeClientDisplayName = isManualClient 
        ? (manualClientName.trim() || 'CLIENTES VARIOS')
        : activeClient.name;
      const totalAmountActive = calculations.total;
      const totalQtyActive = cart.reduce((sum, i) => sum + i.quantity, 0);
      const activeDesc = `${activeClientDisplayName} (${totalQtyActive} uds) - C$ ${totalAmountActive.toFixed(2)}`;

      currentSaleToHold = {
        id: `hold-auto-${Date.now()}`,
        holdTime: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        cart: [...cart],
        selectedClient: { ...selectedClient },
        isManualClient,
        manualClientName,
        manualClientRuc,
        manualClientPhone,
        manualClientAddress,
        paymentTerm,
        sellerName,
        invoiceNotes,
        amountPaid,
        isMultiCurrency,
        amountPaidUSD,
        amountPaidNIO,
        exchangeRate,
        paymentReference,
        paymentMethod,
        paymentStatus,
        globalDiscountInput,
        globalDiscountType,
        registerSoporteLater,
        descriptionForList: activeDesc,
        calculationsTotal: totalAmountActive,
        cartCount: totalQtyActive
      };
    }

    // Populate active checkout states with the selected sale
    setCart(sale.cart || []);
    setSelectedClient(sale.selectedClient || defaultGenericClient);
    setIsManualClient(sale.isManualClient || false);
    setManualClientName(sale.manualClientName || '');
    setManualClientRuc(sale.manualClientRuc || '');
    setManualClientPhone(sale.manualClientPhone || '');
    setManualClientAddress(sale.manualClientAddress || '');
    setPaymentTerm(sale.paymentTerm || 'Contado');
    setInvoiceNotes(sale.invoiceNotes || '');
    setAmountPaid(sale.amountPaid || '');
    setPaymentReference(sale.paymentReference || '');
    setPaymentMethod(sale.paymentMethod || 'Efectivo');
    setIsMultiCurrency(sale.isMultiCurrency !== undefined ? sale.isMultiCurrency : true);
    setAmountPaidUSD(sale.amountPaidUSD || '');
    setAmountPaidNIO(sale.amountPaidNIO || '');
    setExchangeRate(sale.exchangeRate || 36.60);
    setGlobalDiscountInput(sale.globalDiscountInput || '0');
    setGlobalDiscountType(sale.globalDiscountType || 'percent');
    setRegisterSoporteLater(sale.registerSoporteLater || false);
    setDocumentType(sale.documentType || 'factura');
    setIsPendingPayment(sale.paymentStatus === 'pendiente' || sale.paymentStatus === 'pendiente_y_envio');
    setIsDelivery(sale.paymentStatus === 'cancelada_y_envio' || sale.paymentStatus === 'pendiente_y_envio');

    // Filter out the restored one, add the active one back if it was swapped
    setTemporarySales(prev => {
      const filtered = prev.filter(item => item.id !== sale.id);
      if (currentSaleToHold) {
        return [currentSaleToHold, ...filtered];
      }
      return filtered;
    });
  };

  const handleDiscardTemporarySale = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmConfig({
      title: 'Descartar Venta en Espera',
      message: '¿Está seguro de que desea descartar esta venta en espera?',
      confirmLabel: 'Descartar Venta',
      variant: 'danger',
      onConfirm: () => {
        setTemporarySales(prev => prev.filter(item => item.id !== id));
      }
    });
  };

  // Ticket / Printer simulation modal
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [lastCreatedInvoice, setLastCreatedInvoice] = useState<Invoice | null>(null);

  // Listen to external restore requests (e.g. from invoices history tab)
  useEffect(() => {
    if (restoreSaleRequest) {
      handleRestoreSale(restoreSaleRequest);
      onClearRestoreSaleRequest();
    }
  }, [restoreSaleRequest]);



  // References
  const searchInputRef = useRef<HTMLInputElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);

  // Clients filtered list (Only credit clients when Crédito; all clients when Contado)
  const filteredClients = useMemo(() => {
    const list = paymentTerm === 'Crédito'
      ? clients.filter(isCreditClient)
      : clients;
    if (!clientSearchQuery) return list;
    const q = clientSearchQuery.toLowerCase();
    return list.filter(c => 
      c.name.toLowerCase().includes(q) || 
      (c.code || '').toLowerCase().includes(q) ||
      (c.ruc || '').toLowerCase().includes(q)
    );
  }, [clients, clientSearchQuery, paymentTerm]);

  // Add Item to Cart (Supports custom price override or modal wholesale mode)
  const handleAddProductToCart = (product: Product, customPriceOverride?: number) => {
    const wholesaleVal = product.wholesalePrice || (product.price * 0.9);
    let targetPrice = product.price;

    if (customPriceOverride !== undefined) {
      targetPrice = customPriceOverride;
    } else if (useWholesalePriceInModal) {
      targetPrice = wholesaleVal;
    }

    setCart(prevCart => {
      const existingIndex = prevCart.findIndex(item => item.id === product.id);
      if (existingIndex > -1) {
        const item = prevCart[existingIndex];
        const updated = [...prevCart];
        updated[existingIndex] = {
          ...item,
          quantity: item.quantity + 1,
          customPrice: targetPrice !== product.price ? targetPrice : item.customPrice
        };
        return updated;
      } else {
        return [...prevCart, {
          id: product.id,
          product,
          quantity: 1,
          discountPercent: 0,
          customPrice: targetPrice !== product.price ? targetPrice : undefined
        }];
      }
    });
  };

  // Modify quantity
  const handleUpdateQuantity = (productId: string, qty: number) => {
    if (qty <= 0) {
      handleRemoveItem(productId);
      return;
    }

    const linkedProduct = products.find(p => p.id === productId);
    if (linkedProduct && qty > linkedProduct.stock) {
      // Allow but notify
    }

    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        return { ...item, quantity: qty };
      }
      return item;
    }));
  };

  // Modify Discount % or amount for a row
  const handleUpdateItemDiscount = (productId: string, value: number, type?: 'percent' | 'amount') => {
    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        const activeType = type || item.discountType || 'percent';
        let safeValue = Math.max(0, value);
        if (activeType === 'percent') {
          safeValue = Math.min(100, safeValue);
        }
        return {
          ...item,
          discountType: activeType,
          discountValue: safeValue,
          discountPercent: activeType === 'percent' ? safeValue : 0
        };
      }
      return item;
    }));
  };

  // Modify individual custom price
  const handleUpdatePrice = (productId: string, price: number) => {
    const safePrice = Math.max(0, price);
    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        return { ...item, customPrice: safePrice };
      }
      return item;
    }));
  };

  // Remove single item from cart
  const handleRemoveItem = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  // Reset Cart / Reset POS
  const executeClearSale = () => {
    setCart([]);
    setPaymentTerm('Contado');
    setSelectedClient(defaultGenericClient);
    setIsManualClient(false);
    setManualClientName('');
    setManualClientRuc('');
    setManualClientPhone('');
    setManualClientAddress('');
    setIsDelivery(false);
    setIsPendingPayment(false);
    setDeliveryPhone('');
    setDeliveryAddress('');
    setDeliveryNotes('');
    setDeliveryModalError(null);
    setInvoiceNotes('');
    setAmountPaid('');
  };

  const handleClearSale = () => {
    if (cart.length === 0) {
      executeClearSale();
      return;
    }
    setConfirmConfig({
      title: 'Limpiar Venta Actual',
      message: '¿Está seguro de que desea limpiar la venta actual?',
      confirmLabel: 'Limpiar Venta',
      variant: 'warning',
      onConfirm: executeClearSale
    });
  };

  // Financial Calculations con desglose fiscal estricto (Gravadas, Exentas) y prorrateo de descuento global
  const calculations = useMemo(() => {
    let subtotal = 0;
    let itemDiscountTotal = 0;

    // Primer pase: calcular subtotales de línea y descuentos por ítem
    const itemBases = cart.map(item => {
      const activePrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
      const rowSubtotalBeforeDiscount = activePrice * item.quantity;
      
      const itemDiscType = item.discountType || 'percent';
      const itemDiscVal = item.discountValue !== undefined ? item.discountValue : item.discountPercent;
      let rowDiscount = 0;
      if (itemDiscType === 'percent') {
        rowDiscount = rowSubtotalBeforeDiscount * (itemDiscVal / 100);
      } else {
        rowDiscount = Math.min(rowSubtotalBeforeDiscount, itemDiscVal);
      }
      const rowSubtotalAfterItemDisc = Math.max(0, rowSubtotalBeforeDiscount - rowDiscount);
      
      subtotal += rowSubtotalBeforeDiscount;
      itemDiscountTotal += rowDiscount;

      const isExempt = item.product.taxRate === 0 || item.product.taxType === 'exento' || item.product.taxType === 'sin_iva';
      const effectiveRate = isExempt
        ? 0
        : item.product.taxRate !== undefined 
          ? Number(item.product.taxRate) 
          : (taxSettings.aplicarIva ? Number(taxSettings.ivaTasa) : 0);

      return {
        item,
        rowSubtotalBeforeDiscount,
        rowDiscount,
        rowSubtotalAfterItemDisc,
        isExempt,
        effectiveRate
      };
    });

    const subtotalAfterItemDiscounts = Math.max(0, subtotal - itemDiscountTotal);

    // Descuento global
    const parsedGlobal = parseFloat(globalDiscountInput) || 0;
    let globalDiscountValueCalculated = 0;
    if (parsedGlobal > 0 && subtotalAfterItemDiscounts > 0) {
      if (globalDiscountType === 'percent') {
        globalDiscountValueCalculated = subtotalAfterItemDiscounts * (parsedGlobal / 100);
      } else {
        globalDiscountValueCalculated = parsedGlobal;
      }
    }
    if (globalDiscountValueCalculated > subtotalAfterItemDiscounts) {
      globalDiscountValueCalculated = subtotalAfterItemDiscounts;
    }

    const remainingAfterGlobal = Math.max(0, subtotalAfterItemDiscounts - globalDiscountValueCalculated);
    const siroClubPct =
      appliedSiroClub && appliedSiroClub.status === 'RECLAMADO' && appliedSiroClub.discountPercent > 0
        ? Math.min(100, appliedSiroClub.discountPercent)
        : 0;
    const siroClubDiscountCalculated =
      siroClubPct > 0 && remainingAfterGlobal > 0
        ? Math.min(remainingAfterGlobal, r2(remainingAfterGlobal * (siroClubPct / 100)))
        : 0;
    const totalGlobalAndClubDiscount = Math.min(
      subtotalAfterItemDiscounts,
      globalDiscountValueCalculated + siroClubDiscountCalculated
    );

    // Segundo pase: prorratear descuento global + SIRO CLUB a cada línea para reducir la base del IVA
    let taxTotal = 0;
    let ventasGravadas = 0;
    let ventasExentas = 0;

    itemBases.forEach(base => {
      const proportion = subtotalAfterItemDiscounts > 0 ? (base.rowSubtotalAfterItemDisc / subtotalAfterItemDiscounts) : 0;
      const proratedGlobalDisc = totalGlobalAndClubDiscount * proportion;
      const netLineBase = Math.max(0, base.rowSubtotalAfterItemDisc - proratedGlobalDisc);

      if (base.effectiveRate > 0 && taxSettings.aplicarIva) {
        const lineTax = netLineBase * (base.effectiveRate / 100);
        taxTotal += lineTax;
        ventasGravadas += netLineBase;
      } else {
        ventasExentas += netLineBase;
      }
    });

    const cleanSubtotal = r2(subtotal);
    const cleanItemDiscount = r2(itemDiscountTotal);
    const cleanGlobalDiscount = r2(globalDiscountValueCalculated);
    const cleanClubDiscount = r2(siroClubDiscountCalculated);
    const totalDiscount = r2(cleanItemDiscount + cleanGlobalDiscount + cleanClubDiscount);
    const cleanTaxTotal = r2(taxTotal);
    const cleanGravadas = r2(ventasGravadas);
    const cleanExentas = r2(ventasExentas);

    const baseTotal = cleanSubtotal - totalDiscount + cleanTaxTotal;
    const total = Math.max(0, r2(baseTotal));

    return {
      subtotal: cleanSubtotal,
      discountTotal: totalDiscount,
      itemDiscountTotal: cleanItemDiscount,
      globalDiscountAmount: cleanGlobalDiscount,
      siroClubDiscountAmount: cleanClubDiscount,
      taxTotal: cleanTaxTotal,
      ventasGravadas: cleanGravadas,
      ventasExentas: cleanExentas,
      ventasExportacion: 0,
      total
    };
  }, [cart, globalDiscountType, globalDiscountInput, taxSettings, appliedSiroClub]);

  // Retenciones calculation based on net taxable base (100% total in Cuota Fija since IVA = 0)
  const retencionTotals = useMemo(() => {
    const isCuotaFija = taxSettings.isSimplified || accountingEngine.getRegimenFiscalActivo() === 'CUOTA_FIJA';
    const netSubtotal = Math.max(0, calculations.subtotal - calculations.discountTotal);
    const baseRetencion = isCuotaFija ? calculations.total : netSubtotal;
    const ret1 = applyRetencion1 ? Number((baseRetencion * 0.01).toFixed(2)) : 0;
    const ret2 = applyRetencion2 ? Number((baseRetencion * 0.02).toFixed(2)) : 0;
    const totalRet = Number((ret1 + ret2).toFixed(2));
    const netoACobrar = Math.max(0, Number((calculations.total - totalRet).toFixed(2)));
    return {
      retencion1Monto: ret1,
      retencion2Monto: ret2,
      totalRetenciones: totalRet,
      netoACobrar
    };
  }, [calculations, applyRetencion1, applyRetencion2, taxSettings.isSimplified]);

  // Multi currency detailed totals
  const multiCurrencyTotals = useMemo(() => {
    const usdPaid = parseFloat(amountPaidUSD) || 0;
    const nioPaid = parseFloat(amountPaidNIO) || 0;
    const totalPaidNIO = (usdPaid * exchangeRate) + nioPaid;
    const totalPaidUSD = totalPaidNIO / exchangeRate;
    const changeDueNIO = Math.max(0, totalPaidNIO - calculations.total);
    const changeDueUSD = changeDueNIO / exchangeRate;
    
    return {
      usdPaid,
      nioPaid,
      totalPaidUSD,
      totalPaidNIO,
      changeDueUSD,
      changeDueNIO
    };
  }, [amountPaidUSD, amountPaidNIO, exchangeRate, calculations.total]);

  // Change amount in NIO (Córdobas)
  const changeDue = useMemo(() => {
    if (isMultiCurrency) {
      return multiCurrencyTotals.changeDueNIO;
    }
    const paidNum = parseFloat(amountPaid);
    if (isNaN(paidNum)) return 0;
    return Math.max(0, paidNum - calculations.total);
  }, [isMultiCurrency, amountPaid, multiCurrencyTotals.changeDueNIO, calculations.total]);

  // Preview of individual line item price & discount within modal
  const modalPreview = useMemo(() => {
    if (!discountMenuProduct) return { original: 0, discount: 0, final: 0, unitPrice: 0 };
    const unitPrice = tempCustomPrice !== undefined ? tempCustomPrice : (discountMenuProduct.customPrice !== undefined ? discountMenuProduct.customPrice : discountMenuProduct.product.price);
    const base = unitPrice * discountMenuProduct.quantity;
    let discVal = 0;
    if (tempDiscountType === 'percent') {
      discVal = base * (tempDiscountValue / 100);
    } else {
      discVal = Math.min(base, tempDiscountValue);
    }
    return {
      unitPrice,
      original: base,
      discount: discVal,
      final: Math.max(0, base - discVal)
    };
  }, [discountMenuProduct, tempDiscountType, tempDiscountValue, tempCustomPrice]);

  // Set default amount paid (quick action buttons)
  const handlePresetPayment = (pct: number | 'exact') => {
    if (pct === 'exact') {
      setAmountPaid(calculations.total.toFixed(2));
    } else {
      setAmountPaid((pct).toFixed(2));
    }
  };

  // Submit / finalize proforma (without updating stock or recording a payment)
  const handleCreateProforma = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    setCheckoutError(null);

    if (!canCrearVenta) {
      setCheckoutError('No tiene permiso para emitir proformas o facturas de venta.');
      return;
    }

    if (cart.length === 0) {
      setCheckoutError('Debe agregar al menos un producto al carrito para generar una proforma.');
      return;
    }

    if (!hasValidSelectedClient) {
      setCheckoutError('Debe seleccionar un cliente o ingresar su nombre manualmente antes de generar la proforma.');
      return;
    }

    if (!expirationDate) {
      setCheckoutError('Por favor ingrese la fecha de caducidad para la proforma.');
      return;
    }

    setIsProcessingCheckout(true);

    try {
      // Prepare Invoice Items
      const invoiceItems: InvoiceItem[] = cart.map(item => {
        const itemPrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
        const lineSubtotalBeforeDiscount = itemPrice * item.quantity;
        
        const itemDiscType = item.discountType || 'percent';
        const itemDiscVal = item.discountValue !== undefined ? item.discountValue : item.discountPercent;
        let lineDiscount = 0;
        let calculatedPercent = 0;
        if (itemDiscType === 'percent') {
          lineDiscount = lineSubtotalBeforeDiscount * (itemDiscVal / 100);
          calculatedPercent = itemDiscVal;
        } else {
          lineDiscount = Math.min(lineSubtotalBeforeDiscount, itemDiscVal);
          calculatedPercent = lineSubtotalBeforeDiscount > 0 ? (lineDiscount / lineSubtotalBeforeDiscount) * 100 : 0;
        }
        const lineSubtotal = lineSubtotalBeforeDiscount - lineDiscount;

        return {
          productId: item.product.id,
          code: item.product.code,
          name: item.product.name,
          unit: item.product.unit || 'UND',
          quantity: item.quantity,
          price: itemPrice,
          cost: Number(item.product.cost || 0),
          isExempt: item.product.taxRate === 0 || item.product.taxType === 'exento' || item.product.taxType === 'sin_iva',
          taxRate: item.product.taxRate,
          taxType: item.product.taxType,
          discountPercent: parseFloat(calculatedPercent.toFixed(2)),
          subtotal: lineSubtotal,
          stock: item.product.stock
        };
      });

      const profNumber = `PROF-${(invoicesCount + 1).toString().padStart(5, '0')}`;

      // Create Invoice object marked as proforma
      const newInvoice: Invoice = {
        id: `inv-${Date.now()}`,
        number: profNumber,
        date: hoyLocal(),
        client: activeClient,
        items: invoiceItems,
        subtotal: calculations.subtotal,
        taxTotal: calculations.taxTotal,
        discountTotal: calculations.discountTotal,
        total: calculations.total,
        paymentMethod: 'Efectivo', // Dummy value required by interface type
        globalDiscountType,
        globalDiscountValue: parseFloat(globalDiscountInput) || 0,
        globalDiscountAmount: calculations.globalDiscountAmount,
        amountPaid: 0,
        changeAmount: 0,
        sellerName,
        notes: invoiceNotes,
        status: 'completada',
        documentType: 'proforma',
        expirationDate: expirationDate
      };

      // Save first and only clear/show receipt if it succeeds
      await onAddInvoice(newInvoice);
      setLastCreatedInvoice(newInvoice);
      setShowReceiptModal(true);
      
      // Clear cart & reset states using unified helper
      handleClearCheckoutFields();
    } catch (err: any) {
      console.error('[PROFORMA] Error al generar proforma:', err);
      setCheckoutError(err.message || 'Error al emitir la proforma. Por favor revise los datos.');
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  // Submit / finalize sale
  const handleCheckout = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    setCheckoutError(null);

    if (!canCrearVenta) {
      setCheckoutError('No tiene permiso para emitir facturas de venta (ventas.crear).');
      return;
    }

    if (cart.length === 0) {
      setCheckoutError('El carrito está vacío. Debe agregar al menos un producto a la lista de venta para facturar.');
      return;
    }

    if (!hasValidSelectedClient) {
      setCheckoutError('Debe seleccionar un cliente o ingresar su nombre manualmente antes de facturar.');
      return;
    }

    if (documentType !== 'proforma' && isDelivery && (!deliveryPhone.trim() || !deliveryAddress.trim())) {
      setCheckoutError('Para facturas con estado "Envío" debe ingresar el número de teléfono y la dirección de entrega.');
      setDeliveryModalError('Ingrese el teléfono y la dirección de entrega para continuar.');
      setShowDeliveryModal(true);
      return;
    }

    const esCuotaFijaCheckout = taxSettings.isSimplified || accountingEngine.getRegimenFiscalActivo() === 'CUOTA_FIJA';
    if (esCuotaFijaCheckout && documentType !== 'proforma' && (applyRetencion1 || applyRetencion2)) {
      const rucEfectivo = (retencionClienteRuc || activeClient?.ruc || '').trim();
      if (!retencionComprobante.trim()) {
        setCheckoutError('En Cuota Fija debe ingresar el Número de Constancia de Retención entregado por el cliente retenedor.');
        return;
      }
      if (!retencionFechaConstancia.trim()) {
        setCheckoutError('En Cuota Fija debe indicar la Fecha de Constancia de Retención.');
        return;
      }
      if (!rucEfectivo || rucEfectivo.toUpperCase() === 'C/F') {
        setCheckoutError('En Cuota Fija debe registrar el RUC válido del cliente agente retenedor.');
        return;
      }
    }

    const requestedQtyByProd = new Map<string, { qty: number; prod: Product }>();
    for (const item of cart) {
      const liveProd = products.find(p => p.id === item.product.id) || item.product;
      const isService = (liveProd.category || '').toLowerCase().includes('servicio');
      if (isService) continue;
      const prev = requestedQtyByProd.get(liveProd.id) || { qty: 0, prod: liveProd };
      requestedQtyByProd.set(liveProd.id, { qty: prev.qty + Number(item.quantity || 0), prod: liveProd });
    }
    for (const { qty, prod: liveProd } of requestedQtyByProd.values()) {
      if (qty > Number(liveProd.stock || 0)) {
        setCheckoutError(`No se puede registrar la factura: Stock insuficiente para "${liveProd.name}". Disponible: ${liveProd.stock}, solicitado: ${qty}.`);
        return;
      }
    }

    const todayStr = hoyLocal();
    if (documentType !== 'proforma' && !accountingEngine.isPeriodoAbierto(todayStr)) {
      setCheckoutError(`Operación bloqueada: El período contable (${todayStr.slice(0, 7)}) se encuentra cerrado o no habilitado. Debe reabrir el período en Contabilidad para registrar transacciones fiscales.`);
      return;
    }

    const isCredit = paymentTerm === 'Crédito';
    if (isCredit && !canCredito) {
      setCheckoutError('No tiene permiso para facturar ventas al crédito (ventas.credito).');
      return;
    }
    if (isCredit && (isManualClient || !activeClient?.id || !isCreditClient(activeClient))) {
      setCheckoutError('Para facturar al crédito debe seleccionar un cliente registrado habilitado para crédito.');
      return;
    }

    let finalPaymentReference = paymentReference.trim();
    if (!isCredit && paymentMethod !== 'Efectivo') {
      if (!finalPaymentReference && !registerSoporteLater) {
        setCheckoutError(`Por favor ingrese el número de comprobante, voucher o documento de soporte de tipo ${paymentMethod}, o marque la opción "Registrar soporte después".`);
        return;
      }
      if (!finalPaymentReference && registerSoporteLater) {
        finalPaymentReference = "SOPORTE POSTERGADO";
      }
      if ((paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque') && selectedBank) {
        const bankObj = availableBankAccounts.find(b => b.codigo === selectedBank) || availableBankAccounts[0];
        finalPaymentReference = `[Banco: ${bankObj?.nombre || selectedBank}] ${finalPaymentReference}`;
      }
    }

    const paidVal = parseFloat(amountPaid);

    // Calculate actual amount paid
    let actualAmountPaid = 0;
    if (isCredit) {
      // For credit sales, amount paid is whatever initial abono/down payment was given (0 if empty)
      if (isMultiCurrency) {
        actualAmountPaid = multiCurrencyTotals.totalPaidNIO;
      } else {
        actualAmountPaid = isNaN(paidVal) ? 0 : paidVal;
      }
    } else {
      // For cash/contado sales, if empty or card/transfer, default to full total
      if (paymentMethod !== 'Efectivo') {
        actualAmountPaid = calculations.total;
      } else if (isMultiCurrency) {
        actualAmountPaid = multiCurrencyTotals.totalPaidNIO;
      } else {
        actualAmountPaid = isNaN(paidVal) ? calculations.total : paidVal;
      }
    }

    const actualChangeAmount = isCredit
      ? 0
      : (paymentMethod !== 'Efectivo'
          ? 0
          : (isMultiCurrency 
              ? multiCurrencyTotals.changeDueNIO 
              : (isNaN(paidVal) ? 0 : Math.max(0, paidVal - calculations.total))));

    if (!isCredit && paymentMethod === 'Efectivo' && actualAmountPaid + 0.01 < retencionTotals.netoACobrar) {
      setCheckoutError(`No se puede registrar la factura: El efectivo recibido (C$ ${actualAmountPaid.toFixed(2)}) es menor al neto a cobrar (C$ ${retencionTotals.netoACobrar.toFixed(2)}).`);
      return;
    }

    // Payment status for credit vs contado (No loose pending payments: only Crédito or Contado)
    let actualPaymentStatus: 'cancelada' | 'pendiente' | 'cancelada_y_envio' | 'pendiente_y_envio';
    if (isCredit) {
      actualPaymentStatus = isDelivery ? 'pendiente_y_envio' : 'pendiente';
    } else {
      actualPaymentStatus = isDelivery ? 'cancelada_y_envio' : 'cancelada';
    }

    // Prepare Invoice Items with stock info
    const invoiceItems: InvoiceItem[] = cart.map(item => {
      const itemPrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
      const lineSubtotalBeforeDiscount = itemPrice * item.quantity;
      
      const itemDiscType = item.discountType || 'percent';
      const itemDiscVal = item.discountValue !== undefined ? item.discountValue : item.discountPercent;
      let lineDiscount = 0;
      let calculatedPercent = 0;
      if (itemDiscType === 'percent') {
        lineDiscount = lineSubtotalBeforeDiscount * (itemDiscVal / 100);
        calculatedPercent = itemDiscVal;
      } else {
        lineDiscount = Math.min(lineSubtotalBeforeDiscount, itemDiscVal);
        calculatedPercent = lineSubtotalBeforeDiscount > 0 ? (lineDiscount / lineSubtotalBeforeDiscount) * 100 : 0;
      }
      const lineSubtotal = lineSubtotalBeforeDiscount - lineDiscount;

      const liveProd = products.find(p => p.id === item.product.id) || item.product;
      return {
        productId: liveProd.id,
        code: liveProd.code,
        name: liveProd.name,
        unit: liveProd.unit || 'UND',
        quantity: item.quantity,
        price: itemPrice,
        cost: Number(liveProd.cost || item.product.cost || 0),
        isExempt: liveProd.taxRate === 0 || liveProd.taxType === 'exento' || liveProd.taxType === 'sin_iva',
        taxRate: liveProd.taxRate,
        taxType: liveProd.taxType,
        discountPercent: parseFloat(calculatedPercent.toFixed(2)),
        subtotal: lineSubtotal,
        stock: Number(liveProd.stock || 0)
      };
    });

    // Costeo de Inventario y Congelación de Costos
    let costoTotalVenta = 0;
    let itemsCongelados = invoiceItems;
    let metodoAplicado = 'PROMEDIO_PONDERADO';

    const autorizacionPOS: AutorizacionStockNegativo = {
      autorizadoPor: sellerName || 'Cajero POS (Venta Mostrador)',
      motivo: 'Despacho directo y facturación inmediata de mostrador',
      fecha: hoyLocal(),
      supervisorRol: 'Cajero Principal'
    };

    try {
      const calculo = inventoryCostingService.calcularYCongelarCostoVenta(
        invoiceItems,
        undefined,
        autorizacionPOS
      );
      itemsCongelados = calculo.itemsCongelados;
      costoTotalVenta = calculo.costoTotalVenta;
      metodoAplicado = calculo.metodoAplicado;
    } catch (e: any) {
      console.warn('[CHECKOUT] Aviso en cálculo de costo de inventario:', e);
      costoTotalVenta = invoiceItems.reduce((acc, it) => acc + ((it.cost || 0) * it.quantity), 0);
      itemsCongelados = invoiceItems.map(it => ({
        ...it,
        costoUnitarioCongelado: it.cost || 0,
        costoTotalCongelado: (it.cost || 0) * it.quantity,
        costoCongelado: true
      }));
    }

    setIsProcessingCheckout(true);

    try {
      // Create Invoice object
      let newInvoice: Invoice = {
        id: `inv-${Date.now()}`,
        number: nextInvoiceNumber,
        date: hoyLocal(),
        client: activeClient,
        items: itemsCongelados,
        subtotal: calculations.subtotal,
        taxTotal: calculations.taxTotal,
        discountTotal: calculations.discountTotal,
        total: calculations.total,
        costoTotalVenta,
        costoCongelado: true,
        metodoCosteo: metodoAplicado as any,
        ventasGravadas: calculations.ventasGravadas,
        ventasExentas: calculations.ventasExentas,
        ventasExportacion: 0,
        paymentMethod,
        paymentReference: (!isCredit && paymentMethod !== 'Efectivo') ? (finalPaymentReference || '') : '',
        bankAccountCodigo: (!isCredit && (paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque')) 
          ? ((availableBankAccounts.find(b => b.codigo === selectedBank) || availableBankAccounts[0])?.codigo || selectedBank) 
          : undefined,
        bankAccountName: (!isCredit && (paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta' || paymentMethod === 'Cheque')) 
          ? ((availableBankAccounts.find(b => b.codigo === selectedBank) || availableBankAccounts[0])?.nombre || 'Banco') 
          : undefined,
        globalDiscountType,
        globalDiscountValue: parseFloat(globalDiscountInput) || 0,
        globalDiscountAmount: calculations.globalDiscountAmount,
        amountPaid: actualAmountPaid,
        changeAmount: actualChangeAmount,
        paidUSD: (!isCredit && paymentMethod === 'Efectivo' && isMultiCurrency) ? multiCurrencyTotals.usdPaid : 0,
        paidNIO: (!isCredit && paymentMethod === 'Efectivo' && isMultiCurrency) ? multiCurrencyTotals.nioPaid : 0,
        exchangeRateUsed: (!isCredit && paymentMethod === 'Efectivo' && isMultiCurrency) ? exchangeRate : 1,
        sellerName: sellerName || '',
        notes: invoiceNotes || '',
        status: 'completada',
        paymentTerm,
        paymentStatus: actualPaymentStatus,
        deliveryPhone: isDelivery ? (deliveryPhone || '') : '',
        deliveryAddress: isDelivery ? (deliveryAddress || '') : '',
        deliveryNotes: isDelivery ? (deliveryNotes || '') : '',
        applyRetencion1: Boolean(applyRetencion1),
        applyRetencion2: Boolean(applyRetencion2),
        retencion1Monto: retencionTotals.retencion1Monto,
        retencion2Monto: retencionTotals.retencion2Monto,
        totalRetenciones: retencionTotals.totalRetenciones,
        retencionComprobante: (applyRetencion1 || applyRetencion2) ? (retencionComprobante.trim() || `CR-VTA-${String(Date.now()).slice(-4)}`) : undefined,
        retencionFechaConstancia: (applyRetencion1 || applyRetencion2) ? (retencionFechaConstancia.trim() || hoyLocal()) : undefined,
        retencionClienteRuc: (applyRetencion1 || applyRetencion2) ? ((retencionClienteRuc || activeClient?.ruc || '').trim() || undefined) : undefined,
        netoACobrar: retencionTotals.netoACobrar,
        siroClubCode: appliedSiroClub?.code || undefined,
        siroClubDiscountAmount: calculations.siroClubDiscountAmount > 0 ? calculations.siroClubDiscountAmount : undefined,
        siroClubPrizeName: appliedSiroClub?.prizeName || undefined
      };

      // 0. Validar y canjear código SIRO CLUB atómicamente antes de contabilizar factura
      if (appliedSiroClub) {
        if (appliedSiroClub.status === 'DISPONIBLE' || appliedSiroClub.status === 'HABILITADO') {
          throw new Error('El código SIRO CLUB está listo pero aún no se ha girado la ruleta. Gíralo o quítalo antes de facturar.');
        }
        const redeemRes = await siroApiFetch<{ code: any; discountAmount: number }>('/api/siro/club/redeem', {
          method: 'POST',
          body: JSON.stringify({
            code: appliedSiroClub.code,
            orderRef: nextInvoiceNumber,
            saleSubtotal: calculations.subtotal,
          }),
        });
        newInvoice.siroClubCode = appliedSiroClub.code;
        newInvoice.siroClubPrizeName = appliedSiroClub.prizeName || redeemRes.code?.prizeName;
        if (!newInvoice.siroClubDiscountAmount && redeemRes.discountAmount > 0) {
          newInvoice.siroClubDiscountAmount = redeemRes.discountAmount;
        }
      }

      // 1. Validar y contabilizar factura ANTES de rebajar stock, registrar Kardex o limpiar carrito
      await onAddInvoice(newInvoice);

      // 1B. Emitir código SIRO CLUB único para el cliente si está activado el apartado
      if (
        issueSiroClubOnSale &&
        (can('ventas.crear') || can('siro_club.codigos') || can('siro_club.canjear'))
      ) {
        try {
          const issueRes = await siroApiFetch<{
            code: { code: string; expiresAt?: string; channel?: string };
          }>('/api/siro/club/codes/issue-for-sale', {
            method: 'POST',
            body: JSON.stringify({
              orderRef: nextInvoiceNumber,
              clientName: activeClient?.name,
              validityDays: siroClubIssueDays > 0 ? siroClubIssueDays : undefined,
              channel: 'VENTA_POS',
            }),
          });
          if (issueRes?.code?.code) {
            newInvoice = {
              ...newInvoice,
              siroClubIssuedCode: issueRes.code.code,
              siroClubIssuedExpiresAt: issueRes.code.expiresAt,
              siroClubIssuedChannel: issueRes.code.channel || 'VENTA_POS',
            };
            await onUpdateInvoice?.(newInvoice);
          }
        } catch (clubErr: any) {
          console.warn('[SIRO CLUB] No se pudo habilitar código existente para la venta:', clubErr?.message || clubErr);
          showPosToast(
            clubErr?.message ||
              'Factura registrada, pero no hay códigos SIRO CLUB disponibles para asignar. Genera nuevos códigos en SIRO CLUB.',
            'warning'
          );
        }
      }

      // 2. Rebajar stock físico únicamente después de que la contabilización y guardado tuvieron éxito (agregando cantidades por producto contra el stock vivo)
      const soldByProduct = new Map<string, number>();
      const physicalProductIds = new Set<string>();
      cart.forEach(item => {
        const liveProd = products.find(p => p.id === item.product.id) || item.product;
        const isService = (liveProd.category || '').toLowerCase().includes('servicio');
        if (!isService) {
          physicalProductIds.add(liveProd.id);
          soldByProduct.set(liveProd.id, (soldByProduct.get(liveProd.id) || 0) + Number(item.quantity || 0));
        }
      });
      soldByProduct.forEach((totalSoldQty, prodId) => {
        const liveProd = products.find(p => p.id === prodId) || cart.find(c => c.product.id === prodId)?.product;
        const currentLiveStock = Number(liveProd?.stock || 0);
        const remainingStock = Math.max(0, currentLiveStock - totalSoldQty);
        onUpdateProductStock(prodId, remainingStock);
      });

      // 3. Registrar salida en el Kardex y Movimientos por producto físico y bodega con costo congelado
      try {
        const physicalItems = newInvoice.items.filter(it => physicalProductIds.has(it.productId));
        if (physicalItems.length > 0) {
          inventoryCostingService.registrarSalidaPorVenta(
            { ...newInvoice, items: physicalItems },
            sellerName || 'Cajero POS'
          );
        }
      } catch (kardexErr) {
        console.warn('[KARDEX] Aviso registrando movimiento en kardex:', kardexErr);
      }

      setLastCreatedInvoice(newInvoice);
      setShowReceiptModal(true);
      
      // Clear cart & reset states using unified helper
      handleClearCheckoutFields();
    } catch (err: any) {
      console.warn('[CHECKOUT] No se pudo procesar la venta:', err?.message || err);
      setCheckoutError(err.message || 'No se puede registrar la factura. Verifique los saldos e intente nuevamente.');
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  // Listeners for global keyboard shortcuts (Ctrl to search products, F2 to process payment/open sidebar, Escape to close modal)
  useEffect(() => {
    let ctrlPressedStandalone = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. ESC: Close open modals
      if (e.key === 'Escape') {
        setShowProductSearchModal(false);
        setShowPaymentModal(false);
        if (showDeliveryModal) {
          if (!deliveryAddress.trim() || !deliveryPhone.trim()) {
            setIsDelivery(false);
          }
          setDeliveryModalError(null);
          setShowDeliveryModal(false);
        }
      }

      // 2. F2: Open checkout floating modal
      if (e.key === 'F2') {
        e.preventDefault();
        if (cart.length === 0) {
          showPosToast('El carrito está vacío. Agregue productos antes de proceder al cobro.', 'warning');
          return;
        }
        if (!hasValidSelectedClient) {
          showPosToast('Seleccione un cliente antes de continuar con el cobro.', 'warning');
          if (!isManualClient) setShowClientSearch(true);
          return;
        }
        if (documentType !== 'proforma' && isDelivery && (!deliveryPhone.trim() || !deliveryAddress.trim())) {
          showPosToast('Complete el teléfono y la dirección para el envío.', 'warning');
          setDeliveryModalError('El teléfono y la dirección de envío son obligatorios.');
          setShowDeliveryModal(true);
          return;
        }
        setShowPaymentModal(prev => !prev);
      }

      // 3. F8: Toggle responsive layout modes
      if (e.key === 'F8') {
        e.preventDefault();
        setPosLayoutMode(prev => prev === 'split' ? 'cart_only' : 'split');
      }

      // Track if Ctrl is being pressed down alone
      if (e.key === 'Control') {
        ctrlPressedStandalone = true;
      } else {
        // If any other key is pressed while Control is down, it's a modifier shortcut (like Ctrl+C / Ctrl+V), so don't trigger
        ctrlPressedStandalone = false;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') {
        if (ctrlPressedStandalone) {
          e.preventDefault();
          if (posLayoutMode === 'split') {
            if (productSearchRef.current) {
              productSearchRef.current.focus();
              productSearchRef.current.select();
            } else {
              setShowProductSearchModal(true);
            }
          } else {
            setShowProductSearchModal(true);
            setModalSearchQuery('');
          }
        }
        ctrlPressedStandalone = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleCheckout, setSidebarCollapsed, setShowProductSearchModal, setModalSearchQuery, posLayoutMode, hasValidSelectedClient, isManualClient, cart.length]);

  // Quick client save
  const handleSaveQuickClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearCliente) {
      showPosToast('No tiene permiso para crear clientes.', 'error');
      return;
    }
    if (!newClientName || !newClientRuc) {
      showPosToast('Nombre e Identificación (RUC) son obligatorios.', 'warning');
      return;
    }

    const clientObj: Client = {
      id: `cli-${Date.now()}`,
      name: newClientName,
      ruc: newClientRuc,
      phone: newClientPhone,
      email: newClientEmail,
      address: newClientAddress || 'Dirección no provista',
      tipoCuenta: (canCredito && paymentTerm === 'Crédito') ? 'Crédito' : 'Contado'
    };

    onAddClient(clientObj);
    setSelectedClient(clientObj);
    setShowQuickClientAdd(false);
    
    // reset fields
    setNewClientName('');
    setNewClientRuc('');
    setNewClientPhone('');
    setNewClientEmail('');
    setNewClientAddress('');
  };

  const handleApplyDiscountModal = () => {
    if (!discountMenuProduct) return;
    setCart(prev => prev.map(item => {
      if (item.id === discountMenuProduct.id) {
        const activeType = tempDiscountType;
        let safeValue = canDescuentos ? Math.max(0, tempDiscountValue) : 0;
        if (activeType === 'percent') {
          safeValue = Math.min(100, safeValue);
        }
        const appliedPrice = canDescuentos
          ? tempCustomPrice
          : (tempCustomPrice >= item.product.price || tempCustomPrice === (item.product.wholesalePrice || item.product.price * 0.9) || tempCustomPrice === (item.product.creditPrice || item.product.price * 1.025)
              ? tempCustomPrice
              : item.product.price);
        return {
          ...item,
          customPrice: appliedPrice,
          discountType: activeType,
          discountValue: safeValue,
          discountPercent: activeType === 'percent' ? safeValue : 0
        };
      }
      return item;
    }));
    setDiscountMenuProduct(null);
    setDiscountMenuCoords(null);
  };

  const handleClearDiscountModal = () => {
    if (!discountMenuProduct) return;
    setTempDiscountValue(0);
    setTempCustomPrice(discountMenuProduct.product.price);
  };

  if (!isUnlocked) {
    return (
      <PinLockScreen
        title="Control de Acceso a Caja"
        subtitle="Terminal protegida · Ingrese su PIN personal para operar la terminal de ventas"
        moduleName="Caja"
        onUnlockSuccess={() => setIsUnlocked(true)}
      />
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-3 w-full min-h-0">
      {posToast && (
        <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 shadow-xs shrink-0 ${
          posToast.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : posToast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
        }`}>
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{posToast.text}</span>
          </div>
          <button type="button" onClick={() => setPosToast(null)} className="opacity-70 hover:opacity-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {/* =========================================================================
          1. PARTE SUPERIOR (UPPER SECTION): CLIENTE Y FACTURA
          ========================================================================= */}
      <div id="pos-header" className="bg-white rounded-2xl border border-slate-100 shadow-xs p-3.5 sm:p-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between border-b border-slate-100 pb-2.5 mb-2.5 gap-3">
            <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
                  <User size={18} />
                </div>
                <div>
                  <h2 className="font-sans font-semibold text-slate-800 text-sm sm:text-base leading-tight">Información del Cliente y Factura</h2>
                  <p className="text-[10px] sm:text-[11px] text-slate-400">Seleccione el comprador y los detalles del comprobante</p>
                </div>
              </div>

              <div className="h-7 w-px bg-slate-200 hidden md:block"></div>

              {/* TIPO DE DOCUMENTO */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider hidden xl:inline">Tipo:</span>
                <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 h-[34px]">
                  <button
                    key="doc-type-factura"
                    type="button"
                    onClick={() => {
                      setDocumentType('factura');
                      if (paymentTerm === 'Crédito') {
                        setIsDelivery(false);
                        setIsPendingPayment(false);
                        setShowClientDetails(false);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      documentType === 'factura'
                        ? 'bg-blue-600 text-white shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText size={12} />
                    <span>Factura</span>
                  </button>
                  <button
                    key="doc-type-proforma"
                    type="button"
                    onClick={() => {
                      setDocumentType('proforma');
                      setIsDelivery(false);
                      setIsPendingPayment(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      documentType === 'proforma'
                        ? 'bg-indigo-600 text-white shadow-3xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Clock size={12} />
                    <span>Proforma</span>
                  </button>
                </div>
              </div>

              {/* CONDICIÓN DE PAGO */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider hidden xl:inline">Pago:</span>
                <select
                  value={paymentTerm}
                  onChange={(e) => {
                    const term = e.target.value as 'Contado' | 'Crédito';
                    if (term === 'Crédito' && !canCredito) return;
                    setPaymentTerm(term);
                    if (term === 'Crédito') {
                      setIsDelivery(false);
                      setIsPendingPayment(false);
                      setShowClientDetails(false);
                    }
                  }}
                  className="h-[34px] px-2.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 transition cursor-pointer font-bold"
                >
                  <option value="Contado">Contado</option>
                  {canCredito && <option value="Crédito">Crédito</option>}
                </select>
              </div>
            </div>
            
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Layout Mode Selector */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200" title="Cambiar modo de visualización del Punto de Venta (Atajo: F8)">
                <button
                  type="button"
                  onClick={() => setPosLayoutMode('split')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    posLayoutMode === 'split'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Vista Dividida: Catálogo de productos a la izquierda y Ticket a la derecha"
                >
                  <Columns2 size={13} />
                  <span className="hidden sm:inline">Dividido</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPosLayoutMode('cart_only')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    posLayoutMode === 'cart_only'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Solo Ticket: Carrito de ventas maximizado a pantalla completa"
                >
                  <List size={13} />
                  <span className="hidden sm:inline">Solo Ticket</span>
                </button>
              </div>

              <div className="h-6 w-px bg-slate-200 hidden md:block"></div>

              <div className="text-right">
                <span className="text-[10px] font-mono text-slate-400">NÚMERO DE COMPROBANTE</span>
                <div className="text-base font-mono font-bold text-blue-600">{nextInvoiceNumber}</div>
              </div>
              <div className="h-6 w-px bg-slate-100 hidden sm:block"></div>
              <div className="text-right hidden sm:block">
                <span className="text-[10px] text-slate-400 block font-mono">FECHA DE EMISIÓN</span>
                <span className="text-xs font-semibold text-slate-700 font-mono">
                  {new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                </span>
              </div>
              
              <div className="h-6 w-px bg-slate-200"></div>

              {/* PROFILE CIRCLE WITH POPUP */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowProfileDropdown(!showProfileDropdown)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 flex items-center justify-center font-extrabold text-[11px] text-slate-700 font-mono shadow-xs cursor-pointer transition-all relative"
                  title={`${connectedUserDisplay.name}${connectedUserDisplay.identifier ? ` (${connectedUserDisplay.identifier})` : ''}`}
                >
                  {connectedUserDisplay.initials}
                  <span className="absolute bottom-0 right-0 w-2 h-2 bg-emerald-500 border border-white rounded-full"></span>
                </button>

                {showProfileDropdown && (
                  <>
                    {/* Overlay detector click outside */}
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowProfileDropdown(false)}
                    />
                    
                    <div className="absolute right-0 mt-2.5 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 animate-in fade-in slide-in-from-top-1">
                      <div className="flex items-center gap-3 pb-3">
                        <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-extrabold text-xs font-mono shrink-0">
                          {connectedUserDisplay.initials}
                        </div>
                        <div className="overflow-hidden min-w-0">
                          <p className="text-[10px] text-slate-400 font-semibold font-sans uppercase tracking-wider">Usuario Conectado</p>
                          <p className="text-xs font-bold text-slate-800 truncate" title={connectedUserDisplay.name}>
                            {connectedUserDisplay.name}
                          </p>
                          {connectedUserDisplay.identifier && (
                            <p className="text-[11px] font-mono text-slate-500 truncate" title={connectedUserDisplay.identifier}>
                              {connectedUserDisplay.identifier}
                            </p>
                          )}
                          {connectedUserDisplay.roleLabel && (
                            <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-semibold">
                              {connectedUserDisplay.roleLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-slate-100 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setIsUnlocked(false);
                            if (onLockSalesModule) onLockSalesModule();
                            setShowProfileDropdown(false);
                            sessionStorage.removeItem('pos_is_unlocked');
                          }}
                          className="w-full py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer border border-rose-200/40"
                        >
                          <LogOut size={13} />
                          <span>Bloquear / Cerrar Sesión</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

            </div>
          </div>

          <div className="flex flex-col gap-3">
            {/* Primary unified row: Cliente Receptor, Estado Factura, Totales Horizontales, Cobrar */}
            <div className="flex flex-wrap 2xl:flex-nowrap items-end gap-2.5 sm:gap-3 w-full min-w-0">
              {/* 1. Cliente Receptor */}
              <div className="w-full md:flex-1 md:min-w-[260px] 2xl:max-w-md relative min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">CLIENTE RECEPTOR</label>
                    <button
                      type="button"
                      onClick={() => setShowClientDetails(!showClientDetails)}
                      className="text-[11px] font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 bg-blue-50/80 hover:bg-blue-100/80 px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                      title={showClientDetails ? "Ocultar datos adicionales" : "Ver datos adicionales"}
                    >
                      <span>{showClientDetails ? "Ocultar" : "Ver datos"}</span>
                      <motion.span
                        animate={{ rotate: showClientDetails ? 180 : 0 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="inline-flex items-center"
                      >
                        <ChevronDown size={11} />
                      </motion.span>
                    </button>
                  </div>
                  <div className="flex bg-slate-100 p-0.5 rounded-md text-[9.5px] font-bold shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsManualClient(false)}
                      className={`px-1.5 py-0.5 rounded transition cursor-pointer ${!isManualClient ? 'bg-white text-blue-600 shadow-3xs' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Registrado
                    </button>
                    <button
                      type="button"
                      disabled={paymentTerm === 'Crédito'}
                      title={paymentTerm === 'Crédito' ? 'Las facturas de crédito requieren un cliente registrado de crédito' : 'Ingresar datos manualmente'}
                      onClick={() => setIsManualClient(true)}
                      className={`px-1.5 py-0.5 rounded transition ${
                        paymentTerm === 'Crédito'
                          ? 'text-slate-300 cursor-not-allowed'
                          : isManualClient
                            ? 'bg-white text-blue-600 shadow-3xs cursor-pointer'
                            : 'text-slate-500 hover:text-slate-700 cursor-pointer'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>

                {!isManualClient ? (
                  <div className="flex items-center gap-1.5 w-full min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowClientSearch(!showClientSearch)}
                      className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 h-[38px] bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-left text-xs text-slate-700 transition cursor-pointer"
                      id="client-dropdown-btn"
                    >
                      <span className={selectedClient?.name ? 'truncate font-semibold text-slate-800' : 'truncate font-medium text-slate-400'}>
                        {selectedClient?.name
                          ? (selectedClient.code ? `${selectedClient.code} - ${selectedClient.name}` : selectedClient.name)
                          : 'Seleccionar cliente...'}
                      </span>
                      <ChevronRight size={15} className={`text-slate-400 shrink-0 transition-transform ${showClientSearch ? 'rotate-90' : ''}`} />
                    </button>

                    {canCrearCliente && (
                      <button
                        type="button"
                        onClick={() => setShowQuickClientAdd(true)}
                        title="Nuevo Cliente Rápido"
                        className="h-[38px] w-[38px] bg-blue-50 text-blue-600 hover:bg-blue-100 border border-blue-100 rounded-xl transition cursor-pointer flex items-center justify-center shrink-0"
                      >
                        <UserPlus size={15} />
                      </button>
                    )}
                  </div>
                ) : (
                  <input
                    type="text"
                    placeholder="Nombre del cliente..."
                    value={manualClientName}
                    onChange={(e) => setManualClientName(e.target.value)}
                    className="w-full px-3 h-[38px] bg-white border border-slate-200 rounded-xl text-xs text-slate-800 transition focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold"
                  />
                )}

                {/* Client Selection Popup */}
                {!isManualClient && showClientSearch && (
                  <div className="absolute left-0 right-0 mt-2 bg-white rounded-xl shadow-lg border border-slate-100 z-50 p-3 max-h-80 overflow-y-auto">
                    <div className="relative mb-2">
                      <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                      <input
                        type="text"
                        placeholder="Buscar por nombre o identificación..."
                        value={clientSearchQuery}
                        onChange={(e) => setClientSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 bg-slate-50 rounded-lg text-sm border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                      />
                    </div>

                    <div className="space-y-1">
                      {filteredClients.map((client) => {
                        const isCredit = isCreditClient(client);
                        return (
                          <button
                            key={client.id}
                            type="button"
                            onClick={() => {
                              setSelectedClient(client);
                              setShowClientSearch(false);
                              setClientSearchQuery('');
                            }}
                            className={`w-full text-left px-3 py-2 rounded-lg text-xs transition flex flex-col ${
                              selectedClient.id === client.id 
                                ? 'bg-blue-50 text-blue-700 font-medium' 
                                : 'hover:bg-slate-50 text-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold block">{client.name}</span>
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                isCredit
                                   ? 'bg-purple-100 text-purple-700 border border-purple-200'
                                   : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}>
                                {isCredit ? 'CRÉDITO' : 'CONTADO'}
                              </span>
                            </div>
                            <span className="text-slate-400 font-mono text-[10px]">
                              {client.code ? `${client.code} • ` : ''}Doc: {client.ruc} {client.phone ? `• Tel: ${client.phone}` : ''}
                            </span>
                          </button>
                        );
                      })}
                      {filteredClients.length === 0 && (
                        <p className="text-xs text-center text-slate-400 py-3">
                          {paymentTerm === 'Crédito' 
                            ? 'No se encontraron clientes habilitados para crédito.' 
                            : 'No se encontraron clientes.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Estado de Factura */}
              <div className="w-full sm:w-[155px] shrink-0">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">ESTADO DE FACTURA</label>
                {documentType === 'proforma' ? (
                  <select
                    disabled
                    value="no_disponible"
                    className="w-full px-2.5 text-xs bg-slate-100 border border-slate-200 rounded-xl text-slate-400 focus:outline-none transition h-[38px] cursor-not-allowed font-semibold"
                  >
                    <option value="no_disponible">Sin asignar</option>
                  </select>
                ) : (
                  <select
                    value={isDelivery ? 'envio' : 'ninguno'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'envio') {
                        setIsDelivery(true);
                        setIsPendingPayment(false);
                        setDeliveryModalError(null);
                        if (!deliveryPhone.trim()) {
                          setDeliveryPhone(activeClient.phone || '');
                        }
                        if (!deliveryAddress.trim()) {
                          setDeliveryAddress(activeClient.address && activeClient.address !== 'Ventas de Mostrador' ? activeClient.address : '');
                        }
                        setShowDeliveryModal(true);
                      } else {
                        setIsDelivery(false);
                        setIsPendingPayment(false);
                        setDeliveryPhone('');
                        setDeliveryAddress('');
                        setDeliveryNotes('');
                        setDeliveryModalError(null);
                      }
                    }}
                    className={`w-full px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 transition h-[38px] cursor-pointer ${isDelivery ? 'text-blue-700 font-bold border-blue-300 bg-blue-50/40' : 'text-slate-500 font-semibold'}`}
                  >
                    <option value="ninguno">Sin asignar</option>
                    <option value="envio">Envío</option>
                  </select>
                )}
              </div>

              {/* 3. TOTALES DE LA FACTURA + COBRAR (siempre contenidos dentro de la tarjeta) */}
              <div className="w-full 2xl:w-auto 2xl:flex-1 flex flex-col sm:flex-row sm:items-end gap-2.5 min-w-0">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">TOTALES DE LA FACTURA</label>
                    <span className="text-[10px] text-slate-400 font-mono font-medium">{cart.reduce((sum, i) => sum + i.quantity, 0)} uds</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between min-h-[38px] bg-slate-50 border border-slate-200 rounded-xl px-2.5 sm:px-3 py-1.5 gap-x-3 gap-y-1.5 shadow-3xs">
                    {/* SUB TOTAL */}
                    <div className="flex items-center gap-1" title={`Sub Total: C$ ${formatMoney(calculations.subtotal)}`}>
                      <span className="text-[10px] font-bold text-slate-400 font-mono uppercase">SUB:</span>
                      <span className="text-xs sm:text-sm font-mono font-bold text-slate-800 whitespace-nowrap">C$ {formatMoney(calculations.subtotal)}</span>
                    </div>

                    <div className="hidden xl:block h-4 w-px bg-slate-200"></div>

                    {/* DESCUENTO */}
                    <div className="flex items-center gap-1" title={`Descuento Total: C$ ${formatMoney(calculations.discountTotal)}`}>
                      <span className="text-[10px] font-bold text-slate-400 font-mono uppercase">DESC:</span>
                      <span className={`text-xs sm:text-sm font-mono font-bold whitespace-nowrap ${calculations.discountTotal > 0 ? 'text-emerald-600' : 'text-slate-600'}`}>
                        {calculations.discountTotal > 0 ? `-C$ ${formatMoney(calculations.discountTotal)}` : 'C$ 0.00'}
                      </span>
                    </div>

                    <div className="hidden xl:block h-4 w-px bg-slate-200"></div>

                    {/* IVA */}
                    <div className="flex items-center gap-1" title={taxSettings.aplicarIva ? `${taxSettings.nombreImpuesto} (${taxSettings.ivaTasa}%): C$ ${formatMoney(calculations.taxTotal)}` : 'Exento'}>
                      <span className="text-[10px] font-bold text-slate-400 font-mono uppercase">IVA:</span>
                      <span className={`text-xs sm:text-sm font-mono font-bold whitespace-nowrap ${taxSettings.aplicarIva && calculations.taxTotal > 0 ? 'text-blue-600' : 'text-slate-600'}`}>
                        {taxSettings.aplicarIva && calculations.taxTotal > 0 ? `+C$ ${formatMoney(calculations.taxTotal)}` : 'C$ 0.00'}
                      </span>
                    </div>

                    <div className="hidden xl:block h-4 w-px bg-slate-200"></div>

                    {/* TOTAL */}
                    <div className="w-full sm:w-auto justify-between sm:justify-start px-3 py-1 bg-blue-600 text-white rounded-lg flex items-center gap-1.5 shadow-2xs shrink-0" title={`Total a Pagar: C$ ${formatMoney(calculations.total)}`}>
                      <span className="text-[10px] font-black text-blue-100 font-mono uppercase tracking-wide">TOTAL:</span>
                      <span className="text-xs sm:text-sm font-mono font-black text-white whitespace-nowrap">C$ {formatMoney(calculations.total)}</span>
                    </div>
                  </div>
                </div>

                {/* 9. BOTÓN COBRAR (F2) */}
                <div className="w-full sm:w-auto shrink-0">
                  <label className="text-[11px] font-semibold text-transparent select-none mb-1 hidden sm:block">Acción</label>
                  <button
                    type="button"
                    onClick={() => {
                      if (!canCrearVenta) {
                        showPosToast('No tiene permiso para facturar o emitir proformas (ventas.crear).', 'error');
                        return;
                      }
                      if (cart.length === 0) {
                        showPosToast('El carrito está vacío. Agregue productos antes de proceder al cobro.', 'warning');
                        return;
                      }
                      if (!hasValidSelectedClient) {
                        showPosToast('Seleccione un cliente antes de continuar con el cobro.', 'warning');
                        if (!isManualClient) setShowClientSearch(true);
                        return;
                      }
                      if (documentType !== 'proforma' && isDelivery && (!deliveryPhone.trim() || !deliveryAddress.trim())) {
                        showPosToast('Complete el teléfono y la dirección para el envío.', 'warning');
                        setDeliveryModalError('El teléfono y la dirección de envío son obligatorios.');
                        setShowDeliveryModal(true);
                        return;
                      }
                      if (isPeriodClosed && documentType !== 'proforma') {
                        showPosToast(`El período contable actual (${hoyLocal().slice(0, 7)}) se encuentra cerrado. Para emitir facturas debe reabrir el período en Contabilidad o seleccionar Proforma.`, 'error');
                        return;
                      }
                      setCheckoutError(null);
                      setShowPaymentModal(true);
                    }}
                    disabled={!canCrearVenta || cart.length === 0 || (isPeriodClosed && documentType !== 'proforma')}
                    className={`w-full sm:w-auto h-[42px] sm:h-[38px] px-4 rounded-xl font-black text-xs tracking-wide transition flex items-center justify-center gap-1.5 shadow-xs active:scale-98 cursor-pointer whitespace-nowrap ${
                      !canCrearVenta || cart.length === 0
                        ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        : isPeriodClosed && documentType !== 'proforma'
                          ? 'bg-rose-100 text-rose-500 border border-rose-300 cursor-not-allowed'
                          : documentType === 'proforma'
                            ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20'
                            : paymentTerm === 'Crédito'
                              ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-600/20'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                    }`}
                    title={!canCrearVenta ? 'Sin permiso para facturar ventas' : isPeriodClosed && documentType !== 'proforma' ? 'Período contable cerrado. No se puede facturar.' : 'Presione F2 para abrir el recuadro de cobro'}
                  >
                    <CreditCard size={14} className={canCrearVenta && cart.length > 0 ? "animate-pulse" : ""} />
                    <span>{documentType === 'proforma' ? 'Proforma (F2)' : paymentTerm === 'Crédito' ? 'Crédito (F2)' : 'Cobrar (F2)'}</span>
                  </button>
                </div>
              </div>
            </div>

            {documentType !== 'proforma' && isDelivery && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-blue-50/75 border border-blue-200/80 rounded-xl text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 min-w-0">
                  <span className="inline-flex items-center gap-1.5 font-bold text-blue-700 shrink-0">
                    <Truck size={14} />
                    <span>Datos de Envío (en ticket):</span>
                  </span>
                  <span className="font-mono text-[11px]">
                    <strong className="text-slate-500">Tel:</strong>{' '}
                    {deliveryPhone.trim() || <span className="text-rose-600 font-semibold">Pendiente</span>}
                  </span>
                  <span className="text-[11px] truncate max-w-md">
                    <strong className="text-slate-500 font-mono">Dir:</strong>{' '}
                    {deliveryAddress.trim() || <span className="text-rose-600 font-semibold">Pendiente</span>}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryModalError(null);
                    setShowDeliveryModal(true);
                  }}
                  className="px-2.5 py-1 bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold transition cursor-pointer shrink-0"
                >
                  Editar datos de envío
                </button>
              </div>
            )}

            {/* Collapsible/Retractable Client Details */}
            <AnimatePresence initial={false}>
              {showClientDetails && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mt-2.5 bg-slate-50/80 border border-slate-200/90 rounded-xl overflow-hidden">
                    {/* Compact Header */}
                    <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200/70 bg-white/70">
                      <div className="flex items-center gap-2 min-w-0">
                        <Users size={14} className="text-slate-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          Datos del cliente
                        </span>
                        {!isManualClient && selectedClient?.name && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-xs text-slate-500 truncate">{selectedClient.name}</span>
                          </>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                        {isManualClient ? 'Ingreso manual' : 'Cliente registrado'}
                      </span>
                    </div>

                    {/* Content: Clean 4-column hairline grid for read-only, crisp inline inputs for manual */}
                    {!isManualClient ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/70">
                        <div className="px-4 py-3 min-w-0">
                          <div className="text-[11px] font-medium text-slate-500 mb-1">
                            Identificación / RUC
                          </div>
                          <div className="text-[13px] font-semibold font-mono tabular-nums text-slate-800 truncate" title={selectedClient.ruc || ''}>
                            {selectedClient.ruc || <span className="font-sans font-normal text-slate-400">Sin registrar</span>}
                          </div>
                        </div>

                        <div className="px-4 py-3 min-w-0">
                          <div className="text-[11px] font-medium text-slate-500 mb-1">
                            Teléfono
                          </div>
                          <div className="text-[13px] font-medium font-mono tabular-nums text-slate-800 truncate" title={selectedClient.phone || ''}>
                            {selectedClient.phone ? (
                              selectedClient.phone
                            ) : (
                              <span className="font-sans font-normal text-slate-400">Sin registrar</span>
                            )}
                          </div>
                        </div>

                        <div className="px-4 py-3 min-w-0">
                          <div className="text-[11px] font-medium text-slate-500 mb-1">
                            Correo electrónico
                          </div>
                          <div className="text-[13px] font-medium text-slate-800 truncate" title={selectedClient.email || ''}>
                            {selectedClient.email ? (
                              selectedClient.email
                            ) : (
                              <span className="font-normal text-slate-400">Sin registrar</span>
                            )}
                          </div>
                        </div>

                        <div className="px-4 py-3 min-w-0">
                          <div className="text-[11px] font-medium text-slate-500 mb-1">
                            Dirección
                          </div>
                          <div className="text-[13px] font-medium text-slate-800 truncate" title={selectedClient.address || ''}>
                            {selectedClient.address ? (
                              selectedClient.address
                            ) : (
                              <span className="font-normal text-slate-400">Sin dirección registrada</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 p-4">
                        <div className="lg:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Identificación / RUC
                          </label>
                          <input
                            type="text"
                            placeholder="Ej: 001-010190-0001A"
                            value={manualClientRuc}
                            onChange={(e) => setManualClientRuc(e.target.value)}
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors"
                          />
                        </div>

                        <div className="lg:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Teléfono
                          </label>
                          <input
                            type="text"
                            placeholder="Número de teléfono"
                            value={manualClientPhone}
                            onChange={(e) => setManualClientPhone(e.target.value)}
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors"
                          />
                        </div>

                        <div className="lg:col-span-6">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Dirección de domicilio
                          </label>
                          <input
                            type="text"
                            placeholder="Dirección de despacho o domicilio"
                            value={manualClientAddress}
                            onChange={(e) => setManualClientAddress(e.target.value)}
                            className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

      {/* =========================================================================
          CONTENEDOR DINÁMICO ADAPTATIVO: APROVECHA TODO EL ESPACIO DISPONIBLE
          Modos: Dividido (Catálogo + Ticket), Solo Ticket, Solo Catálogo
          ========================================================================= */}
      {posLayoutMode === 'split' ? (
        /* ================= VISTA DIVIDIDA (SPLIT SCREEN POS) ================= */
        <div className="flex-1 flex flex-col lg:flex-row gap-3 lg:min-h-[calc(100vh-270px)] min-h-0 w-full min-w-0">
          {/* PANEL IZQUIERDO: CATÁLOGO Y BUSCADOR DE PRODUCTOS */}
          <div className="w-full lg:w-7/12 xl:w-7/12 min-w-0 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            {/* Header con Buscador, Bodegas, Filtro de Categoría y Vista */}
            <div className="p-3 border-b border-slate-200 bg-slate-50/70 space-y-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 text-blue-600" size={15} />
                  <input
                    ref={productSearchRef}
                    type="text"
                    placeholder="Buscar por código de barra, nombre, SKU o categoría... (Ctrl)"
                    value={modalSearchQuery}
                    onChange={(e) => setModalSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-8 py-2 bg-white text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold shadow-3xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                  {modalSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setModalSearchQuery('')}
                      className="absolute right-2.5 top-2 text-[10px] font-bold text-slate-400 hover:text-slate-600 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <select
                  value={modalSelectedBodega}
                  onChange={(e) => setModalSelectedBodega(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-3xs cursor-pointer max-w-[170px]"
                >
                  <option value="TODAS">Todas las Bodegas</option>
                  {createdBodegas.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>

                {/* View toggle */}
                <div className="flex items-center bg-slate-200/80 p-0.5 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setCatalogDisplayMode('grid')}
                    className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                      catalogDisplayMode === 'grid' ? 'bg-white text-blue-600 shadow-3xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                    title="Vista Cuadrícula / Tarjetas"
                  >
                    <LayoutGrid size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogDisplayMode('table')}
                    className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                      catalogDisplayMode === 'table' ? 'bg-white text-blue-600 shadow-3xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                    title="Vista Lista / Tabla ERP"
                  >
                    <List size={15} />
                  </button>
                </div>

                {/* Wholesale toggle */}
                <button
                  type="button"
                  onClick={() => setUseWholesalePriceInModal(!useWholesalePriceInModal)}
                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer shrink-0 ${
                    useWholesalePriceInModal
                      ? 'bg-emerald-600 text-white shadow-3xs ring-1 ring-emerald-400'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                  title="Activar/desactivar tarifa mayorista al hacer clic"
                >
                  <Tag size={12} />
                  <span className="hidden xl:inline">{useWholesalePriceInModal ? 'Mayorista' : 'Normal'}</span>
                </button>
              </div>

              {/* Categorías como chips adaptativos */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setModalSelectedCategory('Todas')}
                  className={`px-2.5 py-1 rounded-lg font-bold shrink-0 transition cursor-pointer ${
                    modalSelectedCategory === 'Todas' || modalSelectedCategory === 'Todos'
                      ? 'bg-blue-600 text-white shadow-3xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Todos ({products.length})
                </button>
                {categoriesList.map(cat => {
                  const isSel = modalSelectedCategory === cat;
                  const count = products.filter(p => p.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setModalSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg font-semibold shrink-0 transition cursor-pointer flex items-center gap-1 ${
                        isSel
                          ? 'bg-blue-600 text-white font-bold shadow-3xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className={`text-[9.5px] px-1 rounded-full ${isSel ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-500'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Products Area */}
            <div className="flex-1 overflow-y-auto p-3 min-h-0 bg-slate-50/40">
              {filteredModalProducts.length === 0 ? (
                <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-8 text-center bg-white rounded-xl border border-dashed border-slate-200">
                  <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl mb-3">
                    <Package size={30} />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">
                    {products.length === 0 ? 'Catálogo Listo para Facturar' : 'No se encontraron productos coincidentes'}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-sm mt-1 mb-3">
                    {products.length === 0 
                      ? 'No hay productos registrados en el inventario. Puede ingresar productos desde el módulo de Inventario.' 
                      : 'Intente buscar con otros términos o limpie los filtros seleccionados.'}
                  </p>
                  {(modalSearchQuery || modalSelectedCategory !== 'Todas' || modalSelectedBodega !== 'TODAS') && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalSearchQuery('');
                        setModalSelectedCategory('Todas');
                        setModalSelectedBodega('TODAS');
                      }}
                      className="px-3 py-1.5 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition cursor-pointer shadow-xs"
                    >
                      Limpiar Filtros de Búsqueda
                    </button>
                  )}
                </div>
              ) : catalogDisplayMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5">
                  {filteredModalProducts.map((p) => {
                    const isOutOfStock = p.stock === 0;
                    const cartItemObj = cart.find(c => c.product.id === p.id);
                    const qtyInCart = cartItemObj ? cartItemObj.quantity : 0;
                    const priceToUse = useWholesalePriceInModal ? (p.wholesalePrice || p.price * 0.9) : p.price;

                    return (
                      <div
                        key={p.id}
                        onClick={() => handleAddProductToCart(p)}
                        className={`group relative bg-white hover:bg-blue-50/30 border border-slate-200 hover:border-blue-400 rounded-xl p-3 flex flex-col justify-between transition-all duration-150 shadow-2xs hover:shadow-md cursor-pointer select-none active:scale-[0.98] ${
                          isOutOfStock ? 'opacity-65 bg-slate-50' : ''
                        } ${qtyInCart > 0 ? 'ring-2 ring-blue-500 bg-blue-50/20' : ''}`}
                        title="Haga clic para agregar al ticket"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1.5">
                            <span className="text-[10px] font-mono font-semibold text-slate-400 truncate">
                              {p.code}
                            </span>
                            <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${
                              p.stock > 0
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}>
                              {p.stock > 0 ? `${p.stock} ${p.unit || 'uds'}` : 'Agotado'}
                            </span>
                          </div>

                          <h4 className="font-bold text-xs text-slate-800 line-clamp-2 leading-tight group-hover:text-blue-700 transition">
                            {p.name}
                          </h4>
                          <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                            <span className="bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-medium truncate">
                              {p.category}
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-black font-mono text-blue-700">
                              C$ {priceToUse.toFixed(2)}
                            </div>
                            <div className="text-[9.5px] font-mono text-slate-400">
                              $ {(priceToUse / exchangeRate).toFixed(2)}
                            </div>
                          </div>

                          {qtyInCart > 0 ? (
                            <span className="bg-blue-600 text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded-full shadow-3xs">
                              +{qtyInCart}
                            </span>
                          ) : (
                            <span className="opacity-0 group-hover:opacity-100 transition p-1 bg-blue-50 text-blue-600 rounded-lg group-hover:bg-blue-600 group-hover:text-white">
                              <Plus size={13} />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Tabla ERP de Productos */
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 text-[10px] font-bold uppercase font-mono border-b border-slate-200">
                        <th className="py-2 px-3">Código</th>
                        <th className="py-2 px-3">Producto</th>
                        <th className="py-2 px-2 text-center">Exist.</th>
                        <th className="py-2 px-3 text-right">P. Contado</th>
                        <th className="py-2 px-3 text-right">P. Mayorista</th>
                        <th className="py-2 px-2 text-center">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredModalProducts.map((p) => {
                        const cartItemObj = cart.find(c => c.product.id === p.id);
                        const qtyInCart = cartItemObj ? cartItemObj.quantity : 0;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => handleAddProductToCart(p)}
                            className={`hover:bg-blue-50/40 cursor-pointer transition ${qtyInCart > 0 ? 'bg-blue-50/20 font-semibold' : ''}`}
                          >
                            <td className="py-2 px-3 font-mono text-xs text-slate-500">{p.code}</td>
                            <td className="py-2 px-3">
                              <span className="font-semibold text-slate-800">{p.name}</span>
                              <span className="text-[10px] text-slate-400 ml-1.5 font-sans">({p.category})</span>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                p.stock > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                              }`}>
                                {p.stock}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                              C$ {p.price.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-700 font-semibold">
                              C$ {(p.wholesalePrice || p.price * 0.9).toFixed(2)}
                            </td>
                            <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleAddProductToCart(p)}
                                className="p-1 bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white rounded-lg transition cursor-pointer"
                                title="Agregar al ticket"
                              >
                                <Plus size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* PANEL DERECHO: TERMINAL DE COBRO & TICKET ACTIVO */}
          <div className="w-full lg:w-5/12 xl:w-5/12 flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            {/* Cart Header */}
            <div className="p-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-3xs">
                  <FileText size={15} />
                </div>
                <div>
                  <h3 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                    <span>Ticket de Venta</span>
                    <span className="bg-blue-100 text-blue-700 text-[10px] font-mono px-1.5 py-0.2 rounded font-bold">
                      {cart.length} {cart.length === 1 ? 'línea' : 'líneas'}
                    </span>
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {cart.reduce((s, i) => s + i.quantity, 0)} unidades en total
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {cart.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handlePauseAndNewSale}
                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                      title="Pausar ticket actual y abrir nueva venta"
                    >
                      <Clock size={12} />
                      <span className="hidden sm:inline">Pausar</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearSale}
                      className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                      title="Vaciar ticket"
                    >
                      <Trash2 size={12} />
                      <span className="hidden sm:inline">Vaciar</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Cart Items Area with vertical scroll */}
            <div className="flex-1 overflow-y-auto p-2 sm:p-3 min-h-0 space-y-2">
              {/* Alerta Preventiva de Período Contable Cerrado */}
              {isPeriodClosed && documentType !== 'proforma' && (
                <div className="bg-rose-50 border border-rose-300 rounded-xl p-2.5 flex items-center gap-2 text-rose-800 text-xs">
                  <AlertCircle size={16} className="text-rose-600 shrink-0" />
                  <div>
                    <span className="font-bold block">Período Contable Cerrado ({hoyLocal().slice(0, 7)})</span>
                    <span className="text-[11px] text-rose-700">Facturación bloqueada fiscalmente. Para cotizar cambie a "Proforma" o reabra el período en Contabilidad.</span>
                  </div>
                </div>
              )}

              {/* Alerta Preventiva de Margen Negativo */}
              {itemsWithLoss.length > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-2 flex items-center gap-2 text-amber-900 text-xs">
                  <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                  <span className="text-[11px]">
                    <strong className="font-bold">Alerta de Margen Negativo:</strong> {itemsWithLoss.length} producto(s) en el ticket están por debajo de su costo de adquisición.
                  </span>
                </div>
              )}

              {cart.length === 0 ? (
                <div className="h-full min-h-[260px] flex flex-col items-center justify-center p-6 text-center text-slate-400">
                  <div className="p-3 bg-slate-100 text-blue-500 rounded-2xl mb-2">
                    <Search size={26} />
                  </div>
                  <p className="font-bold text-slate-700 text-xs">El ticket está vacío</p>
                  <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                    Haga clic en cualquier producto del catálogo a la izquierda o presione <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-[9.5px] font-mono text-slate-600">Ctrl</kbd> para buscar.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {cart.map((item, idx) => {
                    const activePrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
                    const lineBase = activePrice * item.quantity;
                    const itemDiscType = item.discountType || 'percent';
                    const itemDiscVal = item.discountValue !== undefined ? item.discountValue : item.discountPercent;
                    let lineDiscount = 0;
                    if (itemDiscType === 'percent') {
                      lineDiscount = lineBase * (itemDiscVal / 100);
                    } else {
                      lineDiscount = Math.min(lineBase, itemDiscVal);
                    }
                    const subtotalLine = lineBase - lineDiscount;

                    return (
                      <div
                        key={item.id}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setDiscountMenuProduct(item);
                          setDiscountMenuCoords({ x: e.clientX, y: e.clientY });
                        }}
                        className="bg-white border border-slate-200/80 hover:border-blue-300 rounded-xl p-2.5 flex items-center justify-between gap-2 transition hover:shadow-2xs select-none"
                        title="Clic derecho para aplicar descuento o editar tarifa"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono text-slate-400 font-bold">#{idx + 1}</span>
                            <h5 className="text-xs font-bold text-slate-800 truncate">{item.product.name}</h5>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 font-mono">
                            <span>{item.product.code}</span>
                            <span>•</span>
                            <span className="text-blue-600 font-bold">C$ {formatMoney(activePrice)} c/u</span>
                            {itemDiscVal > 0 && (
                              <span className="bg-rose-50 text-rose-700 px-1 py-0.2 rounded font-bold">
                                -{itemDiscType === 'percent' ? `${itemDiscVal}%` : `C$ ${formatMoney(itemDiscVal)}`}
                              </span>
                            )}
                            {item.product.cost && activePrice < item.product.cost ? (
                              <span className="bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.2 rounded font-bold" title={`Costo: C$ ${formatMoney(item.product.cost)}`}>
                                Bajo costo
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {/* Stepper */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                            className="w-6 h-6 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                          >
                            <Minus size={11} />
                          </button>
                          <input
                            type="number"
                            min="1"
                            max="9999"
                            value={item.quantity}
                            onChange={(e) => handleUpdateQuantity(item.id, parseInt(e.target.value) || 0)}
                            className="w-10 text-center text-xs font-mono font-bold bg-slate-50 border border-slate-200 py-0.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                            className="w-6 h-6 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                          >
                            <Plus size={11} />
                          </button>
                        </div>

                        {/* Subtotal & Delete */}
                        <div className="text-right shrink-0 min-w-[70px]">
                          <div className="text-xs font-black font-mono text-slate-900">
                            C$ {formatMoney(subtotalLine)}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="text-[10px] text-rose-500 hover:text-rose-700 font-semibold cursor-pointer transition hover:underline"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        </div>
      ) : (
        /* ================= VISTA SOLO TICKET (MAXIMIZADA) ================= */
        <div className="flex-1 flex flex-col bg-white rounded-2xl border border-slate-200 shadow-xs lg:min-h-[calc(100vh-270px)] min-h-0 w-full min-w-0">
          {/* Top Bar con Búsqueda rápida y botón abrir catálogo */}
          <div className="p-3 border-b border-slate-200 bg-slate-50/70 rounded-t-2xl flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0 relative z-20">
            <div ref={quickSearchContainerRef} className="w-full sm:flex-1 sm:max-w-xl relative min-w-0">
              <Search className="absolute left-3 top-2.5 text-blue-600 pointer-events-none" size={16} />
              <input
                type="text"
                placeholder="Escanee código de barra o busque producto para añadir directamente..."
                value={quickSearchQuery}
                onFocus={() => {
                  if (quickSearchQuery.trim().length > 0) setShowQuickSuggestions(true);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuickSearchQuery(val);
                  setShowQuickSuggestions(val.trim().length > 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && quickSearchSuggestions.length > 0) {
                    e.preventDefault();
                    setShowQuickSuggestions(true);
                    setHighlightedSuggestionIdx(prev => (prev + 1) % quickSearchSuggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp' && quickSearchSuggestions.length > 0) {
                    e.preventDefault();
                    setShowQuickSuggestions(true);
                    setHighlightedSuggestionIdx(prev => (prev - 1 + quickSearchSuggestions.length) % quickSearchSuggestions.length);
                    return;
                  }
                  if (e.key === 'Escape') {
                    setShowQuickSuggestions(false);
                    return;
                  }
                  if (e.key === 'Enter' && quickSearchQuery.trim()) {
                    e.preventDefault();
                    const exactCodeMatch = products.find(
                      p => p.code.toLowerCase() === quickSearchQuery.trim().toLowerCase()
                    );
                    const targetProduct = exactCodeMatch || quickSearchSuggestions[highlightedSuggestionIdx] || quickSearchSuggestions[0];
                    if (targetProduct) {
                      handleAddProductToCart(targetProduct);
                      setQuickSearchQuery('');
                      setShowQuickSuggestions(false);
                    }
                  }
                }}
                className={`w-full pl-9 ${quickSearchQuery ? 'pr-36' : 'pr-28'} py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-3xs`}
              />
              {quickSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearchQuery('');
                    setShowQuickSuggestions(false);
                  }}
                  className="absolute right-[106px] top-2 p-0.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (quickSearchQuery.trim()) {
                    setModalSearchQuery(quickSearchQuery.trim());
                  }
                  setShowQuickSuggestions(false);
                  setShowProductSearchModal(true);
                }}
                className="absolute right-1.5 top-1.5 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[10px] font-bold transition cursor-pointer flex items-center gap-1"
                title="Abrir panel lateral del catálogo (Ctrl)"
              >
                <Columns2 size={12} />
                <span>Ver Catálogo</span>
              </button>

              {/* Sugerencias en tiempo real mientras se escribe */}
              {showQuickSuggestions && quickSearchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-xl border border-slate-200 z-40 overflow-hidden">
                  {quickSearchSuggestions.length > 0 ? (
                    <>
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <span>Sugerencias ({quickSearchSuggestions.length})</span>
                        <span className="font-mono normal-case text-slate-400">↑↓ navegar • Enter añadir</span>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                        {quickSearchSuggestions.map((prod, idx) => {
                          const isHighlighted = idx === highlightedSuggestionIdx;
                          const qtyInCart = cart.find(c => c.product.id === prod.id)?.quantity || 0;
                          const isOutOfStock = prod.stock <= 0;
                          return (
                            <button
                              key={prod.id}
                              type="button"
                              onMouseEnter={() => setHighlightedSuggestionIdx(idx)}
                              onClick={() => {
                                handleAddProductToCart(prod);
                                setQuickSearchQuery('');
                                setShowQuickSuggestions(false);
                              }}
                              className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 transition cursor-pointer ${
                                isHighlighted ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-slate-800 truncate">{prod.name}</span>
                                  {qtyInCart > 0 && (
                                    <span className="px-1.5 py-0.2 bg-blue-600 text-white text-[9.5px] font-mono font-bold rounded-full shrink-0">
                                      +{qtyInCart}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-slate-400">
                                  <span className="font-semibold text-slate-500">CÓD: {prod.code}</span>
                                  <span>•</span>
                                  <span className="truncate">{prod.category}</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    isOutOfStock
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  }`}
                                >
                                  {isOutOfStock ? 'Agotado' : `${prod.stock} ${prod.unit || 'uds'}`}
                                </span>
                                <span className="text-xs font-black font-mono text-blue-700 min-w-[74px] text-right">
                                  C$ {formatMoney(prod.price)}
                                </span>
                                <span className={`p-1 rounded-lg transition ${isHighlighted ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-600'}`}>
                                  <Plus size={13} />
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="px-4 py-4 text-center">
                      <p className="text-xs font-semibold text-slate-600">
                        No se encontraron productos para &ldquo;{quickSearchQuery.trim()}&rdquo;
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setModalSearchQuery(quickSearchQuery.trim());
                          setShowQuickSuggestions(false);
                          setShowProductSearchModal(true);
                        }}
                        className="mt-2 px-3 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1"
                      >
                        <Search size={12} />
                        <span>Abrir Catálogo Completo</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500 font-mono font-medium">
                {cart.length} {cart.length === 1 ? 'línea' : 'líneas'} ({cart.reduce((s, i) => s + i.quantity, 0)} uds)
              </span>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSale}
                  className="py-1.5 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>Vaciar</span>
                </button>
              )}
            </div>
          </div>

          {/* Cart Table Full Width */}
          <div className="flex-1 overflow-y-auto min-h-0">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-wider font-mono sticky top-0 z-10">
                  <th className="py-2.5 px-4 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 w-28">Código</th>
                  <th className="py-2.5 px-3">Producto</th>
                  <th className="py-2.5 px-3 text-center w-36">Cantidad</th>
                  <th className="py-2.5 px-3 text-right w-36">Precio Unitario</th>
                  <th className="py-2.5 px-3 text-right w-36">Total</th>
                  <th className="py-2.5 px-4 w-14 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {cart.map((item, idx) => {
                  const activePrice = item.customPrice !== undefined ? item.customPrice : item.product.price;
                  const lineBase = activePrice * item.quantity;
                  const itemDiscType = item.discountType || 'percent';
                  const itemDiscVal = item.discountValue !== undefined ? item.discountValue : item.discountPercent;
                  let lineDiscount = 0;
                  if (itemDiscType === 'percent') {
                    lineDiscount = lineBase * (itemDiscVal / 100);
                  } else {
                    lineDiscount = Math.min(lineBase, itemDiscVal);
                  }
                  const subtotalLine = lineBase - lineDiscount;

                  return (
                    <tr
                      key={item.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setDiscountMenuProduct(item);
                        setDiscountMenuCoords({ x: e.clientX, y: e.clientY });
                      }}
                      className="hover:bg-slate-50/80 transition"
                    >
                      <td className="py-3 px-4 text-center font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-3 font-mono font-bold text-slate-600">{item.product.code}</td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-slate-800">{item.product.name}</span>
                        <span className="text-[10px] text-slate-400 ml-2 font-mono">{item.product.category}</span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                            className="w-6 h-6 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                          >
                            <Minus size={11} />
                          </button>
                          <input
                            type="number"
                            min="1"
                            max="9999"
                            value={item.quantity}
                            onChange={(e) => handleUpdateQuantity(item.id, parseInt(e.target.value) || 0)}
                            className="w-12 text-center text-xs font-mono font-bold bg-slate-50 border border-slate-200 py-1 rounded-lg focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                            className="w-6 h-6 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                          >
                            <Plus size={11} />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-blue-700">
                        C$ {activePrice.toFixed(2)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-slate-800">
                        C$ {subtotalLine.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                          title="Eliminar"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {cart.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-24 text-center text-slate-400">
                      <div className="flex flex-col items-center justify-center gap-3">
                        <div className="p-4 bg-slate-100 text-blue-500 rounded-2xl">
                          <Search size={28} />
                        </div>
                        <div>
                          <p className="font-bold text-slate-700 text-sm">El carrito está vacío</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                            Haga clic en "Ver Catálogo" o presione <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono text-slate-600">Ctrl</kbd> para seleccionar productos.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPosLayoutMode('split')}
                          className="mt-2 px-3 py-1.5 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition cursor-pointer shadow-xs"
                        >
                          Abrir Vista Dividida
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          BARRA LATERAL DERECHA (DRAWER): RECUADRO DE COBRO Y FACTURACIÓN
          ========================================================================= */}
      <AnimatePresence>
        {showPaymentModal && (
          <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
            {/* Backdrop ligero sin blur para maxima fluidez */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setShowPaymentModal(false)}
              className="fixed inset-0 bg-slate-950/55 cursor-pointer"
            />

            {/* Panel Lateral Deslizante desde la derecha */}
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="drawer-gpu relative z-55 w-full sm:w-[580px] md:w-[680px] lg:w-[780px] xl:w-[860px] h-full bg-[#f8fafc] shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header de la Barra Lateral */}
              <div className="bg-slate-900 text-white px-4 py-3 flex justify-between items-center border-b border-slate-700 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-lg shadow-xs text-white ${documentType === 'proforma' ? 'bg-indigo-600' : 'bg-blue-600'}`}>
                    <CreditCard size={16} />
                  </div>
                  <div>
                    <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                      <span>{documentType === 'proforma' ? 'Módulo de Proforma / Cotización' : 'Recuadro de Cobro y Facturación'}</span>
                      <span className="bg-blue-950 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-blue-800">
                        {documentType === 'proforma' ? 'PROF' : nextInvoiceNumber}
                      </span>
                      <span className="bg-slate-800 text-slate-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-slate-700 hidden sm:inline-block">
                        F2
                      </span>
                    </h3>
                    <p className="text-[10px] text-slate-300 font-mono">
                      Cliente: <strong className="text-white">{activeClient.name}</strong> • Término: <strong className="text-blue-300">{paymentTerm}</strong> • {cart.reduce((acc, c) => acc + c.quantity, 0)} uds en ticket
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button 
                    type="button"
                    onClick={() => setShowPaymentModal(false)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                    title="Cerrar panel lateral de cobro (Escape)"
                  >
                    <span>Cerrar</span>
                    <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                    <X size={14} className="text-slate-400" />
                  </button>
                </div>
              </div>

              {/* Contenido Desplazable del Panel Lateral */}
              <div className="flex-1 p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain bg-[#f8fafc]">
              
              {/* 1. RESUMEN DE TOTALES EN MODAL */}
              <div className="bg-slate-900 text-white rounded-2xl p-4 border border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-800/80 rounded-xl p-2.5 flex flex-col justify-between">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase font-mono">Subtotal</span>
                  <div className="text-sm font-mono font-bold text-slate-100">C$ {formatMoney(calculations.subtotal)}</div>
                </div>
                <div className="bg-slate-800/80 rounded-xl p-2.5 flex flex-col justify-between">
                  <span className="text-[9.5px] font-bold text-emerald-400 uppercase font-mono">Descuento</span>
                  <div className="text-sm font-mono font-bold text-emerald-400">
                    {calculations.discountTotal > 0 ? `-C$ ${formatMoney(calculations.discountTotal)}` : 'C$ 0.00'}
                  </div>
                </div>
                <div className="bg-slate-800/80 rounded-xl p-2.5 flex flex-col justify-between">
                  <span className="text-[9.5px] font-bold text-blue-400 uppercase font-mono">IVA ({taxSettings.aplicarIva ? `${taxSettings.ivaTasa}%` : '0%'})</span>
                  <div className="text-sm font-mono font-bold text-blue-300">
                    {taxSettings.aplicarIva && calculations.taxTotal > 0 ? `+C$ ${formatMoney(calculations.taxTotal)}` : 'C$ 0.00'}
                  </div>
                </div>
                <div className="bg-blue-950/90 border border-blue-800/60 rounded-xl p-2.5 flex flex-col justify-between shadow-inner">
                  <span className="text-[9.5px] font-bold text-blue-300 uppercase font-mono">Total a Pagar</span>
                  <div className="text-base font-mono font-black text-white">C$ {formatMoney(calculations.total)}</div>
                  <div className="text-[9px] text-blue-300 font-mono">≈ ${formatMoney(calculations.total / exchangeRate)} USD</div>
                </div>
              </div>

              {/* 2. CONFIGURACIÓN DE DESCUENTOS */}
              {canDescuentos ? (
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                      <Tag size={14} className="text-blue-600" />
                      <span>Descuento Global a la Factura</span>
                    </label>
                    <span className="text-xs font-mono font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">
                      {calculations.globalDiscountAmount > 0 ? `-C$ ${formatMoney(calculations.globalDiscountAmount)} rebajado` : 'Sin descuento global'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    {/* Selector de Tipo de Descuento (% / C$) */}
                    <div className="flex bg-slate-200/80 p-0.5 rounded-xl border border-slate-200 shrink-0">
                      <button
                        type="button"
                        onClick={() => setGlobalDiscountType('percent')}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                          globalDiscountType === 'percent' 
                            ? 'bg-white text-slate-800 shadow-xs' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Porcentaje (%)
                      </button>
                      <button
                        type="button"
                        onClick={() => setGlobalDiscountType('amount')}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                          globalDiscountType === 'amount' 
                            ? 'bg-white text-slate-800 shadow-xs' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Monto Fijo (C$)
                      </button>
                    </div>

                    {/* Input de Descuento */}
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="0"
                        step={globalDiscountType === 'percent' ? '1' : '0.01'}
                        value={globalDiscountInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (parseFloat(val) < 0) return;
                          setGlobalDiscountInput(val);
                        }}
                        className="w-full pl-3 pr-9 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        placeholder="0"
                      />
                      <span className="absolute right-3 top-2 text-slate-400 font-mono font-bold text-xs">
                        {globalDiscountType === 'percent' ? '%' : 'C$'}
                      </span>
                    </div>

                    {/* Presets Rápidos */}
                    <div className="flex gap-1">
                      {[0, 5, 10, 15, 20].map(val => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => {
                            setGlobalDiscountType('percent');
                            setGlobalDiscountInput(val.toString());
                          }}
                          className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-lg border transition ${
                            globalDiscountType === 'percent' && parseFloat(globalDiscountInput) === val
                              ? 'bg-blue-600 text-white border-blue-600 font-bold'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {val === 0 ? '0%' : `${val}%`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {calculations.itemDiscountTotal > 0 && (
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-200/60">
                      <span>Descuentos ya aplicados en líneas individuales:</span>
                      <span className="font-mono font-bold text-rose-600">-C$ {calculations.itemDiscountTotal.toFixed(2)}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-slate-100 border border-slate-200 rounded-2xl p-3 flex items-center justify-between text-xs text-slate-500">
                  <span className="flex items-center gap-1.5 font-semibold"><Lock size={13} /> Descuentos globales restringidos por permiso</span>
                  <span className="text-[10px] font-mono">ventas.descuentos</span>
                </div>
              )}

              {/* 2B. CÓDIGO PROMOCIONAL SIRO CLUB */}
              {documentType === 'factura' && (can('siro_club.canjear') || can('ventas.crear')) && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                      <Gift size={14} className="text-emerald-600" />
                      <span>Canje Código SIRO CLUB</span>
                    </div>
                    {appliedSiroClub && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedSiroClub(null);
                          setSiroClubError(null);
                          setSiroClubInput('');
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Quitar código
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={siroClubInput}
                      onChange={(e) => setSiroClubInput(e.target.value.toUpperCase())}
                      placeholder="SIRO-XXXX-XXXX"
                      className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold uppercase text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={siroClubLoading}
                      onClick={() => void handleValidateSiroClubCode()}
                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {siroClubLoading ? 'Validando...' : 'Validar'}
                    </button>
                    {(appliedSiroClub?.status === 'DISPONIBLE' || appliedSiroClub?.status === 'HABILITADO') && (
                      <button
                        type="button"
                        disabled={siroClubLoading}
                        onClick={() => void handleSpinSiroClubCode()}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles size={13} />
                        <span>Girar Ruleta</span>
                      </button>
                    )}
                  </div>

                  {siroClubError && (
                    <p className="text-xs font-semibold text-rose-600">{siroClubError}</p>
                  )}

                  {appliedSiroClub && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-emerald-200 rounded-xl px-3 py-2 text-xs">
                      <div>
                        <span className="font-mono font-bold text-slate-900">{appliedSiroClub.code}</span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="font-semibold text-emerald-700">{appliedSiroClub.prizeName}</span>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-emerald-700">
                        {appliedSiroClub.discountPercent > 0
                          ? `-${appliedSiroClub.discountPercent}% (-C$ ${formatMoney(calculations.siroClubDiscountAmount)})`
                          : appliedSiroClub.status}
                      </span>
                    </div>
                  )}

                  {/* Emisión automática de nuevo código SIRO CLUB para el cliente */}
                  <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={issueSiroClubOnSale}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setIssueSiroClubOnSale(next);
                            try {
                              localStorage.setItem('erp_siro_club_auto_issue', next ? 'true' : 'false');
                            } catch {}
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500 cursor-pointer"
                        />
                        <span>Habilitar código SIRO CLUB existente al vender</span>
                      </label>

                      {issueSiroClubOnSale && (
                        <select
                          value={siroClubIssueDays}
                          onChange={(e) => {
                            const days = Number(e.target.value);
                            setSiroClubIssueDays(days);
                            try {
                              localStorage.setItem('erp_siro_club_issue_days', String(days));
                            } catch {}
                          }}
                          aria-label="Vigencia del código SIRO CLUB"
                          className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-500 cursor-pointer"
                        >
                          <option value={15}>Vigencia: 15 días</option>
                          <option value={30}>Vigencia: 30 días</option>
                          <option value={60}>Vigencia: 60 días</option>
                          <option value={90}>Vigencia: 90 días</option>
                          <option value={0}>Sin vencimiento</option>
                        </select>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {issueSiroClubOnSale
                        ? 'Al confirmar la venta se toma un código disponible existente de SIRO CLUB, se marca como Habilitado y no se vuelve a repetir.'
                        : 'Activa esta casilla para asignar un código disponible existente de SIRO CLUB en este comprobante.'}
                    </p>
                  </div>
                </div>
              )}

              {/* 3. CONDICIÓN Y MÉTODO DE PAGO */}
              {documentType === 'proforma' ? (
                /* SECCIÓN PROFORMA */
                <form id="checkout-form" onSubmit={handleCreateProforma} className="space-y-4">
                  <div className="bg-indigo-50 border border-indigo-150 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center gap-2 text-indigo-900 font-bold text-xs uppercase tracking-wider">
                      <Calendar size={16} className="text-indigo-600" />
                      <span>Detalles de Validez de la Proforma</span>
                    </div>

                    <p className="text-xs text-indigo-850 leading-relaxed bg-white/70 p-3 rounded-xl border border-indigo-100">
                      <strong>Presupuesto Informativo:</strong> Esta cotización no registrará cobro ni descontará existencias del inventario hasta su facturación definitiva.
                    </p>

                    <div>
                      <label className="block text-xs font-bold text-indigo-900 uppercase tracking-wider mb-1">Fecha de Caducidad *</label>
                      <input
                        type="date"
                        required
                        value={expirationDate}
                        onChange={(e) => setExpirationDate(e.target.value)}
                        className="w-full px-3.5 py-2 font-sans font-medium bg-white border border-indigo-200 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Notas / Condiciones de Proforma</label>
                    <textarea
                      rows={2}
                      placeholder="e.g. Precios sujetos a cambio, tiempo de entrega 3 días hábiles..."
                      value={invoiceNotes}
                      onChange={(e) => setInvoiceNotes(e.target.value)}
                      className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700 resize-none"
                    />
                  </div>
                </form>
              ) : (
                /* SECCIÓN FACTURACIÓN / COBRO */
                <form id="checkout-form" onSubmit={handleCheckout} className="space-y-4">
                  
                  {/* Selector de Método de Pago */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        {paymentTerm === 'Crédito' ? 'Método para Abono Inicial' : 'Método de Pago *'}
                      </label>
                      <span className="text-[11px] font-bold font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                        Tasa de Cambio: 36.50
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: 'Efectivo', label: 'Efectivo', icon: DollarSign, color: 'text-emerald-600' },
                        { id: 'Tarjeta', label: 'Tarjeta', icon: CreditCard, color: 'text-blue-600' },
                        { id: 'Transferencia', label: 'Transferencia', icon: RefreshCw, color: 'text-purple-600' },
                        { id: 'Cheque', label: 'Cheque', icon: Wallet, color: 'text-amber-600' }
                      ].map(m => {
                        const Icon = m.icon;
                        const isSelected = paymentMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              const method = m.id as 'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Cheque';
                              setPaymentMethod(method);
                              if (method !== 'Efectivo' && paymentTerm !== 'Crédito') {
                                setAmountPaid(calculations.total.toFixed(2));
                              }
                            }}
                            className={`py-3 px-3 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition cursor-pointer ${
                              isSelected
                                ? 'bg-blue-50/80 border-blue-500 text-blue-800 shadow-xs ring-1 ring-blue-400 font-bold'
                                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600 font-semibold'
                            }`}
                          >
                            <Icon size={18} className={isSelected ? 'text-blue-600' : m.color} />
                            <span className="text-xs">{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* BANCO DESTINO (SI ES TRANSFERENCIA O TARJETA) */}
                  {(paymentMethod === 'Transferencia' || paymentMethod === 'Tarjeta') && (
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Landmark size={14} className="text-blue-600" />
                            <span>Banco Destino (Catálogo de Cuentas) *</span>
                          </span>
                          <span className="text-[10px] text-blue-700 font-mono font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                            NIIF 1101-02
                          </span>
                        </label>
                        <select
                          value={selectedBank}
                          onChange={(e) => setSelectedBank(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 cursor-pointer shadow-3xs"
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

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                            <span>Nro. de Comprobante / Voucher / Operación *</span>
                          </label>
                          {!registerSoporteLater ? (
                            <span className="text-[9px] uppercase text-rose-500 font-bold">Requerido</span>
                          ) : (
                            <span className="text-[9px] uppercase text-emerald-600 font-bold">Postergado</span>
                          )}
                        </div>

                        <input
                          type="text"
                          required={!registerSoporteLater}
                          disabled={registerSoporteLater}
                          placeholder={
                            registerSoporteLater 
                              ? 'Postergado - Se registrará como "SOPORTE POSTERGADO"'
                              : paymentMethod === 'Tarjeta' 
                                ? 'Nro. de Operación o Voucher' 
                                : 'Nro. de Transferencia bancaria'
                          }
                          value={registerSoporteLater ? '' : paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          className={`w-full px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 ${registerSoporteLater ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : ''}`}
                        />
                        
                        <div className="flex items-center gap-2 mt-2 select-none">
                          <input
                            type="checkbox"
                            id="chk-soporte-later-modal"
                            checked={registerSoporteLater}
                            onChange={(e) => setRegisterSoporteLater(e.target.checked)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                          />
                          <label htmlFor="chk-soporte-later-modal" className="text-[11px] text-slate-600 font-semibold cursor-pointer hover:text-slate-800">
                            Registrar soporte después (Venta rápida sin trabar cola)
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* CHEQUE INPUTS */}
                  {paymentMethod === 'Cheque' && (
                    <div className="bg-amber-50/50 p-4 rounded-2xl border border-amber-200/80 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-amber-900 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Landmark size={14} className="text-amber-700" />
                            <span>Cuenta Bancaria Destino (Depósito) *</span>
                          </span>
                          <span className="text-[10px] text-amber-800 font-semibold">
                            Entra a Cheques en Tránsito
                          </span>
                        </label>
                        <select
                          value={selectedBank}
                          onChange={(e) => setSelectedBank(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-bold bg-white border border-amber-300 rounded-xl focus:outline-none focus:ring-1 focus:ring-amber-500 text-slate-800 cursor-pointer"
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
                      <div>
                        <label className="block text-xs font-bold text-amber-900 uppercase tracking-wider mb-1">
                          Nro. de Cheque y Banco Emisor *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Ej. CHQ #482910 - BAC Credomatic"
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs font-medium bg-white border border-amber-300 rounded-xl text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <p className="text-[11px] text-amber-800/80 mt-1.5">
                          Este cheque se registrará en la pestaña <strong>Cheques en Tránsito</strong> del banco elegido hasta confirmar su liberación.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* EFECTIVO MULTIMONEDA */}
                  {paymentMethod === 'Efectivo' && (
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Recepción de Dinero (Efectivo)
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const pendingNIO = parseFloat(amountPaidNIO) || 0;
                              const neededUSD = exchangeRate > 0
                                ? Math.max(0, (calculations.total - pendingNIO) / exchangeRate)
                                : 0;
                              setAmountPaidUSD(neededUSD.toFixed(2));
                            }}
                            className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 text-[10px] font-bold transition cursor-pointer"
                          >
                            Completar $
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const pendingUSD = parseFloat(amountPaidUSD) || 0;
                              const neededNIO = Math.max(0, calculations.total - (pendingUSD * exchangeRate));
                              setAmountPaidNIO(Math.ceil(neededNIO).toString());
                            }}
                            className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 text-[10px] font-bold transition cursor-pointer"
                          >
                            Completar C$
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* USD Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                            {paymentTerm === 'Crédito' ? 'Abono en USD ($)' : 'Paga en Dólares ($)'}
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 font-bold text-emerald-600 text-xs">$</span>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              value={amountPaidUSD}
                              onChange={(e) => setAmountPaidUSD(e.target.value)}
                              className="w-full pl-7 pr-3 py-1.5 text-right font-mono font-bold bg-white border border-slate-300 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                            />
                          </div>
                        </div>

                        {/* NIO Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                            {paymentTerm === 'Crédito' ? 'Abono en Córdobas (C$)' : 'Paga en Córdobas (C$)'}
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 font-bold text-blue-600 text-xs">C$</span>
                            <input
                              type="number"
                              step="1"
                              placeholder="0"
                              value={amountPaidNIO}
                              onChange={(e) => setAmountPaidNIO(e.target.value)}
                              className="w-full pl-9 pr-3 py-1.5 text-right font-mono font-bold bg-white border border-slate-300 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Vuelto / Cambio */}
                      <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl p-3 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] font-bold text-emerald-900 uppercase tracking-wider block">Vuelto / Cambio a Entregar</span>
                          <span className="text-xs text-emerald-700 font-mono font-semibold">
                            Equivalente: ${formatMoney(multiCurrencyTotals.changeDueUSD)} USD
                          </span>
                        </div>
                        <div className="text-xl font-mono font-black text-emerald-700">
                          C$ {formatMoney(multiCurrencyTotals.changeDueNIO)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* RETENCIONES FISCALES RECIBIDAS DEL CLIENTE (RÉGIMEN GENERAL Y CUOTA FIJA) */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/90 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck size={16} className="text-emerald-600" />
                        <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                          {taxSettings.isSimplified
                            ? 'Retenciones Recibidas de Cliente (Régimen General)'
                            : 'Retenciones Fiscales del Cliente'}
                        </span>
                      </div>
                      {(applyRetencion1 || applyRetencion2) && (
                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/90 border border-emerald-300 px-2 py-0.5 rounded-md">
                          {[applyRetencion1 && '1% IMI', applyRetencion2 && '2% IR'].filter(Boolean).join(' + ')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {taxSettings.isSimplified
                        ? 'Si vende a un cliente del Régimen General que actúa como Agente Retenedor, registre aquí la retención sufrida (2% IR DGI / 1% IMI) sobre el 100% del total para acreditarla contra su Cuota Fija o IMI.'
                        : <>Si el cliente actúa como <strong>Agente de Retención (DGI/SRI)</strong>, active las retenciones que aplicará a esta factura de venta.</>}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                        applyRetencion1 
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs' 
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}>
                        <input 
                          type="checkbox" 
                          checked={applyRetencion1} 
                          onChange={(e) => {
                            setApplyRetencion1(e.target.checked);
                            if (e.target.checked && !retencionClienteRuc && activeClient?.ruc) {
                              setRetencionClienteRuc(activeClient.ruc);
                            }
                          }}
                          className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500" 
                        />
                        <div className="min-w-0">
                          <span className="block leading-tight font-bold text-slate-800">Retención 1% IMI</span>
                          <span className="text-[10px] text-slate-500 font-normal block mt-0.5">Alcaldía / IMI 1% (1106-02-0001)</span>
                          {applyRetencion1 && (
                            <span className="block text-xs font-mono text-emerald-700 font-extrabold mt-1">
                              -C$ {formatMoney(retencionTotals.retencion1Monto)}
                            </span>
                          )}
                        </div>
                      </label>

                      <label className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                        applyRetencion2 
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs' 
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}>
                        <input 
                          type="checkbox" 
                          checked={applyRetencion2} 
                          onChange={(e) => {
                            setApplyRetencion2(e.target.checked);
                            if (e.target.checked && !retencionClienteRuc && activeClient?.ruc) {
                              setRetencionClienteRuc(activeClient.ruc);
                            }
                          }}
                          className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500" 
                        />
                        <div className="min-w-0">
                          <span className="block leading-tight font-bold text-slate-800">Retención 2% IR DGI</span>
                          <span className="text-[10px] text-slate-500 font-normal block mt-0.5">
                            {taxSettings.isSimplified ? 'Acreditable a Cuota Fija (1106-01-0004)' : 'IR Anticipo / IVA 2%'}
                          </span>
                          {applyRetencion2 && (
                            <span className="block text-xs font-mono text-emerald-700 font-extrabold mt-1">
                              -C$ {formatMoney(retencionTotals.retencion2Monto)}
                            </span>
                          )}
                        </div>
                      </label>
                    </div>

                    {(applyRetencion1 || applyRetencion2) && (
                      <div className="pt-1.5 space-y-2 border-t border-slate-200/80">
                        <div className={taxSettings.isSimplified ? 'grid grid-cols-1 sm:grid-cols-3 gap-2' : ''}>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                              N° Constancia {taxSettings.isSimplified ? '*' : ''}
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. CR-001-0004589"
                              value={retencionComprobante}
                              onChange={(e) => setRetencionComprobante(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </div>
                          {taxSettings.isSimplified && (
                            <>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                  Fecha Constancia *
                                </label>
                                <input
                                  type="date"
                                  value={retencionFechaConstancia}
                                  onChange={(e) => setRetencionFechaConstancia(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                                  RUC Cliente *
                                </label>
                                <input
                                  type="text"
                                  placeholder="J0310000000001"
                                  value={retencionClienteRuc || activeClient?.ruc || ''}
                                  onChange={(e) => setRetencionClienteRuc(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                              </div>
                            </>
                          )}
                        </div>
                        <div className="bg-emerald-100/70 border border-emerald-200 rounded-xl p-2.5 flex items-center justify-between text-xs">
                          <span className="font-bold text-emerald-900">Total Neto Efectivo a Cobrar:</span>
                          <span className="font-mono font-black text-emerald-800 text-sm">
                            C$ {formatMoney(retencionTotals.netoACobrar)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* DESPACHO Y NOTAS */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-bold text-slate-600 uppercase">
                          Despacho / Envío
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (!isDelivery) {
                              setDeliveryModalError(null);
                              if (!deliveryPhone.trim()) setDeliveryPhone(activeClient.phone || '');
                              if (!deliveryAddress.trim()) {
                                setDeliveryAddress(activeClient.address && activeClient.address !== 'Ventas de Mostrador' ? activeClient.address : '');
                              }
                              setShowDeliveryModal(true);
                            } else {
                              setIsDelivery(false);
                              setDeliveryPhone('');
                              setDeliveryAddress('');
                              setDeliveryNotes('');
                              setDeliveryModalError(null);
                            }
                          }}
                          className={`text-[10px] font-bold px-2 py-0.5 rounded transition cursor-pointer ${
                            isDelivery ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                          }`}
                        >
                          {isDelivery ? '✓ Con Envío' : '+ Activar Envío'}
                        </button>
                      </div>
                      {isDelivery ? (
                        <button
                          type="button"
                          onClick={() => {
                            setDeliveryModalError(null);
                            setShowDeliveryModal(true);
                          }}
                          className="w-full text-left text-[11px] bg-blue-50 hover:bg-blue-100/70 border border-blue-200 rounded-xl p-2 text-slate-700 truncate cursor-pointer transition"
                          title="Clic para editar teléfono y dirección de envío"
                        >
                          📍 {deliveryAddress || 'Sin dirección'} ({deliveryPhone || 'Sin tel.'})
                        </button>
                      ) : (
                        <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-xl p-2 text-slate-400">
                          Entrega inmediata en mostrador
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                        Notas / Observaciones
                      </label>
                      <input
                        type="text"
                        placeholder="Observación opcional..."
                        value={invoiceNotes}
                        onChange={(e) => setInvoiceNotes(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700"
                      />
                    </div>
                  </div>

                </form>
              )}

            </div>

            {/* Modal Error Banner */}
            {checkoutError && (
              <div className="mx-5 sm:mx-6 my-2 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-800 shadow-2xs">
                <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <span className="font-bold block">Aviso al procesar la venta:</span>
                  <span className="text-[11px] leading-tight text-rose-700">{checkoutError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCheckoutError(null)}
                  className="text-rose-400 hover:text-rose-700 p-0.5 rounded cursor-pointer"
                  title="Cerrar aviso"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Footer Fijo de la Barra Lateral */}
            <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 border-t border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="w-full sm:w-auto py-2 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl font-bold text-xs transition cursor-pointer active:scale-98"
              >
                Volver al Carrito
              </button>

              <button
                type="button"
                onClick={documentType === 'proforma' ? handleCreateProforma : handleCheckout}
                disabled={!canCrearVenta || cart.length === 0 || isProcessingCheckout}
                className={`w-full sm:w-auto py-2.5 sm:py-3 px-6 sm:px-8 rounded-xl font-extrabold text-sm tracking-wide transition flex items-center justify-center gap-2 shadow-md cursor-pointer active:scale-98 ${
                  !canCrearVenta || cart.length === 0 || isProcessingCheckout
                    ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    : documentType === 'proforma'
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/30'
                      : paymentTerm === 'Crédito'
                        ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-600/30'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/30'
                }`}
              >
                {isProcessingCheckout ? (
                  <RefreshCw size={18} className="animate-spin" />
                ) : (
                  <Check size={18} />
                )}
                <span>
                  {isProcessingCheckout
                    ? 'Procesando comprobante...'
                    : documentType === 'proforma'
                      ? 'Confirmar y Guardar Proforma'
                      : paymentTerm === 'Crédito'
                        ? 'Confirmar Factura a Crédito'
                        : 'Confirmar y Emitir Factura'}
                </span>
              </button>
            </div>

          </motion.aside>
        </div>
      )}
    </AnimatePresence>

      {/* =========================================================================
          MODAL: COMPROBANTE DE VENTA PROFESIONAL
          ========================================================================= */}
      {showReceiptModal && lastCreatedInvoice && (
        <TicketComprobante
          invoice={lastCreatedInvoice}
          onClose={() => setShowReceiptModal(false)}
          continueLabel="Continuar"
        />
      )}

      {/* =========================================================================
          MODAL: QUICK CLIENT ADD DIALOG
          ========================================================================= */}
      {showQuickClientAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-1.5">
                <UserCircleAddSymbol />
                Crear Cliente Rápido
              </span>
              <button 
                onClick={() => setShowQuickClientAdd(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveQuickClient} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nombre Completo / Razón Social *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Distribuidora Central Ltda"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Identificación / RUC *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 901239102-1"
                    value={newClientRuc}
                    onChange={(e) => setNewClientRuc(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Celular / Teléfono</label>
                  <input
                    type="tel"
                    placeholder="e.g. +57 301 234 5678"
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Correo Electrónico</label>
                <input
                  type="email"
                  placeholder="e.g. logistica@empresa.com"
                  value={newClientEmail}
                  onChange={(e) => setNewClientEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Dirección Física</label>
                <input
                  type="text"
                  placeholder="e.g. Calle Primera #10-30"
                  value={newClientAddress}
                  onChange={(e) => setNewClientAddress(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowQuickClientAdd(false)}
                  className="flex-1 py-2 px-3 border border-slate-200 text-slate-500 rounded-xl font-semibold text-xs hover:bg-slate-50 transition text-center"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition text-center cursor-pointer"
                >
                  Guardar Cliente
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          BARRA LATERAL DERECHA (DRAWER): BÚSQUEDA Y CATÁLOGO EXHAUSTIVO DE PRODUCTOS
          ========================================================================= */}
      <AnimatePresence>
        {showProductSearchModal && (
          <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
            {/* Backdrop ligero sin blur para maxima fluidez */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setShowProductSearchModal(false)}
              className="fixed inset-0 bg-slate-950/55 cursor-pointer"
            />

            {/* Panel Lateral Deslizante desde la derecha */}
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="drawer-gpu relative z-55 w-full sm:w-[580px] md:w-[680px] lg:w-[780px] xl:w-[860px] h-full bg-[#f8fafc] shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header de la Barra Lateral */}
              <div className="bg-slate-900 text-white px-4 py-3 flex justify-between items-center border-b border-slate-700 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-xs">
                    <Search size={16} />
                  </div>
                  <div>
                    <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                      Catálogo & Buscador de Productos
                      <span className="bg-blue-950 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-blue-800">
                        Lateral (Ctrl)
                      </span>
                    </h3>
                    <p className="text-[10px] text-slate-300 font-mono">
                      {filteredModalProducts.length} de {products.length} productos disponibles • {cart.reduce((acc, c) => acc + c.quantity, 0)} uds en ticket
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button 
                    type="button"
                    onClick={() => setShowProductSearchModal(false)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                    title="Cerrar panel lateral de productos (Escape)"
                  >
                    <span>Cerrar</span>
                    <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                    <X size={14} className="text-slate-400" />
                  </button>
                </div>
              </div>

              {/* Barra de Búsqueda y Filtros de la Barra Lateral */}
              <div className="p-3 border-b border-slate-300 bg-slate-200/90 space-y-2.5 shrink-0">
                {/* Input de Búsqueda de Productos */}
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                  <input
                    type="text"
                    autoFocus
                    placeholder="Escanee código de barra o busque por nombre, SKU o categoría..."
                    value={modalSearchQuery}
                    onChange={(e) => setModalSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-20 py-2 bg-white text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900 font-semibold shadow-2xs placeholder:text-slate-400 placeholder:font-normal"
                  />
                  {modalSearchQuery && (
                    <button 
                      type="button"
                      onClick={() => setModalSearchQuery('')}
                      className="absolute right-2 top-1.5 text-[10px] text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded font-bold transition cursor-pointer"
                    >
                      Borrar
                    </button>
                  )}
                </div>

                {/* Filtros: Bodega, Categoría, Subcategoría y Botones de Acción */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center text-xs">
                  {/* 1. Por Bodegas */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[10px] font-bold uppercase text-slate-600 flex items-center gap-1 font-mono">
                      <Home size={11} className="text-amber-600" /> Bodega:
                    </label>
                    <select
                      value={modalSelectedBodega}
                      onChange={(e) => setModalSelectedBodega(e.target.value)}
                      className="bg-white border border-slate-300 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-3xs cursor-pointer"
                    >
                      <option value="TODAS">TODAS LAS BODEGAS</option>
                      {createdBodegas.map(b => (
                        <option key={b.id} value={b.id}>
                          {b.name.toUpperCase()} ({b.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 2. Por Categorías */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[10px] font-bold uppercase text-slate-600 flex items-center gap-1 font-mono">
                      <Tag size={11} className="text-blue-600" /> Categoría:
                    </label>
                    <select
                      value={modalSelectedCategory}
                      onChange={(e) => setModalSelectedCategory(e.target.value)}
                      className="bg-white border border-slate-300 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-3xs cursor-pointer"
                    >
                      <option value="Todas">TODAS LAS CATEGORÍAS</option>
                      {categoriesList.map(cat => (
                        <option key={cat} value={cat}>{cat.toUpperCase()}</option>
                      ))}
                    </select>
                  </div>

                  {/* 3. Por Subcategorías */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[10px] font-bold uppercase text-slate-600 flex items-center gap-1 font-mono">
                      <Truck size={11} className="text-emerald-600" /> Subcategoría:
                    </label>
                    <select
                      value={modalSelectedSubcategory}
                      onChange={(e) => setModalSelectedSubcategory(e.target.value)}
                      className="bg-white border border-slate-300 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-3xs cursor-pointer"
                    >
                      <option value="Todas">TODAS LAS SUBCATEGORÍAS</option>
                      {subcategoriesList.length > 0 ? (
                        subcategoriesList.map(subcat => (
                          <option key={subcat} value={subcat}>{subcat.toUpperCase()}</option>
                        ))
                      ) : (
                        <option value="Sin Subcategorías" disabled>(Sin subcategorías)</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Fila inferior de utilidades: Botón Mayorista & Limpiar */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setUseWholesalePriceInModal(!useWholesalePriceInModal)}
                    className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs ${
                      useWholesalePriceInModal
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700 ring-2 ring-emerald-400'
                        : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                    title="Al activar este modo, los productos seleccionados se agregarán con Precio Mayorista"
                  >
                    <Tag size={12} className={useWholesalePriceInModal ? 'text-white' : 'text-emerald-600'} />
                    <span>{useWholesalePriceInModal ? 'Tarifa Mayorista ACTIVA' : 'Usar Tarifa Mayorista'}</span>
                  </button>

                  {(modalSearchQuery || modalSelectedBodega !== 'TODAS' || modalSelectedCategory !== 'Todas' || modalSelectedSubcategory !== 'Todas') && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalSearchQuery('');
                        setModalSelectedBodega('TODAS');
                        setModalSelectedCategory('Todas');
                        setModalSelectedSubcategory('Todas');
                      }}
                      className="px-2.5 py-1 bg-slate-300 hover:bg-slate-400 text-slate-800 rounded-md font-bold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs"
                    >
                      <RotateCcw size={12} />
                      <span>Limpiar Filtros</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Tabla de Productos ERP en la Barra Lateral */}
              <div className="flex-1 overflow-x-auto overflow-y-auto bg-white border-b border-slate-300">
                {filteredModalProducts.length === 0 ? (
                  <div className="py-20 text-center text-slate-400 px-4">
                    <div className="p-3 bg-slate-100 text-slate-400 rounded-full inline-block mb-2">
                      <AlertCircle size={26} />
                    </div>
                    <p className="font-semibold text-slate-600 text-xs">No se encontraron productos coincidentes</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Intente con palabras clave distintas o limpie los filtros.</p>
                  </div>
                ) : (
                  <table className="w-full border-collapse border-slate-300 text-[11px] font-sans select-none">
                    <thead>
                      <tr className="bg-[#e6e6e6] text-slate-900 font-bold text-[11px] border-b border-slate-300 sticky top-0 z-10">
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-center font-bold bg-[#e6e6e6] text-slate-900 w-10">U/M</th>
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-left font-bold bg-[#e6e6e6] text-slate-900">Producto</th>
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-right font-bold bg-[#e6e6e6] text-slate-900">P. Contado</th>
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-center font-bold bg-[#e6e6e6] text-slate-900">Exist.</th>
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-right font-bold bg-[#e6e6e6] text-slate-900">P. Mayorista</th>
                        <th className="px-2 py-1.5 border-r border-b border-slate-300 text-center font-bold bg-[#e6e6e6] text-slate-900">Bodega</th>
                        <th className="px-2 py-1.5 border-b border-slate-300 text-center font-bold bg-[#e6e6e6] text-slate-900">Acción</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredModalProducts.map((p, index) => {
                        const isOutOfStock = p.stock === 0;
                        const cartItemObj = cart.find(c => c.product.id === p.id);
                        const qtyInCart = cartItemObj ? cartItemObj.quantity : 0;
                        const isRowHighlighted = qtyInCart > 0 || index === 0;

                        return (
                          <tr
                            key={p.id}
                            className={`transition-colors cursor-pointer text-[11px] ${
                              isRowHighlighted 
                                ? 'bg-[#fffde6] hover:bg-[#fffab8]' 
                                : index % 2 === 0 ? 'bg-white hover:bg-[#fffde6]' : 'bg-[#fcfcfc] hover:bg-[#fffde6]'
                            } ${isOutOfStock ? 'opacity-60' : ''}`}
                            onClick={() => {
                              setProductDetailModal(p);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setPriceContextMenu({
                                x: Math.min(e.clientX, window.innerWidth - 340),
                                y: Math.min(e.clientY, window.innerHeight - 400),
                                product: p
                              });
                            }}
                            title="Clic izquierdo: Ver ficha técnica. Clic derecho: Escoger y aplicar tarifario de precios."
                          >
                            {/* 1. U/M */}
                            <td className="px-2 py-1.5 border-r border-b border-slate-300 font-bold text-slate-700 text-center text-[10px] uppercase">
                              {p.unit || 'UND'}
                            </td>

                            {/* 2. Nombre del producto y Código */}
                            <td className="px-2 py-1.5 border-r border-b border-slate-300 font-bold text-slate-900 uppercase">
                              <div>{p.name}</div>
                              <span className="font-mono text-slate-400 text-[9.5px] font-medium block">
                                CÓD: {p.code}
                              </span>
                            </td>

                            {/* 3. Precio Contado */}
                            <td className="px-2 py-1.5 border-r border-b border-slate-300 text-right font-mono font-bold text-blue-900">
                              C$ {p.price.toFixed(2)}
                            </td>

                            {/* 4. Existencia */}
                            <td className={`px-2 py-1.5 border-r border-b border-slate-300 text-center font-mono font-bold ${
                              p.stock <= 0 ? 'text-rose-600' : 'text-slate-800'
                            }`}>
                              {p.stock.toFixed(2)}
                            </td>

                            {/* 5. Precio Mayorista */}
                            <td className="px-2 py-1.5 border-r border-b border-slate-300 text-right font-mono font-bold text-emerald-700">
                              C$ {(p.wholesalePrice || (p.price * 0.9)).toFixed(2)}
                            </td>

                            {/* 6. Bodega */}
                            <td className="px-2 py-1.5 border-r border-b border-slate-300 text-center font-bold text-slate-700 text-[10px] uppercase">
                              {p.bodega || 'BODEGA PRINCIPAL'}
                            </td>

                            {/* 7. Acción */}
                            <td className="px-2 py-1.5 border-b border-slate-300 text-center" onClick={(e) => e.stopPropagation()}>
                              {qtyInCart === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => handleAddProductToCart(p)}
                                  disabled={isOutOfStock}
                                  className={`px-2 py-1 rounded text-[10px] font-bold transition flex items-center justify-center gap-1 mx-auto ${
                                    isOutOfStock
                                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                      : useWholesalePriceInModal
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-3xs'
                                      : 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-3xs'
                                  }`}
                                >
                                  {useWholesalePriceInModal && <Tag size={10} />}
                                  <span>{useWholesalePriceInModal ? '+ Mayorista' : '+ Añadir'}</span>
                                </button>
                              ) : (
                                <div className="inline-flex items-center gap-1 bg-amber-100 px-1 py-0.5 rounded border border-amber-200">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateQuantity(p.id, qtyInCart - 1)}
                                    className="w-4 h-4 flex items-center justify-center bg-white rounded text-slate-800 hover:bg-slate-200 font-bold text-[10px] cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <span className="font-mono font-extrabold text-blue-900 px-1 text-[10px]">
                                    {qtyInCart}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleAddProductToCart(p)}
                                    disabled={qtyInCart >= p.stock}
                                    className="w-4 h-4 flex items-center justify-center bg-white rounded text-slate-800 hover:bg-slate-200 font-bold text-[10px] cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Footer de la Barra Lateral */}
              <div className="bg-slate-100 px-4 py-2.5 border-t border-slate-300 flex items-center justify-between shrink-0 gap-2">
                <span className="text-[10px] text-slate-600 font-medium flex items-center gap-1 flex-wrap">
                  <span>💡 Clic en fila: Ficha técnica •</span>
                  <strong className="text-purple-900 bg-purple-100 px-1 py-0.2 rounded font-bold border border-purple-200">
                    Clic Derecho: Menú Precios
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowProductSearchModal(false)}
                  className="py-1.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-3xs flex items-center gap-1"
                >
                  <Check size={14} />
                  <span>Listo / Cerrar</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* =========================================================================
          MODAL DETALLE COMPLETO DEL PRODUCTO (CLICK DERECHO EN CATÁLOGO)
          ========================================================================= */}
      {productDetailModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-60 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden flex flex-col"
          >
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-600/30 text-blue-400 rounded-xl">
                  <Package size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white line-clamp-1">{productDetailModal.name}</h3>
                  <span className="text-[10px] font-mono text-emerald-400 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800/50">
                    CÓD/BARRA: {productDetailModal.code}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProductDetailModal(null)}
                className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs bg-slate-50/50">
              {/* Category & Units Badges */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[9px] text-slate-400 uppercase font-bold block">U/M (Unidad)</span>
                  <span className="font-bold text-slate-800 text-xs">{productDetailModal.unit || 'UND'}</span>
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Categoría</span>
                  <span className="font-bold text-slate-800 text-xs truncate block">{productDetailModal.category || 'General'}</span>
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[9px] text-slate-400 uppercase font-bold block">Subcategoría</span>
                  <span className="font-bold text-slate-800 text-xs truncate block">{productDetailModal.subcategory || 'Sin Subcategoría'}</span>
                </div>
              </div>

              {/* Pricing Card */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-2">
                <h4 className="font-bold text-slate-700 text-[11px] uppercase tracking-wider font-mono flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                  <Tag size={13} className="text-blue-600" /> Tarifas & Precios de Venta
                </h4>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Precio Contado</span>
                    <span className="text-sm font-extrabold font-mono text-blue-700">C$ {productDetailModal.price.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Precio Mayorista</span>
                    <span className="text-sm font-extrabold font-mono text-emerald-700">
                      C$ {(productDetailModal.wholesalePrice || (productDetailModal.price * 0.9)).toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Precio Crédito (Sugerido)</span>
                    <span className="text-xs font-bold font-mono text-slate-700">
                      C$ {(productDetailModal.price * 1.025).toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Costo de Compra Est.</span>
                    <span className="text-xs font-bold font-mono text-slate-600">
                      C$ {(productDetailModal.cost || productDetailModal.price * 0.65).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Inventory & Bodega Location */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-2">
                <h4 className="font-bold text-slate-700 text-[11px] uppercase tracking-wider font-mono flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                  <Home size={13} className="text-amber-600" /> Existencias & Ubicación
                </h4>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Stock Disponible</span>
                    <span className={`text-sm font-extrabold font-mono ${productDetailModal.stock <= 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                      {productDetailModal.stock} {productDetailModal.unit || 'UND'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Stock Mínimo Reorden</span>
                    <span className="text-xs font-bold font-mono text-amber-700">
                      {productDetailModal.minStock || 5} {productDetailModal.unit || 'UND'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Bodega Principal</span>
                    <span className="text-xs font-bold text-slate-800">
                      {productDetailModal.bodega || 'BODEGA PRINCIPAL'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 font-semibold block">Ubicación Fís/Pasillo</span>
                    <span className="text-xs font-bold text-slate-800">
                      {productDetailModal.ubicacionBodega || productDetailModal.bodega || 'CENTRAL'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tax Information */}
              <div className="bg-slate-100 p-3 rounded-xl border border-slate-200 flex items-center justify-between text-[11px]">
                <span className="text-slate-600 font-medium">Tasa Impositiva Aplicable:</span>
                <span className={`font-bold font-mono px-2.5 py-0.5 rounded border ${
                  taxSettings.aplicarIva 
                    ? 'text-slate-800 bg-white border-slate-300' 
                    : 'text-amber-700 bg-amber-50 border-amber-200'
                }`}>
                  {productDetailModal.taxType === 'sin_iva'
                    ? 'SIN IVA (0%)'
                    : productDetailModal.taxType === 'exento' || productDetailModal.taxRate === 0
                      ? 'EXENTO 0%'
                      : taxSettings.aplicarIva 
                        ? `IVA ${productDetailModal.taxRate ?? taxSettings.ivaTasa}%` 
                        : 'IVA Desactivado en Parámetros (0%)'}
                </span>
              </div>
            </div>

            {/* Modal Footer - Visual details viewing window only */}
            <div className="p-3.5 bg-slate-100 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 italic">
                Ficha técnica de consulta exclusiva de información del producto.
              </span>
              <button
                type="button"
                onClick={() => setProductDetailModal(null)}
                className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs transition cursor-pointer shadow-3xs"
              >
                Cerrar Ficha
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          MENÚ FLOTANTE DE SELECCIÓN DE PRECIOS (CLICK DERECHO EN PRODUCTO)
          ========================================================================= */}
      {priceContextMenu && (
        <div
          className="fixed inset-0 z-70 bg-slate-950/35 flex items-center justify-center sm:block"
          onClick={() => setPriceContextMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setPriceContextMenu(null);
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 5 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9 }}
            style={{
              position: window.innerWidth > 640 ? 'fixed' : 'relative',
              top: window.innerWidth > 640 ? Math.max(10, Math.min(priceContextMenu.y, window.innerHeight - 410)) : undefined,
              left: window.innerWidth > 640 ? Math.max(10, Math.min(priceContextMenu.x, window.innerWidth - 340)) : undefined,
            }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-300 w-80 max-w-[90vw] overflow-hidden flex flex-col font-sans text-xs"
          >
            {/* Context Menu Header */}
            <div className="bg-slate-900 text-white p-3 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2 overflow-hidden">
                <div className="p-1.5 bg-blue-600/30 text-blue-400 rounded-lg shrink-0">
                  <Tag size={16} />
                </div>
                <div className="truncate">
                  <h4 className="font-bold text-xs text-white truncate" title={priceContextMenu.product.name}>
                    {priceContextMenu.product.name}
                  </h4>
                  <span className="text-[10px] text-slate-400 font-mono">
                    CÓD: {priceContextMenu.product.code} • Stock: {priceContextMenu.product.stock} {priceContextMenu.product.unit || 'UND'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPriceContextMenu(null)}
                className="p-1 text-slate-400 hover:text-white rounded transition cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            {/* Title instructions */}
            <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center justify-between">
              <span>Seleccione precio a aplicar:</span>
              <span className="text-emerald-700 font-mono font-extrabold">C$ CÓRDOBAS</span>
            </div>

            {/* List of Established Prices */}
            <div className="p-2 space-y-1.5 bg-slate-50/50">
              {/* 1. Precio Contado (Regular) */}
              <button
                type="button"
                onClick={() => {
                  if (priceContextMenu.product.stock > 0) {
                    handleAddProductToCart(priceContextMenu.product, priceContextMenu.product.price);
                    setPriceContextMenu(null);
                  }
                }}
                disabled={priceContextMenu.product.stock <= 0}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-400 text-left transition flex items-center justify-between group cursor-pointer shadow-3xs"
              >
                <div>
                  <span className="font-bold text-slate-800 group-hover:text-blue-900 block text-xs">
                    🔵 Precio Contado (Estándar)
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium block">Tarifa al contado habitual</span>
                </div>
                <div className="text-right">
                  <span className="font-mono font-extrabold text-blue-700 text-xs block">
                    C$ {priceContextMenu.product.price.toFixed(2)}
                  </span>
                  <span className="text-[9px] font-bold text-blue-600 group-hover:underline">+ Aplicar</span>
                </div>
              </button>

              {/* 2. Precio Mayorista */}
              {(() => {
                const wholesaleVal = priceContextMenu.product.wholesalePrice || (priceContextMenu.product.price * 0.9);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (priceContextMenu.product.stock > 0) {
                        handleAddProductToCart(priceContextMenu.product, wholesaleVal);
                        setPriceContextMenu(null);
                      }
                    }}
                    disabled={priceContextMenu.product.stock <= 0}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-400 text-left transition flex items-center justify-between group cursor-pointer shadow-3xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800 group-hover:text-emerald-900 block text-xs">
                        🟢 Precio Mayorista
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block">Descuento por volumen</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-extrabold text-emerald-700 text-xs block">
                        C$ {wholesaleVal.toFixed(2)}
                      </span>
                      <span className="text-[9px] font-bold text-emerald-600 group-hover:underline">+ Aplicar</span>
                    </div>
                  </button>
                );
              })()}

              {/* 3. Precio Crédito */}
              {(() => {
                const creditVal = priceContextMenu.product.creditPrice || (priceContextMenu.product.price * 1.025);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (priceContextMenu.product.stock > 0) {
                        handleAddProductToCart(priceContextMenu.product, creditVal);
                        setPriceContextMenu(null);
                      }
                    }}
                    disabled={priceContextMenu.product.stock <= 0}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-purple-50 hover:border-purple-400 text-left transition flex items-center justify-between group cursor-pointer shadow-3xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800 group-hover:text-purple-900 block text-xs">
                        🟣 Precio Crédito
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block">Tarifa ventas al crédito</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-extrabold text-purple-700 text-xs block">
                        C$ {creditVal.toFixed(2)}
                      </span>
                      <span className="text-[9px] font-bold text-purple-600 group-hover:underline">+ Aplicar</span>
                    </div>
                  </button>
                );
              })()}

              {/* 4. Precio Especial (Costo + 15%) */}
              {(() => {
                const specialVal = (priceContextMenu.product.cost && priceContextMenu.product.cost > 0) 
                  ? (priceContextMenu.product.cost * 1.15) 
                  : (priceContextMenu.product.price * 0.85);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (priceContextMenu.product.stock > 0) {
                        handleAddProductToCart(priceContextMenu.product, specialVal);
                        setPriceContextMenu(null);
                      }
                    }}
                    disabled={priceContextMenu.product.stock <= 0}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-400 text-left transition flex items-center justify-between group cursor-pointer shadow-3xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800 group-hover:text-amber-900 block text-xs">
                        🟡 Precio Especial (Mínimo)
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block">Tarifa mínima autorizada</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-extrabold text-amber-700 text-xs block">
                        C$ {specialVal.toFixed(2)}
                      </span>
                      <span className="text-[9px] font-bold text-amber-600 group-hover:underline">+ Aplicar</span>
                    </div>
                  </button>
                );
              })()}
            </div>

            {/* Context Menu Footer */}
            <div className="p-2 bg-slate-100 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setProductDetailModal(priceContextMenu.product);
                  setPriceContextMenu(null);
                }}
                className="w-full py-1.5 px-3 bg-white hover:bg-slate-200 border border-slate-300 rounded-lg text-slate-800 font-bold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs"
              >
                <Package size={13} className="text-blue-600" />
                <span>Ver Ficha Técnica Completa</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          MODAL DE CONFIGURACIÓN DE PRECIO Y DESCUENTO INDIVIDUAL
          ========================================================================= */}
      {discountMenuProduct && (
        <div className="fixed inset-0 bg-slate-900/60 z-55 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="bg-white rounded-2xl shadow-xl border border-slate-100 max-w-md w-full overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-sans font-bold text-sm text-white flex items-center gap-2">
                  <Tag size={16} className="text-blue-400" />
                  <span>Configurar Precio y Descuento</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5 truncate max-w-[280px]" title={discountMenuProduct.product.name}>
                  {discountMenuProduct.product.name} ({discountMenuProduct.product.code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setDiscountMenuProduct(null); setDiscountMenuCoords(null); }}
                className="w-7 h-7 flex items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto">

              {/* SECTION 1: TARIFAS DE PRECIO DISPONIBLES PARA EL PRODUCTO */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    1. Seleccione Tarifa de Precio Disponible
                  </label>
                  <span className="text-[10px] text-blue-600 font-bold">1-Clic para Aplicar</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {/* Precio Contado / Estándar */}
                  {(() => {
                    const priceVal = discountMenuProduct.product.price;
                    const isSelected = Math.abs(tempCustomPrice - priceVal) < 0.001;
                    return (
                      <button
                        type="button"
                        onClick={() => setTempCustomPrice(priceVal)}
                        className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-100'
                            : 'bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-[10px] font-bold text-slate-700 block truncate">🔵 Contado (Estándar)</span>
                        <span className="font-mono text-xs font-extrabold text-blue-700 mt-1 block">
                          ${priceVal.toFixed(2)}
                        </span>
                      </button>
                    );
                  })()}

                  {/* Precio Mayorista */}
                  {(() => {
                    const priceVal = discountMenuProduct.product.wholesalePrice || (discountMenuProduct.product.price * 0.9);
                    const isSelected = Math.abs(tempCustomPrice - priceVal) < 0.001;
                    return (
                      <button
                        type="button"
                        onClick={() => setTempCustomPrice(priceVal)}
                        className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-100'
                            : 'bg-white border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-[10px] font-bold text-slate-700 block truncate">🟢 Mayorista</span>
                        <span className="font-mono text-xs font-extrabold text-emerald-700 mt-1 block">
                          ${priceVal.toFixed(2)}
                        </span>
                      </button>
                    );
                  })()}

                  {/* Precio Crédito */}
                  {(() => {
                    const priceVal = discountMenuProduct.product.creditPrice || (discountMenuProduct.product.price * 1.025);
                    const isSelected = Math.abs(tempCustomPrice - priceVal) < 0.001;
                    return (
                      <button
                        type="button"
                        onClick={() => setTempCustomPrice(priceVal)}
                        className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-purple-50 border-purple-500 ring-2 ring-purple-100'
                            : 'bg-white border-slate-200 hover:border-purple-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-[10px] font-bold text-slate-700 block truncate">🟣 Crédito</span>
                        <span className="font-mono text-xs font-extrabold text-purple-700 mt-1 block">
                          ${priceVal.toFixed(2)}
                        </span>
                      </button>
                    );
                  })()}

                  {/* Precio Especial */}
                  {canDescuentos && (() => {
                    const priceVal = (discountMenuProduct.product.cost && discountMenuProduct.product.cost > 0)
                      ? (discountMenuProduct.product.cost * 1.15)
                      : (discountMenuProduct.product.price * 0.85);
                    const isSelected = Math.abs(tempCustomPrice - priceVal) < 0.001;
                    return (
                      <button
                        type="button"
                        onClick={() => setTempCustomPrice(priceVal)}
                        className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-100'
                            : 'bg-white border-slate-200 hover:border-amber-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-[10px] font-bold text-slate-700 block truncate">🟡 Especial (Mínimo)</span>
                        <span className="font-mono text-xs font-extrabold text-amber-700 mt-1 block">
                          ${priceVal.toFixed(2)}
                        </span>
                      </button>
                    );
                  })()}
                </div>

                {/* Direct Manual Custom Price Input */}
                {canDescuentos && (
                  <div className="pt-1">
                    <div className="relative flex items-center">
                      <span className="absolute left-3 text-slate-400 font-mono text-xs font-bold">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={tempCustomPrice || ''}
                        onChange={(e) => setTempCustomPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                        placeholder="Precio personalizado..."
                        className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 transition"
                      />
                      <span className="absolute right-3 text-[10px] text-slate-400 font-bold uppercase">Precio Unitario</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="h-px bg-slate-100" />

              {/* SECTION 2: APLICAR DESCUENTO */}
              {canDescuentos ? (
              <div className="space-y-3">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  2. Aplicar Descuento Adicional
                </label>

                {/* Toggle percentage / amount */}
                <div className="flex bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setTempDiscountType('percent');
                      if (tempDiscountValue > 100) setTempDiscountValue(100);
                    }}
                    className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                      tempDiscountType === 'percent'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Porcentaje (%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTempDiscountType('amount')}
                    className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                      tempDiscountType === 'amount'
                        ? 'bg-white text-blue-600 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Monto Fijo ($)
                  </button>
                </div>

                {/* Input Selector */}
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-slate-400 font-mono text-sm font-bold">
                    {tempDiscountType === 'percent' ? '%' : '$'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max={tempDiscountType === 'percent' ? 100 : undefined}
                    step={tempDiscountType === 'percent' ? '1' : '0.01'}
                    value={tempDiscountValue || ''}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 0;
                      if (tempDiscountType === 'percent') {
                        setTempDiscountValue(Math.min(100, Math.max(0, val)));
                      } else {
                        setTempDiscountValue(Math.max(0, val));
                      }
                    }}
                    placeholder="0"
                    className="w-full pl-8 pr-16 py-2 bg-slate-50 border border-slate-200 focus:bg-white rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 transition"
                  />
                  {tempDiscountValue > 0 && (
                    <button
                      type="button"
                      onClick={() => setTempDiscountValue(0)}
                      className="absolute right-3.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      Borrar
                    </button>
                  )}
                </div>

                {/* Presets Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {tempDiscountType === 'percent' ? (
                    [5, 10, 15, 20, 25, 30, 40, 50].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setTempDiscountValue(val)}
                        className={`py-1 rounded-lg font-mono text-xs font-semibold border transition ${
                          tempDiscountValue === val
                            ? 'bg-blue-50 border-blue-200 text-blue-700 font-bold'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {val}%
                      </button>
                    ))
                  ) : (
                    [1, 5, 10, 15, 20, 30, 50, 100].map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setTempDiscountValue(val)}
                        className={`py-1 rounded-lg font-mono text-xs font-semibold border transition ${
                          tempDiscountValue === val
                            ? 'bg-blue-50 border-blue-200 text-blue-700 font-bold'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        ${val}
                      </button>
                    ))
                  )}
                </div>
              </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-500 flex items-center gap-2">
                  <Lock size={14} />
                  <span>Sin permiso para aplicar descuentos o precios personalizados (ventas.descuentos).</span>
                </div>
              )}

              {/* VISUAL LIVE PREVIEW */}
              <div className="bg-slate-50 rounded-xl p-3.5 space-y-1.5 border border-slate-200/60 text-xs text-slate-600 font-medium">
                <div className="flex justify-between">
                  <span>Precio Unitario Aplicado:</span>
                  <span className="font-mono font-bold text-slate-800">${modalPreview.unitPrice.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Subtotal ({discountMenuProduct.quantity} uds):</span>
                  <span className="font-mono text-slate-600">${modalPreview.original.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-rose-600 font-semibold">
                  <span>Descuento Aplicado:</span>
                  <span className="font-mono">-${modalPreview.discount.toFixed(2)}</span>
                </div>
                <div className="h-px bg-slate-200 my-1" />
                <div className="flex justify-between text-slate-900 font-bold text-sm">
                  <span>Total Neto Línea:</span>
                  <span className="font-mono text-blue-600 font-extrabold">${modalPreview.final.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex gap-2 justify-between items-center">
              <button
                type="button"
                onClick={handleClearDiscountModal}
                className="py-2 px-3 bg-white hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-bold text-xs transition cursor-pointer"
              >
                Restablecer
              </button>
              
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setDiscountMenuProduct(null); setDiscountMenuCoords(null); }}
                  className="py-2 px-4 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleApplyDiscountModal}
                  className="py-2 px-5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs"
                >
                  Aplicar Ajustes
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          MODAL: DELIVERY DETAILS
          ========================================================================= */}
      {showDeliveryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-950 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-1.5">
                <Truck size={16} />
                Detalles del Envío / Despacho
              </span>
              <button 
                type="button"
                onClick={() => {
                  if (!deliveryAddress.trim() || !deliveryPhone.trim()) {
                    setIsDelivery(false);
                  }
                  setDeliveryModalError(null);
                  setShowDeliveryModal(false);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              {deliveryModalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{deliveryModalError}</span>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 space-y-1.5">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Cliente Seleccionado</div>
                <div className="text-xs font-bold text-slate-800">{activeClient.name}</div>
                <div className="text-[10.5px] text-slate-500 space-y-0.5">
                  {activeClient.phone && <div>📞 Tel: {activeClient.phone}</div>}
                  {activeClient.address && <div>📍 Dir: {activeClient.address}</div>}
                </div>
                
                {/* Shortcut button to copy client info */}
                {(activeClient.phone || (activeClient.address && activeClient.address !== 'Ventas de Mostrador')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryPhone(activeClient.phone || '');
                      setDeliveryAddress(activeClient.address && activeClient.address !== 'Ventas de Mostrador' ? activeClient.address : '');
                      setDeliveryModalError(null);
                    }}
                    className="mt-1 px-2.5 py-1 text-[10px] font-bold text-blue-600 bg-blue-50 border border-blue-100 rounded hover:bg-blue-100 transition flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={10} />
                    Copiar Datos del Cliente
                  </button>
                )}
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Teléfono de Envío *</label>
                  <input
                    type="text"
                    autoFocus
                    value={deliveryPhone}
                    onChange={(e) => {
                      setDeliveryPhone(e.target.value);
                      if (deliveryModalError) setDeliveryModalError(null);
                    }}
                    placeholder="Ej: +505 8888-0000"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Dirección de Envío *</label>
                  <textarea
                    rows={3}
                    value={deliveryAddress}
                    onChange={(e) => {
                      setDeliveryAddress(e.target.value);
                      if (deliveryModalError) setDeliveryModalError(null);
                    }}
                    placeholder="Escriba la dirección exacta de entrega..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700 resize-none font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Notas de Envío (Opcional)</label>
                  <textarea
                    rows={2}
                    value={deliveryNotes}
                    onChange={(e) => setDeliveryNotes(e.target.value)}
                    placeholder="Instrucciones adicionales para la entrega..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-700 resize-none"
                  />
                </div>
              </div>

              <div className="flex gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    if (!deliveryAddress.trim() || !deliveryPhone.trim()) {
                      setIsDelivery(false);
                    }
                    setDeliveryModalError(null);
                    setShowDeliveryModal(false);
                  }}
                  className="flex-1 py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition cursor-pointer text-center"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!deliveryPhone.trim() || !deliveryAddress.trim()) {
                      setDeliveryModalError('Debe ingresar el número de teléfono y la dirección de envío para imprimirlos en el ticket.');
                      return;
                    }
                    setDeliveryModalError(null);
                    setIsDelivery(true);
                    setShowDeliveryModal(false);
                  }}
                  className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer text-center"
                >
                  Guardar y Confirmar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmConfig}
        onCancel={() => setConfirmConfig(null)}
        onConfirm={() => {
          if (!confirmConfig) return;
          confirmConfig.onConfirm();
          setConfirmConfig(null);
        }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        confirmLabel={confirmConfig?.confirmLabel || 'Confirmar'}
        variant={confirmConfig?.variant || 'warning'}
      />
    </div>
  );
}

// Icon symbol for adding user
function UserCircleAddSymbol() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-user-cog">
      <circle cx="18" cy="15" r="3"/>
      <path d="M16 21H22"/>
      <path d="M19 18V24"/>
      <path d="M14 15a7 7 0 0 0-7-7h2a7 7 0 0 0 7 7"/>
      <circle cx="9" cy="4" r="4"/>
    </svg>
  );
}
