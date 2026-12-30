import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  ShoppingBag, 
  Package, 
  Users, 
  Truck, 
  ArrowUpRight, 
  ArrowDownLeft, 
  DollarSign, 
  Briefcase,
  FileSpreadsheet,
  Landmark,
  BookOpen,
  TrendingUp,
  Calculator,
  BarChart3,
  ShieldCheck,
  Database,
  Sliders,
  Search,
  Command,
  ChevronRight,
  X,
  Building2,
  LayoutDashboard,
  Bell,
  AlertTriangle,
  AlertCircle,
  CheckCheck,
  FileWarning,
  PackageX,
  Info,
  BellRing,
  BellOff,
  Send,
  RefreshCw,
  Menu,
  Gift,
  Layers,
  Sparkles,
  Globe,
  FileText
} from 'lucide-react';
import type { Invoice, Purchase, Product, PurchaseOrder } from '../types';
import {
  buildSystemNotifications,
  type NotificationCategory,
  type SystemNotification,
  type WebOrderNotificationInput
} from '../lib/notifications';
import { useFcmNotifications } from '../hooks/useFcmNotifications';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { siroApiFetch } from '../lib/siroApi';
import PWAInstallButton from './PWAInstallButton';

export type TabType = 
  | 'dashboard'
  | 'ventas' 
  | 'compras' 
  | 'gastos' 
  | 'clientes' 
  | 'proveedores' 
  | 'personal' 
  | 'cuentas_por_cobrar' 
  | 'cuentas_por_pagar' 
  | 'planilla' 
  | 'caja' 
  | 'banco' 
  | 'contabilidad' 
  | 'activos_fijos'
  | 'finanzas' 
  | 'tributos' 
  | 'reportes' 
  | 'auditoria' 
  | 'respaldos' 
  | 'parametros_generales'
  | 'usuarios'
  | 'pos' 
  | 'inventario' 
  | 'productos'
  | 'fichas_productos'
  | 'colecciones'
  | 'atributos'
  | 'siro_club'
  | 'catalogo_api'
  | 'cobrar' 
  | 'pagar' 
  | 'bancos';

interface ModuleItem {
  id: TabType;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  category: string;
  description: string;
  keywords: string[];
}

const ALL_MODULES: ModuleItem[] = [
  {
    id: 'dashboard',
    label: 'Panel Principal (Dashboard)',
    shortLabel: 'Panel Principal',
    icon: LayoutDashboard,
    category: 'General',
    description: 'Monitoreo ejecutivo de ventas, cuentas por cobrar, inventario y salud contable',
    keywords: ['dashboard', 'panel', 'inicio', 'resumen', 'kpi', 'metricas', 'graficos', 'principal']
  },
  {
    id: 'colecciones',
    label: 'Colecciones Visuales SIRO',
    shortLabel: 'Colecciones',
    icon: Layers,
    category: 'Catálogo SIRO',
    description: 'Editor visual de colecciones, ordenamiento drag-and-drop y publicación web',
    keywords: ['coleccion', 'visual', 'vitrina', 'portada', 'orden']
  },
  {
    id: 'atributos',
    label: 'Atributos y Categorías',
    shortLabel: 'Atributos',
    icon: Sliders,
    category: 'Catálogo SIRO',
    description: 'Campos dinámicos de producto (concentración, duración, etc.) y categorías',
    keywords: ['atributo', 'categoria', 'campo dinamico', 'personalizado']
  },
  {
    id: 'siro_club',
    label: 'Administrador SIRO CLUB',
    shortLabel: 'SIRO CLUB',
    icon: Gift,
    category: 'Fidelización SIRO',
    description: 'Generación de códigos SIRO-XXXX-XXXX, premios de ruleta, probabilidades 100% y canjes',
    keywords: ['siro club', 'ruleta', 'codigo', 'premio', 'probabilidad', 'canje', 'descuento']
  },
  {
    id: 'catalogo_api',
    label: 'API Catálogo Digital SIRO',
    shortLabel: 'API Catálogo',
    icon: Globe,
    category: 'Integración',
    description: 'Endpoints públicos v1 y WebSockets en vivo para catálogo digital externo',
    keywords: ['api', 'rest', 'websocket', 'catalogo digital', 'webhook']
  },
  {
    id: 'ventas',
    label: 'Ventas y Facturación',
    shortLabel: 'Ventas / POS',
    icon: ShoppingBag,
    category: 'Operaciones',
    description: 'Punto de venta POS, emisión de facturas con IVA 15% y retenciones 1% y 2%',
    keywords: ['pos', 'venta', 'factura', 'boleta', 'ticket', 'cajero', 'cobro', 'iva 15%']
  },
  {
    id: 'compras',
    label: 'Compras y Proveedores',
    shortLabel: 'Compras',
    icon: ShoppingBag,
    category: 'Operaciones',
    description: 'Registro de compras a proveedores con IVA 15% y retenciones 1% y 2%',
    keywords: ['compra', 'adquisicion', 'factura compra', 'retencion', 'proveedor', 'orden compra']
  },
  {
    id: 'gastos',
    label: 'Gastos Operativos',
    shortLabel: 'Gastos',
    icon: DollarSign,
    category: 'Operaciones',
    description: 'Control de egresos, centros de costos y categorías de gastos',
    keywords: ['gasto', 'egreso', 'centro de costo', 'categoria', 'presupuesto', 'servicio', 'viatico']
  },
  {
    id: 'inventario',
    label: 'Inventario, Productos y Fichas SIRO',
    shortLabel: 'Inventario',
    icon: Package,
    category: 'Operaciones',
    description: 'Módulo único: perfumes, ficha olfativa, fotos, publicación web, stock, kardex, conexión con la página web y validación de cupones/códigos',
    keywords: ['producto', 'perfume', 'ficha', 'olfativa', 'acordes', 'imagen', 'catalogo', 'publicado', 'borrador', 'stock', 'almacen', 'kardex', 'ajuste', 'cupon', 'codigo', 'siro club', 'pagina web', 'articulo']
  },
  {
    id: 'caja',
    label: 'Caja y Efectivo',
    shortLabel: 'Caja',
    icon: DollarSign,
    category: 'Efectivo',
    description: 'Arqueo de caja, apertura y cierre de turno, movimientos en efectivo',
    keywords: ['caja chica', 'arqueo', 'efectivo', 'cierre caja', 'turno', 'flujo efectivo']
  },
  {
    id: 'banco',
    label: 'Bancos y Cuentas',
    shortLabel: 'Bancos',
    icon: Landmark,
    category: 'Efectivo',
    description: 'Cuentas corrientes, transferencias, cheques y conciliación bancaria',
    keywords: ['banco', 'transferencia', 'deposito', 'cheque', 'conciliacion', 'moneda']
  },
  {
    id: 'cuentas_por_cobrar',
    label: 'Cuentas por Cobrar (Créditos)',
    shortLabel: 'Cobrar',
    icon: ArrowUpRight,
    category: 'Relaciones',
    description: 'Control de saldos de clientes, plazos, abonos y cobranzas pendientes',
    keywords: ['cobro', 'cartera', 'credito cliente', 'abono', 'vencimiento']
  },
  {
    id: 'cuentas_por_pagar',
    label: 'Cuentas por Pagar (Proveedores)',
    shortLabel: 'Pagar',
    icon: ArrowDownLeft,
    category: 'Relaciones',
    description: 'Obligaciones comerciales con proveedores, facturas a crédito y pagos',
    keywords: ['pago', 'proveedor', 'deuda comercial', 'credito proveedor', 'orden pago']
  },
  {
    id: 'clientes',
    label: 'Directorio de Clientes',
    shortLabel: 'Clientes',
    icon: Users,
    category: 'Relaciones',
    description: 'Registro de clientes, RUC/Cédula, límite de crédito e historial de compras',
    keywords: ['cliente', 'ruc', 'cedula', 'contacto', 'limite credito']
  },
  {
    id: 'proveedores',
    label: 'Directorio de Proveedores',
    shortLabel: 'Proveedores',
    icon: Truck,
    category: 'Relaciones',
    description: 'Registro de proveedores comerciales, datos fiscales y cuentas bancarias',
    keywords: ['proveedor', 'suministro', 'fabricante', 'distribuidor']
  },
  {
    id: 'personal',
    label: 'Colaboradores y Personal',
    shortLabel: 'Personal',
    icon: Briefcase,
    category: 'Relaciones',
    description: 'Fichas de empleados, cargos, salarios base y contratos laborales',
    keywords: ['empleado', 'trabajador', 'contrato', 'colaborador', 'salario']
  },
  {
    id: 'planilla',
    label: 'Planilla de Sueldos y Salarios',
    shortLabel: 'Planilla',
    icon: FileSpreadsheet,
    category: 'Operaciones',
    description: 'Cálculo de nómina, deducciones patronales e impuestos laborales',
    keywords: ['nomina', 'salario', 'inss', 'ir laboral', 'sueldo', 'deduccion']
  },
  {
    id: 'contabilidad',
    label: 'Contabilidad Simplificada',
    shortLabel: 'Contabilidad',
    icon: BookOpen,
    category: 'Contabilidad',
    description: 'Libro de Ingresos y Egresos por categorías simples (Cuota Fija)',
    keywords: ['ingresos', 'egresos', 'movimientos', 'categorias', 'cuota fija', 'libro', 'contabilidad']
  },
  {
    id: 'tributos',
    label: 'Tributos e Impuestos Fiscales',
    shortLabel: 'Tributos',
    icon: Calculator,
    category: 'Contabilidad',
    description: 'Liquidación de IVA 15%, Retenciones en la fuente 1% y 2%, reportes DGI/SRI',
    keywords: ['iva', 'retencion', 'impuesto', 'dgi', 'sri', 'fiscal', 'declaracion']
  },
  {
    id: 'reportes',
    label: 'Centro de Reportes y Estadísticas',
    shortLabel: 'Reportes',
    icon: BarChart3,
    category: 'Reportes',
    description: 'Informes gerenciales de ventas, compras, utilidades, inventario y exportación',
    keywords: ['reporte', 'estadistica', 'informe', 'grafico', 'pdf', 'excel', 'kpi']
  },
  {
    id: 'auditoria',
    label: 'Auditoría y Trazabilidad',
    shortLabel: 'Auditoría',
    icon: ShieldCheck,
    category: 'Sistema',
    description: 'Registro de auditoría forense, logs de operaciones y supervisión de accesos',
    keywords: ['auditoria', 'log', 'historial', 'seguridad', 'trazabilidad', 'quien hizo que']
  },
  {
    id: 'respaldos',
    label: 'Respaldos y Base de Datos',
    shortLabel: 'Respaldos',
    icon: Database,
    category: 'Sistema',
    description: 'Copias de seguridad JSON/SQLite, sincronización y restauración',
    keywords: ['backup', 'respaldo', 'copia seguridad', 'restaurar', 'exportar db']
  },
  {
    id: 'parametros_generales',
    label: 'Parámetros Generales de Empresa',
    shortLabel: 'Parámetros',
    icon: Sliders,
    category: 'Sistema',
    description: 'Configuración comercial, moneda principal, tasa de IVA y comprobantes',
    keywords: ['configuracion', 'empresa', 'moneda', 'ruc', 'tasa iva', 'parametros']
  },
  {
    id: 'usuarios',
    label: 'Usuarios y Accesos',
    shortLabel: 'Usuarios',
    icon: Users,
    category: 'Sistema',
    description: 'Gestión de usuarios del sistema, roles, permisos y contraseñas',
    keywords: ['usuario', 'rol', 'permiso', 'acceso', 'clave']
  }
];

interface TopCorporateBarProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  allowedTabs?: Set<TabType>;
  currentUserId?: string;
  invoices?: Invoice[];
  purchases?: Purchase[];
  products?: Product[];
  purchaseOrders?: PurchaseOrder[];
  onOpenMobileMenu?: () => void;
  mobileSidebarOpen?: boolean;
}

export default function TopCorporateBar({
  setActiveTab,
  allowedTabs,
  currentUserId,
  invoices = [],
  purchases = [],
  products = [],
  purchaseOrders = [],
  onOpenMobileMenu,
  mobileSidebarOpen = false
}: TopCorporateBarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [paletteIndex, setPaletteIndex] = useState(0);

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'todas' | NotificationCategory>('todas');
  const readStorageKey = `erp_read_notifications_${currentUserId || 'default'}`;

  const fcm = useFcmNotifications(currentUserId);
  const { lastEvent: siroLastEvent } = useSiroRealtime(['siro_club']);
  const [webOrders, setWebOrders] = useState<WebOrderNotificationInput[]>([]);
  const [orderToast, setOrderToast] = useState<{ id: string; text: string; detail: string } | null>(null);
  const seenOrderEventRef = useRef<string>('');

  const openWebOrdersPanel = () => {
    try {
      sessionStorage.setItem('siro_open_inventory_subtab', 'conexion_web');
    } catch {}
    setActiveTab('inventario');
    window.dispatchEvent(new CustomEvent('siro:open-web-orders'));
  };

  useEffect(() => {
    let cancelled = false;
    const fetchWebOrders = async () => {
      try {
        const res = await siroApiFetch<{ orders?: WebOrderNotificationInput[] }>(
          '/api/siro/web-orders?limit=100'
        );
        if (!cancelled && Array.isArray(res?.orders)) {
          setWebOrders(res.orders);
        }
      } catch {
        // Silent when offline or user lacks permission
      }
    };
    void fetchWebOrders();
    const timer = window.setInterval(() => {
      void fetchWebOrders();
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentUserId]);

  useEffect(() => {
    if (!isNotificationsOpen) return;
    let cancelled = false;
    void siroApiFetch<{ orders?: WebOrderNotificationInput[] }>('/api/siro/web-orders?limit=100')
      .then((res) => {
        if (!cancelled && Array.isArray(res?.orders)) {
          setWebOrders(res.orders);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isNotificationsOpen]);

  useEffect(() => {
    if (!siroLastEvent) return;
    const action = siroLastEvent.action;
    if (
      action !== 'web_order_created' &&
      action !== 'web_order_confirmed' &&
      action !== 'web_order_cancelled'
    ) {
      return;
    }
    const eventKey = `${siroLastEvent.ts || ''}|${siroLastEvent.action}|${siroLastEvent.id || ''}`;
    if (seenOrderEventRef.current === eventKey) return;
    seenOrderEventRef.current = eventKey;

    void siroApiFetch<{ orders?: WebOrderNotificationInput[] }>('/api/siro/web-orders?limit=100')
      .then((res) => {
        if (Array.isArray(res?.orders)) {
          setWebOrders(res.orders);
          if (action === 'web_order_created') {
            const matched = res.orders.find((o) => o.id === siroLastEvent.id);
            setOrderToast({
              id: eventKey,
              text: 'Nueva solicitud de compra registrada',
              detail: matched
                ? `${matched.channel === 'whatsapp' ? 'WhatsApp' : 'Web'} · ${matched.customerName} · $${Number(matched.total || 0).toFixed(2)}`
                : `Revisa Pedidos Web y Cupones (${siroLastEvent.summary || 'nuevo intento de venta'})`,
            });
          }
        }
      })
      .catch(() => {});
  }, [siroLastEvent]);

  useEffect(() => {
    if (!orderToast) return;
    const t = window.setTimeout(() => {
      setOrderToast((prev) => (prev?.id === orderToast.id ? null : prev));
    }, 9000);
    return () => window.clearTimeout(t);
  }, [orderToast]);

  const [readIds, setReadIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(readStorageKey);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(readStorageKey);
      const parsed = saved ? JSON.parse(saved) : [];
      setReadIds(Array.isArray(parsed) ? parsed : []);
    } catch {
      setReadIds([]);
    }
  }, [readStorageKey]);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  // Keyboard shortcut listener (Ctrl+K or Cmd+K to focus search input)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsNotificationsOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setIsSearchFocused(true);
        return;
      }

      if (e.key === 'Escape') {
        if (isNotificationsOpen) {
          setIsNotificationsOpen(false);
        }
        if (isSearchFocused) {
          setIsSearchFocused(false);
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchFocused, isNotificationsOpen]);

  // Click outside to close search results & notifications popover
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const notifications = useMemo(
    () =>
      buildSystemNotifications({
        invoices,
        purchases,
        products,
        purchaseOrders,
        webOrders,
        allowedTabs
      }),
    [invoices, purchases, products, purchaseOrders, webOrders, allowedTabs]
  );

  const readSet = useMemo(() => new Set(readIds), [readIds]);

  const unreadCount = useMemo(
    () => notifications.filter(n => !readSet.has(n.id)).length,
    [notifications, readSet]
  );

  const categoryCounts = useMemo(() => {
    return {
      todas: notifications.length,
      pedidos: notifications.filter(n => n.category === 'pedidos').length,
      facturas: notifications.filter(n => n.category === 'facturas').length,
      stock: notifications.filter(n => n.category === 'stock').length,
      sistema: notifications.filter(n => n.category === 'sistema').length
    };
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (notifFilter === 'todas') return notifications;
    return notifications.filter(n => n.category === notifFilter);
  }, [notifications, notifFilter]);

  const persistReadIds = (nextIds: string[]) => {
    const activeIds = new Set(notifications.map(n => n.id));
    const pruned = nextIds.filter(id => activeIds.has(id)).slice(-300);
    setReadIds(pruned);
    try {
      localStorage.setItem(readStorageKey, JSON.stringify(pruned));
    } catch {}
  };

  const handleNotificationClick = (notif: SystemNotification) => {
    if (!readSet.has(notif.id)) {
      persistReadIds([...readIds, notif.id]);
    }
    setIsNotificationsOpen(false);
    if (notif.kind === 'solicitud_compra_web') {
      openWebOrdersPanel();
      return;
    }
    setActiveTab(notif.targetTab);
  };

  const handleMarkAllRead = () => {
    persistReadIds(notifications.map(n => n.id));
  };

  // Filtered modules: ONLY returns results when query has words and user has permission!
  const filteredModules = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return ALL_MODULES.filter(m => {
      if (allowedTabs && !allowedTabs.has(m.id)) return false;
      return (
        m.label.toLowerCase().includes(query) ||
        m.shortLabel.toLowerCase().includes(query) ||
        m.category.toLowerCase().includes(query) ||
        m.description.toLowerCase().includes(query) ||
        m.keywords.some(k => k.toLowerCase().includes(query))
      );
    });
  }, [searchQuery, allowedTabs]);

  // Reset selection index when query changes
  useEffect(() => {
    setPaletteIndex(0);
  }, [searchQuery]);

  const handleSelectModule = (tabId: TabType) => {
    setActiveTab(tabId);
    setSearchQuery('');
    setIsSearchFocused(false);
    searchInputRef.current?.blur();
  };

  return (
    <header 
      aria-label="Barra Superior Corporativa"
      className="w-full max-w-full min-h-[54px] md:h-[52px] bg-slate-950 border-b border-slate-800/80 px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-30 shadow-xs select-none shrink-0"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      {/* Botón de Menú Móvil integrado en la barra única (evita doble header apilado) */}
      {onOpenMobileMenu && (
        <button
          type="button"
          onClick={() => {
            setIsSearchFocused(false);
            setIsNotificationsOpen(false);
            onOpenMobileMenu();
          }}
          aria-label={mobileSidebarOpen ? 'Cerrar menú de módulos' : 'Abrir menú de módulos'}
          aria-expanded={mobileSidebarOpen}
          className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 hover:text-white hover:border-slate-700 active:scale-95 transition cursor-pointer shrink-0"
        >
          {mobileSidebarOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      )}

      {/* Search Input with inline autocomplete (shows results ONLY when typing words) */}
      <div ref={searchContainerRef} className="flex-1 min-w-0 max-w-2xl relative">
        <div className="relative flex items-center">
          <Search 
            size={14} 
            className={`absolute left-3 pointer-events-none transition-colors ${
              isSearchFocused ? 'text-emerald-400' : 'text-slate-400'
            }`} 
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchFocused(true);
            }}
            onFocus={() => setIsSearchFocused(true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && filteredModules.length > 0) {
                e.preventDefault();
                setPaletteIndex(prev => Math.min(prev + 1, filteredModules.length - 1));
              } else if (e.key === 'ArrowUp' && filteredModules.length > 0) {
                e.preventDefault();
                setPaletteIndex(prev => Math.max(prev - 1, 0));
              } else if (e.key === 'Enter' && filteredModules.length > 0) {
                e.preventDefault();
                const target = filteredModules[paletteIndex];
                if (target) {
                  handleSelectModule(target.id);
                }
              } else if (e.key === 'Escape') {
                setIsSearchFocused(false);
                searchInputRef.current?.blur();
              }
            }}
            placeholder="Buscar módulo o reporte..."
            className={`w-full min-w-0 pl-9 pr-9 sm:pr-14 py-1.5 rounded-xl bg-slate-900/90 text-slate-100 placeholder-slate-400 text-xs transition-all duration-150 border focus:outline-none ${
              isSearchFocused
                ? 'border-emerald-500/60 ring-2 ring-emerald-500/20 bg-slate-900'
                : 'border-slate-800 hover:border-slate-700'
            }`}
          />
          <div className="absolute right-2 flex items-center gap-1.5">
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800 cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X size={13} />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono font-bold bg-slate-950 text-slate-400 rounded-md border border-slate-800 shadow-2xs">
                <Command size={10} /> K
              </kbd>
            )}
          </div>
        </div>

        {/* Floating Results: ONLY appears when user has typed words! */}
        {isSearchFocused && searchQuery.trim().length > 0 && (
          <div className="fixed sm:absolute top-[58px] sm:top-full left-2.5 right-2.5 sm:left-0 sm:right-0 sm:mt-2 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-50 max-h-[70dvh] sm:max-h-96 flex flex-col animate-in fade-in slide-in-from-top-1 duration-100">
            <div className="px-3 py-2 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between text-[11px] text-slate-400">
              <span>Resultados para: <strong className="text-emerald-400 font-mono">"{searchQuery}"</strong></span>
              <span className="text-[10px] text-slate-400">{filteredModules.length} encontrado(s)</span>
            </div>
            <div className="overflow-y-auto p-1.5 space-y-1">
              {filteredModules.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-xs">
                  No se encontraron módulos con el término "<span className="text-white font-mono">{searchQuery}</span>"
                </div>
              ) : (
                filteredModules.map((item, index) => {
                  const isSelected = index === paletteIndex;
                  const Icon = item.icon;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectModule(item.id);
                      }}
                      onMouseEnter={() => setPaletteIndex(index)}
                      className={`w-full flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition text-left ${
                        isSelected 
                          ? 'bg-emerald-950/70 text-white border border-emerald-500/40' 
                          : 'hover:bg-slate-800/60 text-slate-300 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                        }`}>
                          <Icon size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-white truncate">{item.label}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">
                              {item.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">{item.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-3">
                        <ChevronRight size={14} className={isSelected ? 'text-emerald-400' : 'text-slate-400'} />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
            <div className="px-3 py-1.5 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>↑↓ navegar • [Enter] abrir</span>
              <span className="text-emerald-400">{filteredModules.length} coincidencia(s)</span>
            </div>
          </div>
        )}
      </div>

      {/* Acciones derechas: Instalación PWA + Campanita de Notificaciones */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <PWAInstallButton />
        <div ref={notifContainerRef} className="relative flex items-center shrink-0">
        <button
          type="button"
          onClick={() => {
            setIsSearchFocused(false);
            setIsNotificationsOpen(prev => !prev);
          }}
          className={`relative inline-flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-xl border transition cursor-pointer shrink-0 ${
            isNotificationsOpen
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
          }`}
          title="Notificaciones del sistema"
          aria-label={
            unreadCount > 0
              ? `Notificaciones del sistema, ${unreadCount} sin leer`
              : 'Notificaciones del sistema'
          }
          aria-expanded={isNotificationsOpen}
          aria-haspopup="dialog"
        >
          <Bell size={16} className={unreadCount > 0 ? 'text-amber-400' : 'text-slate-300'} />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center border border-slate-950 shadow-xs">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {isNotificationsOpen && (
          <div
            role="dialog"
            aria-label="Centro de notificaciones"
            className="fixed sm:absolute top-[58px] sm:top-full left-2.5 right-2.5 sm:left-auto sm:right-0 sm:mt-2 sm:w-[420px] max-h-[78dvh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-50 flex flex-col animate-in fade-in slide-in-from-top-1 duration-100"
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold text-white tracking-tight">Notificaciones</h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {unreadCount > 0 ? `${unreadCount} sin leer` : 'Al día'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                  Solicitudes WhatsApp/Web, vencimientos, stock mínimo y alertas
                </p>
              </div>

              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-400 text-[11px] font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <CheckCheck size={13} />
                  <span>Marcar leídas</span>
                </button>
              )}
            </div>

            {/* Control de Notificaciones Push en Segundo Plano (Firebase Cloud Messaging) */}
            <div className="px-4 py-2.5 border-b border-slate-800/80 bg-slate-900/95 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      !fcm.supported
                        ? 'bg-slate-600'
                        : fcm.permission === 'denied'
                          ? 'bg-rose-500'
                          : fcm.isSubscribed
                            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                            : 'bg-amber-400'
                    }`}
                  />
                  <span className="text-[11px] font-semibold text-slate-200 truncate">
                    {!fcm.supported
                      ? 'Push FCM no disponible en modo local'
                      : fcm.permission === 'denied'
                        ? 'Permiso Push bloqueado en navegador'
                        : fcm.isSubscribed
                          ? 'Alertas Push FCM activas'
                          : fcm.vapidConfigured
                            ? 'Alertas Push en segundo plano (FCM)'
                            : 'Push FCM listo (requiere VAPID Key)'}
                  </span>
                </div>

                {fcm.supported && fcm.permission !== 'denied' && (
                  fcm.isSubscribed ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={fcm.isBusy}
                        onClick={() => void fcm.sendTestPush()}
                        title="Enviar alerta de prueba al dispositivo"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        <Send size={11} />
                        <span>Probar</span>
                      </button>
                      <button
                        type="button"
                        disabled={fcm.isBusy}
                        onClick={() => void fcm.triggerScan()}
                        title="Escanear vencimientos e inventario bajo ahora"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[10px] font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={11} className={fcm.isBusy ? 'animate-spin' : ''} />
                        <span>Escanear</span>
                      </button>
                      <button
                        type="button"
                        disabled={fcm.isBusy}
                        onClick={() => void fcm.disablePush()}
                        title="Desactivar alertas push en este dispositivo"
                        className="p-1 rounded-lg bg-slate-800/80 hover:bg-rose-950/80 text-slate-400 hover:text-rose-300 transition cursor-pointer disabled:opacity-50"
                        aria-label="Desactivar notificaciones push"
                      >
                        <BellOff size={12} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={fcm.isBusy}
                      onClick={() => void fcm.enablePush()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <BellRing size={12} />
                      <span>{fcm.isBusy ? 'Activando...' : 'Activar Push'}</span>
                    </button>
                  )
                )}
              </div>

              {fcm.supported && fcm.isSubscribed && (
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-slate-400">Canales FCM:</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void fcm.toggleCategory('facturas')}
                      className={`px-2 py-0.5 rounded border font-semibold transition cursor-pointer ${
                        fcm.categories.includes('facturas')
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      Vencimientos
                    </button>
                    <button
                      type="button"
                      onClick={() => void fcm.toggleCategory('stock')}
                      className={`px-2 py-0.5 rounded border font-semibold transition cursor-pointer ${
                        fcm.categories.includes('stock')
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      Inventario Bajo
                    </button>
                  </div>
                </div>
              )}

              {fcm.feedback && (
                <div
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] border ${
                    fcm.feedback.type === 'ok'
                      ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300'
                      : fcm.feedback.type === 'error'
                        ? 'bg-rose-950/60 border-rose-500/30 text-rose-300'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300'
                  }`}
                >
                  <span className="leading-snug">{fcm.feedback.message}</span>
                  <button
                    type="button"
                    onClick={fcm.clearFeedback}
                    className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                    aria-label="Cerrar mensaje"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
            </div>

            {/* Category Filter Tabs */}
            <div className="px-3 py-2 border-b border-slate-800/80 bg-slate-950/40 flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'todas', label: 'Todas', count: categoryCounts.todas },
                  { id: 'pedidos', label: 'Pedidos', count: categoryCounts.pedidos },
                  { id: 'facturas', label: 'Facturas', count: categoryCounts.facturas },
                  { id: 'stock', label: 'Stock', count: categoryCounts.stock },
                  { id: 'sistema', label: 'Operación', count: categoryCounts.sistema }
                ] as const
              ).map(tab => {
                const isSelected = notifFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotifFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer shrink-0 whitespace-nowrap border ${
                      isSelected
                        ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-900/80 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono tabular-nums text-[10px] opacity-80">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            {/* Notification Items */}
            <div className="overflow-y-auto max-h-[380px] divide-y divide-slate-800/70">
              {filteredNotifications.length === 0 ? (
                <div className="py-10 px-6 text-center">
                  <div className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/80 text-emerald-400 flex items-center justify-center mx-auto mb-2.5">
                    <Bell size={18} />
                  </div>
                  <p className="text-xs font-semibold text-slate-200">Sin alertas pendientes</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    No hay vencimientos próximos, productos en stock mínimo ni avisos en esta categoría.
                  </p>
                </div>
              ) : (
                filteredNotifications.map(notif => {
                  const isRead = readSet.has(notif.id);
                  const SeverityIcon =
                    notif.category === 'pedidos'
                      ? ShoppingBag
                      : notif.category === 'stock'
                        ? PackageX
                        : notif.severity === 'critical'
                          ? AlertCircle
                          : notif.category === 'facturas'
                            ? FileWarning
                            : notif.severity === 'warning'
                              ? AlertTriangle
                              : Info;

                  const iconColorClass =
                    notif.category === 'pedidos'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : notif.severity === 'critical'
                        ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                        : notif.severity === 'warning'
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : 'bg-sky-500/15 text-sky-400 border-sky-500/30';

                  const statusLabel =
                    notif.kind === 'solicitud_compra_web'
                      ? 'Solicitud'
                      : notif.kind === 'venta_vencida' || notif.kind === 'compra_vencida'
                        ? 'Vencida'
                        : notif.kind === 'venta_por_vencer' || notif.kind === 'compra_por_vencer'
                          ? 'Por vencer'
                          : notif.kind === 'stock_agotado'
                            ? 'Agotado'
                            : notif.kind === 'stock_minimo'
                              ? 'Stock mínimo'
                              : notif.severity === 'critical'
                                ? 'Urgente'
                                : 'Aviso';

                  const statusTextClass =
                    notif.severity === 'critical'
                      ? 'text-rose-400'
                      : notif.severity === 'warning'
                        ? 'text-amber-400'
                        : 'text-sky-400';

                  return (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => handleNotificationClick(notif)}
                      className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition cursor-pointer hover:bg-slate-800/70 ${
                        isRead ? 'opacity-70' : 'bg-slate-800/25'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${iconColorClass}`}>
                        <SeverityIcon size={15} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${statusTextClass}`}>
                            {statusLabel}
                          </span>
                          {notif.metric && (
                            <span className="text-[11px] font-mono font-bold tabular-nums text-white shrink-0">
                              {notif.metric}
                            </span>
                          )}
                        </div>

                        <p className="text-xs font-bold text-slate-100 truncate mt-0.5">
                          {notif.title}
                        </p>
                        <p className="text-[11px] text-slate-300 truncate">
                          {notif.subtitle}
                        </p>

                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <span className="text-[11px] text-slate-400 truncate">
                            {notif.detail}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400 shrink-0 whitespace-nowrap">
                            <span>{notif.targetLabel}</span>
                            <ChevronRight size={11} />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2 border-t border-slate-800 bg-slate-950/90 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
              <span>{filteredNotifications.length} alerta(s) mostrada(s)</span>
              <span>Total activas: {notifications.length}</span>
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Toast en primer plano al recibir Push FCM con la aplicación abierta */}
      {fcm.foregroundPush && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-4 z-50 sm:w-[360px] bg-slate-900 border border-emerald-500/40 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
            <BellRing size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white truncate">{fcm.foregroundPush.title}</p>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">{fcm.foregroundPush.body}</p>
            <div className="flex items-center gap-2 mt-2">
              {fcm.foregroundPush.targetTab && (
                <button
                  type="button"
                  onClick={() => {
                    const tab = fcm.foregroundPush?.targetTab as TabType | undefined;
                    fcm.dismissForegroundPush();
                    if (tab) setActiveTab(tab);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  <span>Ir al módulo</span>
                  <ChevronRight size={12} />
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={fcm.dismissForegroundPush}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Cerrar aviso push"
          >
            <X size={13} />
          </button>
        </div>
      )}
      {/* Toast en vivo cuando entra una nueva solicitud de compra por WhatsApp / Web */}
      {orderToast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-4 z-50 sm:w-[360px] bg-slate-900 border border-amber-500/40 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <ShoppingBag size={15} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white truncate">{orderToast.text}</p>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2">{orderToast.detail}</p>
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => {
                  setOrderToast(null);
                  openWebOrdersPanel();
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
              >
                <span>Revisar pedido</span>
                <ChevronRight size={12} />
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOrderToast(null)}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Cerrar aviso de pedido"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </header>
  );
}
