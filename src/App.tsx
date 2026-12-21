import React, { useState, useEffect, lazy, Suspense, useTransition, useMemo } from 'react';
import { 
  ShoppingBag, 
  Package, 
  Users, 
  Clock, 
  Menu, 
  X, 
  Truck, 
  ArrowUpRight, 
  ArrowDownLeft, 
  DollarSign, 
  Pin, 
  PinOff,
  Briefcase,
  FileSpreadsheet,
  Landmark,
  BookOpen,
  TrendingUp,
  Calculator,
  ShieldCheck,
  Building2,
  Lock,
  LogOut,
  Database,
  Sparkles,
  Layers,
  Gift,
  Globe,
  FileText
} from 'lucide-react';
import { Product, ProductTaxType, Client, Invoice, Supplier, Purchase, CreditDebitNote, PurchaseOrder, SystemUser } from './types';
import { 
  INITIAL_PRODUCTS, 
  INITIAL_CLIENTS, 
  INITIAL_CATEGORIES,
  INITIAL_SUPPLIERS,
  INITIAL_PURCHASES,
  INITIAL_PURCHASE_ORDERS,
  DEMO_PRODUCTS,
  DEMO_CLIENTS,
  DEMO_CATEGORIES,
  DEMO_SUPPLIERS,
  DEMO_PURCHASES,
  DEMO_PURCHASE_ORDERS,
  DEFAULT_GENERIC_CLIENT,
  ensureDefaultGenericClient
} from './initialData';

import { isRegimenSimplificado } from './utils/systemOptions';
import { dataIntegrityGuard } from './utils/dataIntegrityGuard';
import { validateClientDeletion, validateSupplierDeletion } from './utils/entityDeletionValidation';
// Retry helper for dynamic ESM chunk imports during transient network/dev-server restarts
function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  retries = 2,
  delayMs = 350
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

// Code-splitting dinámico para máxima fluidez y reducción drástica de solicitudes iniciales en móvil y PC
const VentasView = lazyWithRetry(() => import('./components/VentasView'));
const InventoryView = lazyWithRetry(() => import('./components/InventoryView'));
const ClientsView = lazyWithRetry(() => import('./components/ClientsView'));
const SuppliersView = lazyWithRetry(() => import('./components/SuppliersView'));
const PurchasesView = lazyWithRetry(() => import('./components/PurchasesView'));
const ReceivablesView = lazyWithRetry(() => import('./components/ReceivablesView'));
const PayablesView = lazyWithRetry(() => import('./components/PayablesView'));
const GastosView = lazyWithRetry(() => import('./components/GastosView'));
const PersonalView = lazyWithRetry(() => import('./components/PersonalView'));
const PlanillaView = lazyWithRetry(() => import('./components/PlanillaView'));
const CajaView = lazyWithRetry(() => import('./components/CajaView'));
const BancosView = lazyWithRetry(() => import('./components/BancosView'));
const ContabilidadView = lazyWithRetry(() => import('./components/ContabilidadView'));
const ActivosFijosView = lazyWithRetry(() => import('./components/ActivosFijosView'));
const FinanzasView = lazyWithRetry(() => import('./components/FinanzasView'));
const TributosView = lazyWithRetry(() => import('./components/TributosView'));
const AuditoriaView = lazyWithRetry(() => import('./components/AuditoriaView'));
const RespaldosView = lazyWithRetry(() => import('./components/RespaldosView'));
const ReportesView = lazyWithRetry(() => import('./components/ReportesView'));
const ParametrosGeneralesView = lazyWithRetry(() => import('./components/ParametrosGeneralesView'));
const UsuariosView = lazyWithRetry(() => import('./components/UsuariosView'));
const DashboardView = lazyWithRetry(() => import('./components/DashboardView'));
const SiroProductsView = lazyWithRetry(() => import('./components/SiroProductsView'));
const SiroCollectionsView = lazyWithRetry(() => import('./components/SiroCollectionsView'));
const SiroAttributesView = lazyWithRetry(() => import('./components/SiroAttributesView'));
const SiroClubView = lazyWithRetry(() => import('./components/SiroClubView'));
const SiroCatalogApiView = lazyWithRetry(() => import('./components/SiroCatalogApiView'));

function ModuleLoadingFallback() {
  return (
    <div className="flex-1 w-full flex flex-col p-3 sm:p-6 space-y-4 animate-pulse select-none gpu-smooth">
      <div className="flex items-center justify-between">
        <div className="h-7 bg-slate-200/80 rounded-xl w-40 sm:w-56"></div>
        <div className="h-7 bg-slate-200/60 rounded-xl w-24 sm:w-32"></div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="h-16 sm:h-20 bg-slate-200/60 rounded-xl"></div>
        <div className="h-16 sm:h-20 bg-slate-200/60 rounded-xl"></div>
        <div className="h-16 sm:h-20 bg-slate-200/60 rounded-xl"></div>
        <div className="h-16 sm:h-20 bg-slate-200/60 rounded-xl"></div>
      </div>
      <div className="h-64 sm:h-80 bg-slate-200/40 border border-slate-200/60 rounded-2xl w-full"></div>
    </div>
  );
}

interface ModuleErrorBoundaryProps {
  children: React.ReactNode;
  resetKey: string;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

const CHUNK_ERROR_PATTERN =
  /Cannot read properties of null \(reading 'use|Invalid hook call|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk/i;

async function clearCachesAndHardReload() {
  if (typeof window === 'undefined') return;
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => r.unregister())));
    }
  } catch {}
  window.location.reload();
}

class ModuleErrorBoundary extends React.Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  declare props: Readonly<ModuleErrorBoundaryProps>;
  declare setState: (
    next: Partial<ModuleErrorBoundaryState>
  ) => void;
  state: ModuleErrorBoundaryState = { hasError: false, message: '', isChunkError: false };

  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState {
    const msg = String(error?.message || 'Error al cargar el módulo.');
    return {
      hasError: true,
      message: msg,
      isChunkError: CHUNK_ERROR_PATTERN.test(msg),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ModuleErrorBoundary] Error capturado en módulo:', this.props.resetKey, error, info?.componentStack);
    const msg = String(error?.message || '');
    if (CHUNK_ERROR_PATTERN.test(msg) && typeof window !== 'undefined') {
      try {
        const lastReload = Number(sessionStorage.getItem('sigma_chunk_reload_at') || '0');
        if (Date.now() - lastReload > 15000) {
          sessionStorage.setItem('sigma_chunk_reload_at', String(Date.now()));
          void clearCachesAndHardReload();
        }
      } catch {}
    }
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '', isChunkError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-xs">
          <h2 className="text-base font-bold text-slate-900">
            {this.state.isChunkError
              ? 'Actualización de módulo requerida'
              : 'No se pudo cargar este módulo'}
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {this.state.isChunkError
              ? 'El servidor se actualizó mientras esta pestaña permanecía abierta. Recarga para sincronizar la versión activa del módulo.'
              : 'Ocurrió un inconveniente al renderizar los datos de este módulo. Puedes reintentar o recargar la aplicación.'}
          </p>
          {!this.state.isChunkError && this.state.message && (
            <p className="text-[11px] font-mono text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 mt-3 max-w-lg break-words">
              {this.state.message}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2">
            {!this.state.isChunkError && (
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '', isChunkError: false })}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                Reintentar
              </button>
            )}
            <button
              type="button"
              onClick={() => void clearCachesAndHardReload()}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Recargar ahora
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
import TopCorporateBar from './components/TopCorporateBar';
import PinLockScreen from './components/PinLockScreen';
import LoginView, { normalizeServerUserToSystemUser } from './components/LoginView';
import OfflineIndicator from './components/OfflineIndicator';
import { saveItemToCloud, getStorageMode, clearEntireCloudAndLocalDatabase } from './lib/storageService';
import { syncWorker } from './services/backgroundSyncWorker';
import { sqliteSyncEngine } from './services/sqliteSyncService';
import { accountingEngine } from './services/accountingEngine';
import { activosFijosService } from './services/activosFijosService';
import { inventoryCostingService } from './services/inventoryCostingService';
import { hoyLocal } from './utils/dateUtils';
import { hasActiveSession, setSessionAuthenticated, clearStoredAuthToken, authHeaders } from './utils/safeFetch';
import { notifyUserPermissionsChanged } from './hooks/useUserPermissions';
import { useSiroRealtime } from './hooks/useSiroRealtime';
import { hasUserFunctionPermission } from './lib/permissionsCatalog';
import { unsubscribeDeviceFromFcm } from './services/fcmClientService';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart3, Sliders, Zap, LayoutDashboard } from 'lucide-react';

type TabType = 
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

interface NavItem {
  id: TabType;
  label: string;
  icon: any;
  hasBadge?: boolean;
}

interface NavSection {
  key: string;
  title: string;
  items: NavItem[];
}

const NAVIGATION_SECTIONS: NavSection[] = [
  {
    key: 'general',
    title: '-inicio',
    items: [
      { id: 'dashboard', label: 'Panel Principal', icon: LayoutDashboard },
    ]
  },
  {
    key: 'catalogo_siro',
    title: '-catálogo siro',
    items: [
      { id: 'productos', label: 'Productos y Fichas', icon: Sparkles },
      { id: 'colecciones', label: 'Colecciones', icon: Layers },
      { id: 'atributos', label: 'Atributos & Categorías', icon: Sliders },
      { id: 'siro_club', label: 'SIRO CLUB', icon: Gift },
    ]
  },
  {
    key: 'operaciones',
    title: '-operaciones',
    items: [
      { id: 'ventas', label: 'Ventas', icon: ShoppingBag },
      { id: 'compras', label: 'Compras', icon: ShoppingBag },
      { id: 'gastos', label: 'Gastos', icon: DollarSign },
      { id: 'inventario', label: 'Inventario', icon: Package, hasBadge: true },
    ]
  },
  {
    key: 'relaciones',
    title: '-relaciones',
    items: [
      { id: 'clientes', label: 'Clientes', icon: Users },
      { id: 'proveedores', label: 'Proveedores', icon: Truck },
      { id: 'personal', label: 'Personal', icon: Briefcase },
    ]
  },
  {
    key: 'cartera',
    title: '-cartera',
    items: [
      { id: 'cuentas_por_cobrar', label: 'Cuentas por Cobrar', icon: ArrowUpRight },
      { id: 'cuentas_por_pagar', label: 'Cuentas por Pagar', icon: ArrowDownLeft },
      { id: 'planilla', label: 'Planilla', icon: FileSpreadsheet },
    ]
  },
  {
    key: 'efectivo',
    title: '-efectivo',
    items: [
      { id: 'caja', label: 'Caja', icon: DollarSign },
      { id: 'banco', label: 'Banco', icon: Landmark },
    ]
  },
  {
    key: 'administracion',
    title: '-administración',
    items: [
      { id: 'contabilidad', label: 'Contabilidad', icon: BookOpen },
      { id: 'tributos', label: 'Tributos', icon: Calculator },
      { id: 'reportes', label: 'Reportes', icon: BarChart3 },
    ]
  },
  {
    key: 'sistema',
    title: '-sistema',
    items: [
      { id: 'auditoria', label: 'Auditoría', icon: ShieldCheck },
      { id: 'respaldos', label: 'Respaldos', icon: Database },
      { id: 'catalogo_api', label: 'API Catálogo Digital', icon: Globe },
      { id: 'parametros_generales', label: 'Parámetros Generales', icon: Sliders },
      { id: 'usuarios', label: 'Usuarios', icon: Users },
    ]
  }
];

const ALL_VALID_TABS: TabType[] = [
  'dashboard', 'productos', 'fichas_productos', 'colecciones', 'atributos', 'siro_club', 'catalogo_api',
  'ventas', 'compras', 'gastos', 'clientes', 'proveedores',
  'personal', 'cuentas_por_cobrar', 'cuentas_por_pagar', 'planilla', 'caja',
  'banco', 'contabilidad', 'activos_fijos', 'finanzas', 'tributos', 'reportes',
  'auditoria', 'respaldos', 'parametros_generales', 'usuarios', 'pos',
  'inventario', 'cobrar', 'pagar', 'bancos'
];

function hasModuleFnAccess(user: SystemUser, prefix: string): boolean | null {
  const fnPerms = user.functionPermissions;
  if (!fnPerms || typeof fnPerms !== 'object') return null;
  const matchingKeys = Object.keys(fnPerms).filter(k => k.startsWith(`${prefix}.`));
  if (matchingKeys.length === 0) return null;
  return matchingKeys.some(k => Boolean(fnPerms[k]));
}

// Módulos ocultos temporalmente en V1 Cuota Fija (se conservan intactos para habilitarlos luego)
const HIDDEN_TABS = new Set<TabType>(['activos_fijos', 'finanzas']);

function canAccessTab(user: SystemUser | null, tab: TabType): boolean {
  if (!user) return false;
  if (HIDDEN_TABS.has(tab)) return false;
  if (user.username.toLowerCase() === 'admin' || user.role === 'Administrador') {
    return true;
  }
  if (tab === 'dashboard') {
    const fnAccess = hasModuleFnAccess(user, 'dashboard');
    return fnAccess === null ? true : fnAccess;
  }
  const p = user.permissions;
  const fnPerms = user.functionPermissions;

  if (fnPerms && typeof fnPerms === 'object' && Object.keys(fnPerms).length > 0) {
    switch (tab) {
      case 'ventas':
      case 'pos':
        return hasModuleFnAccess(user, 'ventas') ?? Boolean(p?.ventas);
      case 'compras':
        return hasModuleFnAccess(user, 'compras') ?? Boolean(p?.compras);
      case 'gastos':
        return hasModuleFnAccess(user, 'gastos') ?? Boolean(p?.finanzas || p?.compras);
      case 'inventario':
        return hasModuleFnAccess(user, 'inventario') ?? Boolean(p?.inventario);
      case 'productos':
        return hasModuleFnAccess(user, 'productos') ?? hasModuleFnAccess(user, 'inventario') ?? Boolean(p?.inventario);
      case 'fichas_productos':
        return hasModuleFnAccess(user, 'fichas_productos') ?? hasModuleFnAccess(user, 'productos') ?? hasModuleFnAccess(user, 'inventario') ?? Boolean(p?.inventario);
      case 'colecciones':
        return hasModuleFnAccess(user, 'colecciones') ?? hasModuleFnAccess(user, 'inventario') ?? Boolean(p?.inventario);
      case 'atributos':
        return hasModuleFnAccess(user, 'atributos') ?? hasModuleFnAccess(user, 'inventario') ?? Boolean(p?.inventario);
      case 'siro_club':
        return hasModuleFnAccess(user, 'siro_club') ?? Boolean(p?.ventas || p?.reportes);
      case 'catalogo_api':
        return hasModuleFnAccess(user, 'catalogo_api') ?? Boolean(fnPerms['sistema.parametros'] || p?.sistema);
      case 'clientes':
        return hasModuleFnAccess(user, 'clientes') ?? Boolean(p?.clientes || p?.ventas);
      case 'cuentas_por_cobrar':
      case 'cobrar':
        return hasModuleFnAccess(user, 'cuentas_por_cobrar') ?? Boolean(p?.clientes || p?.ventas);
      case 'proveedores':
        return hasModuleFnAccess(user, 'proveedores') ?? Boolean(p?.proveedores || p?.compras);
      case 'cuentas_por_pagar':
      case 'pagar':
        return hasModuleFnAccess(user, 'cuentas_por_pagar') ?? Boolean(p?.proveedores || p?.compras);
      case 'personal':
        return hasModuleFnAccess(user, 'personal') ?? Boolean(p?.finanzas || p?.sistema);
      case 'planilla':
        return hasModuleFnAccess(user, 'planilla') ?? Boolean(p?.finanzas || p?.sistema);
      case 'caja':
        return hasModuleFnAccess(user, 'caja') ?? Boolean(p?.caja);
      case 'banco':
      case 'bancos':
        return hasModuleFnAccess(user, 'banco') ?? Boolean(p?.finanzas);
      case 'contabilidad':
        return hasModuleFnAccess(user, 'contabilidad') ?? Boolean(p?.finanzas);
      case 'activos_fijos':
        return hasModuleFnAccess(user, 'activos_fijos') ?? Boolean(p?.finanzas);
      case 'finanzas':
        return hasModuleFnAccess(user, 'finanzas') ?? Boolean(p?.finanzas);
      case 'tributos':
        return hasModuleFnAccess(user, 'tributos') ?? Boolean(p?.reportes || p?.finanzas);
      case 'reportes':
        return hasModuleFnAccess(user, 'reportes') ?? Boolean(p?.reportes || p?.finanzas);
      case 'auditoria':
        return Boolean(fnPerms['sistema.auditoria']);
      case 'respaldos':
        return Boolean(fnPerms['sistema.respaldos'] || fnPerms['sistema.restaurar']);
      case 'parametros_generales':
        return Boolean(fnPerms['sistema.parametros']);
      case 'usuarios':
        return Boolean(fnPerms['sistema.usuarios']);
      default:
        return false;
    }
  }

  if (!p) return false;
  switch (tab) {
    case 'ventas':
    case 'pos':
      return Boolean(p.ventas);
    case 'compras':
      return Boolean(p.compras);
    case 'gastos':
      return Boolean(p.finanzas || p.compras);
    case 'inventario':
    case 'productos':
    case 'fichas_productos':
    case 'colecciones':
    case 'atributos':
      return Boolean(p.inventario);
    case 'siro_club':
      return Boolean(p.ventas || p.reportes);
    case 'catalogo_api':
      return Boolean(p.sistema);
    case 'clientes':
    case 'cuentas_por_cobrar':
    case 'cobrar':
      return Boolean(p.clientes || p.ventas);
    case 'proveedores':
    case 'cuentas_por_pagar':
    case 'pagar':
      return Boolean(p.proveedores || p.compras);
    case 'personal':
    case 'planilla':
      return Boolean(p.finanzas || p.sistema);
    case 'caja':
      return Boolean(p.caja);
    case 'banco':
    case 'bancos':
    case 'contabilidad':
    case 'activos_fijos':
    case 'finanzas':
      return Boolean(p.finanzas);
    case 'tributos':
    case 'reportes':
      return Boolean(p.reportes || p.finanzas);
    case 'auditoria':
    case 'respaldos':
    case 'parametros_generales':
    case 'usuarios':
      return Boolean(p.sistema);
    default:
      return false;
  }
}

export default function App() {
  // Authentication State
  const [authUser, setAuthUser] = useState<SystemUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [lockViewportScroll, setLockViewportScroll] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const validateSession = async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'same-origin'
        });
        if (!res.ok) {
          clearStoredAuthToken();
          try { localStorage.removeItem('erp_current_user'); } catch {}
          if (active) {
            setAuthUser(null);
            setAuthChecking(false);
          }
          return;
        }
        setSessionAuthenticated(true);
        const data = await res.json();
        const normalized = normalizeServerUserToSystemUser(data);
        try {
          localStorage.setItem('erp_current_user', JSON.stringify(normalized));
          const cachedUsersRaw = localStorage.getItem('erp_system_users');
          if (cachedUsersRaw) {
            const cachedList = JSON.parse(cachedUsersRaw);
            if (Array.isArray(cachedList)) {
              const filtered = cachedList.filter(
                (u: any) => u && u.id !== 'usr_conta_002' && u.id !== 'usr_caja_003'
              );
              if (filtered.length !== cachedList.length) {
                localStorage.setItem('erp_system_users', JSON.stringify(filtered));
              }
            }
          }
        } catch {}
        notifyUserPermissionsChanged();
        if (active) {
          setAuthUser(normalized);
          setAuthChecking(false);
        }
        syncWorker.forceSyncNow().then(() => syncWorker.pullAllWatchedNow()).catch(() => {});
        if (hasUserFunctionPermission(normalized, 'sistema.usuarios') || normalized.role === 'Administrador') {
          fetch('/api/users', { credentials: 'same-origin' })
            .then(r => (r.ok ? r.json() : null))
            .then(list => {
              if (Array.isArray(list)) {
                const synced = list.map(normalizeServerUserToSystemUser);
                try {
                  localStorage.setItem('erp_system_users', JSON.stringify(synced));
                } catch {}
              }
            })
            .catch(() => {});
        } else {
          try {
            localStorage.setItem('erp_system_users', JSON.stringify([normalized]));
          } catch {}
        }
      } catch {
        clearStoredAuthToken();
        try { localStorage.removeItem('erp_current_user'); } catch {}
        notifyUserPermissionsChanged();
        if (active) {
          setAuthUser(null);
          setAuthChecking(false);
        }
      }
    };

    validateSession();
    return () => {
      active = false;
    };
  }, []);

  // Navigation State - Inicio por defecto en el Panel Principal (Dashboard)
  const [activeTab, setActiveTab] = useState<TabType>('dashboard');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');
  const [isPendingTabSwitch, startTabTransition] = useTransition();

  const [isSimplifiedRegime, setIsSimplifiedRegime] = useState<boolean>(() => isRegimenSimplificado());

  useEffect(() => {
    const syncRegime = () => {
      setIsSimplifiedRegime(isRegimenSimplificado());
    };
    window.addEventListener('erp_settings_updated', syncRegime);
    window.addEventListener('storage', syncRegime);
    return () => {
      window.removeEventListener('erp_settings_updated', syncRegime);
      window.removeEventListener('storage', syncRegime);
    };
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    const loadSystemParams = async () => {
      try {
        const res = await fetch('/api/parametros-generales', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data || typeof data !== 'object') return;
        localStorage.setItem('erp_parametros_generales', JSON.stringify(data));
        accountingEngine.setParametrosContables(data);
        setIsSimplifiedRegime(isRegimenSimplificado(data));
        window.dispatchEvent(new Event('erp_settings_updated'));
      } catch {}
    };
    loadSystemParams();
    return () => { active = false; };
  }, [authUser]);

  const allowedTabs = useMemo(() => {
    const set = new Set<TabType>();
    ALL_VALID_TABS.forEach(tab => {
      if (isSimplifiedRegime && tab === 'tributos') {
        return;
      }
      if (canAccessTab(authUser, tab)) {
        set.add(tab);
      }
    });
    return set;
  }, [authUser, isSimplifiedRegime]);

  const authorizedSections = useMemo(() => {
    return NAVIGATION_SECTIONS.map(sec => ({
      ...sec,
      items: sec.items.filter(it => allowedTabs.has(it.id))
    })).filter(sec => sec.items.length > 0);
  }, [allowedTabs]);

  useEffect(() => {
    if (authUser && !allowedTabs.has(activeTab)) {
      const firstAllowed = authorizedSections[0]?.items[0]?.id;
      if (firstAllowed) {
        setActiveTab(firstAllowed);
      }
    }
  }, [authUser, allowedTabs, authorizedSections, activeTab]);

  // Enrutamiento profundo al pulsar notificaciones Push FCM (?tab=... o mensaje desde SW)
  useEffect(() => {
    if (!authUser || typeof window === 'undefined') return;

    try {
      const params = new URLSearchParams(window.location.search);
      const requestedTab = params.get('tab') as TabType | null;
      if (requestedTab && allowedTabs.has(requestedTab)) {
        setActiveTab(requestedTab);
        params.delete('tab');
        const nextQuery = params.toString();
        window.history.replaceState(null, '', nextQuery ? `?${nextQuery}` : window.location.pathname);
      }
    } catch {}

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && data.type === 'SIGMA_OPEN_TAB' && typeof data.targetTab === 'string') {
        const nextTab = data.targetTab as TabType;
        if (allowedTabs.has(nextTab)) {
          startTabTransition(() => {
            setActiveTab(nextTab);
          });
          setMobileSidebarOpen(false);
        }
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [authUser, allowedTabs]);

  // Optimización de cambio de pestaña no bloqueante para 60/120fps fluido en PC y móvil
  const handleTabChange = (newTab: TabType) => {
    if (authUser && !canAccessTab(authUser, newTab)) {
      return;
    }
    startTabTransition(() => {
      setActiveTab(newTab);
    });
    setMobileSidebarOpen(false);
  };

  // Filtrado reactivo de módulos para navegación instantánea en móviles
  const filteredMobileSections = useMemo(() => {
    if (!mobileSearchQuery.trim()) return authorizedSections;
    const q = mobileSearchQuery.trim().toLowerCase();
    return authorizedSections.map(sec => ({
      ...sec,
      items: sec.items.filter(it => it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q))
    })).filter(sec => sec.items.length > 0);
  }, [mobileSearchQuery, authorizedSections]);

  // Core App states
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [categories, setCategories] = useState<string[]>(INITIAL_CATEGORIES);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [creditDebitNotes, setCreditDebitNotes] = useState<CreditDebitNote[]>([]);

  // Lifted temporary sales and restoration requests
  const [temporarySales, setTemporarySales] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('pos_temporary_sales');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('pos_temporary_sales', JSON.stringify(temporarySales));
    } catch {}
  }, [temporarySales]);

  const [restoreSaleRequest, setRestoreSaleRequest] = useState<any | null>(null);

  // Bloqueo de Terminal por Inactividad y Seguridad Corporativa
  const [isSystemLocked, setIsSystemLocked] = useState<boolean>(false);

  useEffect(() => {
    // 30 minutos de inactividad disparan el bloqueo de seguridad corporativa
    const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
    let timerId: any;

    const resetInactivityTimer = () => {
      clearTimeout(timerId);
      timerId = setTimeout(() => {
        setIsSystemLocked(true);
      }, INACTIVITY_TIMEOUT_MS);
    };

    const userEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    userEvents.forEach(evt => window.addEventListener(evt, resetInactivityTimer, { passive: true }));

    return () => {
      clearTimeout(timerId);
      userEvents.forEach(evt => window.removeEventListener(evt, resetInactivityTimer));
    };
  }, []);


  // Retractable & Pinnable desktop sidebar state
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pos_sidebar_pinned') === 'true';
    } catch {
      return true; // Keep open by default for rich 15 module navigation
    }
  });

  const [sidebarHovered, setSidebarHovered] = useState<boolean>(false);

  const isSidebarExpanded = sidebarPinned || sidebarHovered;
  const sidebarCollapsed = !isSidebarExpanded;

  const togglePinSidebar = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSidebarPinned(prev => {
      const next = !prev;
      try {
        localStorage.setItem('pos_sidebar_pinned', String(next));
      } catch {}
      return next;
    });
  };

  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    // Verificación de inicio limpio absoluto: garantiza base de datos y caché vacías para iniciar de cero con datos reales
    const isCleanInit = localStorage.getItem('pos_system_clean_initialized_v8');
    if (!isCleanInit) {
      localStorage.setItem('pos_products', JSON.stringify([]));
      localStorage.setItem('pos_clients', JSON.stringify([DEFAULT_GENERIC_CLIENT]));
      localStorage.setItem('pos_suppliers', JSON.stringify([]));
      localStorage.setItem('pos_purchases', JSON.stringify([]));
      localStorage.setItem('pos_purchase_orders', JSON.stringify([]));
      localStorage.setItem('pos_invoices', JSON.stringify([]));
      localStorage.setItem('pos_credit_debit_notes', JSON.stringify([]));
      localStorage.setItem('pos_categories', JSON.stringify(['General']));
      localStorage.setItem('inv_movements', JSON.stringify([]));
      localStorage.setItem('inv_adjustments', JSON.stringify([]));
      localStorage.setItem('inv_subcategories', JSON.stringify([]));
      localStorage.setItem('pos_temporary_sales', JSON.stringify([]));
      localStorage.setItem('erp_personal_empleados', JSON.stringify([]));
      localStorage.setItem('erp_personal_departamentos', JSON.stringify([]));
      localStorage.setItem('erp_personal_puestos', JSON.stringify([]));
      localStorage.setItem('activos_fijos_erp_data', JSON.stringify([]));
      localStorage.setItem('activos_fijos_erp_corridas', JSON.stringify([]));
      localStorage.setItem('erp_gastos', JSON.stringify([]));
      localStorage.setItem('erp_centros_costos', JSON.stringify([]));
      localStorage.setItem('erp_categorias_gastos', JSON.stringify([]));
      localStorage.setItem('erp_planilla_asistencia', JSON.stringify([]));
      localStorage.setItem('erp_planilla_liquidaciones', JSON.stringify([]));
      localStorage.setItem('pos_system_clean_initialized_v8', 'true');
    }

    const storedProducts = localStorage.getItem('pos_products');
    const storedClients = localStorage.getItem('pos_clients');
    const storedInvoices = localStorage.getItem('pos_invoices');
    const storedCategories = localStorage.getItem('pos_categories');
    const storedSuppliers = localStorage.getItem('pos_suppliers');
    const storedPurchases = localStorage.getItem('pos_purchases');
    const storedPurchaseOrders = localStorage.getItem('pos_purchase_orders');
    const storedNotes = localStorage.getItem('pos_credit_debit_notes');

    if (storedProducts) {
      try { setProducts(JSON.parse(storedProducts)); } catch { setProducts([]); }
    } else {
      setProducts([]);
    }

    if (storedClients) {
      try {
        const parsedClients = JSON.parse(storedClients);
        const normalizedClients = ensureDefaultGenericClient(Array.isArray(parsedClients) ? parsedClients : []);
        setClients(normalizedClients);
        localStorage.setItem('pos_clients', JSON.stringify(normalizedClients));
      } catch {
        setClients([DEFAULT_GENERIC_CLIENT]);
        localStorage.setItem('pos_clients', JSON.stringify([DEFAULT_GENERIC_CLIENT]));
      }
    } else {
      setClients([DEFAULT_GENERIC_CLIENT]);
      localStorage.setItem('pos_clients', JSON.stringify([DEFAULT_GENERIC_CLIENT]));
    }

    if (storedInvoices) {
      try { setInvoices(JSON.parse(storedInvoices)); } catch { setInvoices([]); }
    } else {
      setInvoices([]);
    }

    if (storedCategories) {
      try { setCategories(JSON.parse(storedCategories)); } catch { setCategories(['General']); }
    } else {
      setCategories(['General']);
    }
    
    if (storedSuppliers) {
      try { setSuppliers(JSON.parse(storedSuppliers)); } catch { setSuppliers([]); }
    } else {
      setSuppliers([]);
    }

    if (storedPurchases) {
      try { setPurchases(JSON.parse(storedPurchases)); } catch { setPurchases([]); }
    } else {
      setPurchases([]);
    }

    if (storedPurchaseOrders) {
      try { setPurchaseOrders(JSON.parse(storedPurchaseOrders)); } catch { setPurchaseOrders([]); }
    } else {
      setPurchaseOrders([]);
    }

    if (storedNotes) {
      try { setCreditDebitNotes(JSON.parse(storedNotes)); } catch { setCreditDebitNotes([]); }
    } else {
      setCreditDebitNotes([]);
    }
  }, []);

  // Auditoría periódica de integridad referencial sobre localStorage (facturas, compras, productos e inventario)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__dataIntegrityGuard = dataIntegrityGuard;
    }
    dataIntegrityGuard.start(60_000, 3_000);
    return () => {
      dataIntegrityGuard.stop();
    };
  }, []);

  const handleAddCategory = (newCat: string) => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    if (categories.includes(trimmed)) return;
    const updated = [...categories, trimmed];
    setCategories(updated);
    localStorage.setItem('pos_categories', JSON.stringify(updated));
  };

  const updateProductsState = (updater: Product[] | ((prev: Product[]) => Product[])) => {
    setProducts(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_products', JSON.stringify(items));
      syncWorker.observeStateChange('productos', items);
      return items;
    });
  };

  const updateClientsState = (updater: Client[] | ((prev: Client[]) => Client[])) => {
    setClients(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_clients', JSON.stringify(items));
      syncWorker.observeStateChange('clientes', items);
      return items;
    });
  };

  const updateInvoicesState = (updater: Invoice[] | ((prev: Invoice[]) => Invoice[])) => {
    setInvoices(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_invoices', JSON.stringify(items));
      syncWorker.observeStateChange('ventas', items);
      return items;
    });
  };

  const updateSuppliersState = (updater: Supplier[] | ((prev: Supplier[]) => Supplier[])) => {
    setSuppliers(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_suppliers', JSON.stringify(items));
      syncWorker.observeStateChange('proveedores', items);
      return items;
    });
  };

  const updatePurchasesState = (updater: Purchase[] | ((prev: Purchase[]) => Purchase[])) => {
    setPurchases(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_purchases', JSON.stringify(items));
      syncWorker.observeStateChange('compras', items);
      return items;
    });
  };

  const updatePurchaseOrdersState = (items: PurchaseOrder[]) => {
    setPurchaseOrders(items);
    localStorage.setItem('pos_purchase_orders', JSON.stringify(items));
    syncWorker.observeStateChange('ordenes_compra', items);
  };

  const updateCreditDebitNotesState = (updater: CreditDebitNote[] | ((prev: CreditDebitNote[]) => CreditDebitNote[])) => {
    setCreditDebitNotes(prev => {
      const items = typeof updater === 'function' ? updater(prev) : updater;
      localStorage.setItem('pos_credit_debit_notes', JSON.stringify(items));
      syncWorker.observeStateChange('notas_credito_debito', items);
      return items;
    });
  };

  // Observador de consistencia bidireccional en segundo plano (Firestore <-> Local)
  useEffect(() => {
    // Inicializar motor de base de datos SQLite local en segundo plano sin ruido visual
    sqliteSyncEngine.init().catch(() => {});

    // Inicializar snapshots para detección de deltas
    syncWorker.observeStateChange('productos', products);
    syncWorker.observeStateChange('clientes', clients);
    syncWorker.observeStateChange('ventas', invoices);
    syncWorker.observeStateChange('proveedores', suppliers);
    syncWorker.observeStateChange('compras', purchases);
    syncWorker.observeStateChange('ordenes_compra', purchaseOrders);
    syncWorker.observeStateChange('notas_credito_debito', creditDebitNotes);

    const handleGlobalInvMovements = (e: Event) => {
      try {
        const customEvt = e as CustomEvent<any[]>;
        const list = Array.isArray(customEvt.detail)
          ? customEvt.detail
          : JSON.parse(localStorage.getItem('inv_movements') || '[]');
        if (Array.isArray(list)) {
          syncWorker.observeStateChange('movimientos_inventario', list);
        }
      } catch {}
    };
    window.addEventListener('inv-movements-updated', handleGlobalInvMovements);

    const getNaturalDedupKey = (collectionName: string, item: any): string | null => {
      if (!item || typeof item !== 'object') return null;
      const norm = (v: any) => String(v ?? '').trim().toLowerCase();
      switch (collectionName) {
        case 'productos': {
          const code = norm(item.code || item.codigo);
          return code ? `prod:${code}` : null;
        }
        case 'ventas': {
          const num = norm(item.number || item.numeroFactura);
          return num ? `venta:${num}` : null;
        }
        case 'compras': {
          const num = norm(item.number || item.numeroFactura);
          const prov = norm(item.supplier?.name || item.proveedorNombre);
          return num ? `compra:${num}|${prov}` : null;
        }
        case 'ordenes_compra': {
          const num = norm(item.number || item.numeroOrden);
          return num ? `oc:${num}` : null;
        }
        case 'notas_credito_debito': {
          const num = norm(item.number || item.numero);
          return num ? `nc:${num}` : null;
        }
        case 'clientes':
        case 'proveedores': {
          const ruc = norm(item.ruc || item.rucDni || item.taxId);
          if (!ruc || ruc === '00000000' || ruc === '000-000000-0000a' || ruc === 'cf' || ruc === 'c/f' || ruc === 'n/a' || ruc === 's/n') {
            return null;
          }
          return `${collectionName}:${ruc}`;
        }
        case 'movimientos_financieros': {
          const mod = norm(item.moduloOrigen || item.modulo);
          const ref = norm(item.referenciaId);
          const est = norm(item.estado || 'activo');
          if (!ref || !mod || mod === 'manual' || mod === 'operacion' || est !== 'activo') return null;
          return `mf:${mod}|${ref}`;
        }
        default:
          return null;
      }
    };

    // Reconciliación autoritativa desde PostgreSQL / Supabase (Fuente Única de Verdad):
    // Las filas eliminadas o editadas directamente en Supabase se reflejan de inmediato en la app,
    // preservando únicamente mutaciones locales aún pendientes en la cola offline y evitando duplicados por clave de negocio.
    const reconcileWithServer = <T extends { id: string | number }>(
      collectionName: string,
      prevItems: T[],
      remoteItems: any[]
    ): T[] => {
      const pendingUpserts = syncWorker.getPendingDocIds(collectionName);
      const pendingDeletes = syncWorker.getPendingDeleteIds(collectionName);
      const prevById = new Map<string, T>(prevItems.map(item => [String(item.id), item]));
      const reconciledMap = new Map<string, T>();
      const seenNaturalKeys = new Map<string, string>();

      for (const r of remoteItems) {
        if (!r || !r.id) continue;
        const id = String(r.id);
        if (pendingDeletes.has(id)) continue;
        const nk = getNaturalDedupKey(collectionName, r);
        if (nk && seenNaturalKeys.has(nk)) {
          continue;
        }
        if (nk) seenNaturalKeys.set(nk, id);
        reconciledMap.set(id, r as T);
      }

      // Mantener únicamente registros locales creados/editados sin conexión que todavía están en cola
      for (const pendingId of pendingUpserts) {
        const localItem = prevById.get(pendingId);
        if (localItem) {
          const nk = getNaturalDedupKey(collectionName, localItem);
          if (nk && seenNaturalKeys.has(nk)) {
            const existingRemoteId = seenNaturalKeys.get(nk)!;
            if (existingRemoteId !== pendingId) {
              reconciledMap.delete(existingRemoteId);
            }
          }
          if (nk) seenNaturalKeys.set(nk, pendingId);
          reconciledMap.set(pendingId, localItem);
        }
      }

      return Array.from(reconciledMap.values());
    };

    const unsubscribeRemote = syncWorker.subscribeRemoteUpdates((collectionName, remoteItems) => {
      if (getStorageMode() === 'local') return;

      if (collectionName === 'productos') {
        setProducts(prev => {
          const next = reconcileWithServer<Product>('productos', prev, remoteItems);
          localStorage.setItem('pos_products', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('productos', next);
          return next;
        });
      } else if (collectionName === 'clientes') {
        setClients(prev => {
          const reconciled = reconcileWithServer<Client>('clientes', prev, remoteItems);
          const next = ensureDefaultGenericClient(reconciled);
          localStorage.setItem('pos_clients', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('clientes', next);
          return next;
        });
      } else if (collectionName === 'ventas') {
        setInvoices(prev => {
          const next = reconcileWithServer<Invoice>('ventas', prev, remoteItems);
          localStorage.setItem('pos_invoices', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('ventas', next);
          return next;
        });
      } else if (collectionName === 'proveedores') {
        setSuppliers(prev => {
          const next = reconcileWithServer<Supplier>('proveedores', prev, remoteItems);
          localStorage.setItem('pos_suppliers', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('proveedores', next);
          return next;
        });
      } else if (collectionName === 'compras') {
        setPurchases(prev => {
          const next = reconcileWithServer<Purchase>('compras', prev, remoteItems);
          localStorage.setItem('pos_purchases', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('compras', next);
          return next;
        });
      } else if (collectionName === 'ordenes_compra') {
        setPurchaseOrders(prev => {
          const next = reconcileWithServer<PurchaseOrder>('ordenes_compra', prev, remoteItems);
          localStorage.setItem('pos_purchase_orders', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('ordenes_compra', next);
          return next;
        });
      } else if (collectionName === 'notas_credito_debito') {
        setCreditDebitNotes(prev => {
          const next = reconcileWithServer<CreditDebitNote>('notas_credito_debito', prev, remoteItems);
          localStorage.setItem('pos_credit_debit_notes', JSON.stringify(next));
          syncWorker.syncSnapshotFromRemote('notas_credito_debito', next);
          return next;
        });
      } else if (collectionName === 'movimientos_financieros') {
        const next = reconcileWithServer<any>(
          'movimientos_financieros',
          accountingEngine.getMovimientos({ incluirAnulados: true }),
          remoteItems
        );
        accountingEngine.applyRemoteMovimientos(next);
        syncWorker.syncSnapshotFromRemote(
          'movimientos_financieros',
          accountingEngine.getMovimientos({ incluirAnulados: true })
        );
      } else if (collectionName === 'categorias_financieras') {
        const next = reconcileWithServer<any>(
          'categorias_financieras',
          accountingEngine.getCategorias(),
          remoteItems
        );
        accountingEngine.applyRemoteCategorias(next);
        syncWorker.syncSnapshotFromRemote('categorias_financieras', accountingEngine.getCategorias());
      } else if (collectionName === 'periodos_contables') {
        const normalizePeriodos = (items: any[]) =>
          items.map(p => ({ ...p, id: p.id ?? p.periodo }));
        const next = reconcileWithServer<any>(
          'periodos_contables',
          normalizePeriodos(accountingEngine.getPeriodos()),
          normalizePeriodos(remoteItems)
        );
        accountingEngine.applyRemotePeriodos(next);
        syncWorker.syncSnapshotFromRemote('periodos_contables', normalizePeriodos(accountingEngine.getPeriodos()));
      }
    });

    // Conectar Libro de Operaciones (Contabilidad Simplificada) con Supabase en tiempo real
    const normalizePeriodosForSync = (items: any[]) =>
      items.map(p => ({ ...p, id: p.id ?? p.periodo }));
    syncWorker.observeStateChange(
      'movimientos_financieros',
      accountingEngine.getMovimientos({ incluirAnulados: true })
    );
    syncWorker.observeStateChange('categorias_financieras', accountingEngine.getCategorias());
    syncWorker.observeStateChange('periodos_contables', normalizePeriodosForSync(accountingEngine.getPeriodos()));
    accountingEngine.setSyncObserver(({ movimientos, categorias, periodos }) => {
      syncWorker.observeStateChange('movimientos_financieros', movimientos);
      syncWorker.observeStateChange('categorias_financieras', categorias);
      syncWorker.observeStateChange('periodos_contables', normalizePeriodosForSync(periodos));
    });

    // Iniciar monitores en segundo plano
    syncWorker.watchRemoteCollection('productos');
    syncWorker.watchRemoteCollection('clientes');
    syncWorker.watchRemoteCollection('ventas');
    syncWorker.watchRemoteCollection('proveedores');
    syncWorker.watchRemoteCollection('compras');
    syncWorker.watchRemoteCollection('ordenes_compra');
    syncWorker.watchRemoteCollection('notas_credito_debito');
    syncWorker.watchRemoteCollection('movimientos_financieros');
    syncWorker.watchRemoteCollection('categorias_financieras');
    syncWorker.watchRemoteCollection('periodos_contables');

    return () => {
      window.removeEventListener('inv-movements-updated', handleGlobalInvMovements);
      accountingEngine.setSyncObserver(null);
      unsubscribeRemote();
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useSiroRealtime(['products', 'inventory', 'sales', 'returns'], () => {
    if (authUser && getStorageMode() !== 'local') {
      void syncWorker.pullAllWatchedNow();
    }
  });

  const denyPermission = (actionLabel: string) => {
    setAccountingBanner({
      message: `Acceso denegado: Su usuario no tiene permiso para ${actionLabel}.`,
      type: 'error'
    });
  };

  const handleAddProduct = (newProd: Product) => {
    if (!hasUserFunctionPermission(authUser, 'inventario.crear')) return denyPermission('crear productos');
    updateProductsState(prev => [...prev, newProd]);
  };
  const handleUpdateProduct = (updatedProd: Product) => {
    if (!hasUserFunctionPermission(authUser, 'inventario.crear') && !hasUserFunctionPermission(authUser, 'inventario.costos') && !hasUserFunctionPermission(authUser, 'inventario.ajustes')) {
      return denyPermission('editar productos');
    }
    updateProductsState(prev => prev.map(p => p.id === updatedProd.id ? updatedProd : p));
  };
  const handleDeleteProduct = (productId: string) => {
    if (!hasUserFunctionPermission(authUser, 'inventario.crear') && !hasUserFunctionPermission(authUser, 'productos.eliminar')) {
      return denyPermission('eliminar productos');
    }
    updateProductsState(prev => prev.filter(p => p.id !== productId));
  };
  const handleUpdateProductStock = (productId: string, newStock: number) => {
    if (
      !hasUserFunctionPermission(authUser, 'inventario.ajustes') &&
      !hasUserFunctionPermission(authUser, 'inventario.crear') &&
      !hasUserFunctionPermission(authUser, 'ventas.crear') &&
      !hasUserFunctionPermission(authUser, 'ventas.notas') &&
      !hasUserFunctionPermission(authUser, 'ventas.anular') &&
      !hasUserFunctionPermission(authUser, 'compras.crear') &&
      !hasUserFunctionPermission(authUser, 'compras.anular')
    ) {
      return denyPermission('ajustar existencias de inventario');
    }
    const safeStock = Math.max(0, Number(newStock || 0));
    updateProductsState(prev =>
      prev.map(p => {
        if (p.id !== productId) return p;
        const delta = safeStock - Number(p.stock || 0);
        let nextStockPorBodega = p.stockPorBodega;
        if (p.stockPorBodega && Object.keys(p.stockPorBodega).length > 0) {
          nextStockPorBodega = { ...p.stockPorBodega };
          const bodKey =
            (p.bodega && nextStockPorBodega[p.bodega] !== undefined ? p.bodega : undefined) ||
            Object.keys(nextStockPorBodega)[0];
          if (bodKey) {
            nextStockPorBodega[bodKey] = Math.max(0, Number(nextStockPorBodega[bodKey] || 0) + delta);
          }
        }
        return { ...p, stock: safeStock, stockPorBodega: nextStockPorBodega };
      })
    );
  };
  const handleUpdateProductsFromPurchase = (updates: Array<{
    productId: string;
    newStock: number;
    newCost?: number;
    newPrice?: number;
    newTaxRate?: number;
    newTaxType?: ProductTaxType;
  }>) => {
    if (
      !hasUserFunctionPermission(authUser, 'compras.crear') &&
      !hasUserFunctionPermission(authUser, 'inventario.ajustes') &&
      !hasUserFunctionPermission(authUser, 'inventario.crear') &&
      !hasUserFunctionPermission(authUser, 'inventario.costos')
    ) {
      return denyPermission('actualizar existencias, costos y precios desde compras');
    }
    const updateMap = new Map(updates.map(u => [u.productId, u]));
    updateProductsState(prev =>
      prev.map(p => {
        const u = updateMap.get(p.id);
        if (!u) return p;
        const safeStock = Math.max(0, Number(u.newStock || 0));
        const delta = safeStock - Number(p.stock || 0);
        let nextStockPorBodega = p.stockPorBodega;
        if (p.stockPorBodega && Object.keys(p.stockPorBodega).length > 0) {
          nextStockPorBodega = { ...p.stockPorBodega };
          const bodKey =
            (p.bodega && nextStockPorBodega[p.bodega] !== undefined ? p.bodega : undefined) ||
            Object.keys(nextStockPorBodega)[0];
          if (bodKey) {
            nextStockPorBodega[bodKey] = Math.max(0, Number(nextStockPorBodega[bodKey] || 0) + delta);
          }
        }
        return {
          ...p,
          stock: safeStock,
          stockPorBodega: nextStockPorBodega,
          cost: u.newCost !== undefined ? Number(u.newCost) : p.cost,
          price: u.newPrice !== undefined ? Number(u.newPrice) : p.price,
          taxRate: u.newTaxRate !== undefined ? Number(u.newTaxRate) : p.taxRate,
          taxType: u.newTaxType !== undefined ? u.newTaxType : p.taxType
        };
      })
    );
  };
  const handleImportProducts = (importedList: Product[]) => {
    if (!hasUserFunctionPermission(authUser, 'inventario.importar')) return denyPermission('importar catálogo de productos');
    updateProductsState(importedList);
  };

  const handleAddClient = (newCli: Client) => {
    if (!hasUserFunctionPermission(authUser, 'clientes.crear') && !hasUserFunctionPermission(authUser, 'ventas.crear')) {
      return denyPermission('registrar clientes');
    }
    updateClientsState(prev => [...prev, newCli]);
  };
  const handleUpdateClient = (updatedCli: Client) => {
    if (!hasUserFunctionPermission(authUser, 'clientes.crear') && !hasUserFunctionPermission(authUser, 'clientes.credito')) {
      return denyPermission('editar clientes');
    }
    const oldClient = clients.find(c => c.id === updatedCli.id);
    updateClientsState(prev => prev.map(c => c.id === updatedCli.id ? updatedCli : c));

    updateInvoicesState(prev =>
      prev.map(inv => {
        const hasDistinctRuc =
          oldClient?.ruc &&
          !['CF', 'C/F', '9999999999'].includes(oldClient.ruc.trim().toUpperCase()) &&
          !oldClient.ruc.startsWith('CF-');
        const isSame =
          (inv.client && inv.client.id === updatedCli.id) ||
          (oldClient && !inv.client?.id && inv.client?.name === oldClient.name) ||
          (hasDistinctRuc && inv.client && inv.client.ruc === oldClient!.ruc);
        if (isSame) {
          return {
            ...inv,
            client: updatedCli
          };
        }
        return inv;
      })
    );
  };
  const handleDeleteClient = (clientId: string) => {
    if (!hasUserFunctionPermission(authUser, 'clientes.eliminar')) return denyPermission('eliminar clientes');
    const targetClient = clients.find(c => c.id === clientId);
    const check = validateClientDeletion(targetClient, { invoices, creditDebitNotes });
    if (!check.canDelete) {
      setAccountingBanner({ message: check.summaryMessage, type: 'error' });
      return;
    }
    updateClientsState(prev => prev.filter(c => c.id !== clientId));
  };

  const [accountingBanner, setAccountingBanner] = useState<{ message: string; type: 'error' | 'success' | 'warning' } | null>(null);

  useEffect(() => {
    const handleAccountingError = (e: any) => {
      const msg = e.detail?.error || 'Error contable del servidor PostgreSQL';
      setAccountingBanner({
        message: `Error contable del servidor PostgreSQL: ${msg}`,
        type: 'error'
      });
    };
    window.addEventListener('accounting-error', handleAccountingError);
    return () => window.removeEventListener('accounting-error', handleAccountingError);
  }, []);

  const rollbackLocalAsiento = (entryId: string | number | undefined, _motivo: string) => {
    if (!entryId) return;
    try {
      accountingEngine.discardUncommittedMovement(entryId);
    } catch {}
  };

  const handleAddInvoice = async (newInvoice: Invoice) => {
    if (!hasUserFunctionPermission(authUser, 'ventas.crear')) {
      denyPermission('emitir facturas de venta');
      throw new Error('No tiene permiso para emitir facturas de venta.');
    }

    if (newInvoice.documentType === 'proforma') {
      updateInvoicesState([...invoices, newInvoice]);
      return;
    }

    // Validaciones previas estrictas ANTES de contabilizar o guardar: período, inventario físico y tesorería
    const invoiceDate = newInvoice.date ? (newInvoice.date.includes('T') ? newInvoice.date.split('T')[0] : newInvoice.date) : hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(invoiceDate)) {
      const msg = `No se puede registrar la factura ${newInvoice.number}: El período contable ${invoiceDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    // 1. Verificar inventario físico disponible (sumando cantidades por producto)
    const requestedByKey = new Map<string, { qty: number; name: string }>();
    for (const item of newInvoice.items || []) {
      const qty = Number(item.quantity || 0);
      if (qty <= 0) {
        const msg = `No se puede registrar la factura ${newInvoice.number}: La cantidad para "${item.name || item.code || 'producto'}" debe ser mayor a cero.`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
      const key = String(item.productId || item.code || '').trim();
      if (!key) continue;
      const prev = requestedByKey.get(key) || { qty: 0, name: item.name || key };
      requestedByKey.set(key, { qty: prev.qty + qty, name: item.name || prev.name });
    }

    for (const [key, req] of requestedByKey.entries()) {
      const liveProd = products.find(p => String(p.id) === key || String(p.code) === key);
      if (!liveProd) continue;
      const isService =
        String(liveProd.category || '').toLowerCase().includes('servicio') ||
        String(liveProd.name || '').toLowerCase().startsWith('servicio');
      if (!isService) {
        const disponible = Number(liveProd.stock || 0);
        const saldoResultante = disponible - req.qty;
        if (saldoResultante < 0) {
          const msg = `No se puede registrar la factura ${newInvoice.number}: Inventario insuficiente para "${liveProd.name}" (código ${liveProd.code}). Stock disponible: ${disponible}, solicitado: ${req.qty} (dejaría saldo negativo de ${saldoResultante}).`;
          setAccountingBanner({ message: msg, type: 'error' });
          throw new Error(msg);
        }
      }
    }

    // 2. Verificar suficiencia de efectivo en Caja para vuelto en transacciones en efectivo/divisas
    const paidUSD = Number((newInvoice as any).paidUSD || 0);
    const paidNIO = Number((newInvoice as any).paidNIO || 0);
    const changeAmt = Number(newInvoice.changeAmount || 0);
    const cajaCode = accountingEngine.getConfiguredAccountCode('caja', 'CAJA');
    if (changeAmt > 0 && paidUSD > 0) {
      const saldoCajaNIO = accountingEngine.getCuentaSaldo(cajaCode).saldoNeto;
      const usdEquivNIO = paidUSD * Number((newInvoice as any).exchangeRateUsed || 36.6243);
      const maxDisponibleVuelto = Math.max(0, saldoCajaNIO) + paidNIO + usdEquivNIO;
      if (changeAmt - maxDisponibleVuelto > 0.01) {
        const deficit = (changeAmt - maxDisponibleVuelto).toFixed(2);
        const msg = `No se puede registrar la factura ${newInvoice.number}: Saldo insuficiente en Caja para entregar vuelto de C$ ${changeAmt.toFixed(2)} (faltante C$ ${deficit}).`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
    }

    let invoiceToSave: Invoice = {
      ...newInvoice,
      accountingError: undefined
    };

    let createdEntryId: string | number | undefined;
    try {
      const entry = accountingEngine.autoAccountInvoice(invoiceToSave);
      if (!entry && Number(invoiceToSave.total || 0) > 0) {
        throw new Error('No se pudo generar el asiento contable para la factura.');
      }

      if (entry) {
        createdEntryId = entry.id;
        if (hasActiveSession()) {
          const idempKey = `idemp_ventas_${invoiceToSave.id}_${invoiceToSave.number || ''}`;
          const saleConcepto = `Venta Factura ${invoiceToSave.number} — ${invoiceToSave.client?.name || 'Cliente General'}`;
          const canonicalMov = accountingEngine
            .getMovimientos({ incluirAnulados: true })
            .find((m) => m.id === entry.id);
          const res = await fetch('/api/contabilidad/asientos', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({
              'Content-Type': 'application/json',
              'Idempotency-Key': idempKey
            }),
            body: JSON.stringify({
              id: entry.id,
              numeroAsiento: entry.numeroAsiento,
              modulo: 'VENTAS',
              fecha: invoiceToSave.date,
              concepto: saleConcepto,
              glosa: saleConcepto,
              referenciaId: invoiceToSave.id,
              monto: Number(canonicalMov?.monto ?? invoiceToSave.total ?? 0),
              moneda: 'NIO',
              movimiento: canonicalMov || undefined,
              documentoOrigen: { tipo: 'VENTA', doc: invoiceToSave }
            })
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `HTTP ${res.status}: Error al registrar la factura en el servidor`);
          }

          const confirmed = await res.json();
          invoiceToSave = {
            ...invoiceToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: confirmed.skipLedger ? entry.id : confirmed.id,
            numeroAsiento: confirmed.skipLedger ? entry.numeroAsiento : confirmed.numeroAsiento,
            accountingError: undefined
          };
        } else {
          invoiceToSave = {
            ...invoiceToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: entry.id,
            numeroAsiento: entry.numeroAsiento,
            accountingError: undefined
          };
        }
      } else {
        invoiceToSave = {
          ...invoiceToSave,
          accountingStatus: 'CONTABILIZADO',
          accountingError: undefined
        };
      }

      updateInvoicesState(prev => [...prev, invoiceToSave]);
    } catch (err: any) {
      if (createdEntryId) {
        rollbackLocalAsiento(createdEntryId, `Rollback automático factura ${newInvoice.number}: ${err?.message || 'Error'}`);
      }
      console.error('Error al registrar factura:', err);
      const reason = err?.message || 'Error al registrar la operación';
      const blockingMsg = reason.startsWith('No se puede registrar')
        ? reason
        : `No se puede registrar la factura ${newInvoice.number}: ${reason}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleRefundInvoice = async (invoiceId: string) => {
    if (!hasUserFunctionPermission(authUser, 'ventas.anular') && !hasUserFunctionPermission(authUser, 'ventas.notas')) {
      denyPermission('anular o reembolsar facturas');
      throw new Error('No tiene permiso para anular o reembolsar facturas.');
    }
    const target = invoices.find(inv => inv.id === invoiceId);
    if (!target) return;

    try {
      const entry = accountingEngine.autoAccountInvoiceAnnulment(target, {
        motivo: 'Anulación total de factura en período abierto',
        usuario: authUser?.nombre || authUser?.email || 'SISTEMA_VENTAS'
      });

      if (!entry && Number(target.total || 0) > 0) {
        throw new Error('No se pudo generar el asiento contable de anulación.');
      }

      updateInvoicesState(prev => prev.map(inv => inv.id === invoiceId ? { ...inv, status: 'anulada' as const, paymentStatus: 'anulada' as any, accountingStatus: 'CONTABILIZADO' } : inv));
    } catch (err: any) {
      console.error('Error al contabilizar anulación:', err);
      const blockingMsg = `No se puede anular la factura ${target.number}: ${err?.message || 'Error contable'}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleUpdateInvoice = async (updatedInvoice: Invoice, options?: { isEditorSave?: boolean }) => {
    const previousInvoice = invoices.find(inv => inv.id === updatedInvoice.id);
    const prevIds = new Set((previousInvoice?.payments || []).map(p => p.id));
    const newPayments = (updatedInvoice.payments || []).filter(p => !prevIds.has(p.id));
    const postedEntries: Array<string | number> = [];

    if (!options?.isEditorSave) {
      try {
        for (const p of newPayments) {
          if (p.id.startsWith('pay-nc-') || p.id.startsWith('pay-nd-')) {
            continue;
          }
          let entry = null;
          if (p.type === 'nota_credito' || p.type === 'nota_debito') {
            entry = accountingEngine.autoAccountCreditDebitNote({
              id: p.id,
              number: p.reference || p.id,
              type: p.type === 'nota_credito' ? 'credito' : 'debito',
              date: p.date || hoyLocal(),
              invoiceId: updatedInvoice.id,
              invoiceNumber: updatedInvoice.number,
              client: updatedInvoice.client,
              reason: p.notes || p.paymentMethod || 'Ajuste en cuenta por cobrar',
              subtotal: p.amount,
              taxTotal: 0,
              total: p.amount,
              status: 'activa',
              restockInventory: false
            } as any);
          } else {
            entry = accountingEngine.autoAccountReceivablePayment(updatedInvoice, p);
          }
          if (entry?.id) {
            postedEntries.push(entry.id);
          }
        }

        updateInvoicesState(prev => prev.map(inv => inv.id === updatedInvoice.id ? updatedInvoice : inv));
      } catch (err: any) {
        for (const entryId of postedEntries.reverse()) {
          rollbackLocalAsiento(entryId, `Rollback automático cobro/ajuste factura ${updatedInvoice.number}`);
        }
        console.error('Error al contabilizar movimiento de factura:', err);
        const blockingMsg = `No se puede registrar el movimiento en factura ${updatedInvoice.number}: ${err?.message || 'Error contable'}`;
        setAccountingBanner({
          message: blockingMsg,
          type: 'error'
        });
        throw new Error(blockingMsg);
      }
      return;
    }

    // Edición completa desde Editor de Factura
    if (!hasUserFunctionPermission(authUser, 'ventas.crear')) {
      denyPermission('editar facturas de venta');
      throw new Error('No tiene permiso para editar facturas de venta.');
    }

    if (previousInvoice?.status === 'anulada' || previousInvoice?.status === 'reembolsada') {
      const msg = `No se puede modificar la factura ${previousInvoice.number} porque se encuentra ${previousInvoice.status}.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    if (updatedInvoice.documentType === 'proforma') {
      updateInvoicesState(prev => prev.map(inv => inv.id === updatedInvoice.id ? updatedInvoice : inv));
      return;
    }

    const prevDate = previousInvoice?.date
      ? (previousInvoice.date.includes('T') ? previousInvoice.date.split('T')[0] : previousInvoice.date)
      : hoyLocal();
    const invoiceDate = updatedInvoice.date
      ? (updatedInvoice.date.includes('T') ? updatedInvoice.date.split('T')[0] : updatedInvoice.date)
      : hoyLocal();

    if (!accountingEngine.isPeriodoAbierto(prevDate)) {
      const msg = `No se puede editar la factura ${updatedInvoice.number}: El período contable original ${prevDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }
    if (!accountingEngine.isPeriodoAbierto(invoiceDate)) {
      const msg = `No se puede guardar la factura ${updatedInvoice.number}: El período contable ${invoiceDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    if (!Array.isArray(updatedInvoice.items) || updatedInvoice.items.length === 0) {
      const msg = `No se puede guardar la factura ${updatedInvoice.number}: Debe incluir al menos un producto o servicio.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    // Calcular variación de cantidades por producto para validar y ajustar inventario
    const oldQtyByKey = new Map<string, number>();
    for (const item of previousInvoice?.items || []) {
      const key = String(item.productId || item.code || '').trim();
      if (!key) continue;
      oldQtyByKey.set(key, (oldQtyByKey.get(key) || 0) + Number(item.quantity || 0));
    }

    const newQtyByKey = new Map<string, { qty: number; name: string }>();
    for (const item of updatedInvoice.items || []) {
      const qty = Number(item.quantity || 0);
      if (qty <= 0) {
        const msg = `No se puede guardar la factura ${updatedInvoice.number}: La cantidad para "${item.name || item.code || 'producto'}" debe ser mayor a cero.`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
      const key = String(item.productId || item.code || '').trim();
      if (!key) continue;
      const prev = newQtyByKey.get(key) || { qty: 0, name: item.name || key };
      newQtyByKey.set(key, { qty: prev.qty + qty, name: item.name || prev.name });
    }

    const stockAdjustments = new Map<string, number>(); // productId -> stock delta (positivo = devuelve, negativo = descuenta)
    const allProductKeys = new Set<string>([...oldQtyByKey.keys(), ...newQtyByKey.keys()]);
    for (const key of allProductKeys) {
      const liveProd = products.find(p => String(p.id) === key || String(p.code) === key);
      if (!liveProd) continue;
      const isService =
        String(liveProd.category || '').toLowerCase().includes('servicio') ||
        String(liveProd.name || '').toLowerCase().startsWith('servicio');
      if (isService) continue;

      const oldQty = oldQtyByKey.get(key) || 0;
      const newQty = newQtyByKey.get(key)?.qty || 0;
      const deltaSold = newQty - oldQty;
      if (deltaSold > 0) {
        const disponible = Number(liveProd.stock || 0);
        const saldoResultante = disponible - deltaSold;
        if (saldoResultante < 0) {
          const msg = `No se puede actualizar la factura ${updatedInvoice.number}: Inventario insuficiente para "${liveProd.name}" (código ${liveProd.code}). Stock disponible: ${disponible}, adicional requerido: ${deltaSold}.`;
          setAccountingBanner({ message: msg, type: 'error' });
          throw new Error(msg);
        }
      }
      if (deltaSold !== 0) {
        stockAdjustments.set(liveProd.id, (stockAdjustments.get(liveProd.id) || 0) - deltaSold);
      }
    }

    let invoiceToSave: Invoice = {
      ...updatedInvoice,
      accountingError: undefined
    };

    try {
      const entry = accountingEngine.autoAccountInvoice(invoiceToSave);
      if (!entry && Number(invoiceToSave.total || 0) > 0) {
        throw new Error('No se pudo actualizar el asiento contable de la factura.');
      }

      if (entry) {
        if (hasActiveSession()) {
          const idempKey = `idemp_ventas_edit_${invoiceToSave.id}_${Date.now()}`;
          const saleConcepto = `Actualización Factura ${invoiceToSave.number} — ${invoiceToSave.client?.name || 'Cliente General'}`;
          const canonicalMov = accountingEngine
            .getMovimientos({ incluirAnulados: true })
            .find((m) => m.id === entry.id);
          const res = await fetch('/api/contabilidad/asientos', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({
              'Content-Type': 'application/json',
              'Idempotency-Key': idempKey
            }),
            body: JSON.stringify({
              id: entry.id,
              numeroAsiento: entry.numeroAsiento,
              modulo: 'VENTAS',
              fecha: invoiceToSave.date,
              concepto: saleConcepto,
              glosa: saleConcepto,
              referenciaId: invoiceToSave.id,
              monto: Number(canonicalMov?.monto ?? invoiceToSave.total ?? 0),
              moneda: 'NIO',
              movimiento: canonicalMov || undefined,
              documentoOrigen: { tipo: 'VENTA', doc: invoiceToSave }
            })
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `HTTP ${res.status}: Error al actualizar la factura en el servidor`);
          }

          const confirmed = await res.json();
          invoiceToSave = {
            ...invoiceToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: confirmed.skipLedger ? entry.id : confirmed.id,
            numeroAsiento: confirmed.skipLedger ? entry.numeroAsiento : confirmed.numeroAsiento,
            accountingError: undefined
          };
        } else {
          invoiceToSave = {
            ...invoiceToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: entry.id,
            numeroAsiento: entry.numeroAsiento,
            accountingError: undefined
          };
        }
      } else {
        invoiceToSave = {
          ...invoiceToSave,
          accountingStatus: 'CONTABILIZADO',
          accountingError: undefined
        };
      }

      if (stockAdjustments.size > 0) {
        updateProductsState(prev =>
          prev.map(p => {
            const delta = stockAdjustments.get(p.id);
            if (!delta) return p;
            const nextStock = Math.max(0, Number(p.stock || 0) + delta);
            let nextStockPorBodega = p.stockPorBodega;
            if (p.stockPorBodega && Object.keys(p.stockPorBodega).length > 0) {
              nextStockPorBodega = { ...p.stockPorBodega };
              const bodKey =
                (p.bodega && nextStockPorBodega[p.bodega] !== undefined ? p.bodega : undefined) ||
                Object.keys(nextStockPorBodega)[0];
              if (bodKey) {
                nextStockPorBodega[bodKey] = Math.max(0, Number(nextStockPorBodega[bodKey] || 0) + delta);
              }
            }
            return { ...p, stock: nextStock, stockPorBodega: nextStockPorBodega };
          })
        );
      }

      updateInvoicesState(prev => prev.map(inv => inv.id === invoiceToSave.id ? invoiceToSave : inv));
    } catch (err: any) {
      console.error('Error al actualizar factura:', err);
      const reason = err?.message || 'Error contable al actualizar la factura';
      const blockingMsg = reason.startsWith('No se puede')
        ? reason
        : `No se puede actualizar la factura ${updatedInvoice.number}: ${reason}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleAddSupplier = (newSup: Supplier) => {
    if (!hasUserFunctionPermission(authUser, 'proveedores.crear') && !hasUserFunctionPermission(authUser, 'compras.crear')) {
      return denyPermission('registrar proveedores');
    }
    updateSuppliersState(prev => [...prev, newSup]);
  };
  const handleUpdateSupplier = (updatedSup: Supplier) => {
    if (!hasUserFunctionPermission(authUser, 'proveedores.crear')) return denyPermission('editar proveedores');
    updateSuppliersState(prev => prev.map(s => s.id === updatedSup.id ? updatedSup : s));
  };
  const handleDeleteSupplier = (supplierId: string) => {
    if (!hasUserFunctionPermission(authUser, 'proveedores.eliminar')) return denyPermission('eliminar proveedores');
    const targetSupplier = suppliers.find(s => s.id === supplierId);
    const check = validateSupplierDeletion(targetSupplier, { purchases, purchaseOrders });
    if (!check.canDelete) {
      setAccountingBanner({ message: check.summaryMessage, type: 'error' });
      return;
    }
    updateSuppliersState(prev => prev.filter(s => s.id !== supplierId));
  };

  const handleAddPurchase = async (newPur: Purchase) => {
    if (!hasUserFunctionPermission(authUser, 'compras.crear')) {
      denyPermission('registrar compras');
      throw new Error('No tiene permiso para registrar compras.');
    }

    // Validaciones previas estrictas ANTES de contabilizar o guardar: período, montos y saldo en tesorería
    const purchaseDate = newPur.date ? (newPur.date.includes('T') ? newPur.date.split('T')[0] : newPur.date) : hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(purchaseDate)) {
      const msg = `No se puede registrar la compra ${newPur.number}: El período contable ${purchaseDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    const total = Number(newPur.total || 0);
    if (total <= 0) {
      const msg = `No se puede registrar la compra ${newPur.number}: El monto total debe ser mayor a cero.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    for (const item of newPur.items || []) {
      if (Number(item.quantity || 0) <= 0 || Number(item.cost || 0) < 0) {
        const msg = `No se puede registrar la compra ${newPur.number}: Cantidad o costo inválido en "${item.name || item.code || 'producto'}".`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
    }

    const configuredCaja = accountingEngine.getConfiguredAccountCode('caja', 'CAJA');
    const configuredBanco = accountingEngine.getConfiguredAccountCode('bancos', 'BANCO');

    const isImmediatePaid = newPur.paymentStatus === 'pagado';
    let resolvedOrigenFondos: 'CAJA' | 'BANCO' | undefined = (newPur as any).origenFondos;

    if (isImmediatePaid) {
      const taxTotal = Number(newPur.taxTotal !== undefined ? newPur.taxTotal : ((newPur as any).iva ?? (newPur as any).tax ?? 0));
      const subtotal = newPur.subtotal ? Number(newPur.subtotal) : Math.max(0, total - taxTotal);
      const ret1 = newPur.retencion1Monto !== undefined ? Number(newPur.retencion1Monto) : (newPur.applyRetencion1 ? subtotal * 0.01 : 0);
      const ret2Rate = newPur.alicuotaRetencionIr !== undefined
        ? Number(newPur.alicuotaRetencionIr)
        : (newPur.tipoRetencionDgi === 'HONORARIOS_10' ? 0.10 : newPur.tipoRetencionDgi === 'ARRENDAMIENTO_12' ? 0.12 : newPur.tipoRetencionDgi === 'EXENTO' ? 0 : 0.02);
      const ret2 = newPur.retencion2Monto !== undefined ? Number(newPur.retencion2Monto) : (newPur.applyRetencion2 ? subtotal * ret2Rate : 0);
      const retIva = Number((newPur as any).retencionIVAMonto || 0);
      const netoPagar = newPur.netoAPagar !== undefined ? Number(newPur.netoAPagar) : Math.max(0, total - ret1 - ret2 - retIva);

      const pm = (newPur.paymentMethod || '').toLowerCase();
      const isBank = resolvedOrigenFondos === 'BANCO' || pm.includes('banco') || pm.includes('transferencia') || pm.includes('tarjeta') || pm.includes('cheque');
      const isCash = resolvedOrigenFondos === 'CAJA' || pm.includes('efectivo') || pm.includes('caja') || pm.includes('contado');
      if (!isBank && !isCash) {
        const msg = `No se puede registrar la compra ${newPur.number}: Debe especificar el origen del dinero (Caja o Banco).`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
      resolvedOrigenFondos = isBank ? 'BANCO' : 'CAJA';
      const cuentaPagoCodigo = isBank
        ? (newPur.bankAccountCodigo || configuredBanco)
        : configuredCaja;

      const gastosTotal = Number(newPur.gastosCompra?.total || 0);
      const formaPagoGastos = newPur.gastosCompra?.formaPago || 'POR_PAGAR';
      const mismoOrigenTesoreria = gastosTotal > 0 && (
        formaPagoGastos === 'MISMA_FACTURA' ||
        (formaPagoGastos === 'CAJA' && !isBank) ||
        (formaPagoGastos === 'BANCO' && isBank && (newPur.gastosCompra?.cuentaPagoCodigo || configuredBanco) === cuentaPagoCodigo)
      );
      const montoValidarPrincipal = mismoOrigenTesoreria ? netoPagar + gastosTotal : netoPagar;

      const balCheck = accountingEngine.verificarSaldoDisponible(
        resolvedOrigenFondos,
        montoValidarPrincipal,
        isBank ? (newPur.bankAccountCodigo || undefined) : undefined
      );
      if (!balCheck.disponible) {
        const msg = `No se puede registrar la compra ${newPur.number}: ${balCheck.error}`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }

      if (gastosTotal > 0 && !mismoOrigenTesoreria && (formaPagoGastos === 'CAJA' || formaPagoGastos === 'BANCO')) {
        const gBalCheck = accountingEngine.verificarSaldoDisponible(
          formaPagoGastos,
          gastosTotal,
          formaPagoGastos === 'BANCO' ? (newPur.gastosCompra?.cuentaPagoCodigo || undefined) : undefined
        );
        if (!gBalCheck.disponible) {
          const msg = `No se puede registrar los gastos de compra ${newPur.number}: ${gBalCheck.error}`;
          setAccountingBanner({ message: msg, type: 'error' });
          throw new Error(msg);
        }
      }
    } else if (Number(newPur.gastosCompra?.total || 0) > 0) {
      const gastosTotal = Number(newPur.gastosCompra?.total || 0);
      const formaPagoGastos = newPur.gastosCompra?.formaPago || 'POR_PAGAR';
      if (formaPagoGastos === 'CAJA' || formaPagoGastos === 'BANCO') {
        const gBalCheck = accountingEngine.verificarSaldoDisponible(
          formaPagoGastos,
          gastosTotal,
          formaPagoGastos === 'BANCO' ? (newPur.gastosCompra?.cuentaPagoCodigo || undefined) : undefined
        );
        if (!gBalCheck.disponible) {
          const msg = `No se puede registrar los gastos de compra ${newPur.number}: ${gBalCheck.error}`;
          setAccountingBanner({ message: msg, type: 'error' });
          throw new Error(msg);
        }
      }
    }

    let purchaseToSave: Purchase = {
      ...newPur,
      ...(resolvedOrigenFondos ? { origenFondos: resolvedOrigenFondos } : {}),
      accountingError: undefined
    };

    let createdEntryId: string | number | undefined;
    try {
      const entry = accountingEngine.autoAccountPurchase(purchaseToSave);
      if (!entry && Number(purchaseToSave.total || 0) > 0) {
        throw new Error('No se pudo generar el asiento contable para la compra.');
      }

      if (entry) {
        createdEntryId = entry.id;
        if (hasActiveSession()) {
          const idempKey = `idemp_compras_${purchaseToSave.id}_${purchaseToSave.number || ''}`;
          const purConcepto = `Compra ${purchaseToSave.number} — ${purchaseToSave.supplier?.name || 'Proveedor'}`;
          const canonicalMov = accountingEngine
            .getMovimientos({ incluirAnulados: true })
            .find((m) => m.id === entry.id);
          const res = await fetch('/api/contabilidad/asientos', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({
              'Content-Type': 'application/json',
              'Idempotency-Key': idempKey
            }),
            body: JSON.stringify({
              id: entry.id,
              numeroAsiento: entry.numeroAsiento,
              modulo: 'COMPRAS',
              fecha: purchaseToSave.date,
              concepto: purConcepto,
              glosa: purConcepto,
              referenciaId: purchaseToSave.id,
              monto: Number(canonicalMov?.monto ?? purchaseToSave.netoAPagar ?? purchaseToSave.total ?? 0),
              moneda: 'NIO',
              movimiento: canonicalMov || undefined,
              documentoOrigen: { tipo: 'COMPRA', doc: purchaseToSave }
            })
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `HTTP ${res.status}: Error al registrar la compra en el servidor`);
          }

          const confirmed = await res.json();
          purchaseToSave = {
            ...purchaseToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: confirmed.skipLedger ? entry.id : confirmed.id,
            numeroAsiento: confirmed.skipLedger ? entry.numeroAsiento : confirmed.numeroAsiento,
            accountingError: undefined
          };
        } else {
          purchaseToSave = {
            ...purchaseToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: entry.id,
            numeroAsiento: entry.numeroAsiento,
            accountingError: undefined
          };
        }
      } else {
        purchaseToSave = {
          ...purchaseToSave,
          accountingStatus: 'CONTABILIZADO',
          accountingError: undefined
        };
      }

      updatePurchasesState(prev => [...prev, purchaseToSave]);
    } catch (err: any) {
      if (createdEntryId) {
        rollbackLocalAsiento(createdEntryId, `Rollback automático compra ${newPur.number}: ${err?.message || 'Error'}`);
      }
      console.error('Error al contabilizar compra:', err);
      const reason = err?.message || 'Error contable o saldo insuficiente';
      const blockingMsg = reason.startsWith('No se puede registrar')
        ? reason
        : `No se puede registrar la compra ${newPur.number}: ${reason}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleUpdatePurchase = async (updatedPur: Purchase) => {
    const previousPur = purchases.find(p => p.id === updatedPur.id);
    if (previousPur?.status === 'anulada') {
      const msg = `No se puede modificar la compra ${previousPur.number} porque se encuentra anulada.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }
    const prevIds = new Set((previousPur?.payments || []).map(p => p.id));
    const newPayments = (updatedPur.payments || []).filter(p => !prevIds.has(p.id));
    const postedEntries: Array<string | number> = [];

    const isPaymentOrNoteOnlyUpdate = Boolean(
      previousPur &&
      newPayments.length > 0 &&
      JSON.stringify(previousPur.items || []) === JSON.stringify(updatedPur.items || []) &&
      Number(previousPur.total || 0) === Number(updatedPur.total || 0) &&
      Number(previousPur.gastosCompra?.total || 0) === Number(updatedPur.gastosCompra?.total || 0) &&
      (previousPur.supplier?.id || previousPur.supplier?.name) === (updatedPur.supplier?.id || updatedPur.supplier?.name) &&
      (previousPur.date || '') === (updatedPur.date || '') &&
      Boolean(previousPur.applyRetencion1) === Boolean(updatedPur.applyRetencion1) &&
      Boolean(previousPur.applyRetencion2) === Boolean(updatedPur.applyRetencion2)
    );

    if (isPaymentOrNoteOnlyUpdate) {
      try {
        for (const p of newPayments) {
          let entry = null;
          if (p.type === 'nota_credito' || p.type === 'nota_debito') {
            entry = accountingEngine.autoAccountSupplierNote(updatedPur, p);
          } else {
            entry = accountingEngine.autoAccountPayablePayment(updatedPur, p);
          }
          if (entry?.id) {
            postedEntries.push(entry.id);
          }
        }

        updatePurchasesState(prev => prev.map(p => p.id === updatedPur.id ? updatedPur : p));
      } catch (err: any) {
        for (const entryId of postedEntries.reverse()) {
          rollbackLocalAsiento(entryId, `Rollback automático pago/ajuste compra ${updatedPur.number}`);
        }
        console.error('Error al contabilizar pago a proveedor:', err);
        const blockingMsg = `No se puede registrar el pago de la compra ${updatedPur.number}: ${err?.message || 'Error contable o saldo insuficiente'}`;
        setAccountingBanner({
          message: blockingMsg,
          type: 'error'
        });
        throw new Error(blockingMsg);
      }
      return;
    }

    // Edición completa de la factura de compra
    if (!hasUserFunctionPermission(authUser, 'compras.crear')) {
      denyPermission('editar compras');
      throw new Error('No tiene permiso para editar compras.');
    }

    const purchaseDate = updatedPur.date
      ? (updatedPur.date.includes('T') ? updatedPur.date.split('T')[0] : updatedPur.date)
      : hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(purchaseDate)) {
      const msg = `No se puede editar la compra ${updatedPur.number}: El período contable ${purchaseDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    const total = Number(updatedPur.total || 0);
    if (total <= 0) {
      const msg = `No se puede guardar la compra ${updatedPur.number}: El monto total debe ser mayor a cero.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    for (const item of updatedPur.items || []) {
      if (Number(item.quantity || 0) <= 0 || Number(item.cost || 0) < 0) {
        const msg = `No se puede guardar la compra ${updatedPur.number}: Cantidad o costo inválido en "${item.name || item.code || 'producto'}".`;
        setAccountingBanner({ message: msg, type: 'error' });
        throw new Error(msg);
      }
    }

    let purchaseToSave: Purchase = {
      ...updatedPur,
      accountingError: undefined
    };

    try {
      const entry = accountingEngine.autoAccountPurchase(purchaseToSave);
      if (!entry && Number(purchaseToSave.total || 0) > 0) {
        throw new Error('No se pudo re-contabilizar el asiento de la compra.');
      }

      if (entry) {
        if (hasActiveSession()) {
          const idempKey = `idemp_compras_edit_${purchaseToSave.id}_${Date.now()}`;
          const purConcepto = `Actualización Compra ${purchaseToSave.number} — ${purchaseToSave.supplier?.name || 'Proveedor'}`;
          const canonicalMov = accountingEngine
            .getMovimientos({ incluirAnulados: true })
            .find((m) => m.id === entry.id);
          const res = await fetch('/api/contabilidad/asientos', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({
              'Content-Type': 'application/json',
              'Idempotency-Key': idempKey
            }),
            body: JSON.stringify({
              id: entry.id,
              numeroAsiento: entry.numeroAsiento,
              modulo: 'COMPRAS',
              fecha: purchaseToSave.date,
              concepto: purConcepto,
              glosa: purConcepto,
              referenciaId: purchaseToSave.id,
              monto: Number(canonicalMov?.monto ?? purchaseToSave.netoAPagar ?? purchaseToSave.total ?? 0),
              moneda: 'NIO',
              movimiento: canonicalMov || undefined,
              documentoOrigen: { tipo: 'COMPRA', doc: purchaseToSave }
            })
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `HTTP ${res.status}: Error al actualizar la compra en el servidor`);
          }

          const confirmed = await res.json();
          purchaseToSave = {
            ...purchaseToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: confirmed.skipLedger ? entry.id : confirmed.id,
            numeroAsiento: confirmed.skipLedger ? entry.numeroAsiento : confirmed.numeroAsiento,
            accountingError: undefined
          };
        } else {
          purchaseToSave = {
            ...purchaseToSave,
            accountingStatus: 'CONTABILIZADO',
            asientoId: entry.id,
            numeroAsiento: entry.numeroAsiento,
            accountingError: undefined
          };
        }
      } else {
        purchaseToSave = {
          ...purchaseToSave,
          accountingStatus: 'CONTABILIZADO',
          accountingError: undefined
        };
      }

      updatePurchasesState(prev => prev.map(p => p.id === purchaseToSave.id ? purchaseToSave : p));
    } catch (err: any) {
      console.error('Error al actualizar compra:', err);
      const reason = err?.message || 'Error contable o saldo insuficiente';
      const blockingMsg = reason.startsWith('No se puede')
        ? reason
        : `No se puede actualizar la compra ${updatedPur.number}: ${reason}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleVoidPurchase = async (purchaseId: string, motivo: string) => {
    if (!hasUserFunctionPermission(authUser, 'compras.anular')) {
      denyPermission('anular compras');
      throw new Error('No tiene permiso para anular compras.');
    }

    const target = purchases.find(p => p.id === purchaseId);
    if (!target) {
      throw new Error('La compra seleccionada no fue encontrada.');
    }
    if (target.status === 'anulada') {
      throw new Error(`La compra ${target.number} ya se encuentra anulada.`);
    }

    const cleanMotivo = String(motivo || '').trim() || 'Anulación de compra en período abierto';
    const actor = authUser?.nombre || authUser?.email || 'SISTEMA_COMPRAS';

    // 1. Validar período contable abierto
    const purchaseDate = target.date
      ? (target.date.includes('T') ? target.date.split('T')[0] : target.date)
      : hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(purchaseDate)) {
      const msg = `No se puede anular la compra ${target.number}: El período contable ${purchaseDate.slice(0, 7)} se encuentra cerrado.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    // 2. Agrupar cantidades por producto y validar existencia suficiente en inventario antes de revertir
    const qtyByProductId = new Map<string, { product: Product; qty: number; name: string; code: string; cost: number }>();
    for (const item of target.items || []) {
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      const matched =
        products.find(p => item.productId && p.id === item.productId) ||
        products.find(p => item.code && p.code && p.code.trim().toLowerCase() === item.code.trim().toLowerCase());
      if (!matched) continue;

      const existing = qtyByProductId.get(matched.id);
      const unitCost = Number(item.costoPuestoBodega ?? item.cost ?? matched.cost ?? 0);
      if (existing) {
        existing.qty += qty;
      } else {
        qtyByProductId.set(matched.id, {
          product: matched,
          qty,
          name: matched.name || item.name || 'Producto',
          code: matched.code || item.code || matched.id,
          cost: unitCost
        });
      }
    }

    const insufficientProducts: string[] = [];
    qtyByProductId.forEach(({ product, qty, name }) => {
      const currentStock = Number(product.stock || 0);
      if (currentStock + 0.0001 < qty) {
        insufficientProducts.push(`${name} (Disponible: ${currentStock}, requerido a revertir: ${qty})`);
      }
    });

    if (insufficientProducts.length > 0) {
      const msg = `No se puede anular la compra ${target.number} porque parte de la mercadería ya fue vendida o descargada de inventario: ${insufficientProducts.join('; ')}.`;
      setAccountingBanner({ message: msg, type: 'error' });
      throw new Error(msg);
    }

    try {
      // 3. Reversar registro contable / libro de operaciones (compra al contado y abonos CxP asociados)
      accountingEngine.autoAccountPurchaseAnnulment(target, {
        motivo: cleanMotivo,
        usuario: actor
      });

      // 4. Descontar existencias del catálogo de inventario (respetando stockPorBodega)
      if (qtyByProductId.size > 0) {
        updateProductsState(prev =>
          prev.map(p => {
            const entry = qtyByProductId.get(p.id);
            if (!entry) return p;
            const nextStock = Math.max(0, Number(p.stock || 0) - entry.qty);
            let nextStockPorBodega = p.stockPorBodega;
            if (p.stockPorBodega && Object.keys(p.stockPorBodega).length > 0) {
              nextStockPorBodega = { ...p.stockPorBodega };
              const targetBodName = target.bodega ? String(target.bodega) : '';
              const bodKey =
                (targetBodName && nextStockPorBodega[targetBodName] !== undefined ? targetBodName : undefined) ||
                (p.bodega && nextStockPorBodega[p.bodega] !== undefined ? p.bodega : undefined) ||
                Object.keys(nextStockPorBodega)[0];
              if (bodKey) {
                nextStockPorBodega[bodKey] = Math.max(0, Number(nextStockPorBodega[bodKey] || 0) - entry.qty);
              }
            }
            return { ...p, stock: nextStock, stockPorBodega: nextStockPorBodega };
          })
        );

        // 5. Registrar salida de reversión en el Kardex de Inventario
        try {
          inventoryCostingService.registrarReversionPorAnulacionCompra(
            {
              id: target.id,
              number: target.number,
              date: target.date,
              supplierName: target.supplier?.name,
              items: Array.from(qtyByProductId.entries()).map(([productId, data]) => ({
                productId,
                name: data.name,
                code: data.code,
                quantity: data.qty,
                cost: data.cost
              }))
            },
            actor,
            cleanMotivo
          );
        } catch (kardexErr) {
          console.warn('[KARDEX] Aviso registrando reversión por anulación de compra:', kardexErr);
        }
      }

      // 6. Marcar la compra como ANULADA conservando historial de auditoría
      const voidedPurchase: Purchase = {
        ...target,
        status: 'anulada',
        anuladaEn: new Date().toISOString(),
        anuladaPor: actor,
        motivoAnulacion: cleanMotivo,
        accountingStatus: 'CONTABILIZADO',
        accountingError: undefined
      };
      updatePurchasesState(prev => prev.map(p => p.id === purchaseId ? voidedPurchase : p));
      void syncWorker.forceSyncNow().catch(() => {});

      setAccountingBanner({
        message: `Compra ${target.number} anulada correctamente. Se revirtió el inventario y el movimiento contable.`,
        type: 'success'
      });
    } catch (err: any) {
      console.error('Error al anular compra:', err);
      const reason = err?.message || 'Error contable al anular la compra';
      const blockingMsg = reason.startsWith('No se puede')
        ? reason
        : `No se puede anular la compra ${target.number}: ${reason}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };

  const handleAddPurchaseOrder = (newOrder: PurchaseOrder) => {
    if (!hasUserFunctionPermission(authUser, 'compras.ordenes')) return denyPermission('crear órdenes de compra');
    updatePurchaseOrdersState([...purchaseOrders, newOrder]);
  };
  const handleUpdatePurchaseOrder = (updatedOrder: PurchaseOrder) => {
    if (!hasUserFunctionPermission(authUser, 'compras.ordenes')) return denyPermission('actualizar órdenes de compra');
    updatePurchaseOrdersState(purchaseOrders.map(o => o.id === updatedOrder.id ? updatedOrder : o));
  };
  const handleDeletePurchaseOrder = (orderId: string) => {
    if (!hasUserFunctionPermission(authUser, 'compras.ordenes') && !hasUserFunctionPermission(authUser, 'compras.anular')) {
      return denyPermission('eliminar órdenes de compra');
    }
    updatePurchaseOrdersState(purchaseOrders.filter(o => o.id !== orderId));
  };

  const handleAddCreditDebitNote = async (newNote: CreditDebitNote) => {
    if (!hasUserFunctionPermission(authUser, 'ventas.notas') && !hasUserFunctionPermission(authUser, 'ventas.anular')) {
      denyPermission('emitir notas de crédito o débito');
      throw new Error('No tiene permiso para emitir notas de crédito o débito.');
    }
    try {
      const entry = accountingEngine.autoAccountCreditDebitNote(newNote);
      if (!entry && Number(newNote.total || 0) > 0) {
        throw new Error('No se pudo generar el asiento contable para la nota.');
      }
      updateCreditDebitNotesState(prev => [newNote, ...prev]);
    } catch (err: any) {
      console.error('Error al contabilizar nota crédito/débito:', err);
      const blockingMsg = `No se puede registrar la nota ${newNote.number}: ${err?.message || 'Error contable'}`;
      setAccountingBanner({
        message: blockingMsg,
        type: 'error'
      });
      throw new Error(blockingMsg);
    }
  };
  const handleUpdateCreditDebitNote = (updatedNote: CreditDebitNote) => {
    if (!hasUserFunctionPermission(authUser, 'ventas.notas') && !hasUserFunctionPermission(authUser, 'ventas.anular')) {
      return denyPermission('modificar notas de crédito o débito');
    }
    if (updatedNote.status === 'anulada') {
      accountingEngine.reversarPorSistema(
        updatedNote.id,
        'NOTAS',
        `Anulación de Nota ${updatedNote.number}`,
        authUser?.nombre || authUser?.email || 'SISTEMA'
      );
    }
    updateCreditDebitNotesState(creditDebitNotes.map(n => n.id === updatedNote.id ? updatedNote : n));
  };

  const handleRestoreSystem = (restoredData: {
    products?: Product[];
    clients?: Client[];
    invoices?: Invoice[];
    suppliers?: Supplier[];
    purchases?: Purchase[];
    purchaseOrders?: PurchaseOrder[];
    categories?: string[];
  }) => {
    if (!hasUserFunctionPermission(authUser, 'sistema.restaurar')) return denyPermission('restaurar respaldos del sistema');
    if (restoredData.products) updateProductsState(restoredData.products);
    if (restoredData.clients) updateClientsState(restoredData.clients);
    if (restoredData.invoices) updateInvoicesState(restoredData.invoices);
    if (restoredData.suppliers) updateSuppliersState(restoredData.suppliers);
    if (restoredData.purchases) updatePurchasesState(restoredData.purchases);
    if (restoredData.purchaseOrders) updatePurchaseOrdersState(restoredData.purchaseOrders);
    if (restoredData.categories) setCategories(restoredData.categories);
  };

  const handleClearSystemData = async () => {
    if (!hasUserFunctionPermission(authUser, 'sistema.restaurar')) return denyPermission('limpiar la base de datos');
    try {
      // 1. Limpiar base de datos completa en Firebase Firestore y caché local
      await clearEntireCloudAndLocalDatabase();
    } catch (e) {
      console.warn('Aviso limpiando Firebase:', e);
    }

    // 2. Limpiar estado de la aplicación en memoria a cero absoluto
    updateProductsState([]);
    updateClientsState([DEFAULT_GENERIC_CLIENT]);
    updateSuppliersState([]);
    updatePurchasesState([]);
    updatePurchaseOrdersState([]);
    updateInvoicesState([]);
    updateCreditDebitNotesState([]);
    setCategories(['General']);
    localStorage.setItem('pos_categories', JSON.stringify(['General']));
    setTemporarySales([]);
    localStorage.setItem('pos_temporary_sales', JSON.stringify([]));

    try {
      inventoryCostingService.clearAll();
      localStorage.setItem('inv_movements', JSON.stringify([]));
      localStorage.setItem('inv_adjustments', JSON.stringify([]));
      localStorage.setItem('inv_subcategories', JSON.stringify([]));
      localStorage.setItem('inv_bodegas', JSON.stringify([
        { id: 'bod-1', code: 'BOD-01', name: 'Bodega Principal', location: 'Sede Principal', manager: 'Administrador', isDefault: true, status: 'Activa' }
      ]));
      localStorage.setItem('erp_personal_empleados', JSON.stringify([]));
      localStorage.setItem('erp_personal_departamentos', JSON.stringify([]));
      localStorage.setItem('erp_personal_puestos', JSON.stringify([]));
      localStorage.setItem('activos_fijos_erp_data', JSON.stringify([]));
      localStorage.setItem('activos_fijos_erp_corridas', JSON.stringify([]));
      localStorage.setItem('erp_gastos', JSON.stringify([]));
      localStorage.setItem('erp_centros_costos', JSON.stringify([]));
      localStorage.setItem('erp_categorias_gastos', JSON.stringify([]));
      localStorage.setItem('erp_planilla_asistencia', JSON.stringify([]));
      localStorage.setItem('erp_planilla_liquidaciones', JSON.stringify([]));
      localStorage.setItem('pos_system_clean_initialized_v8', 'true');
    } catch (e) {
      console.warn('Error al limpiar claves locales:', e);
    }
  };

  const handleLoadDemoData = () => {
    if (!hasUserFunctionPermission(authUser, 'sistema.restaurar')) return denyPermission('cargar datos de demostración');
    updateProductsState(DEMO_PRODUCTS);
    updateClientsState(DEMO_CLIENTS);
    updateSuppliersState(DEMO_SUPPLIERS);
    updatePurchasesState(DEMO_PURCHASES);
    updatePurchaseOrdersState(DEMO_PURCHASE_ORDERS);
    setCategories(DEMO_CATEGORIES);
    localStorage.setItem('pos_categories', JSON.stringify(DEMO_CATEGORIES));
  };

  const handleLoginSuccess = (user: SystemUser) => {
    try {
      const cachedUsersRaw = localStorage.getItem('erp_system_users');
      if (cachedUsersRaw) {
        const cachedList = JSON.parse(cachedUsersRaw);
        if (Array.isArray(cachedList)) {
          const filtered = cachedList.filter(
            (u: any) => u && u.id !== 'usr_conta_002' && u.id !== 'usr_caja_003'
          );
          if (filtered.length !== cachedList.length) {
            localStorage.setItem('erp_system_users', JSON.stringify(filtered));
          }
        }
      }
    } catch {}
    setSessionAuthenticated(true);
    setAuthUser(user);
    setIsSystemLocked(false);
    notifyUserPermissionsChanged();
    if (hasActiveSession()) {
      syncWorker.forceSyncNow().then(() => syncWorker.pullAllWatchedNow()).catch(() => {});
      sqliteSyncEngine.flushOutboxToFirestore().catch(() => {});
    }
    if (hasActiveSession() && (hasUserFunctionPermission(user, 'sistema.usuarios') || user.role === 'Administrador')) {
      fetch('/api/users', { credentials: 'same-origin' })
        .then(r => (r.ok ? r.json() : null))
        .then(list => {
          if (Array.isArray(list)) {
            const synced = list.map(normalizeServerUserToSystemUser);
            try {
              localStorage.setItem('erp_system_users', JSON.stringify(synced));
            } catch {}
          }
        })
        .catch(() => {});
    } else {
      try {
        localStorage.setItem('erp_system_users', JSON.stringify([user]));
      } catch {}
    }
    const firstAllowed = ALL_VALID_TABS.find(t => canAccessTab(user, t)) || 'dashboard';
    setActiveTab(canAccessTab(user, 'dashboard') ? 'dashboard' : firstAllowed);
  };

  const handleLogout = () => {
    void unsubscribeDeviceFromFcm().catch(() => {});
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders()
    }).catch(() => {});
    clearStoredAuthToken();
    try {
      localStorage.removeItem('erp_current_user');
      sessionStorage.removeItem('erp_system_locked');
      sessionStorage.removeItem('pos_is_unlocked');
    } catch {}
    notifyUserPermissionsChanged();
    setIsSystemLocked(false);
    setAuthUser(null);
    setActiveTab('dashboard');
  };

  const lowStockCount = products.filter(p => p.stock <= p.minStock).length;
  const isViewportLocked = activeTab === 'contabilidad' && lockViewportScroll;

  useEffect(() => {
    if (isViewportLocked) {
      window.scrollTo(0, 0);
    }
  }, [isViewportLocked]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 antialiased">
        <div className="flex flex-col items-center gap-3 text-slate-300">
          <div className="w-10 h-10 bg-emerald-600/20 border border-emerald-500/30 rounded-xl flex items-center justify-center">
            <Building2 size={20} className="text-emerald-400 animate-pulse" />
          </div>
          <span className="text-xs font-medium text-slate-400">Verificando sesión...</span>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  if (isSystemLocked) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <PinLockScreen
          title="Terminal Bloqueada por Seguridad"
          subtitle="Sesión protegida por inactividad o bloqueo manual. Ingrese su PIN para reanudar."
          moduleName="SIRO ADMIN"
          onUnlockSuccess={() => {
            setIsSystemLocked(false);
            sessionStorage.removeItem('erp_system_locked');
          }}
          onLogout={handleLogout}
        />
      </div>
    );
  }

  return (
    <div className={`${isViewportLocked ? 'min-h-[100dvh] md:h-screen md:overflow-hidden' : 'min-h-[100dvh]'} w-full max-w-full overflow-x-clip bg-slate-50 flex flex-col md:flex-row font-sans select-none antialiased`}>

      
      {/* DESKTOP SIDEBAR NAVIGATION WITH ALL MODULES */}
      <aside 
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => setSidebarHovered(false)}
        className={`bg-slate-950 text-slate-300 ${sidebarCollapsed ? 'w-20' : 'w-64'} border-r border-slate-800 shrink-0 hidden md:flex print:hidden flex-col justify-between z-30 shadow-xl select-none transition-all duration-300 ease-in-out h-screen sticky top-0`}
      >
        <div className="flex flex-col h-full min-h-0">
          {/* Header */}
          <div className={`p-4 border-b border-slate-800/60 flex items-center ${sidebarCollapsed ? 'flex-col justify-center gap-3' : 'justify-between gap-2'}`}>
            <div className="flex items-center gap-3 overflow-hidden">
              <div className="w-9 h-9 bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 rounded-xl flex items-center justify-center shrink-0">
                <Building2 size={18} className="text-emerald-400" />
              </div>
              {!sidebarCollapsed && (
                <div className="leading-tight truncate">
                  <span className="font-sans font-extrabold text-xs tracking-tight text-white block truncate">SIRO ADMIN</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={togglePinSidebar}
              className={`p-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition cursor-pointer shrink-0 ${
                sidebarPinned
                  ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/40 hover:bg-emerald-600/30'
                  : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
              }`}
              title={sidebarPinned ? 'Desfijar menú' : 'Fijar menú'}
            >
              <Pin size={13} className={sidebarPinned ? 'fill-emerald-400 text-emerald-400' : ''} />
            </button>
          </div>

          {/* Navigation Links Scrollable Area */}
          <nav className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
            {authorizedSections.map((sec) => (
              <div key={sec.key}>
                {!sidebarCollapsed && (
                  <div className="px-2 pb-1.5 text-[10px] uppercase font-mono tracking-wider font-extrabold text-slate-400">
                    {sec.title}
                  </div>
                )}
                <div className="space-y-1">
                  {sec.items.map((item) => {
                    const isSelected = activeTab === item.id || (item.id === 'ventas' && activeTab === 'pos');
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleTabChange(item.id)}
                        className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center p-2.5 relative' : 'justify-between px-3 py-2'} rounded-xl text-xs font-bold transition cursor-pointer active:scale-98 gpu-smooth ${
                          isSelected ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                        }`}
                        title={sidebarCollapsed ? item.label : ''}
                      >
                        <div className="flex items-center gap-3">
                          <Icon size={15} />
                          {!sidebarCollapsed && <span>{item.label}</span>}
                        </div>
                        {!sidebarCollapsed && item.hasBadge && lowStockCount > 0 && (
                          <span className="bg-rose-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                            {lowStockCount}
                          </span>
                        )}
                        {sidebarCollapsed && item.hasBadge && lowStockCount > 0 && (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Footer */}
          <div className={`${sidebarCollapsed ? 'p-2 flex flex-col items-center gap-2' : 'p-3 space-y-2.5'} border-t border-slate-800/60 bg-slate-950/40`}>
            {!sidebarCollapsed && (
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{authUser.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">@{authUser.username} · {authUser.role}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 border border-slate-800 transition cursor-pointer shrink-0"
                  title="Cerrar Sesión"
                >
                  <LogOut size={14} />
                </button>
              </div>
            )}
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-xl bg-slate-900 hover:bg-rose-950/80 text-slate-400 hover:text-rose-400 border border-slate-800 transition cursor-pointer"
                title="Cerrar Sesión"
              >
                <LogOut size={14} />
              </button>
            )}
            {!sidebarCollapsed && (
              <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono px-1">
                <Clock size={11} className="text-emerald-400 shrink-0" />
                <span>{currentTime.toLocaleTimeString('es-NI')}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* MOBILE SIDEBAR DRAWER OVERLAY (invocado desde la barra única TopCorporateBar y bottom nav) */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            {/* Backdrop */}
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
            />
            {/* Drawer Content */}
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="relative w-72 max-w-[85vw] bg-slate-950 text-slate-300 flex flex-col justify-between h-full z-10 shadow-2xl border-r border-slate-800"
            >
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Building2 size={18} className="text-emerald-400" />
                  <span className="font-extrabold text-xs text-white">SIRO ADMIN</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg bg-slate-900 border border-slate-800"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Quick Module Filter for Mobile */}
              <div className="p-3 border-b border-slate-800/70 bg-slate-900/60 shrink-0">
                <div className="relative">
                  <input
                    type="text"
                    value={mobileSearchQuery}
                    onChange={(e) => setMobileSearchQuery(e.target.value)}
                    placeholder="Filtrar módulos..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-hidden focus:border-emerald-500"
                  />
                  {mobileSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setMobileSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Mobile Nav Links */}
              <nav className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar overscroll-contain">
                {filteredMobileSections.map((sec) => (
                  <div key={sec.key}>
                    <div className="px-2 pb-1 text-[10px] uppercase font-mono tracking-wider font-extrabold text-slate-400">
                      {sec.title}
                    </div>
                    <div className="space-y-1">
                      {sec.items.map((item) => {
                        const isSelected = activeTab === item.id || (item.id === 'ventas' && activeTab === 'pos');
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleTabChange(item.id)}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer gpu-smooth ${
                              isSelected ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-white hover:bg-slate-900'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <Icon size={16} />
                              <span className="capitalize">{item.label}</span>
                            </div>
                            {item.hasBadge && lowStockCount > 0 && (
                              <span className="bg-rose-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                                {lowStockCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>

              <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
                <div className="min-w-0 text-left">
                  <div className="text-xs font-bold text-white truncate">{authUser.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">@{authUser.username}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-rose-950/70 text-rose-400 border border-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <LogOut size={13} />
                  <span>Salir</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* WORKSPACE AREA - FULL WIDTH FIT */}
      <div className={`flex-1 flex flex-col min-w-0 w-full max-w-full overflow-x-clip ${isViewportLocked ? 'min-h-[100dvh] md:min-h-0 md:h-screen md:overflow-hidden' : 'min-h-[100dvh]'}`}>
        <TopCorporateBar
          activeTab={activeTab}
          setActiveTab={handleTabChange}
          allowedTabs={allowedTabs}
          currentUserId={authUser.id}
          invoices={invoices}
          purchases={purchases}
          products={products}
          purchaseOrders={purchaseOrders}
          onOpenMobileMenu={() => setMobileSidebarOpen(prev => !prev)}
          mobileSidebarOpen={mobileSidebarOpen}
        />

        {/* Barra superior de cambio de módulo no bloqueante */}
        {isPendingTabSwitch && (
          <div className="fixed top-0 left-0 right-0 h-0.5 bg-emerald-500 z-50 animate-pulse shadow-xs" />
        )}

        {accountingBanner && (
          <div className={`mx-2.5 sm:mx-4 mt-2.5 sm:mt-3 p-2.5 sm:p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs font-semibold shrink-0 ${
            accountingBanner.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              : accountingBanner.type === 'warning'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          }`}>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                accountingBanner.type === 'error'
                  ? 'bg-rose-500'
                  : accountingBanner.type === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`} />
              <span className="break-words">{accountingBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setAccountingBanner(null)}
              className="px-2.5 py-1 text-[11px] font-bold uppercase rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 cursor-pointer shrink-0"
            >
              Entendido
            </button>
          </div>
        )}
        <main className={`flex-1 p-2 sm:p-3 md:p-4 pb-[76px] md:pb-4 w-full max-w-full min-w-0 overflow-x-clip flex flex-col min-h-0 ${isViewportLocked ? 'md:overflow-hidden' : ''}`}>
          <ModuleErrorBoundary resetKey={activeTab}>
          <Suspense fallback={<ModuleLoadingFallback />}>
            <div
              key={activeTab}
              className={`flex-1 flex flex-col w-full max-w-full min-w-0 min-h-0 ${isViewportLocked ? 'md:overflow-hidden' : ''}`}
            >
              {(allowedTabs.size === 0 || !allowedTabs.has(activeTab)) && (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-slate-200 shadow-xs">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mb-3">
                    <Lock size={22} />
                  </div>
                  <h2 className="text-base font-bold text-slate-900">Acceso Restringido</h2>
                  <p className="text-xs text-slate-500 mt-1 max-w-md">
                    Tu usuario no tiene permisos asignados para acceder a este módulo. Solicita al Administrador habilitar los permisos correspondientes.
                  </p>
                </div>
              )}

              {activeTab === 'dashboard' && allowedTabs.has('dashboard') && (
                <DashboardView
                  invoices={invoices}
                  products={products}
                  clients={clients}
                  suppliers={suppliers}
                  purchases={purchases}
                  creditDebitNotes={creditDebitNotes}
                  onNavigate={handleTabChange}
                />
              )}

              {(activeTab === 'ventas' || activeTab === 'pos') && (allowedTabs.has('ventas') || allowedTabs.has('pos')) && (
                <VentasView
                  products={products}
                  clients={clients}
                  invoices={invoices}
                  categories={categories}
                  onAddInvoice={handleAddInvoice}
                  onRefundInvoice={handleRefundInvoice}
                  onUpdateInvoice={handleUpdateInvoice}
                  onAddClient={handleAddClient}
                  onUpdateProductStock={handleUpdateProductStock}
                  temporarySales={temporarySales}
                  setTemporarySales={setTemporarySales}
                  restoreSaleRequest={restoreSaleRequest}
                  onClearRestoreSaleRequest={() => setRestoreSaleRequest(null)}
                  onRestoreSaleToPOS={(sale) => setRestoreSaleRequest(sale)}
                  creditDebitNotes={creditDebitNotes}
                  onAddCreditDebitNote={handleAddCreditDebitNote}
                  onUpdateCreditDebitNote={handleUpdateCreditDebitNote}
                  initialSubTab="pos"
                />
              )}

              {activeTab === 'inventario' && allowedTabs.has('inventario') && (
                <InventoryView
                  products={products}
                  categories={categories}
                  purchases={purchases}
                  invoices={invoices}
                  creditDebitNotes={creditDebitNotes}
                  onAddProduct={handleAddProduct}
                  onUpdateProduct={handleUpdateProduct}
                  onDeleteProduct={handleDeleteProduct}
                  onImportProducts={handleImportProducts}
                  onAddCategory={handleAddCategory}
                />
              )}

              {activeTab === 'clientes' && allowedTabs.has('clientes') && (
                <ClientsView
                  clients={clients}
                  invoices={invoices}
                  creditDebitNotes={creditDebitNotes}
                  onAddClient={handleAddClient}
                  onUpdateClient={handleUpdateClient}
                  onDeleteClient={handleDeleteClient}
                />
              )}

              {activeTab === 'proveedores' && allowedTabs.has('proveedores') && (
                <SuppliersView
                  suppliers={suppliers}
                  purchases={purchases}
                  purchaseOrders={purchaseOrders}
                  onAddSupplier={handleAddSupplier}
                  onUpdateSupplier={handleUpdateSupplier}
                  onDeleteSupplier={handleDeleteSupplier}
                />
              )}

              {activeTab === 'compras' && allowedTabs.has('compras') && (
                <PurchasesView
                  purchases={purchases}
                  purchaseOrders={purchaseOrders}
                  suppliers={suppliers}
                  products={products}
                  onAddPurchase={handleAddPurchase}
                  onUpdatePurchase={handleUpdatePurchase}
                  onVoidPurchase={handleVoidPurchase}
                  onAddPurchaseOrder={handleAddPurchaseOrder}
                  onUpdatePurchaseOrder={handleUpdatePurchaseOrder}
                  onDeletePurchaseOrder={handleDeletePurchaseOrder}
                  onUpdateProductStock={handleUpdateProductStock}
                  onUpdateProductsFromPurchase={handleUpdateProductsFromPurchase}
                  onAddSupplier={handleAddSupplier}
                />
              )}

              {(activeTab === 'cuentas_por_cobrar' || activeTab === 'cobrar') && (allowedTabs.has('cuentas_por_cobrar') || allowedTabs.has('cobrar')) && (
                <ReceivablesView
                  invoices={invoices}
                  clients={clients}
                  onUpdateInvoice={handleUpdateInvoice}
                  onNavigateToPOS={() => handleTabChange('ventas')}
                />
              )}

              {(activeTab === 'cuentas_por_pagar' || activeTab === 'pagar') && (allowedTabs.has('cuentas_por_pagar') || allowedTabs.has('pagar')) && (
                <PayablesView
                  purchases={purchases}
                  suppliers={suppliers}
                  onUpdatePurchase={handleUpdatePurchase}
                  onNavigateToPurchases={() => handleTabChange('compras')}
                />
              )}

              {activeTab === 'gastos' && allowedTabs.has('gastos') && <GastosView initialSuppliers={suppliers} />}
              {activeTab === 'personal' && allowedTabs.has('personal') && <PersonalView />}
              {activeTab === 'planilla' && allowedTabs.has('planilla') && <PlanillaView />}
              {activeTab === 'caja' && allowedTabs.has('caja') && <CajaView />}
              {(activeTab === 'banco' || activeTab === 'bancos') && (allowedTabs.has('banco') || allowedTabs.has('bancos')) && (
                <BancosView
                  invoices={invoices}
                  purchases={purchases}
                  onNavigateToTab={handleTabChange}
                />
              )}
              {activeTab === 'contabilidad' && allowedTabs.has('contabilidad') && (
                <ContabilidadView
                  invoices={invoices}
                  purchases={purchases}
                  creditDebitNotes={creditDebitNotes}
                  clients={clients}
                  suppliers={suppliers}
                  products={products}
                  onViewportLockChange={setLockViewportScroll}
                  onNavigateToTab={handleTabChange}
                />
              )}
              {activeTab === 'activos_fijos' && allowedTabs.has('activos_fijos') && (
                <ActivosFijosView
                  onNavigateToContabilidad={() => handleTabChange('contabilidad')}
                />
              )}
              {activeTab === 'finanzas' && allowedTabs.has('finanzas') && (
                <FinanzasView
                  invoices={invoices}
                  purchases={purchases}
                  creditDebitNotes={creditDebitNotes}
                  onNavigateToTab={handleTabChange}
                />
              )}
              {activeTab === 'tributos' && allowedTabs.has('tributos') && <TributosView purchases={purchases} invoices={invoices} />}
              {activeTab === 'reportes' && allowedTabs.has('reportes') && <ReportesView invoices={invoices} purchases={purchases} products={products} />}
              {activeTab === 'auditoria' && allowedTabs.has('auditoria') && <AuditoriaView />}
              {activeTab === 'respaldos' && allowedTabs.has('respaldos') && (
                <RespaldosView
                  products={products}
                  clients={clients}
                  invoices={invoices}
                  suppliers={suppliers}
                  purchases={purchases}
                  categories={categories}
                  onRestoreSystem={handleRestoreSystem}
                  onClearSystemData={handleClearSystemData}
                  onLoadDemoData={handleLoadDemoData}
                />
              )}
              {(activeTab === 'productos' || activeTab === 'fichas_productos') &&
                (allowedTabs.has('productos') || allowedTabs.has('fichas_productos')) && (
                <SiroProductsView
                  products={products}
                  onRefreshProducts={() => {
                    void syncWorker.pullAllWatchedNow();
                  }}
                  onProductDeleted={(deletedId) => {
                    setProducts((prev) => {
                      const next = prev.filter((p) => String(p.id) !== String(deletedId));
                      localStorage.setItem('pos_products', JSON.stringify(next));
                      syncWorker.syncSnapshotFromRemote('productos', next);
                      return next;
                    });
                  }}
                />
              )}
              {activeTab === 'colecciones' && allowedTabs.has('colecciones') && (
                <SiroCollectionsView products={products} />
              )}
              {activeTab === 'atributos' && allowedTabs.has('atributos') && (
                <SiroAttributesView />
              )}
              {activeTab === 'siro_club' && allowedTabs.has('siro_club') && (
                <SiroClubView />
              )}
              {activeTab === 'catalogo_api' && allowedTabs.has('catalogo_api') && (
                <SiroCatalogApiView />
              )}
              {activeTab === 'parametros_generales' && allowedTabs.has('parametros_generales') && <ParametrosGeneralesView />}
              {activeTab === 'usuarios' && allowedTabs.has('usuarios') && (
                <UsuariosView
                  currentUser={authUser}
                  onLogout={handleLogout}
                  onCurrentUserUpdated={(updatedUser) => {
                    setAuthUser(updatedUser);
                    notifyUserPermissionsChanged();
                  }}
                />
              )}
            </div>
          </Suspense>
          </ModuleErrorBoundary>
        </main>

        <footer className={`hidden md:block bg-white border-t border-slate-200 text-slate-400 py-3 px-6 text-center text-xs mt-auto w-full shrink-0 ${isViewportLocked ? 'md:hidden' : ''}`}>
          <div className="w-full flex flex-col sm:flex-row justify-between items-center gap-2">
            <span>SIRO ADMIN • Plataforma Comercial & ERP</span>
            <span>© 2026</span>
          </div>
        </footer>
      </div>

      {/* BARRA DE NAVEGACIÓN INFERIOR MÓVIL (Máximo 5 accesos distribuidos sin desbordamiento) */}
      <nav 
        aria-label="Navegación Móvil Rápida"
        className="fixed bottom-0 left-0 right-0 z-40 w-full max-w-full bg-slate-950/95 backdrop-blur-md border-t border-slate-800 text-slate-400 pt-1 px-1.5 flex md:hidden items-center justify-between gap-0.5 shadow-2xl gpu-smooth"
        style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom))' }}
      >
        {allowedTabs.has('dashboard') && (
          <button
            type="button"
            onClick={() => handleTabChange('dashboard')}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition active:scale-95 cursor-pointer min-h-[48px] ${
              activeTab === 'dashboard'
                ? 'text-emerald-400 bg-emerald-500/10 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutDashboard size={18} className={activeTab === 'dashboard' ? 'text-emerald-400' : ''} />
            <span className="text-[10px] mt-0.5 truncate max-w-full">Inicio</span>
          </button>
        )}

        {allowedTabs.has('ventas') && (
          <button
            type="button"
            onClick={() => handleTabChange('ventas')}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition active:scale-95 cursor-pointer min-h-[48px] ${
              activeTab === 'ventas' || activeTab === 'pos'
                ? 'text-emerald-400 bg-emerald-500/10 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShoppingBag size={18} className={activeTab === 'ventas' || activeTab === 'pos' ? 'text-emerald-400' : ''} />
            <span className="text-[10px] mt-0.5 truncate max-w-full">Ventas</span>
          </button>
        )}

        {allowedTabs.has('caja') && (
          <button
            type="button"
            onClick={() => handleTabChange('caja')}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition active:scale-95 cursor-pointer min-h-[48px] ${
              activeTab === 'caja'
                ? 'text-emerald-400 bg-emerald-500/10 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <DollarSign size={18} className={activeTab === 'caja' ? 'text-emerald-400' : ''} />
            <span className="text-[10px] mt-0.5 truncate max-w-full">Caja</span>
          </button>
        )}

        {allowedTabs.has('inventario') && (
          <button
            type="button"
            onClick={() => handleTabChange('inventario')}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition active:scale-95 cursor-pointer min-h-[48px] relative ${
              activeTab === 'inventario'
                ? 'text-emerald-400 bg-emerald-500/10 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Package size={18} className={activeTab === 'inventario' ? 'text-emerald-400' : ''} />
            <span className="text-[10px] mt-0.5 truncate max-w-full">Stock</span>
            {lowStockCount > 0 && (
              <span className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-rose-500" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className={`flex-1 min-w-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition active:scale-95 cursor-pointer min-h-[48px] ${
            mobileSidebarOpen
              ? 'text-emerald-400 bg-emerald-500/10 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Menu size={18} />
          <span className="text-[10px] mt-0.5 truncate max-w-full">Módulos</span>
        </button>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
