import React, { useState, useMemo, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { 
  Plus, 
  Search, 
  Edit2, 
  Trash2, 
  AlertTriangle, 
  TrendingUp, 
  DollarSign, 
  X, 
  PackageCheck,
  PackageOpen,
  Upload,
  AlertCircle,
  Package,
  Layers,
  ArrowUpDown,
  BookOpen,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldAlert,
  FileText,
  Printer,
  Calculator,
  ChevronRight,
  Sparkles,
  Warehouse,
  Building2,
  MapPin,
  FileSpreadsheet,
  FileUp,
  Download,
  CheckCircle2,
  HelpCircle,
  RefreshCw,
  Tag,
  Scale,
  Wrench
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Product, ProductTaxType, Subcategory, InventoryMovement, InventoryAdjustment, Bodega, UnitOfMeasure, ProductBrand, Purchase, Invoice, CreditDebitNote } from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { syncWorker } from '../services/backgroundSyncWorker';
import { getStorageMode } from '../lib/storageService';
import {
  MAX_SPREADSHEET_FILE_BYTES,
  SPREADSHEET_ALLOWED_MIMES,
  SPREADSHEET_OR_JSON_ALLOWED_EXTENSIONS,
  containsDangerousTextPayload,
  hasValidBinaryMagicBytes,
  validateUploadedFile
} from '../utils/fileValidation';
import { hoyLocal } from '../utils/dateUtils';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import SiroInventorySpaceManager from './SiroInventorySpaceManager';

const DEFAULT_UNITS: UnitOfMeasure[] = [
  { id: 'unit-und', code: 'UND', name: 'Unidad', abbreviation: 'und' },
  { id: 'unit-undg', code: 'UND-G', name: 'Unidad General', abbreviation: 'und-g' },
  { id: 'unit-caja', code: 'CAJA', name: 'Caja', abbreviation: 'cj' },
  { id: 'unit-paq', code: 'PAQ', name: 'Paquete', abbreviation: 'paq' },
  { id: 'unit-doc', code: 'DOC', name: 'Docena', abbreviation: 'doc' },
  { id: 'unit-par', code: 'PAR', name: 'Par', abbreviation: 'par' },
  { id: 'unit-kg', code: 'KG', name: 'Kilogramo', abbreviation: 'kg' },
  { id: 'unit-lb', code: 'LB', name: 'Libra', abbreviation: 'lb' },
  { id: 'unit-lt', code: 'LT', name: 'Litro', abbreviation: 'lt' },
  { id: 'unit-gal', code: 'GAL', name: 'Galón', abbreviation: 'gal' },
  { id: 'unit-mt', code: 'MT', name: 'Metro', abbreviation: 'm' },
  { id: 'unit-rollo', code: 'ROLLO', name: 'Rollo', abbreviation: 'rollo' }
];

function resolveProductTaxOption(_product?: Partial<Product>): { taxType: ProductTaxType; taxRate: number } {
  return { taxType: 'sin_iva', taxRate: 0 };
}

const safeNum = (val: unknown, fallback = 0): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};
const fmt2 = (val: unknown): string => safeNum(val, 0).toFixed(2);
const fmt1 = (val: unknown): string => safeNum(val, 0).toFixed(1);
const isEntradaMovementType = (type: unknown): boolean => {
  const t = String(type || '').trim().toLowerCase();
  return t === 'entrada' || t === 'ajuste_entrada' || t === 'compra' || t === 'devolucion_venta';
};
const getMovementTotalValue = (m: any): number => {
  if (m?.totalValue !== undefined && m?.totalValue !== null && Number.isFinite(Number(m.totalValue))) {
    return Number(m.totalValue);
  }
  if (m?.totalCost !== undefined && m?.totalCost !== null && Number.isFinite(Number(m.totalCost))) {
    return Number(m.totalCost);
  }
  return safeNum(m?.quantity) * safeNum(m?.unitCost);
};

const parseMovementTimestamp = (rawDate: unknown): number => {
  const s = String(rawDate || '').trim();
  if (!s) return 0;
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    if (s.includes('T')) {
      const parsed = Date.parse(s);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12, 0, 0);
  }
  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmyMatch) {
    return Date.UTC(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]), 12, 0, 0);
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatKardexDate = (rawDate: unknown): string => {
  const s = String(rawDate || '').trim();
  if (!s) return '—';
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const dmyMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[1]}/${dmyMatch[2]}/${dmyMatch[3]}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return s;
};

const normInvText = (v: unknown): string => String(v ?? '').trim().toLowerCase();

interface InventoryViewProps {
  products: Product[];
  categories: string[];
  purchases?: Purchase[];
  invoices?: Invoice[];
  creditDebitNotes?: CreditDebitNote[];
  onAddProduct: (product: Product) => void;
  onUpdateProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onImportProducts: (imported: Product[]) => void;
  onAddCategory?: (category: string) => void;
}

type MainTabType = 'productos' | 'parametros' | 'utilidades';
type ParamSubTab = 'unidades' | 'categorias' | 'bodegas' | 'marcas';
type UtilSubTab = 'movimientos' | 'kardex' | 'ajustes' | 'utilidades';

export default function InventoryView({
  products,
  categories,
  purchases = [],
  invoices = [],
  creditDebitNotes = [],
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onImportProducts,
  onAddCategory
}: InventoryViewProps) {
  const { can } = useUserPermissions();
  const canCrearProd = can('inventario.crear');
  const canAjustes = can('inventario.ajustes');
  const canCostos = can('inventario.costos');
  const canImportar = can('inventario.importar');

  // Navigation Main Tabs & Grouped SubTabs
  const [activeMainTab, setActiveMainTab] = useState<MainTabType>('productos');
  const [paramSubTab, setParamSubTab] = useState<ParamSubTab>('unidades');
  const [utilSubTab, setUtilSubTab] = useState<UtilSubTab>('movimientos');
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showInvToast = (text: string, type: 'success' | 'error' = 'error') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(prev => (prev?.text === text ? null : prev)), 5000);
  };
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    if (activeMainTab === 'utilidades' && utilSubTab === 'utilidades' && !canCostos) {
      setUtilSubTab('movimientos');
    }
  }, [activeMainTab, utilSubTab, canCostos]);

  // Local Storage state for Subcategories (Limpio por defecto)
  const [subcategories, setSubcategories] = useState<Subcategory[]>(() => {
    try {
      const saved = localStorage.getItem('inv_subcategories');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  });

  // Local Storage state for Movements (sincronizado con Kardex y módulo de Ventas/Compras)
  const [movements, setMovements] = useState<InventoryMovement[]>(() => {
    try {
      const saved = localStorage.getItem('inv_movements');
      const localList: InventoryMovement[] = saved ? JSON.parse(saved) : [];
      const kardexList = inventoryCostingService.getMovements();
      if (kardexList.length === 0) return localList;
      const seenIds = new Set(localList.map(m => m.id));
      const missingFromKardex = kardexList.filter(m => !seenIds.has(m.id) && !String(m.id).startsWith('mov_seed_'));
      return [...missingFromKardex.reverse(), ...localList];
    } catch (e) {}
    return [];
  });

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const saved = localStorage.getItem('inv_movements');
        const parsed: InventoryMovement[] = saved ? JSON.parse(saved) : [];
        setMovements(parsed);
      } catch {}
    };
    const handleMovementsUpdated = (e: Event) => {
      const customEvt = e as CustomEvent<InventoryMovement[]>;
      if (Array.isArray(customEvt.detail)) {
        setMovements(customEvt.detail);
      } else {
        syncFromStorage();
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'inv_movements') syncFromStorage();
    };
    window.addEventListener('inv-movements-updated', handleMovementsUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('inv-movements-updated', handleMovementsUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Local Storage state for Adjustments (Limpio por defecto)
  const [adjustments, setAdjustments] = useState<InventoryAdjustment[]>(() => {
    try {
      const saved = localStorage.getItem('inv_adjustments');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  });

  // Local Storage state for Bodegas (Limpio con 1 Bodega Principal por defecto)
  const [bodegas, setBodegas] = useState<Bodega[]>(() => {
    try {
      const saved = localStorage.getItem('inv_bodegas');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [
      { id: 'bod-1', code: 'BOD-01', name: 'Bodega Principal', location: 'Sede Principal', manager: 'Administrador', isDefault: true, status: 'Activa' }
    ];
  });

  // Unidades de Medida (Parámetros)
  const [units, setUnits] = useState<UnitOfMeasure[]>(() => {
    try {
      const saved = localStorage.getItem('inv_units');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return DEFAULT_UNITS;
  });
  const [showUnitModal, setShowUnitModal] = useState(false);
  const [editUnitId, setEditUnitId] = useState<string | null>(null);
  const [unitCodeInput, setUnitCodeInput] = useState('');
  const [unitNameInput, setUnitNameInput] = useState('');
  const [unitAbbrInput, setUnitAbbrInput] = useState('');

  // Marcas de Productos (Parámetros)
  const [brands, setBrands] = useState<ProductBrand[]>(() => {
    try {
      const saved = localStorage.getItem('inv_brands');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [showBrandModal, setShowBrandModal] = useState(false);
  const [editBrandId, setEditBrandId] = useState<string | null>(null);
  const [brandNameInput, setBrandNameInput] = useState('');
  const [brandDescInput, setBrandDescInput] = useState('');

  // Bodegas Management Modal State
  const [showBodegaModal, setShowBodegaModal] = useState(false);
  const [editBodegaId, setEditBodegaId] = useState<string | null>(null);
  const [bodegaCode, setBodegaCode] = useState('');
  const [bodegaName, setBodegaName] = useState('');
  const [bodegaLocation, setBodegaLocation] = useState('');
  const [bodegaManager, setBodegaManager] = useState('');

  const applyingRemoteInvRef = useRef(false);

  // Sincronización bidireccional con Supabase para bodegas, movimientos_inventario y ajustes_inventario
  useEffect(() => {
    syncWorker.observeStateChange('bodegas', bodegas);
    syncWorker.observeStateChange('movimientos_inventario', movements);
    syncWorker.observeStateChange('ajustes_inventario', adjustments);

    const reconcileInv = <T extends { id: string | number }>(
      collectionName: string,
      prevItems: T[],
      remoteItems: any[],
      naturalKeyFn?: (item: any) => string | null
    ): T[] => {
      const pendingUpserts = syncWorker.getPendingDocIds(collectionName);
      const pendingDeletes = syncWorker.getPendingDeleteIds(collectionName);
      const prevById = new Map<string, T>(prevItems.map(item => [String(item.id), item]));
      const reconciledMap = new Map<string, T>();
      const seenNaturalKeys = new Set<string>();

      for (const r of remoteItems) {
        if (!r || !r.id) continue;
        const id = String(r.id);
        if (pendingDeletes.has(id)) continue;
        const nk = naturalKeyFn ? naturalKeyFn(r) : null;
        if (nk && seenNaturalKeys.has(nk)) continue;
        if (nk) seenNaturalKeys.add(nk);
        reconciledMap.set(id, r as T);
      }

      for (const pendingId of pendingUpserts) {
        const localItem = prevById.get(pendingId);
        if (localItem) {
          reconciledMap.set(pendingId, localItem);
        }
      }

      return Array.from(reconciledMap.values());
    };

    const unsub = syncWorker.subscribeRemoteUpdates((collectionName, remoteItems) => {
      if (getStorageMode() === 'local') return;
      if (collectionName === 'bodegas') {
        applyingRemoteInvRef.current = true;
        setBodegas(prev => {
          const next = reconcileInv<Bodega>('bodegas', prev, remoteItems, (b) =>
            b?.code ? String(b.code).trim().toLowerCase() : null
          );
          const finalList = next.length > 0 ? next : prev;
          try {
            localStorage.setItem('inv_bodegas', JSON.stringify(finalList));
          } catch {}
          syncWorker.syncSnapshotFromRemote('bodegas', finalList);
          return finalList;
        });
        setTimeout(() => { applyingRemoteInvRef.current = false; }, 0);
      } else if (collectionName === 'movimientos_inventario') {
        applyingRemoteInvRef.current = true;
        setMovements(prev => {
          const pendingDeletes = syncWorker.getPendingDeleteIds('movimientos_inventario');
          const mergedById = new Map<string, InventoryMovement>();
          const prevById = new Map<string, InventoryMovement>();
          for (const item of prev) {
            if (!item || !item.id) continue;
            const id = String(item.id);
            if (id.startsWith('mov_seed_') || pendingDeletes.has(id)) continue;
            prevById.set(id, item);
          }

          for (const raw of remoteItems) {
            if (!raw || !raw.id) continue;
            const id = String(raw.id);
            if (id.startsWith('mov_seed_') || pendingDeletes.has(id)) continue;
            const localMatch = prevById.get(id);
            const r = raw as InventoryMovement;
            if (localMatch) {
              mergedById.set(id, {
                ...localMatch,
                ...r,
                productId: r.productId && !/^\d+$/.test(String(r.productId)) ? r.productId : (localMatch.productId || r.productId),
                productCode: r.productCode || localMatch.productCode || '',
                productName: r.productName || localMatch.productName || '',
                concept: r.concept || localMatch.concept || '',
                reference: r.reference || localMatch.reference || '',
                bodegaId: r.bodegaId || localMatch.bodegaId,
                bodegaNombre: r.bodegaNombre || localMatch.bodegaNombre,
                unitCost: safeNum(r.unitCost) > 0 ? safeNum(r.unitCost) : safeNum(localMatch.unitCost),
                totalValue: getMovementTotalValue(r) > 0 ? getMovementTotalValue(r) : getMovementTotalValue(localMatch)
              });
            } else {
              mergedById.set(id, r);
            }
          }

          // Preservar movimientos locales creados desde Compras/Ventas/Ajustes que aún no hayan sido hidratados del servidor
          for (const [id, localItem] of prevById.entries()) {
            if (!mergedById.has(id)) {
              mergedById.set(id, localItem);
            }
          }

          const next = Array.from(mergedById.values());
          try {
            localStorage.setItem('inv_movements', JSON.stringify(next));
          } catch {}
          syncWorker.syncSnapshotFromRemote('movimientos_inventario', next);
          return next;
        });
        setTimeout(() => { applyingRemoteInvRef.current = false; }, 0);
      } else if (collectionName === 'ajustes_inventario') {
        applyingRemoteInvRef.current = true;
        setAdjustments(prev => {
          const next = reconcileInv<InventoryAdjustment>('ajustes_inventario', prev, remoteItems);
          try {
            localStorage.setItem('inv_adjustments', JSON.stringify(next));
          } catch {}
          syncWorker.syncSnapshotFromRemote('ajustes_inventario', next);
          return next;
        });
        setTimeout(() => { applyingRemoteInvRef.current = false; }, 0);
      }
    });

    syncWorker.watchRemoteCollection('bodegas');
    syncWorker.watchRemoteCollection('movimientos_inventario');
    syncWorker.watchRemoteCollection('ajustes_inventario');

    return () => {
      unsub();
    };
  }, []);

  // Persist state (localStorage + Supabase via syncWorker)
  useEffect(() => {
    try {
      localStorage.setItem('inv_units', JSON.stringify(units));
    } catch (e) {}
  }, [units]);

  useEffect(() => {
    try {
      localStorage.setItem('inv_brands', JSON.stringify(brands));
    } catch (e) {}
  }, [brands]);

  useEffect(() => {
    try {
      localStorage.setItem('inv_subcategories', JSON.stringify(subcategories));
    } catch (e) {}
  }, [subcategories]);

  useEffect(() => {
    try {
      localStorage.setItem('inv_movements', JSON.stringify(movements));
    } catch (e) {}
    if (!applyingRemoteInvRef.current) {
      syncWorker.observeStateChange('movimientos_inventario', movements);
    }
  }, [movements]);

  useEffect(() => {
    try {
      localStorage.setItem('inv_adjustments', JSON.stringify(adjustments));
    } catch (e) {}
    if (!applyingRemoteInvRef.current) {
      syncWorker.observeStateChange('ajustes_inventario', adjustments);
    }
  }, [adjustments]);

  useEffect(() => {
    try {
      localStorage.setItem('inv_bodegas', JSON.stringify(bodegas));
    } catch (e) {}
    if (!applyingRemoteInvRef.current) {
      syncWorker.observeStateChange('bodegas', bodegas);
    }
  }, [bodegas]);

  // =========================================================================
  // SUB-MODULE 1: CATALOGO STATES & LOGIC
  // =========================================================================
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [selectedSubcategoryFilter, setSelectedSubcategoryFilter] = useState<string>('Todas');
  const [showCategoryFilterMenu, setShowCategoryFilterMenu] = useState(false);
  const categoryFilterRef = useRef<HTMLDivElement>(null);
  const [selectedBodegaFilter, setSelectedBodegaFilter] = useState<string>('Todas');
  const [filterLowStock, setFilterLowStock] = useState(false);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (categoryFilterRef.current && !categoryFilterRef.current.contains(event.target as Node)) {
        setShowCategoryFilterMenu(false);
      }
    };
    if (showCategoryFilterMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showCategoryFilterMenu]);

  // Modal / Form state for Add/Edit
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  // Form Fields State
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('UND');
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState<number>(0);
  const [wholesalePrice, setWholesalePrice] = useState<number>(0);
  const [cost, setCost] = useState<number>(0);
  const [stock, setStock] = useState<number>(0);
  const [minStock, setMinStock] = useState<number>(2);
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [taxRate, setTaxRate] = useState<number>(15);
  const [taxType, setTaxType] = useState<ProductTaxType>('sin_iva');
  const [bodega, setBodega] = useState<string>('Bodega Principal - Central');
  const [ubicacionBodega, setUbicacionBodega] = useState<string>('');
  const [stockPorBodega, setStockPorBodega] = useState<Record<string, number>>({});
  const [formError, setFormError] = useState<string>('');

  // Process catalog filters
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = String(p.name || '').toLowerCase().includes(q) || 
                            String(p.code || '').toLowerCase().includes(q);
      const matchesCategory = selectedCategory === 'Todos' || p.category === selectedCategory;
      const matchesSubcategory = selectedSubcategoryFilter === 'Todas' || p.subcategory === selectedSubcategoryFilter;
      const isLow = safeNum(p.stock) <= safeNum(p.minStock);
      const matchesLowStock = !filterLowStock || isLow;
      const matchesBodega = selectedBodegaFilter === 'Todas' || 
                            p.bodega === selectedBodegaFilter || 
                            (p.stockPorBodega && p.stockPorBodega[selectedBodegaFilter] !== undefined);

      return matchesSearch && matchesCategory && matchesSubcategory && matchesLowStock && matchesBodega;
    });
  }, [products, searchQuery, selectedCategory, selectedSubcategoryFilter, filterLowStock, selectedBodegaFilter]);

  // Catalog Totals Summary
  const summary = useMemo(() => {
    const totalItems = products.reduce((acc, p) => acc + safeNum(p.stock), 0);
    const totalCostValue = products.reduce((acc, p) => acc + (safeNum(p.cost) * safeNum(p.stock)), 0);
    const totalEstValue = products.reduce((acc, p) => acc + (safeNum(p.price) * safeNum(p.stock)), 0);
    const lowStockItems = products.filter(p => safeNum(p.stock) <= safeNum(p.minStock)).length;

    return {
      totalItems,
      totalCostValue,
      totalEstValue,
      potentialProfit: totalEstValue - totalCostValue,
      lowStockItems
    };
  }, [products]);

  // Open modal for Create
  const handleOpenCreate = () => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para crear productos.');
      return;
    }
    setEditingProductId(null);
    setFormError('');
    setCode((Math.floor(10000000 + Math.random() * 90000000)).toString());
    setName('');
    setUnit(units[0]?.code || 'UND');
    setBrand('');
    setDescription('');
    setPrice(0);
    setWholesalePrice(0);
    setCost(0);
    setStock(0);
    setMinStock(2);
    setCategory(categories[0] || 'Electrónica');
    setSubcategory('');
    setTaxType('sin_iva');
    setTaxRate(15);
    setBodega(bodegas.find(b => b.isDefault)?.name || bodegas[0]?.name || 'Bodega Principal - Central');
    setUbicacionBodega('');
    setStockPorBodega({});
    setShowFormModal(true);
  };

  // Open modal for Edit
  const handleOpenEdit = (product: Product) => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para editar productos.');
      return;
    }
    setEditingProductId(product.id);
    setFormError('');
    setCode(String(product.code || ''));
    setName(String(product.name || ''));
    setUnit((product.unit || 'UND').toUpperCase());
    setBrand(product.brand || '');
    setDescription(product.description || '');
    setPrice(safeNum(product.price));
    setWholesalePrice(safeNum(product.wholesalePrice));
    setCost(safeNum(product.cost));
    setStock(safeNum(product.stock));
    setMinStock(safeNum(product.minStock));
    setCategory(String(product.category || categories[0] || 'General'));
    setSubcategory(product.subcategory || '');
    const resolvedTax = resolveProductTaxOption(product);
    setTaxType(resolvedTax.taxType);
    setTaxRate(resolvedTax.taxRate);
    setBodega(product.bodega || bodegas[0]?.name || 'Bodega Principal - Central');
    setUbicacionBodega(product.ubicacionBodega || '');
    setStockPorBodega(product.stockPorBodega || {});
    setShowFormModal(true);
  };

  // Handle Product Form Submit
  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear.');
      return;
    }
    const cleanCode = code.trim();
    const cleanName = name.trim();
    if (!cleanName || !cleanCode) {
      setFormError('El código SKU y el nombre comercial del producto son obligatorios.');
      return;
    }
    const duplicateSku = products.find(
      p => p.code.trim().toLowerCase() === cleanCode.toLowerCase() && p.id !== editingProductId
    );
    if (duplicateSku) {
      setFormError(`El código SKU "${cleanCode}" ya pertenece a "${duplicateSku.name}". Use un código único.`);
      return;
    }
    if (price < 0 || cost < 0) {
      setFormError('El costo y el precio de venta no pueden ser negativos.');
      return;
    }
    setFormError('');

    if (editingProductId) {
      const existingProd = products.find(p => p.id === editingProductId);
      const updatedProduct: Product = {
        id: editingProductId,
        code: cleanCode,
        name: cleanName,
        unit: unit.trim().toUpperCase() || 'UND',
        brand: brand.trim() || undefined,
        description: description.trim() || undefined,
        price,
        wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
        cost,
        stock: existingProd ? existingProd.stock : stock,
        minStock,
        category,
        subcategory: subcategory || undefined,
        taxRate,
        taxType,
        bodega,
        ubicacionBodega: ubicacionBodega.trim() || undefined,
        stockPorBodega: existingProd?.stockPorBodega || (Object.keys(stockPorBodega).length > 0 ? stockPorBodega : undefined)
      };
      onUpdateProduct(updatedProduct);
      showInvToast(`Producto "${cleanName}" actualizado correctamente.`, 'success');
    } else {
      const newProduct: Product = {
        id: `prod-${Date.now()}`,
        code: cleanCode,
        name: cleanName,
        unit: unit.trim().toUpperCase() || 'UND',
        brand: brand.trim() || undefined,
        description: description.trim() || undefined,
        price,
        wholesalePrice: wholesalePrice > 0 ? wholesalePrice : undefined,
        cost,
        stock,
        minStock,
        category,
        subcategory: subcategory || undefined,
        taxRate,
        taxType,
        bodega,
        ubicacionBodega: ubicacionBodega.trim() || undefined,
        stockPorBodega: Object.keys(stockPorBodega).length > 0 ? stockPorBodega : { [bodega]: stock }
      };
      onAddProduct(newProduct);
      showInvToast(`Producto "${cleanName}" ingresado al catálogo.`, 'success');

      // Register initial stock movement
      if (stock > 0) {
        const newMov: InventoryMovement = {
          id: `mov-${Date.now()}`,
          date: new Date().toISOString().split('T')[0],
          productId: newProduct.id,
          productName: newProduct.name,
          productCode: newProduct.code,
          type: 'entrada',
          quantity: stock,
          previousStock: 0,
          newStock: stock,
          unitCost: cost,
          totalValue: stock * cost,
          concept: `Stock inicial - ${bodega}`,
          reference: 'INV-ALTA',
          user: 'Usuario Sistema'
        };
        setMovements(prev => [newMov, ...prev]);
        inventoryCostingService.sincronizarMovimientoCatalogo(newMov);
      }
    }
    setShowFormModal(false);
  };

  // Handle Save / Delete Unit of Measure
  const handleSaveUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para gestionar unidades de medida.');
      return;
    }
    const cleanCode = unitCodeInput.trim().toUpperCase();
    const cleanName = unitNameInput.trim();
    if (!cleanCode || !cleanName) {
      showInvToast('Código y nombre de la unidad son obligatorios.');
      return;
    }
    const duplicate = units.find(u => u.code.toUpperCase() === cleanCode && u.id !== editUnitId);
    if (duplicate) {
      showInvToast(`Ya existe una unidad con el código "${cleanCode}".`);
      return;
    }
    if (editUnitId) {
      setUnits(prev => prev.map(u => u.id === editUnitId ? {
        ...u,
        code: cleanCode,
        name: cleanName,
        abbreviation: unitAbbrInput.trim() || cleanCode.toLowerCase()
      } : u));
      showInvToast(`Unidad "${cleanCode}" actualizada.`, 'success');
    } else {
      setUnits(prev => [...prev, {
        id: `unit-${Date.now()}`,
        code: cleanCode,
        name: cleanName,
        abbreviation: unitAbbrInput.trim() || cleanCode.toLowerCase()
      }]);
      showInvToast(`Unidad "${cleanCode}" agregada.`, 'success');
    }
    setShowUnitModal(false);
    setEditUnitId(null);
    setUnitCodeInput('');
    setUnitNameInput('');
    setUnitAbbrInput('');
  };

  const handleDeleteUnit = (u: UnitOfMeasure) => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear.');
      return;
    }
    if (units.length <= 1) {
      showInvToast('Debe conservar al menos una unidad de medida activa.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Unidad de Medida',
      message: `¿Desea eliminar la unidad "${u.code} - ${u.name}"?`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: () => {
        setUnits(prev => prev.filter(item => item.id !== u.id));
        showInvToast(`Unidad "${u.code}" eliminada.`, 'success');
      }
    });
  };

  // Handle Save / Delete Brand
  const handleSaveBrand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para gestionar marcas.');
      return;
    }
    const cleanName = brandNameInput.trim();
    if (!cleanName) {
      showInvToast('El nombre de la marca es obligatorio.');
      return;
    }
    const duplicate = brands.find(b => b.name.toLowerCase() === cleanName.toLowerCase() && b.id !== editBrandId);
    if (duplicate) {
      showInvToast(`La marca "${cleanName}" ya está registrada.`);
      return;
    }
    if (editBrandId) {
      setBrands(prev => prev.map(b => b.id === editBrandId ? {
        ...b,
        name: cleanName,
        description: brandDescInput.trim() || undefined
      } : b));
      showInvToast(`Marca "${cleanName}" actualizada.`, 'success');
    } else {
      setBrands(prev => [...prev, {
        id: `brand-${Date.now()}`,
        name: cleanName,
        description: brandDescInput.trim() || undefined
      }]);
      showInvToast(`Marca "${cleanName}" registrada.`, 'success');
    }
    setShowBrandModal(false);
    setEditBrandId(null);
    setBrandNameInput('');
    setBrandDescInput('');
  };

  const handleDeleteBrand = (b: ProductBrand) => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Marca',
      message: `¿Desea eliminar la marca "${b.name}"?`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: () => {
        setBrands(prev => prev.filter(item => item.id !== b.id));
        showInvToast(`Marca "${b.name}" eliminada.`, 'success');
      }
    });
  };

  // Handle save Bodega
  const handleSaveBodega = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para gestionar bodegas.');
      return;
    }
    if (!bodegaName.trim() || !bodegaCode.trim()) {
      showInvToast('Código y nombre de la bodega son obligatorios.');
      return;
    }

    if (editBodegaId) {
      setBodegas(prev => prev.map(b => b.id === editBodegaId ? {
        ...b,
        code: bodegaCode.trim().toUpperCase(),
        name: bodegaName.trim(),
        location: bodegaLocation.trim() || undefined,
        manager: bodegaManager.trim() || undefined
      } : b));
    } else {
      const newBod: Bodega = {
        id: `bod-${Date.now()}`,
        code: bodegaCode.trim().toUpperCase(),
        name: bodegaName.trim(),
        location: bodegaLocation.trim() || undefined,
        manager: bodegaManager.trim() || undefined,
        isDefault: bodegas.length === 0,
        status: 'Activa'
      };
      setBodegas(prev => [...prev, newBod]);
    }

    setShowBodegaModal(false);
    setEditBodegaId(null);
    setBodegaCode('');
    setBodegaName('');
    setBodegaLocation('');
    setBodegaManager('');
  };

  // Handle delete Bodega
  const handleDeleteBodega = (id: string, name: string) => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Bodega',
      message: `¿Es seguro que desea eliminar la bodega "${name}"?`,
      confirmLabel: 'Eliminar Bodega',
      variant: 'danger',
      onConfirm: () => {
        setBodegas(prev => prev.filter(b => b.id !== id));
        showInvToast(`Bodega "${name}" eliminada.`, 'success');
      }
    });
  };

  // Delete product
  const handleDeleteCheck = (id: string, name: string) => {
    if (!canCrearProd) {
      showInvToast('Permiso denegado: requiere inventario.crear para eliminar productos.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Producto',
      message: `¿Es seguro que desea eliminar el producto "${name}" del inventario?`,
      confirmLabel: 'Eliminar Producto',
      variant: 'danger',
      onConfirm: () => {
        onDeleteProduct(id);
        showInvToast(`Producto "${name}" eliminado del inventario.`, 'success');
      }
    });
  };

  // Import JSON
  const handleImportCatalog = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateUploadedFile(file, {
      allowedExtensions: ['json'],
      allowedMimeTypes: ['application/json', 'text/json', 'text/plain', ''],
      maxBytes: MAX_SPREADSHEET_FILE_BYTES
    });
    if (!validation.ok) {
      showInvToast(validation.error || 'Archivo JSON no permitido.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = String(event.target?.result || '');
        if (containsDangerousTextPayload(text)) {
          showInvToast('Archivo rechazado por contener contenido potencialmente inseguro.');
          return;
        }
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && parsed.length > 0 && 'code' in parsed[0]) {
          onImportProducts(parsed.slice(0, 10000));
          showInvToast('¡Inventario cargado exitosamente!', 'success');
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.products)) {
          onImportProducts(parsed.products.slice(0, 10000));
          if (parsed.subcategories) setSubcategories(parsed.subcategories);
          if (parsed.movements) setMovements(parsed.movements);
          if (parsed.adjustments) setAdjustments(parsed.adjustments);
          showInvToast('¡Respaldo completo de inventario importado!', 'success');
        } else {
          showInvToast('Formato de copia de seguridad inválido.');
        }
      } catch (err) {
        showInvToast('Error al leer el archivo de copia de seguridad.');
      }
    };
    reader.readAsText(file);
  };

  // =========================================================================
  // EXCEL / CSV TEMPLATE GENERATOR & EXCEL IMPORT SYSTEM
  // =========================================================================
  const [importPreviewProducts, setImportPreviewProducts] = useState<Product[] | null>(null);
  const [showImportPreviewModal, setShowImportPreviewModal] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  // 1. Descargar Plantilla Oficial de Excel (.xlsx)
  const handleDownloadExcelTemplate = () => {
    const templateRows = [
      {
        'Código / SKU': 'PROD-1001',
        'Nombre del Producto': 'Laptop Lenovo ThinkPad E14 Gen 4',
        'Categoría': 'Electrónica',
        'Subcategoría': 'Computadoras',
        'Precio Contado (C$)': 850.00,
        'Precio Mayorista (C$)': 790.00,
        'Costo Unitario (C$)': 620.00,
        'Stock Inicial': 15,
        'Stock Mínimo': 3,
        'Bodega': 'Bodega Principal - Central',
        'Ubicación Bodega': 'Pasillo 1, Estante A-2',
        'Tasa IVA (%)': 15,
        'Unidad Medida': 'UND'
      },
      {
        'Código / SKU': 'PROD-1002',
        'Nombre del Producto': 'Mouse Inalámbrico Ergonómico 2.4GHz',
        'Categoría': 'Electrónica',
        'Subcategoría': 'Periféricos',
        'Precio Contado (C$)': 25.00,
        'Precio Mayorista (C$)': 22.00,
        'Costo Unitario (C$)': 14.50,
        'Stock Inicial': 40,
        'Stock Mínimo': 5,
        'Bodega': 'Bodega Principal - Central',
        'Ubicación Bodega': 'Pasillo 2, Estante B-1',
        'Tasa IVA (%)': 15,
        'Unidad Medida': 'UND'
      },
      {
        'Código / SKU': 'PROD-1003',
        'Nombre del Producto': 'Cargador Rápido GaN 65W Tipo C',
        'Categoría': 'Electrónica',
        'Subcategoría': 'Cargadores y Cables',
        'Precio Contado (C$)': 32.00,
        'Precio Mayorista (C$)': 28.00,
        'Costo Unitario (C$)': 18.00,
        'Stock Inicial': 30,
        'Stock Mínimo': 6,
        'Bodega': 'Bodega Sucursal Norte',
        'Ubicación Bodega': 'Estante C-4',
        'Tasa IVA (%)': 15,
        'Unidad Medida': 'UND'
      },
      {
        'Código / SKU': 'PROD-1004',
        'Nombre del Producto': 'Silla Ergonómica Ejecutiva Malla',
        'Categoría': 'Hogar y Oficina',
        'Subcategoría': 'Mobiliario',
        'Precio Contado (C$)': 175.00,
        'Precio Mayorista (C$)': 155.00,
        'Costo Unitario (C$)': 110.00,
        'Stock Inicial': 10,
        'Stock Mínimo': 2,
        'Bodega': 'Bodega Principal - Central',
        'Ubicación Bodega': 'Zona A-Muebles',
        'Tasa IVA (%)': 15,
        'Unidad Medida': 'UND'
      }
    ];

    const instructionsRows = [
      { 'GUÍA DE IMPORTACIÓN ERP': '=============================================================' },
      { 'GUÍA DE IMPORTACIÓN ERP': 'INSTRUCCIONES PARA LA CARGA MASIVA DE PRODUCTOS EN EL SISTEMA' },
      { 'GUÍA DE IMPORTACIÓN ERP': '=============================================================' },
      { 'GUÍA DE IMPORTACIÓN ERP': '1. Modifique la hoja "Productos" respetando los nombres de los encabezados.' },
      { 'GUÍA DE IMPORTACIÓN ERP': '2. "Código / SKU": Debe ser único por producto (e.g. 75010010, PROD-001).' },
      { 'GUÍA DE IMPORTACIÓN ERP': '3. "Nombre del Producto": Campo obligatorio.' },
      { 'GUÍA DE IMPORTACIÓN ERP': '4. "Precio Contado", "Precio Mayorista" y "Costo Unitario": Valores numéricos en C$.' },
      { 'GUÍA DE IMPORTACIÓN ERP': '5. "Stock Inicial": Cantidad con la que ingresará el producto.' },
      { 'GUÍA DE IMPORTACIÓN ERP': '6. "Bodega": Nombre exacto de la bodega. Si no existe, se asignará a Bodega Principal.' },
      { 'GUÍA DE IMPORTACIÓN ERP': '7. Guarde el archivo en formato .XLSX o .CSV para subirlo desde el sistema.' }
    ];

    const wb = XLSX.utils.book_new();

    // Worksheets
    const wsProducts = XLSX.utils.json_to_sheet(templateRows);
    wsProducts['!cols'] = [
      { wch: 18 }, // SKU
      { wch: 38 }, // Nombre
      { wch: 20 }, // Categoría
      { wch: 22 }, // Subcategoría
      { wch: 20 }, // Precio Contado
      { wch: 22 }, // Precio Mayorista
      { wch: 20 }, // Costo Unitario
      { wch: 15 }, // Stock Inicial
      { wch: 15 }, // Stock Min
      { wch: 28 }, // Bodega
      { wch: 22 }, // Ubicación
      { wch: 14 }, // IVA
      { wch: 15 }  // Unidad
    ];

    const wsInstructions = XLSX.utils.json_to_sheet(instructionsRows);
    wsInstructions['!cols'] = [{ wch: 90 }];

    XLSX.utils.book_append_sheet(wb, wsProducts, 'Productos');
    XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instrucciones');

    XLSX.writeFile(wb, 'Plantilla_Importacion_Productos_ERP.xlsx');
  };

  // 2. Leer y Procesar Archivo de Excel (.xlsx, .xls) o .CSV
  const handleImportExcelFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateUploadedFile(file, {
      allowedExtensions: SPREADSHEET_OR_JSON_ALLOWED_EXTENSIONS,
      allowedMimeTypes: SPREADSHEET_ALLOWED_MIMES,
      maxBytes: MAX_SPREADSHEET_FILE_BYTES
    });
    if (!validation.ok) {
      showInvToast(validation.error || 'Archivo de importación no permitido.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();

    if (validation.extension === 'json') {
      reader.onload = (event) => {
        try {
          const text = String(event.target?.result || '');
          if (containsDangerousTextPayload(text)) {
            showInvToast('Contenido peligroso detectado en archivo JSON.');
            return;
          }
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setImportPreviewProducts(parsed.slice(0, 10000));
            setShowImportPreviewModal(true);
          } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.products)) {
            setImportPreviewProducts(parsed.products.slice(0, 10000));
            setShowImportPreviewModal(true);
          } else {
            showInvToast('Formato JSON no reconocido.');
          }
        } catch (err) {
          showInvToast('Error al leer el archivo JSON.');
        }
      };
      reader.readAsText(file);
    } else {
      reader.onload = (event) => {
        try {
          const arrayBuffer = event.target?.result as ArrayBuffer;
          if ((validation.extension === 'xlsx' || validation.extension === 'xls') && !hasValidBinaryMagicBytes(arrayBuffer, validation.extension)) {
            showInvToast('La firma binaria del archivo no coincide con un documento Excel válido.');
            return;
          }
          const data = new Uint8Array(arrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          
          const sheetName = workbook.SheetNames.includes('Productos') 
            ? 'Productos' 
            : workbook.SheetNames[0];
          
          const worksheet = workbook.Sheets[sheetName];
          const rawRows: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

          if (!rawRows || rawRows.length === 0) {
            showInvToast('El archivo cargado está vacío o no contiene filas con datos.');
            return;
          }

          const parsedProducts: Product[] = [];

          rawRows.forEach((row, index) => {
            // Normalizar encabezados (quitar tildes, minúsculas, espacios)
            const normalizedRow: Record<string, any> = {};
            Object.keys(row).forEach(key => {
              const cleanKey = key.trim().toLowerCase()
                .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
              normalizedRow[cleanKey] = row[key];
            });

            const code = String(
              normalizedRow['codigo / sku'] || 
              normalizedRow['codigo/sku'] || 
              normalizedRow['codigo'] || 
              normalizedRow['sku'] || 
              `PROD-${Math.floor(100000 + Math.random() * 900000)}`
            ).trim();

            const name = String(
              normalizedRow['nombre del producto'] || 
              normalizedRow['nombre de producto'] || 
              normalizedRow['nombre'] || 
              normalizedRow['producto'] || 
              normalizedRow['descripcion'] || ''
            ).trim();

            if (!name) return; // Omitir filas sin nombre

            const category = String(
              normalizedRow['categoria'] || 'General'
            ).trim() || 'General';

            const subcategory = String(
              normalizedRow['subcategoria'] || ''
            ).trim();

            const price = parseFloat(
              normalizedRow['precio contado (c$)'] || 
              normalizedRow['precio contado'] || 
              normalizedRow['precio'] || 
              normalizedRow['precio venta'] || 0
            ) || 0;

            const wholesalePrice = parseFloat(
              normalizedRow['precio mayorista (c$)'] || 
              normalizedRow['precio mayorista'] || 
              normalizedRow['mayorista'] || 0
            ) || undefined;

            const cost = parseFloat(
              normalizedRow['costo unitario (c$)'] || 
              normalizedRow['costo unitario'] || 
              normalizedRow['costo'] || 0
            ) || 0;

            const stock = parseInt(
              normalizedRow['stock inicial'] || 
              normalizedRow['existencia inicial'] || 
              normalizedRow['stock'] || 
              normalizedRow['existencia'] || 0
            ) || 0;

            const minStock = parseInt(
              normalizedRow['stock minimo'] || 
              normalizedRow['stock min'] || 2
            ) || 2;

            const bodega = String(
              normalizedRow['bodega'] || 
              normalizedRow['almacen'] || bodegas[0]?.name || 'Bodega Principal - Central'
            ).trim() || 'Bodega Principal - Central';

            const ubicacionBodega = String(
              normalizedRow['ubicacion bodega'] || 
              normalizedRow['ubicacion'] || ''
            ).trim();

            const rawTaxVal =
              normalizedRow['tasa iva (%)'] ??
              normalizedRow['tasa iva'] ??
              normalizedRow['iva'] ??
              normalizedRow['impuesto'];
            const rawTaxStr = String(rawTaxVal ?? '').trim().toUpperCase();
            let taxRate = 15;
            let taxType: ProductTaxType = 'iva_15';
            if (rawTaxStr.includes('SIN IVA') || rawTaxStr === 'SIN_IVA') {
              taxRate = 0;
              taxType = 'sin_iva';
            } else if (rawTaxStr.includes('EXENTO') || rawTaxStr === '0' || rawTaxStr === '0%') {
              taxRate = 0;
              taxType = 'exento';
            } else if (rawTaxVal !== undefined && rawTaxVal !== '') {
              const parsedTax = parseFloat(rawTaxStr.replace('%', ''));
              if (!isNaN(parsedTax)) {
                if (parsedTax === 0) {
                  taxRate = 0;
                  taxType = 'exento';
                } else {
                  taxRate = 15;
                  taxType = 'iva_15';
                }
              }
            }

            const unit = String(
              normalizedRow['unidad medida'] || 
              normalizedRow['unidad de medida'] || 
              normalizedRow['unidad'] || 'UND'
            ).trim().toUpperCase();

            parsedProducts.push({
              id: `prod-excel-${Date.now()}-${index}`,
              code,
              name,
              category,
              subcategory: subcategory || undefined,
              price,
              wholesalePrice: wholesalePrice && wholesalePrice > 0 ? wholesalePrice : undefined,
              cost,
              stock,
              minStock,
              bodega,
              ubicacionBodega: ubicacionBodega || undefined,
              taxRate,
              taxType,
              unit
            });
          });

          if (parsedProducts.length === 0) {
            showInvToast('No se detectaron filas de productos válidos en la plantilla Excel.');
            return;
          }

          setImportPreviewProducts(parsedProducts);
          setShowImportPreviewModal(true);

        } catch (err) {
          console.error(err);
          showInvToast('Error al interpretar el archivo Excel. Verifique que no esté corrupto y use la plantilla oficial.');
        }
      };
      reader.readAsArrayBuffer(file);
    }

    e.target.value = '';
  };

  // 3. Confirmar e Importar Productos al Sistema
  const handleConfirmImportProducts = () => {
    if (!canImportar) {
      showInvToast('Permiso denegado: requiere inventario.importar para importar inventario.');
      return;
    }
    if (!importPreviewProducts || importPreviewProducts.length === 0) return;

    if (importMode === 'replace') {
      onImportProducts(importPreviewProducts);
      showInvToast(`¡Catálogo reemplazado! Se registraron ${importPreviewProducts.length} productos.`, 'success');
    } else {
      // Fusionar y actualizar
      const existingMap = new Map(products.map(p => [p.code.trim().toUpperCase(), p]));
      let updatedCount = 0;
      let addedCount = 0;

      const finalCatalog = [...products];

      importPreviewProducts.forEach(newP => {
        const key = newP.code.trim().toUpperCase();
        if (existingMap.has(key)) {
          const existing = existingMap.get(key)!;
          const idx = finalCatalog.findIndex(p => p.id === existing.id);
          if (idx !== -1) {
            finalCatalog[idx] = {
              ...existing,
              ...newP,
              id: existing.id // Mantiene ID original
            };
            updatedCount++;
          }
        } else {
          finalCatalog.push(newP);
          addedCount++;
        }
      });

      onImportProducts(finalCatalog);
      showInvToast(`Importación completada: ${addedCount} nuevos agregados, ${updatedCount} actualizados.`, 'success');
    }

    setShowImportPreviewModal(false);
    setImportPreviewProducts(null);
  };

  // =========================================================================
  // SUB-MODULE 2: CATEGORIAS Y SUBCATEGORIAS
  // =========================================================================
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (categories.includes(trimmed)) {
      showInvToast(`La categoría "${trimmed}" ya existe.`);
      return;
    }
    if (onAddCategory) {
      onAddCategory(trimmed);
    } else {
      const stored = localStorage.getItem('pos_categories');
      const currentCats = stored ? JSON.parse(stored) : categories;
      const updated = [...currentCats, trimmed];
      localStorage.setItem('pos_categories', JSON.stringify(updated));
    }
    setNewCategoryName('');
    setShowCategoryModal(false);
  };

  const [showSubcatModal, setShowSubcatModal] = useState(false);
  const [newSubcatCategory, setNewSubcatCategory] = useState(categories[0] || 'Electrónica');
  const [newSubcatName, setNewSubcatName] = useState('');
  const [newSubcatDesc, setNewSubcatDesc] = useState('');

  const handleAddSubcategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubcatName.trim()) return;

    const newSub: Subcategory = {
      id: `sub-${Date.now()}`,
      categoryName: newSubcatCategory,
      name: newSubcatName.trim(),
      description: newSubcatDesc.trim() || undefined
    };

    setSubcategories(prev => [...prev, newSub]);
    setNewSubcatName('');
    setNewSubcatDesc('');
    setShowSubcatModal(false);
  };

  const handleDeleteSubcategory = (id: string, name: string) => {
    setConfirmConfig({
      title: 'Eliminar Subcategoría',
      message: `¿Desea eliminar la subcategoría "${name}"?`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: () => {
        setSubcategories(prev => prev.filter(s => s.id !== id));
        showInvToast(`Subcategoría "${name}" eliminada.`, 'success');
      }
    });
  };

  // Subcategories available for selected category in Product modal
  const availableSubcategoriesForCat = useMemo(() => {
    return subcategories.filter(s => s.categoryName === category);
  }, [subcategories, category]);

  // =========================================================================
  // SUB-MODULE 3: MOVIMIENTOS DE INVENTARIO
  // =========================================================================
  const [movementSearch, setMovementSearch] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('todos');
  const [showManualMovModal, setShowManualMovModal] = useState(false);

  // Form for manual movement
  const [movProductId, setMovProductId] = useState<string>(products[0]?.id || '');
  const [movType, setMovType] = useState<'entrada' | 'salida'>('entrada');
  const [movQty, setMovQty] = useState<number>(1);
  const [movConcept, setMovConcept] = useState('');
  const [movRef, setMovRef] = useState('');

  // Fuente consolidada y deduplicada de todos los movimientos de inventario
  // Combina movimientos persistidos (locales/remotos/kardex) con compras, ventas, notas de crédito y ajustes reales
  const unifiedMovements = useMemo(() => {
    const prodById = new Map<string, Product>();
    const prodByCode = new Map<string, Product>();
    const prodByName = new Map<string, Product>();
    for (const p of products) {
      if (!p) continue;
      if (p.id) prodById.set(String(p.id), p);
      const c = normInvText(p.code);
      if (c) prodByCode.set(c, p);
      const n = normInvText(p.name);
      if (n) prodByName.set(n, p);
    }

    const resolveProduct = (ref: { productId?: unknown; productCode?: unknown; productName?: unknown }): Product | null => {
      const pid = String(ref.productId ?? '').trim();
      if (pid && prodById.has(pid)) return prodById.get(pid)!;
      const code = normInvText(ref.productCode);
      if (code && prodByCode.has(code)) return prodByCode.get(code)!;
      const name = normInvText(ref.productName);
      if (name && prodByName.has(name)) return prodByName.get(name)!;
      return null;
    };

    const scoreMovement = (m: InventoryMovement): number => {
      let score = 0;
      const concept = String(m.concept || '').trim();
      if (concept && concept.length > 10 && !['compra', 'venta', 'movimiento'].includes(concept.toLowerCase())) score += 3;
      if (String(m.reference || '').trim()) score += 2;
      if (m.bodegaId || m.bodegaNombre) score += 2;
      if (safeNum(m.unitCost) > 0) score += 2;
      if (safeNum(m.previousStock) > 0 || safeNum(m.newStock) > 0) score += 1;
      if (!String(m.id || '').startsWith('mi_')) score += 1;
      return score;
    };

    // 1. Combinar movimientos registrados (estado + servicio de costeo) deduplicando por id
    const rawById = new Map<string, InventoryMovement>();
    const costingMovs = inventoryCostingService.getMovements();
    for (const srcList of [movements, costingMovs]) {
      for (const m of srcList) {
        if (!m || !m.id) continue;
        const id = String(m.id);
        if (id.startsWith('mov_seed_')) continue;
        const resolved = resolveProduct({
          productId: m.productId,
          productCode: m.productCode,
          productName: m.productName
        });
        const normalized: InventoryMovement = resolved
          ? {
              ...m,
              productId: resolved.id,
              productCode: resolved.code || m.productCode || '',
              productName: resolved.name || m.productName || ''
            }
          : m;
        const existing = rawById.get(id);
        if (!existing || scoreMovement(normalized) > scoreMovement(existing)) {
          rawById.set(id, normalized);
        }
      }
    }

    // 2. Índices de documentos autoritativos para evitar duplicados cliente vs servidor (ej. mov_cmp_* vs mi_compra_*)
    const purchaseByRef = new Map<string, Purchase>();
    const purchaseById = new Map<string, Purchase>();
    const purchaseByNumber = new Map<string, Purchase>();
    for (const pur of purchases) {
      if (!pur) continue;
      if (pur.id) {
        purchaseById.set(normInvText(pur.id), pur);
        purchaseByRef.set(normInvText(`compra_${pur.id}`), pur);
        purchaseByRef.set(normInvText(pur.id), pur);
      }
      if (pur.number) {
        purchaseByRef.set(normInvText(pur.number), pur);
        purchaseByNumber.set(normInvText(pur.number), pur);
      }
    }

    const invoiceByRef = new Map<string, Invoice>();
    const invoiceById = new Map<string, Invoice>();
    const invoiceByNumber = new Map<string, Invoice>();
    for (const inv of invoices) {
      if (!inv) continue;
      if (inv.id) {
        invoiceById.set(normInvText(inv.id), inv);
        invoiceByRef.set(normInvText(`venta_${inv.id}`), inv);
        invoiceByRef.set(normInvText(inv.id), inv);
      }
      if (inv.number) {
        invoiceByRef.set(normInvText(inv.number), inv);
        invoiceByNumber.set(normInvText(inv.number), inv);
      }
    }

    const noteByRef = new Map<string, CreditDebitNote>();
    for (const nc of creditDebitNotes) {
      if (!nc) continue;
      if (nc.id) {
        noteByRef.set(normInvText(nc.id), nc);
        noteByRef.set(normInvText(`nc_${nc.id}`), nc);
      }
      if (nc.number) noteByRef.set(normInvText(nc.number), nc);
    }

    const adjByRef = new Map<string, InventoryAdjustment>();
    for (const adj of adjustments) {
      if (!adj) continue;
      if (adj.id) adjByRef.set(normInvText(adj.id), adj);
      if (adj.code) adjByRef.set(normInvText(adj.code), adj);
    }

    const matchPurchaseForMovement = (m: InventoryMovement): Purchase | null => {
      const ref = normInvText(m.reference);
      if (ref && purchaseByRef.has(ref)) return purchaseByRef.get(ref)!;
      const idNorm = normInvText(m.id);
      for (const [pid, pur] of purchaseById.entries()) {
        if (pid.length >= 4 && idNorm.includes(pid)) return pur;
      }
      const concept = normInvText(m.concept);
      if (concept) {
        for (const [num, pur] of purchaseByNumber.entries()) {
          if (num.length >= 4 && concept.includes(num)) return pur;
        }
      }
      return null;
    };

    const matchInvoiceForMovement = (m: InventoryMovement): Invoice | null => {
      const ref = normInvText(m.reference);
      if (ref && invoiceByRef.has(ref)) return invoiceByRef.get(ref)!;
      const idNorm = normInvText(m.id);
      for (const [iid, inv] of invoiceById.entries()) {
        if (iid.length >= 4 && idNorm.includes(iid)) return inv;
      }
      const concept = normInvText(m.concept);
      if (concept) {
        for (const [num, inv] of invoiceByNumber.entries()) {
          if (num.length >= 4 && concept.includes(num)) return inv;
        }
      }
      return null;
    };

    const matchNoteForMovement = (m: InventoryMovement): CreditDebitNote | null => {
      const ref = normInvText(m.reference);
      if (ref && noteByRef.has(ref)) return noteByRef.get(ref)!;
      const concept = normInvText(m.concept);
      if (concept) {
        for (const [key, nc] of noteByRef.entries()) {
          if (key.length >= 4 && concept.includes(key)) return nc;
        }
      }
      return null;
    };

    const matchAdjForMovement = (m: InventoryMovement): InventoryAdjustment | null => {
      const ref = normInvText(m.reference);
      if (ref && adjByRef.has(ref)) return adjByRef.get(ref)!;
      const idNorm = normInvText(m.id);
      for (const [key, adj] of adjByRef.entries()) {
        if (key.length >= 4 && idNorm.includes(key)) return adj;
      }
      return null;
    };

    // Contadores para deduplicar cliente vs servidor por documento+producto+dirección
    const docBucketBest = new Map<string, InventoryMovement>();
    const standaloneMovements: InventoryMovement[] = [];
    const seenDocKeys = new Set<string>();

    // Procesar primero los registros con mayor riqueza de metadatos
    const sortedRaw = Array.from(rawById.values()).sort((a, b) => scoreMovement(b) - scoreMovement(a));

    for (const m of sortedRaw) {
      const qty = safeNum(m.quantity);
      if (qty <= 0) continue;
      const isIn = isEntradaMovementType(m.type);
      const tNorm = normInvText(m.type);
      let docKey: string | null = null;

      if (tNorm === 'compra' || tNorm === 'devolucion_compra' || normInvText(m.reference).startsWith('compra_') || normInvText(m.id).startsWith('mov_cmp_') || normInvText(m.id).startsWith('mi_compra_')) {
        const pur = matchPurchaseForMovement(m);
        if (pur) {
          docKey = `pur|${pur.id}|${m.productId}|${isIn ? 'in' : 'out'}`;
        }
      } else if (tNorm === 'venta' || normInvText(m.id).startsWith('mov_vta_') || normInvText(m.id).startsWith('mi_venta_')) {
        const inv = matchInvoiceForMovement(m);
        if (inv) {
          docKey = `inv|${inv.id}|${m.productId}|${isIn ? 'in' : 'out'}`;
        }
      } else if (tNorm === 'devolucion_venta') {
        const nc = matchNoteForMovement(m);
        if (nc) {
          docKey = `nc|${nc.id}|${m.productId}|in`;
        } else {
          const inv = matchInvoiceForMovement(m);
          if (inv) {
            docKey = `inv|${inv.id}|${m.productId}|in`;
          }
        }
      } else if (tNorm === 'ajuste_entrada' || tNorm === 'ajuste_salida') {
        const adj = matchAdjForMovement(m);
        if (adj) {
          docKey = `adj|${adj.id}|${m.productId}|${isIn ? 'in' : 'out'}`;
        }
      }

      if (docKey) {
        if (!docBucketBest.has(docKey)) {
          docBucketBest.set(docKey, m);
          seenDocKeys.add(docKey);
        } else {
          const existing = docBucketBest.get(docKey)!;
          if (scoreMovement(m) > scoreMovement(existing)) {
            docBucketBest.set(docKey, m);
          }
        }
      } else {
        // Evitar que filas huérfanas con productId numérico sin código/nombre dupliquen o ensucien
        const hasValidProduct = Boolean(resolveProduct(m));
        if (hasValidProduct || (m.productName && String(m.productName).trim().length > 0)) {
          standaloneMovements.push(m);
        }
      }
    }

    const result: InventoryMovement[] = [...docBucketBest.values(), ...standaloneMovements];

    // 3. Reconstruir movimientos faltantes desde Compras autoritativas
    for (const pur of purchases) {
      if (!pur || !Array.isArray(pur.items) || pur.items.length === 0) continue;
      const isAnulada = pur.status === 'anulada';
      const purSubtotal = safeNum(pur.subtotal);
      const purTax = safeNum(pur.taxTotal);
      const purTotal = safeNum(pur.total);
      const gastosTotal = pur.gastosCompra && pur.gastosCompra.capitalizarEnInventario !== false
        ? safeNum(pur.gastosCompra.total)
        : 0;
      const totalUnits = pur.items.reduce((acc, it) => acc + safeNum(it.quantity), 0);
      const totalValueBase = pur.items.reduce((acc, it) => acc + (safeNum(it.subtotal) || safeNum(it.cost) * safeNum(it.quantity)), 0);
      const taxNeedsProrate = purTax > 0 && purSubtotal > 0 && Math.abs(purSubtotal + purTax - purTotal) < 1.5;

      // Agrupar líneas de la misma compra por producto para evitar inconsistencias
      const groupedByProd = new Map<string, { prod: Product; qty: number; totalCost: number }>();
      for (const item of pur.items) {
        const qty = safeNum(item.quantity);
        if (qty <= 0) continue;
        const resolved = resolveProduct({
          productId: item.productId,
          productCode: item.code,
          productName: item.name
        });
        if (!resolved) continue;

        let unitCost = safeNum(item.costoPuestoBodega);
        if (unitCost <= 0) {
          const baseLine = safeNum(item.subtotal) || safeNum(item.cost) * qty;
          let lineLanded = baseLine;
          if (taxNeedsProrate && totalValueBase > 0) {
            lineLanded += (baseLine / totalValueBase) * purTax;
          }
          if (safeNum(item.gastoAsignadoLinea) > 0) {
            lineLanded += safeNum(item.gastoAsignadoLinea);
          } else if (safeNum(item.gastoAsignadoUnitario) > 0) {
            lineLanded += safeNum(item.gastoAsignadoUnitario) * qty;
          } else if (gastosTotal > 0) {
            if (pur.gastosCompra?.metodoProrrateo === 'UNIDADES' && totalUnits > 0) {
              lineLanded += (qty / totalUnits) * gastosTotal;
            } else if (totalValueBase > 0) {
              lineLanded += (baseLine / totalValueBase) * gastosTotal;
            }
          }
          unitCost = qty > 0 ? lineLanded / qty : safeNum(item.cost) || safeNum(resolved.cost);
        }

        const prev = groupedByProd.get(resolved.id);
        if (prev) {
          prev.qty += qty;
          prev.totalCost += unitCost * qty;
        } else {
          groupedByProd.set(resolved.id, { prod: resolved, qty, totalCost: unitCost * qty });
        }
      }

      for (const { prod, qty, totalCost } of groupedByProd.values()) {
        const inKey = `pur|${pur.id}|${prod.id}|in`;
        const outKey = `pur|${pur.id}|${prod.id}|out`;
        const uCost = qty > 0 ? totalCost / qty : safeNum(prod.cost);

        if (!isAnulada) {
          if (!seenDocKeys.has(inKey)) {
            seenDocKeys.add(inKey);
            result.push({
              id: `synth_cmp_${pur.id}_${prod.id}`,
              date: pur.receptionDate || pur.date || hoyLocal(),
              productId: prod.id,
              productName: prod.name,
              productCode: prod.code,
              type: 'compra',
              quantity: qty,
              previousStock: 0,
              newStock: 0,
              unitCost: Number(uCost.toFixed(4)),
              totalValue: Number(totalCost.toFixed(2)),
              concept: `Ingreso por Compra N° ${pur.number || pur.id} - Proveedor: ${pur.supplier?.name || 'Proveedor'}`,
              reference: pur.number || `compra_${pur.id}`,
              bodegaNombre: pur.bodega || undefined,
              user: pur.receiverName || 'Compras'
            });
          }
        } else if (seenDocKeys.has(inKey) && !seenDocKeys.has(outKey)) {
          seenDocKeys.add(outKey);
          result.push({
            id: `synth_cmp_void_${pur.id}_${prod.id}`,
            date: pur.anuladaEn || pur.date || hoyLocal(),
            productId: prod.id,
            productName: prod.name,
            productCode: prod.code,
            type: 'devolucion_compra',
            quantity: qty,
            previousStock: 0,
            newStock: 0,
            unitCost: Number(uCost.toFixed(4)),
            totalValue: Number(totalCost.toFixed(2)),
            concept: `Anulación de Compra N° ${pur.number || pur.id} - Proveedor: ${pur.supplier?.name || 'Proveedor'}`,
            reference: pur.number || `anulacion_${pur.id}`,
            bodegaNombre: pur.bodega || undefined,
            user: pur.anuladaPor || 'Compras'
          });
        }
      }
    }

    // 4. Reconstruir movimientos faltantes desde Ventas (Facturas) autoritativas
    for (const inv of invoices) {
      if (!inv || inv.documentType === 'proforma' || inv.status === 'temporal' || !Array.isArray(inv.items) || inv.items.length === 0) continue;
      const isAnulada = inv.status === 'anulada' || inv.status === 'reembolsada';

      const groupedByProd = new Map<string, { prod: Product; qty: number; totalCost: number; bodegaId?: string; bodegaNombre?: string }>();
      for (const item of inv.items) {
        const qty = safeNum(item.quantity);
        if (qty <= 0) continue;
        const resolved = resolveProduct({
          productId: item.productId,
          productCode: item.code,
          productName: item.name
        });
        if (!resolved) continue;
        const uCost = safeNum(item.costoUnitarioCongelado) || safeNum(item.cost) || safeNum(resolved.cost);
        const prev = groupedByProd.get(resolved.id);
        if (prev) {
          prev.qty += qty;
          prev.totalCost += uCost * qty;
        } else {
          groupedByProd.set(resolved.id, {
            prod: resolved,
            qty,
            totalCost: uCost * qty,
            bodegaId: item.bodegaId || inv.bodegaId,
            bodegaNombre: item.bodegaNombre || inv.bodegaNombre
          });
        }
      }

      for (const { prod, qty, totalCost, bodegaId, bodegaNombre } of groupedByProd.values()) {
        const outKey = `inv|${inv.id}|${prod.id}|out`;
        const inKey = `inv|${inv.id}|${prod.id}|in`;
        const uCost = qty > 0 ? totalCost / qty : safeNum(prod.cost);

        if (!isAnulada) {
          if (!seenDocKeys.has(outKey)) {
            seenDocKeys.add(outKey);
            result.push({
              id: `synth_vta_${inv.id}_${prod.id}`,
              date: inv.date || hoyLocal(),
              productId: prod.id,
              productName: prod.name,
              productCode: prod.code,
              type: 'venta',
              quantity: qty,
              previousStock: 0,
              newStock: 0,
              unitCost: Number(uCost.toFixed(4)),
              totalValue: Number(totalCost.toFixed(2)),
              concept: `Venta Factura N° ${inv.number || inv.id} - Cliente: ${inv.client?.name || 'Consumidor Final'}`,
              reference: inv.number || inv.id,
              bodegaId,
              bodegaNombre,
              user: inv.sellerName || 'POS'
            });
          }
        } else if (seenDocKeys.has(outKey) && !seenDocKeys.has(inKey)) {
          seenDocKeys.add(inKey);
          result.push({
            id: `synth_vta_void_${inv.id}_${prod.id}`,
            date: inv.date || hoyLocal(),
            productId: prod.id,
            productName: prod.name,
            productCode: prod.code,
            type: 'devolucion_venta',
            quantity: qty,
            previousStock: 0,
            newStock: 0,
            unitCost: Number(uCost.toFixed(4)),
            totalValue: Number(totalCost.toFixed(2)),
            concept: `Reversión / Anulación Factura N° ${inv.number || inv.id} - Cliente: ${inv.client?.name || 'Consumidor Final'}`,
            reference: inv.number || inv.id,
            bodegaId,
            bodegaNombre,
            user: inv.sellerName || 'POS'
          });
        }
      }
    }

    // 5. Reconstruir movimientos faltantes desde Notas de Crédito con reingreso a inventario
    for (const nc of creditDebitNotes) {
      if (!nc || nc.type !== 'credito' || nc.status === 'anulada' || nc.restockInventory === false || !Array.isArray(nc.items) || nc.items.length === 0) continue;
      for (const item of nc.items) {
        const qty = safeNum(item.quantity);
        if (qty <= 0) continue;
        const resolved = resolveProduct({
          productId: item.productId,
          productCode: item.code,
          productName: item.name
        });
        if (!resolved) continue;
        const ncKey = `nc|${nc.id}|${resolved.id}|in`;
        if (!seenDocKeys.has(ncKey)) {
          seenDocKeys.add(ncKey);
          const uCost = safeNum(item.costoUnitarioCongelado) || safeNum(item.cost) || safeNum(item.costPrice) || safeNum(resolved.cost);
          result.push({
            id: `synth_nc_${nc.id}_${resolved.id}`,
            date: nc.date || hoyLocal(),
            productId: resolved.id,
            productName: resolved.name,
            productCode: resolved.code,
            type: 'devolucion_venta',
            quantity: qty,
            previousStock: 0,
            newStock: 0,
            unitCost: Number(uCost.toFixed(4)),
            totalValue: Number((qty * uCost).toFixed(2)),
            concept: `Devolución Nota de Crédito ${nc.number || nc.id}${nc.invoiceNumber ? ` (Fact. ${nc.invoiceNumber})` : ''}`,
            reference: nc.number || nc.id,
            bodegaId: item.bodegaId,
            bodegaNombre: item.bodegaNombre,
            user: nc.sellerName || 'Ventas'
          });
        }
      }
    }

    // 6. Reconstruir movimientos faltantes desde Ajustes de Inventario
    for (const adj of adjustments) {
      if (!adj) continue;
      const qty = safeNum(adj.quantity);
      if (qty <= 0) continue;
      const resolved = resolveProduct({
        productId: adj.productId,
        productCode: adj.productCode,
        productName: adj.productName
      });
      if (!resolved) continue;
      const isIn = adj.type === 'entrada';
      const adjKey = `adj|${adj.id}|${resolved.id}|${isIn ? 'in' : 'out'}`;
      if (!seenDocKeys.has(adjKey)) {
        seenDocKeys.add(adjKey);
        const uCost = safeNum(adj.unitCost) || safeNum(resolved.cost);
        result.push({
          id: `synth_adj_${adj.id}_${resolved.id}`,
          date: adj.date || hoyLocal(),
          productId: resolved.id,
          productName: resolved.name,
          productCode: resolved.code,
          type: isIn ? 'ajuste_entrada' : 'ajuste_salida',
          quantity: qty,
          previousStock: 0,
          newStock: 0,
          unitCost: Number(uCost.toFixed(4)),
          totalValue: Number((safeNum(adj.totalCost) || qty * uCost).toFixed(2)),
          concept: `Ajuste (${isIn ? 'ENTRADA' : 'SALIDA'}): ${adj.notes || adj.reason}`,
          reference: adj.code || adj.id,
          bodegaId: adj.bodegaId,
          bodegaNombre: adj.bodegaNombre,
          user: adj.user || 'Inventario'
        });
      }
    }

    // Ordenar del más reciente al más antiguo para la vista de Movimientos
    return result.sort((a, b) => parseMovementTimestamp(b.date) - parseMovementTimestamp(a.date));
  }, [movements, products, purchases, invoices, creditDebitNotes, adjustments]);

  const filteredMovements = useMemo(() => {
    const q = movementSearch.toLowerCase();
    return unifiedMovements.filter(m => {
      if (!m) return false;
      const matchesSearch = 
        String(m.productName || '').toLowerCase().includes(q) ||
        String(m.productCode || '').toLowerCase().includes(q) ||
        String(m.concept || '').toLowerCase().includes(q) ||
        String(m.reference || '').toLowerCase().includes(q);
      
      const isEntradaType = isEntradaMovementType(m.type);
      const matchesType = 
        movementTypeFilter === 'todos' ||
        (movementTypeFilter === 'entradas' && isEntradaType) ||
        (movementTypeFilter === 'salidas' && !isEntradaType);

      return matchesSearch && matchesType;
    });
  }, [unifiedMovements, movementSearch, movementTypeFilter]);

  const movementStats = useMemo(() => {
    let totalEntradasQty = 0;
    let totalEntradasVal = 0;
    let totalSalidasQty = 0;
    let totalSalidasVal = 0;

    unifiedMovements.forEach(m => {
      if (!m) return;
      const qty = safeNum(m.quantity);
      const val = getMovementTotalValue(m);
      if (isEntradaMovementType(m.type)) {
        totalEntradasQty += qty;
        totalEntradasVal += val;
      } else {
        totalSalidasQty += qty;
        totalSalidasVal += val;
      }
    });

    return {
      totalEntradasQty,
      totalEntradasVal,
      totalSalidasQty,
      totalSalidasVal,
      netValue: totalEntradasVal - totalSalidasVal
    };
  }, [unifiedMovements]);

  const handleCreateManualMovement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAjustes) {
      showInvToast('Permiso denegado: requiere inventario.ajustes para registrar movimientos manuales.');
      return;
    }
    const prod = products.find(p => p.id === movProductId);
    if (!prod || movQty <= 0) {
      showInvToast('Seleccione un producto válido y una cantidad mayor a 0.');
      return;
    }

    const prevStock = prod.stock;
    if (movType === 'salida' && movQty > prevStock) {
      showInvToast(`No se puede registrar la salida de inventario: stock disponible para "${prod.name}" es ${prevStock}, pero solicitó retirar ${movQty}. No se permiten existencias negativas.`);
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      showInvToast(`No se puede registrar el movimiento de inventario: El período contable ${fechaHoy.slice(0, 7)} está cerrado.`);
      return;
    }

    const costVal = movQty * Number(prod.cost || 0);
    if (costVal > 0) {
      try {
        accountingEngine.autoAccountInventoryAdjustment({
          tipo: movType === 'entrada' ? 'SOBRANTE' : 'FALTANTE',
          type: movType,
          productName: prod.name,
          monto: costVal,
          totalCost: costVal,
          motivo: movConcept || (movType === 'entrada' ? `Ingreso manual (${prod.code})` : `Salida manual (${prod.code})`),
          fecha: fechaHoy,
          referenciaId: `mov_man_${Date.now()}`
        });
      } catch (err: any) {
        if (!accountingEngine.isUnconfiguredAccountingError(err)) {
          showInvToast(`No se puede registrar el movimiento de inventario: ${err?.message || 'Error contable'}`);
          return;
        }
      }
    }

    const newStockVal = movType === 'entrada' ? prevStock + movQty : prevStock - movQty;

    // Update product stock
    onUpdateProduct({
      ...prod,
      stock: newStockVal
    });

    // Add movement record
    const newMov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      date: fechaHoy,
      productId: prod.id,
      productName: prod.name,
      productCode: prod.code,
      type: movType === 'entrada' ? 'entrada' : 'salida',
      quantity: movQty,
      previousStock: prevStock,
      newStock: newStockVal,
      unitCost: prod.cost,
      totalValue: movQty * prod.cost,
      concept: movConcept || (movType === 'entrada' ? 'Ingreso manual' : 'Egreso manual'),
      reference: movRef || 'MOV-MANUAL',
      user: 'Administrador'
    };

    setMovements(prev => [newMov, ...prev]);
    inventoryCostingService.sincronizarMovimientoCatalogo(newMov);
    setShowManualMovModal(false);
    setMovConcept('');
    setMovRef('');
    setMovQty(1);
  };

  // =========================================================================
  // SUB-MODULE 4: KARDEX FISICO Y VALORIZADO
  // =========================================================================
  const [selectedKardexProductId, setSelectedKardexProductId] = useState<string>(products[0]?.id || '');
  const [selectedKardexBodegaId, setSelectedKardexBodegaId] = useState<string>('todas');
  const [valuationMethod, setValuationMethod] = useState<'promedio' | 'peps' | 'ueps'>('promedio');

  const selectedKardexProduct = useMemo(() => {
    return products.find(p => p.id === selectedKardexProductId) || products[0] || null;
  }, [products, selectedKardexProductId]);

  const kardexLedger = useMemo(() => {
    if (!selectedKardexProduct) return [];

    const selectedCodeNorm = normInvText(selectedKardexProduct.code);
    const selectedBodegaObj = selectedKardexBodegaId !== 'todas'
      ? bodegas.find(b => b.id === selectedKardexBodegaId || b.name === selectedKardexBodegaId)
      : null;

    // Filtrar todos los movimientos del producto seleccionado desde la fuente consolidada
    const matchedMovements = unifiedMovements
      .map((m, idx) => ({ m, chronoOrder: unifiedMovements.length - idx }))
      .filter(({ m }) => {
        const matchesProduct =
          m.productId === selectedKardexProduct.id ||
          (selectedCodeNorm && normInvText(m.productCode) === selectedCodeNorm);
        if (!matchesProduct) return false;
        if (selectedKardexBodegaId !== 'todas') {
          const bId = String(m.bodegaId || '');
          const bName = normInvText(m.bodegaNombre);
          return (
            bId === selectedKardexBodegaId ||
            (selectedBodegaObj?.id && bId === selectedBodegaObj.id) ||
            bName === normInvText(selectedKardexBodegaId) ||
            (selectedBodegaObj?.name && bName === normInvText(selectedBodegaObj.name))
          );
        }
        return true;
      })
      .sort((a, b) => {
        const diff = parseMovementTimestamp(a.m.date) - parseMovementTimestamp(b.m.date);
        if (diff !== 0) return diff;
        // En el mismo día, procesar entradas antes que salidas para evitar falsos saldos en 0
        const dirA = isEntradaMovementType(a.m.type) ? 0 : 1;
        const dirB = isEntradaMovementType(b.m.type) ? 0 : 1;
        if (dirA !== dirB) return dirA - dirB;
        return a.chronoOrder - b.chronoOrder;
      })
      .map(({ m }) => m);

    // Conciliar Saldo Inicial automático si el producto tenía existencias previas a los movimientos registrados
    const prodMovements: InventoryMovement[] = [...matchedMovements];
    if (selectedKardexBodegaId === 'todas') {
      const hasExplicitOpening = prodMovements.some(m => {
        const c = normInvText(m.concept);
        const r = normInvText(m.reference);
        return c.includes('saldo inicial') || c.includes('inventario inicial') || r.includes('saldo-inicial');
      });
      const netRecordedDelta = prodMovements.reduce((acc, m) => {
        const q = safeNum(m.quantity);
        return acc + (isEntradaMovementType(m.type) ? q : -q);
      }, 0);
      const openingGap = Number((safeNum(selectedKardexProduct.stock) - netRecordedDelta).toFixed(4));
      if (!hasExplicitOpening && openingGap > 0.005) {
        const firstCost = prodMovements.find(m => safeNum(m.unitCost) > 0)?.unitCost;
        const openingCost = safeNum(firstCost) > 0 ? safeNum(firstCost) : safeNum(selectedKardexProduct.cost);
        const openingDate = prodMovements[0]?.date || hoyLocal();
        const roundedGap = Number(openingGap.toFixed(2));
        prodMovements.unshift({
          id: `saldo-inicial-${selectedKardexProduct.id}`,
          date: openingDate,
          productId: selectedKardexProduct.id,
          productName: selectedKardexProduct.name,
          productCode: selectedKardexProduct.code,
          type: 'entrada',
          quantity: roundedGap,
          previousStock: 0,
          newStock: roundedGap,
          unitCost: openingCost,
          totalValue: Number((roundedGap * openingCost).toFixed(2)),
          concept: 'Saldo Inicial de Inventario',
          reference: 'SALDO-INICIAL',
          user: 'Sistema'
        });
      }
    }

    let runningStock = 0;
    let runningTotalCost = 0;
    const layers: { qty: number; unitCost: number }[] = [];

    return prodMovements.map(m => {
      const isIngreso = isEntradaMovementType(m.type);
      const qty = safeNum(m.quantity);
      const rawUnitCost = safeNum(m.unitCost) || safeNum(selectedKardexProduct.cost);
      const rawTotalVal = getMovementTotalValue(m) || qty * rawUnitCost;
      let displayUnitCost = rawUnitCost;
      let displayTotalVal = rawTotalVal;

      if (valuationMethod === 'peps' || valuationMethod === 'ueps') {
        if (isIngreso) {
          layers.push({ qty, unitCost: rawUnitCost });
        } else {
          let remainingToConsume = qty;
          let consumedTotalCost = 0;
          while (remainingToConsume > 0.0001 && layers.length > 0) {
            const layerIdx = valuationMethod === 'peps' ? 0 : layers.length - 1;
            const layer = layers[layerIdx];
            const take = Math.min(remainingToConsume, layer.qty);
            consumedTotalCost += take * layer.unitCost;
            layer.qty = Number((layer.qty - take).toFixed(4));
            remainingToConsume = Number((remainingToConsume - take).toFixed(4));
            if (layer.qty <= 0.0001) {
              layers.splice(layerIdx, 1);
            }
          }
          if (remainingToConsume > 0.0001) {
            consumedTotalCost += remainingToConsume * rawUnitCost;
          }
          displayTotalVal = consumedTotalCost;
          displayUnitCost = qty > 0 ? consumedTotalCost / qty : rawUnitCost;
        }
        runningStock = Number(layers.reduce((acc, l) => acc + l.qty, 0).toFixed(2));
        runningTotalCost = Number(layers.reduce((acc, l) => acc + l.qty * l.unitCost, 0).toFixed(2));
      } else {
        if (isIngreso) {
          runningStock = Number((runningStock + qty).toFixed(2));
          runningTotalCost = Number((runningTotalCost + displayTotalVal).toFixed(2));
        } else {
          const currentAvg = runningStock > 0 ? runningTotalCost / runningStock : rawUnitCost;
          displayUnitCost = currentAvg > 0 ? currentAvg : rawUnitCost;
          displayTotalVal = Number((qty * displayUnitCost).toFixed(2));
          runningStock = Math.max(0, Number((runningStock - qty).toFixed(2)));
          runningTotalCost = runningStock > 0 ? Math.max(0, Number((runningTotalCost - displayTotalVal).toFixed(2))) : 0;
        }
      }

      const avgCost = runningStock > 0 ? runningTotalCost / runningStock : displayUnitCost;

      return {
        ...m,
        quantity: qty,
        unitCost: displayUnitCost,
        totalValue: displayTotalVal,
        isIngreso,
        runningStock,
        avgCost,
        runningTotalCost
      };
    });
  }, [unifiedMovements, selectedKardexProduct, selectedKardexBodegaId, bodegas, valuationMethod]);

  // =========================================================================
  // SUB-MODULE 5: UTILIDADES Y MARGENES
  // =========================================================================
  const [utilidadSearch, setUtilidadSearch] = useState('');
  const [marginCategoryFilter, setMarginCategoryFilter] = useState('Todos');
  const [marginHealthFilter, setMarginHealthFilter] = useState<'todos' | 'optimo' | 'bajo' | 'critico'>('todos');

  // Pricing calculator state
  const [targetMarginPercent, setTargetMarginPercent] = useState<number>(35);

  const profitAnalysisList = useMemo(() => {
    return products.map(p => {
      const pPrice = safeNum(p.price);
      const pCost = safeNum(p.cost);
      const pStock = safeNum(p.stock);
      const gainUnit = pPrice - pCost;
      const marginPercent = pPrice > 0 ? (gainUnit / pPrice) * 100 : 0;
      const markupPercent = pCost > 0 ? (gainUnit / pCost) * 100 : 0;

      const totalInventoryCost = pCost * pStock;
      const totalInventorySaleVal = pPrice * pStock;
      const totalPotentialGain = gainUnit * pStock;

      let healthStatus: 'optimo' | 'bajo' | 'critico' = 'optimo';
      if (marginPercent < 0) healthStatus = 'critico';
      else if (marginPercent < 20) healthStatus = 'bajo';

      return {
        ...p,
        price: pPrice,
        cost: pCost,
        stock: pStock,
        gainUnit,
        marginPercent,
        markupPercent,
        totalInventoryCost,
        totalInventorySaleVal,
        totalPotentialGain,
        healthStatus
      };
    }).filter(item => {
      const q = utilidadSearch.toLowerCase();
      const matchesSearch = String(item.name || '').toLowerCase().includes(q) ||
                            String(item.code || '').toLowerCase().includes(q);
      const matchesCat = marginCategoryFilter === 'Todos' || item.category === marginCategoryFilter;
      const matchesHealth = marginHealthFilter === 'todos' || item.healthStatus === marginHealthFilter;
      return matchesSearch && matchesCat && matchesHealth;
    });
  }, [products, utilidadSearch, marginCategoryFilter, marginHealthFilter]);

  // Quick apply price for target margin
  const handleApplyTargetMarginToProduct = (product: Product, marginPct: number) => {
    if (product.cost <= 0) {
      showInvToast('El producto no tiene un costo asignado.');
      return;
    }
    // Price = Cost / (1 - Margin%)
    const decimalMargin = marginPct / 100;
    if (decimalMargin >= 1) return;
    const newSuggestedPrice = Number((product.cost / (1 - decimalMargin)).toFixed(2));

    setConfirmConfig({
      title: 'Actualizar Precio por Margen',
      message: `¿Actualizar precio de "${product.name}" a C$ ${newSuggestedPrice} para obtener un margen del ${marginPct}%?`,
      confirmLabel: 'Actualizar Precio',
      variant: 'primary',
      onConfirm: () => {
        onUpdateProduct({
          ...product,
          price: newSuggestedPrice
        });
        showInvToast(`Precio de "${product.name}" actualizado a C$ ${newSuggestedPrice.toFixed(2)}.`, 'success');
      }
    });
  };

  // =========================================================================
  // SUB-MODULE 6: AJUSTES (ENTRADAS / SALIDAS POR DAÑO, ROBO, PERDIDA, SOBRANTE)
  // =========================================================================
  const [showAdjustmentForm, setShowAdjustmentForm] = useState(false);
  const [adjProductId, setAdjProductId] = useState<string>(products[0]?.id || '');
  const [adjType, setAdjType] = useState<'entrada' | 'salida'>('salida');
  const [adjReason, setAdjReason] = useState<InventoryAdjustment['reason']>('material_danado');
  const [adjQty, setAdjQty] = useState<number>(1);
  const [adjNotes, setAdjNotes] = useState<string>('');
  const [adjUser, setAdjUser] = useState<string>('Auditor de Inventarios');

  // Selected Adjustment for Voucher view modal
  const [selectedVoucherAdj, setSelectedVoucherAdj] = useState<InventoryAdjustment | null>(null);

  const handleCreateAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAjustes) {
      showInvToast('Permiso denegado: requiere inventario.ajustes para registrar ajustes de inventario.');
      return;
    }
    const prod = products.find(p => p.id === adjProductId);
    if (!prod || adjQty <= 0) {
      showInvToast('Seleccione un producto válido y cantidad mayor a cero.');
      return;
    }

    if (adjType === 'salida' && prod.stock < adjQty) {
      showInvToast(`No se puede registrar el ajuste de salida: el producto "${prod.name}" solo tiene ${prod.stock} unidades en stock (solicitado: ${adjQty}). No se permiten saldos negativos.`);
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      showInvToast(`No se puede registrar el ajuste de inventario: El período contable ${fechaHoy.slice(0, 7)} está cerrado.`);
      return;
    }

    const prevStock = prod.stock;
    const newStockVal = adjType === 'entrada' ? prevStock + adjQty : prevStock - adjQty;
    const totalCostImpact = adjQty * prod.cost;
    const newCode = `AJU-${Math.floor(10000 + Math.random() * 90000)}`;

    const reasonLabels: Record<InventoryAdjustment['reason'], string> = {
      material_danado: 'Material Dañado / Caducado',
      robo: 'Robo / Hurto en Local',
      perdida: 'Pérdida / Faltante en Conteo',
      sobrante: 'Sobrante de Inventario',
      vencimiento: 'Vencimiento de Producto',
      consumo_interno: 'Consumo Interno / Muestra',
      otro: 'Ajuste Especial de Inventario'
    };

    if (totalCostImpact > 0) {
      try {
        accountingEngine.autoAccountInventoryAdjustment({
          tipo: adjType === 'entrada' ? 'SOBRANTE' : 'FALTANTE',
          type: adjType,
          productName: prod.name,
          monto: totalCostImpact,
          totalCost: totalCostImpact,
          motivo: `${newCode}: ${reasonLabels[adjReason]} (${prod.code})`,
          fecha: fechaHoy,
          usuario: adjUser,
          referenciaId: newCode
        });
      } catch (err: any) {
        if (!accountingEngine.isUnconfiguredAccountingError(err)) {
          showInvToast(`No se puede registrar el ajuste de inventario: ${err?.message || 'Error contable'}`);
          return;
        }
      }
    }

    // 1. Update product stock
    onUpdateProduct({
      ...prod,
      stock: newStockVal
    });

    // 2. Create Adjustment record
    const newAdj: InventoryAdjustment = {
      id: `aju-${Date.now()}`,
      date: fechaHoy,
      code: newCode,
      productId: prod.id,
      productName: prod.name,
      productCode: prod.code,
      type: adjType,
      reason: adjReason,
      quantity: adjQty,
      unitCost: prod.cost,
      totalCost: totalCostImpact,
      notes: adjNotes || undefined,
      user: adjUser
    };

    setAdjustments(prev => [newAdj, ...prev]);

    // 3. Create Movement record
    const newMov: InventoryMovement = {
      id: `mov-${Date.now()}`,
      date: fechaHoy,
      productId: prod.id,
      productName: prod.name,
      productCode: prod.code,
      type: adjType === 'entrada' ? 'ajuste_entrada' : 'ajuste_salida',
      quantity: adjQty,
      previousStock: prevStock,
      newStock: newStockVal,
      unitCost: prod.cost,
      totalValue: totalCostImpact,
      concept: `Ajuste (${adjType.toUpperCase()}): ${reasonLabels[adjReason]}`,
      reference: newCode,
      user: adjUser
    };

    setMovements(prev => [newMov, ...prev]);
    inventoryCostingService.sincronizarMovimientoCatalogo(newMov);

    // Reset Form
    setShowAdjustmentForm(false);
    setAdjNotes('');
    setAdjQty(1);
    showInvToast(`Ajuste ${newCode} registrado y contabilizado exitosamente.`, 'success');
  };

  return (
    <div className="space-y-2.5">
      {toastMsg && (
        <div className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 shadow-xs ${
          toastMsg.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{toastMsg.text}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}
      
      {/* HEADER COMPACTO + 3 PESTAÑAS PRINCIPALES + ACCIÓN EN UNA SOLA FILA */}
      <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5 shadow-2xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Título */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg shrink-0">
              <Package size={18} />
            </div>
            <h2 className="text-base font-black text-slate-850 tracking-tight truncate">
              Gestión de Inventarios
            </h2>
          </div>

          {/* 3 MAIN TABS COMPACTAS */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1 rounded-lg border border-slate-200/70">
            <button
              type="button"
              onClick={() => setActiveMainTab('productos')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeMainTab === 'productos'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
              title="Catálogo, existencias y alta de ítems"
            >
              <Package size={14} />
              <span>Ingreso de Productos</span>
              <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono font-bold ${
                activeMainTab === 'productos' ? 'bg-blue-500 text-white' : 'bg-slate-200 text-slate-700'
              }`}>
                {products.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMainTab('parametros')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeMainTab === 'parametros'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
              title="Unidades, categorías, bodegas y marcas"
            >
              <SlidersHorizontal size={14} />
              <span>Parámetros</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMainTab('utilidades')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeMainTab === 'utilidades'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
              title="Movimientos, kardex, ajustes y rentabilidad"
            >
              <Wrench size={14} />
              <span>Utilidades</span>
            </button>
          </div>

          {/* Botón Primario */}
          {canCrearProd && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="py-1.5 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition shadow-2xs whitespace-nowrap"
              title="Registrar e ingresar un nuevo producto al inventario"
            >
              <Plus size={15} className="stroke-[2.5]" />
              <span>Ingresar Producto Nuevo</span>
            </button>
          )}
        </div>

        {/* SUB-NAVIGATION BAR FOR PARÁMETROS */}
        {activeMainTab === 'parametros' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setParamSubTab('unidades')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                paramSubTab === 'unidades'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Scale size={13} />
              <span>Unidades de Medida</span>
              <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${paramSubTab === 'unidades' ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {units.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('categorias')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                paramSubTab === 'categorias'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Layers size={13} />
              <span>Categorías y Subcategorías</span>
              <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${paramSubTab === 'categorias' ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {categories.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('bodegas')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                paramSubTab === 'bodegas'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Warehouse size={13} />
              <span>Bodegas</span>
              <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${paramSubTab === 'bodegas' ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {bodegas.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('marcas')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                paramSubTab === 'marcas'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Tag size={13} />
              <span>Marcas</span>
              <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${paramSubTab === 'marcas' ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {brands.length}
              </span>
            </button>
          </div>
        )}

        {/* SUB-NAVIGATION BAR FOR UTILIDADES */}
        {activeMainTab === 'utilidades' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUtilSubTab('movimientos')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                utilSubTab === 'movimientos'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <ArrowUpDown size={13} />
              <span>Movimientos</span>
            </button>

            <button
              type="button"
              onClick={() => setUtilSubTab('kardex')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                utilSubTab === 'kardex'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <BookOpen size={13} />
              <span>Kardex</span>
            </button>

            <button
              type="button"
              onClick={() => setUtilSubTab('ajustes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                utilSubTab === 'ajustes'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <ShieldAlert size={13} />
              <span>Ajustes</span>
              {adjustments.length > 0 && (
                <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${utilSubTab === 'ajustes' ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700'}`}>
                  {adjustments.length}
                </span>
              )}
            </button>

            {canCostos && (
              <button
                type="button"
                onClick={() => setUtilSubTab('utilidades')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  utilSubTab === 'utilidades'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <TrendingUp size={13} />
                <span>Utilidades de Inventario</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          SUB-TAB 1: INGRESO DE PRODUCTOS / CATALOGO Y STOCK GENERAL
          ========================================================================= */}
      {activeMainTab === 'productos' && (
        <div className="space-y-2.5">
          
          {/* KPI Summary Strip Compacto */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
                <PackageCheck size={17} />
              </div>
              <div className="min-w-0">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider font-mono block truncate">Productos en Existencia</span>
                <div className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight">
                  {summary.totalItems} <span className="text-[11px] font-normal text-slate-400">unids</span>
                </div>
              </div>
            </div>

            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
              <div className="p-2 bg-amber-50 text-amber-600 rounded-lg shrink-0">
                <PackageOpen size={17} />
              </div>
              <div className="min-w-0">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider font-mono block truncate">Valoración Costo</span>
                <div className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight truncate">
                  {canCostos ? `C$ ${summary.totalCostValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '••••••'}
                </div>
              </div>
            </div>

            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
              <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
                <DollarSign size={17} />
              </div>
              <div className="min-w-0">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider font-mono block truncate">Valoración Venta</span>
                <div className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight truncate">
                  C$ {summary.totalEstValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
              <div className="p-2 bg-slate-100 text-slate-600 rounded-lg shrink-0">
                <Package size={17} />
              </div>
              <div className="min-w-0">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider font-mono block truncate">Total Ítems Catálogo</span>
                <div className="text-base sm:text-lg font-extrabold text-slate-800 font-mono leading-tight">
                  {products.length} <span className="text-[11px] font-normal text-slate-400">ítems</span>
                </div>
              </div>
            </div>
          </div>

          {/* Tarjeta Unificada: Barra de Filtros Compacta + Tabla de Productos Maximizada */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
            {/* Toolbar Integrada */}
            <div className="px-3 py-2 border-b border-slate-100 flex flex-col lg:flex-row gap-2 items-center justify-between bg-slate-50/40">
              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <div className="relative w-full sm:w-56 sm:flex-1 sm:min-w-[180px]">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Buscar por nombre o SKU..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 bg-white rounded-lg text-xs border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-855"
                  />
                </div>

                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setSelectedSubcategoryFilter('Todas');
                  }}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 focus:outline-none cursor-pointer focus:ring-1 focus:ring-blue-500"
                >
                  <option value="Todos">Todas las Categorías</option>
                  {categories.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>

                <select
                  value={selectedBodegaFilter}
                  onChange={(e) => setSelectedBodegaFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600 focus:outline-none cursor-pointer focus:ring-1 focus:ring-blue-500"
                >
                  <option value="Todas">Todas las Bodegas</option>
                  {bodegas.map(b => (
                    <option key={b.id} value={b.name}>{b.name}</option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setFilterLowStock(!filterLowStock)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    filterLowStock 
                      ? 'bg-rose-100 text-rose-700 border border-rose-200' 
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <AlertCircle size={13} />
                  <span>Stock Crítico</span>
                </button>

                <div className="relative" ref={categoryFilterRef}>
                  <button
                    type="button"
                    onClick={() => setShowCategoryFilterMenu(prev => !prev)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                      selectedCategory !== 'Todos' || showCategoryFilterMenu
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                    title="Filtrar lista de productos por categoría o subcategoría"
                  >
                    <Layers size={13} className="text-blue-600" />
                    <span>
                      {selectedCategory === 'Todos'
                        ? 'Categorías'
                        : selectedSubcategoryFilter !== 'Todas'
                          ? `${selectedCategory} › ${selectedSubcategoryFilter}`
                          : selectedCategory}
                    </span>
                    <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                      selectedCategory !== 'Todos'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}>
                      {categories.length}
                    </span>
                  </button>

                  {showCategoryFilterMenu && (
                    <div className="absolute left-0 top-full mt-1.5 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-200 shadow-xl z-40 overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                          Filtrar por Categoría
                        </span>
                        {selectedCategory !== 'Todos' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCategory('Todos');
                              setSelectedSubcategoryFilter('Todas');
                              setShowCategoryFilterMenu(false);
                            }}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                          >
                            Limpiar
                          </button>
                        )}
                      </div>

                      <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCategory('Todos');
                            setSelectedSubcategoryFilter('Todas');
                            setShowCategoryFilterMenu(false);
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg text-left text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                            selectedCategory === 'Todos'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span>Todas las Categorías</span>
                          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                            selectedCategory === 'Todos' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {products.length}
                          </span>
                        </button>

                        {categories.map(cat => {
                          const catCount = products.filter(p => p.category === cat).length;
                          const catSubs = subcategories.filter(s => s.categoryName === cat);
                          const isCatSelected = selectedCategory === cat && selectedSubcategoryFilter === 'Todas';

                          return (
                            <div key={cat} className="space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCategory(cat);
                                  setSelectedSubcategoryFilter('Todas');
                                  setShowCategoryFilterMenu(false);
                                }}
                                className={`w-full px-3 py-1.5 rounded-lg text-left text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                                  isCatSelected
                                    ? 'bg-blue-600 text-white'
                                    : selectedCategory === cat
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span className="truncate">{cat}</span>
                                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full shrink-0 ${
                                  isCatSelected ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600'
                                }`}>
                                  {catCount}
                                </span>
                              </button>

                              {catSubs.length > 0 && (
                                <div className="pl-4 space-y-0.5">
                                  {catSubs.map(sub => {
                                    const subCount = products.filter(p => p.category === cat && p.subcategory === sub.name).length;
                                    const isSubSelected = selectedCategory === cat && selectedSubcategoryFilter === sub.name;
                                    return (
                                      <button
                                        key={sub.id}
                                        type="button"
                                        onClick={() => {
                                          setSelectedCategory(cat);
                                          setSelectedSubcategoryFilter(sub.name);
                                          setShowCategoryFilterMenu(false);
                                        }}
                                        className={`w-full px-2.5 py-1 rounded-lg text-left text-[11px] font-medium flex items-center justify-between transition cursor-pointer ${
                                          isSubSelected
                                            ? 'bg-blue-600 text-white'
                                            : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                        }`}
                                      >
                                        <span className="truncate">↳ {sub.name}</span>
                                        <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full shrink-0 ${
                                          isSubSelected ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'
                                        }`}>
                                          {subCount}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto justify-end shrink-0">
                <span className="text-[11px] font-semibold text-slate-400 mr-1 hidden xl:inline">
                  {filteredProducts.length} de {products.length}
                </span>
                {canImportar && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadExcelTemplate}
                      className="py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                      title="Descargar Plantilla de Excel vacía con formato para importar productos"
                    >
                      <FileSpreadsheet size={14} className="text-emerald-600" />
                      <span>Plantilla Excel</span>
                    </button>

                    <label className="py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition">
                      <FileUp size={14} className="text-blue-600" />
                      <span>Importar Excel</span>
                      <input 
                        type="file" 
                        accept=".xlsx,.xls,.csv,.json" 
                        onChange={handleImportExcelFile} 
                        className="hidden" 
                      />
                    </label>
                  </>
                )}
              </div>
            </div>

            {/* Tabla con Altura Maximizada y Encabezado Fijo */}
            <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-255px)] min-h-[260px] md:min-h-[420px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold tracking-wider font-mono">
                    <th className="py-2 px-4">Código / SKU</th>
                    <th className="py-2 px-3">Descripción del Item</th>
                    <th className="py-2 px-3">Categoría / Subcat.</th>
                    <th className="py-2 px-3 text-right">Costo unit.</th>
                    <th className="py-2 px-3 text-right">Precio Venta</th>
                    <th className="py-2 px-3 text-center">Nivel Stock</th>
                    <th className="py-2 px-3 text-center">Stock Mín.</th>
                    <th className="py-2 px-4 text-right">Margen %</th>
                    <th className="py-2 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {filteredProducts.map(p => {
                    const pStock = safeNum(p.stock);
                    const pMinStock = safeNum(p.minStock);
                    const pPrice = safeNum(p.price);
                    const pCost = safeNum(p.cost);
                    const isOutOfStock = pStock === 0;
                    const isLowStock = pStock <= pMinStock && pStock > 0;
                    const profitDiff = pPrice - pCost;
                    const marginPercent = pPrice > 0 ? (profitDiff / pPrice) * 100 : 0;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition">
                        <td className="py-2 px-4 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap">{p.code}</td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-bold text-slate-800 text-[13px]">{p.name}</span>
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-700 font-semibold rounded border border-blue-100">
                              <Warehouse size={10} />
                              {p.bodega || 'Bodega Principal - Central'}
                            </span>
                            {p.brand && (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-700 font-semibold rounded border border-slate-200">
                                <Tag size={9} />
                                {p.brand}
                              </span>
                            )}
                            {p.ubicacionBodega && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-500 font-mono">
                                <MapPin size={10} /> {p.ubicacionBodega}
                              </span>
                            )}
                            {isOutOfStock && <span className="inline-block text-[9.5px] px-1.5 py-0.2 bg-slate-100 text-slate-500 font-bold rounded">Agotado</span>}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-medium w-fit">{p.category}</span>
                            {p.subcategory && (
                              <span className="text-[10px] text-slate-400 font-mono">↳ {p.subcategory}</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-600 whitespace-nowrap">
                          {canCostos ? `C$ ${fmt2(pCost)}` : '••••'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-800 font-bold whitespace-nowrap">C$ {fmt2(pPrice)}</td>
                        <td className="py-2 px-3">
                          <div className="flex items-center justify-center">
                            <span
                              className={`px-2.5 py-0.5 font-mono tabular-nums font-bold rounded-md text-xs whitespace-nowrap ${
                                isOutOfStock
                                  ? 'bg-rose-50 text-rose-600'
                                  : isLowStock
                                    ? 'bg-amber-50 text-amber-600'
                                    : 'bg-emerald-50 text-emerald-600'
                              }`}
                            >
                              {pStock} unids
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-center font-mono text-slate-400 text-xs">{pMinStock}</td>
                        <td className="py-2 px-4 text-right whitespace-nowrap">
                          <span className={`text-xs font-mono font-semibold ${marginPercent > 40 ? 'text-emerald-600' : 'text-slate-500'}`}>
                            {canCostos ? `${fmt1(marginPercent)}%` : '••%'}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-center">
                          {canCrearProd ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => handleOpenEdit(p)}
                                title="Editar Ficha Producto"
                                className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition cursor-pointer"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                onClick={() => handleDeleteCheck(p.id, p.name)}
                                title="Eliminar del catálogo"
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">Lectura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        No se encontraron productos en el inventario.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PARÁMETROS -> UNIDADES DE MEDIDA
          ========================================================================= */}
      {activeMainTab === 'parametros' && paramSubTab === 'unidades' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-100 shadow-xs">
            <div>
              <h3 className="font-extrabold text-slate-850 text-base flex items-center gap-2">
                <Scale className="text-blue-600" size={20} />
                Unidades de Medida
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Define las unidades disponibles para registrar productos, compras y facturación.
              </p>
            </div>
            {canCrearProd && (
              <button
                type="button"
                onClick={() => {
                  setEditUnitId(null);
                  setUnitCodeInput('');
                  setUnitNameInput('');
                  setUnitAbbrInput('');
                  setShowUnitModal(true);
                }}
                className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs whitespace-nowrap"
              >
                <Plus size={15} />
                <span>Nueva Unidad</span>
              </button>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                    <th className="py-3 px-5">Código</th>
                    <th className="py-3 px-4">Nombre de la Unidad</th>
                    <th className="py-3 px-4">Abreviatura</th>
                    <th className="py-3 px-4 text-center">Productos</th>
                    <th className="py-3 px-5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                  {units.map(u => {
                    const uCode = String(u?.code || '');
                    const countProds = products.filter(p => String(p.unit || 'UND').toUpperCase() === uCode.toUpperCase()).length;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/50 transition">
                        <td className="py-3 px-5 font-mono text-xs font-bold text-blue-700">{uCode}</td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{u.name}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">{u.abbreviation || uCode.toLowerCase()}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-mono font-bold text-xs rounded-full">
                            {countProds}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-center">
                          {canCrearProd ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditUnitId(u.id);
                                  setUnitCodeInput(u.code);
                                  setUnitNameInput(u.name);
                                  setUnitAbbrInput(u.abbreviation || '');
                                  setShowUnitModal(true);
                                }}
                                title="Editar unidad"
                                className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteUnit(u)}
                                title="Eliminar unidad"
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">Lectura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PARÁMETROS -> CATEGORIAS Y SUBCATEGORIAS
          ========================================================================= */}
      {activeMainTab === 'parametros' && paramSubTab === 'categorias' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-100">
            <div>
              <h3 className="font-extrabold text-slate-850 text-base">Estructura de Categorías y Subcategorías</h3>
              <p className="text-xs text-slate-400 mt-0.5">Organiza tu catálogo para una mejor clasificación de inventario y análisis de ventas</p>
            </div>
            {canCrearProd && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(true)}
                  className="py-2 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs"
                  title="Agregar nueva categoría principal"
                >
                  <Plus size={15} />
                  <span>Nueva Categoría</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSubcatModal(true)}
                  className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs"
                  title="Agregar nueva subcategoría a una categoría existente"
                >
                  <Plus size={15} />
                  <span>Nueva Subcategoría</span>
                </button>
              </div>
            )}
          </div>

          {/* LIST FORMAT FOR CATEGORIES & SUBCATEGORIES */}
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 shadow-xs overflow-hidden">
            {categories.map(cat => {
              const catSubcats = subcategories.filter(s => s.categoryName === cat);
              const catProds = products.filter(p => p.category === cat);
              const catStock = catProds.reduce((sum, p) => sum + safeNum(p.stock), 0);
              const catValuation = catProds.reduce((sum, p) => sum + (safeNum(p.cost) * safeNum(p.stock)), 0);

              return (
                <div key={cat} className="p-4 sm:p-5 hover:bg-slate-50/60 transition flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Category General Info */}
                  <div className="flex items-start gap-3.5 min-w-0 sm:min-w-[260px]">
                    <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl mt-0.5 shrink-0">
                      <Layers size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-extrabold text-slate-850 text-base">{cat}</h4>
                        <span className="text-[11px] bg-slate-100 text-slate-700 font-mono font-bold px-2 py-0.5 rounded-full">
                          {catProds.length} prod.
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 font-mono mt-1">
                        <span>Stock: <strong className="text-slate-800">{catStock} unids</strong></span>
                        <span>•</span>
                        <span>Valor: <strong className="text-slate-800">C$ {fmt2(catValuation)}</strong></span>
                      </div>
                    </div>
                  </div>

                  {/* Subcategories list section */}
                  <div className="flex-1 bg-slate-50/80 border border-slate-200/70 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                        Subcategorías ({catSubcats.length}):
                      </span>
                      {canCrearProd && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewSubcatCategory(cat);
                            setShowSubcatModal(true);
                          }}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={12} />
                          <span>Añadir Subcategoría</span>
                        </button>
                      )}
                    </div>

                    {catSubcats.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {catSubcats.map(sub => {
                          const subProdsCount = products.filter(p => p.category === cat && p.subcategory === sub.name).length;
                          return (
                            <div key={sub.id} className="inline-flex items-center gap-2 bg-white border border-slate-200 px-3 py-1.5 rounded-xl text-xs shadow-2xs">
                              <div>
                                <span className="font-bold text-slate-800 block">{sub.name}</span>
                                {sub.description && <span className="text-[10px] text-slate-400 block">{sub.description}</span>}
                              </div>
                              <span className="text-[10px] bg-slate-100 px-1.5 py-0.2 rounded font-mono font-bold text-slate-600">
                                {subProdsCount}
                              </span>
                              {canCrearProd && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSubcategory(sub.id, sub.name)}
                                  className="text-slate-300 hover:text-rose-600 cursor-pointer transition p-0.5"
                                  title="Eliminar subcategoría"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">Sin subcategorías registradas para esta categoría.</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          PARÁMETROS -> BODEGAS Y ALMACENES (CON NOMBRES PERSONALIZABLES)
          ========================================================================= */}
      {activeMainTab === 'parametros' && paramSubTab === 'bodegas' && (
        <div className="space-y-6">
          <SiroInventorySpaceManager mode="spaces" products={products} />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-100 shadow-xs">
            <div>
              <h3 className="font-extrabold text-slate-850 text-base flex items-center gap-2">
                <Warehouse className="text-blue-600" size={20} />
                Gestión de Bodegas y Almacenes
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Crea y personaliza nombres de bodegas para clasificar inventario por sucursales o áreas de almacenamiento.
              </p>
            </div>
            {canCrearProd && (
              <button
                onClick={() => {
                  setEditBodegaId(null);
                  setBodegaCode(`BOD-0${bodegas.length + 1}`);
                  setBodegaName('');
                  setBodegaLocation('');
                  setBodegaManager('');
                  setShowBodegaModal(true);
                }}
                className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs whitespace-nowrap"
              >
                <Plus size={15} />
                <span>Nueva Bodega / Almacén</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {bodegas.map(bod => {
              const bodName = String(bod?.name || (bod as any)?.nombre || 'Bodega');
              const bodProds = products.filter(p => p.bodega === bodName || (p.stockPorBodega && p.stockPorBodega[bodName] !== undefined));
              const bodStock = bodProds.reduce((sum, p) => {
                if (p.stockPorBodega && p.stockPorBodega[bodName] !== undefined) {
                  return sum + safeNum(p.stockPorBodega[bodName]);
                }
                return p.bodega === bodName ? sum + safeNum(p.stock) : sum;
              }, 0);
              const bodValuation = bodProds.reduce((sum, p) => {
                const qty = (p.stockPorBodega && p.stockPorBodega[bodName] !== undefined) ? safeNum(p.stockPorBodega[bodName]) : (p.bodega === bodName ? safeNum(p.stock) : 0);
                return sum + (safeNum(p.cost) * qty);
              }, 0);

              return (
                <div key={bod.id} className="bg-white rounded-2xl border border-slate-100 p-5 shadow-xs hover:border-slate-200 transition flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] bg-blue-50 text-blue-700 font-mono font-extrabold px-2 py-0.5 rounded-lg border border-blue-100">
                          {bod.code}
                        </span>
                        {bod.isDefault && (
                          <span className="text-[10px] bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded-full">
                            Principal
                          </span>
                        )}
                      </div>
                      <span className="text-xs bg-slate-100 text-slate-600 font-mono font-bold px-2.5 py-0.5 rounded-full">
                        {bodProds.length} productos
                      </span>
                    </div>

                    <div className="py-3">
                      <h4 className="font-extrabold text-slate-850 text-base mb-1">{bodName}</h4>
                      {bod.location && (
                        <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-1">
                          <MapPin size={13} className="text-slate-400" />
                          <span>{bod.location}</span>
                        </p>
                      )}
                      {bod.manager && (
                        <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-1">
                          <Building2 size={13} className="text-slate-400" />
                          <span>Responsable: <strong className="text-slate-700">{bod.manager}</strong></span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="py-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs font-mono bg-slate-50/70 p-2.5 rounded-xl mb-3">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-sans font-bold block">Unidades</span>
                        <strong className="text-slate-800 text-sm">{bodStock} unids</strong>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-sans font-bold block">Valorización</span>
                        <strong className="text-slate-800 text-sm">C$ {fmt2(bodValuation)}</strong>
                      </div>
                    </div>

                    {canCrearProd && (
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => {
                            setEditBodegaId(bod.id);
                            setBodegaCode(bod.code);
                            setBodegaName(bod.name);
                            setBodegaLocation(bod.location || '');
                            setBodegaManager(bod.manager || '');
                            setShowBodegaModal(true);
                          }}
                          className="py-1.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1"
                        >
                          <Edit2 size={12} />
                          <span>Editar Nombre/Datos</span>
                        </button>
                        {!bod.isDefault && (
                          <button
                            onClick={() => handleDeleteBodega(bod.id, bod.name)}
                            className="py-1.5 px-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-xs font-bold transition cursor-pointer"
                            title="Eliminar bodega"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          PARÁMETROS -> MARCAS DE PRODUCTOS
          ========================================================================= */}
      {activeMainTab === 'parametros' && paramSubTab === 'marcas' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-100 shadow-xs">
            <div>
              <h3 className="font-extrabold text-slate-850 text-base flex items-center gap-2">
                <Tag className="text-blue-600" size={20} />
                Catálogo de Marcas
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Administra las marcas comerciales disponibles para clasificar tus productos al ingresarlos.
              </p>
            </div>
            {canCrearProd && (
              <button
                type="button"
                onClick={() => {
                  setEditBrandId(null);
                  setBrandNameInput('');
                  setBrandDescInput('');
                  setShowBrandModal(true);
                }}
                className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs whitespace-nowrap"
              >
                <Plus size={15} />
                <span>Nueva Marca</span>
              </button>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            {brands.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                      <th className="py-3 px-5">Marca</th>
                      <th className="py-3 px-4">Descripción / Fabricante</th>
                      <th className="py-3 px-4 text-center">Productos</th>
                      <th className="py-3 px-5 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                    {brands.map(b => {
                      const bName = String(b?.name || '');
                      const countProds = products.filter(p => String(p.brand || '').toLowerCase() === bName.toLowerCase()).length;
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/50 transition">
                          <td className="py-3 px-5 font-bold text-slate-850">{bName}</td>
                          <td className="py-3 px-4 text-xs text-slate-500">{b.description || '—'}</td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-mono font-bold text-xs rounded-full">
                              {countProds}
                            </span>
                          </td>
                          <td className="py-3 px-5 text-center">
                            {canCrearProd ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditBrandId(b.id);
                                    setBrandNameInput(b.name);
                                    setBrandDescInput(b.description || '');
                                    setShowBrandModal(true);
                                  }}
                                  title="Editar marca"
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBrand(b)}
                                  title="Eliminar marca"
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">Lectura</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 px-6 text-center text-slate-400 text-sm">
                No hay marcas registradas aún. Haz clic en <strong>Nueva Marca</strong> para agregar la primera.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          UTILIDADES -> MOVIMIENTOS DE INVENTARIO
          ========================================================================= */}
      {activeMainTab === 'utilidades' && utilSubTab === 'movimientos' && (
        <div className="space-y-6">
          {/* Movement Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-xs flex items-center gap-4">
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                <ArrowDownLeft size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">TOTAL ENTRADAS</span>
                <div className="text-xl font-bold text-slate-800 font-mono">
                  +{movementStats.totalEntradasQty} unids <span className="text-xs text-emerald-600">(C$ {fmt2(movementStats.totalEntradasVal)})</span>
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-xs flex items-center gap-4">
              <div className="p-3 bg-rose-50 text-rose-600 rounded-xl">
                <ArrowUpRight size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">TOTAL SALIDAS</span>
                <div className="text-xl font-bold text-slate-800 font-mono">
                  -{movementStats.totalSalidasQty} unids <span className="text-xs text-rose-600">(C$ {fmt2(movementStats.totalSalidasVal)})</span>
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-xs flex items-center gap-4">
              <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
                <ArrowUpDown size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">BALANCE NETO MOVIMIENTOS</span>
                <div className="text-xl font-bold text-slate-800 font-mono">
                  C$ {fmt2(movementStats.netValue)}
                </div>
              </div>
            </div>
          </div>

          {/* Movement Filters & Manual Entry */}
          <div className="bg-white rounded-2xl border border-slate-100 p-5 flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[200px]">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Buscar por producto, concepto o ref..."
                  value={movementSearch}
                  onChange={(e) => setMovementSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 rounded-xl text-xs border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <select
                value={movementTypeFilter}
                onChange={(e) => setMovementTypeFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 focus:outline-none cursor-pointer"
              >
                <option value="todos">Todos los Tipos</option>
                <option value="entradas">Solo Entradas (+)</option>
                <option value="salidas">Solo Salidas (-)</option>
              </select>
            </div>

            {canAjustes && (
              <button
                onClick={() => setShowManualMovModal(true)}
                className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs w-full md:w-auto justify-center"
              >
                <Plus size={15} />
                <span>Registrar Movimiento Manual</span>
              </button>
            )}
          </div>

          {/* Movement Table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                    <th className="py-3 px-5">Fecha</th>
                    <th className="py-3 px-3">Producto / SKU</th>
                    <th className="py-3 px-3 text-center">Tipo</th>
                    <th className="py-3 px-4 text-center">Cant.</th>
                    <th className="py-3 px-4 text-center">Stock Prev / Nuevo</th>
                    <th className="py-3 px-4 text-right">Costo Unit.</th>
                    <th className="py-3 px-4 text-right">Valor Total C$</th>
                    <th className="py-3 px-5">Concepto / Referencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                  {filteredMovements.map(m => {
                    const isEntrada = isEntradaMovementType(m.type);
                    const rowUnitCost = safeNum(m.unitCost);
                    const rowTotalVal = getMovementTotalValue(m);
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/40 transition">
                        <td className="py-3 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">{formatKardexDate(m.date)}</td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-800 block">{m.productName}</span>
                          <span className="text-[10px] text-slate-400 font-mono">SKU: {m.productCode}</span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            isEntrada ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}>
                            {String(m.type || 'entrada').replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold">
                          <span className={isEntrada ? 'text-emerald-600' : 'text-rose-600'}>
                            {isEntrada ? '+' : '-'}{safeNum(m.quantity)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs text-slate-500">
                          {safeNum(m.previousStock)} ➔ <strong className="text-slate-800">{safeNum(m.newStock)}</strong>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {canCostos ? `C$ ${fmt2(rowUnitCost)}` : '••••'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-800">
                          {canCostos ? `C$ ${fmt2(rowTotalVal)}` : '••••'}
                        </td>
                        <td className="py-3 px-5 text-xs">
                          <span className="font-medium text-slate-800 block">{m.concept}</span>
                          {m.reference && <span className="text-[10px] text-slate-400 font-mono">Ref: {m.reference}</span>}
                        </td>
                      </tr>
                    );
                  })}

                  {filteredMovements.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        No hay movimientos de inventario registrados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          UTILIDADES -> KARDEX FISICO Y VALORIZADO
          ========================================================================= */}
      {activeMainTab === 'utilidades' && utilSubTab === 'kardex' && (
        <div className="space-y-6">
          {/* Product selector & Valuation Method */}
          <div className="bg-white p-5 rounded-2xl border border-slate-100 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
              <div className="w-full sm:w-80">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Seleccionar Producto *</label>
                <select
                  value={selectedKardexProduct?.id || ''}
                  onChange={(e) => setSelectedKardexProductId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                >
                  {products.map(p => (
                    <option key={p.id} value={p.id}>{p.code} - {p.name} (Stock: {p.stock})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Bodega / Almacén</label>
                <select
                  value={selectedKardexBodegaId}
                  onChange={(e) => setSelectedKardexBodegaId(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
                >
                  <option value="todas">Todas las Bodegas (Consolidado)</option>
                  {bodegas.map(b => (
                    <option key={b.id || b.name} value={b.id || b.name}>{b.name} ({b.code})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Método de Valuación</label>
                <select
                  value={valuationMethod}
                  onChange={(e) => setValuationMethod(e.target.value as any)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
                >
                  <option value="promedio">Promedio Ponderado (Art. 42 Ley 822)</option>
                  <option value="peps">PEPS / FIFO (Art. 42 Ley 822)</option>
                  <option value="ueps">UEPS / LIFO (No fiscal en NI)</option>
                </select>
              </div>
            </div>

            <button
              onClick={() => window.print()}
              className="py-2 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Printer size={15} />
              <span>Imprimir Ficha Kardex</span>
            </button>
          </div>

          {/* Product Kardex Header Card */}
          {selectedKardexProduct && (
            <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <span className="text-[10px] text-slate-400 uppercase tracking-widest font-mono block">FICHA KARDEX PRODUCTO</span>
                <h3 className="text-lg font-black text-white mt-1">{selectedKardexProduct.name}</h3>
                <span className="text-xs text-slate-400 font-mono">SKU: {selectedKardexProduct.code} • Categoría: {selectedKardexProduct.category}</span>
              </div>

              <div>
                <span className="text-[10px] text-slate-400 uppercase tracking-widest font-mono block">EXISTENCIA ACTUAL</span>
                <div className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                  {selectedKardexProduct.stock} <span className="text-xs font-normal text-slate-400">unidades</span>
                </div>
              </div>

              <div>
                <span className="text-[10px] text-slate-400 uppercase tracking-widest font-mono block">COSTO UNITARIO PROMEDIO</span>
                <div className="text-2xl font-bold font-mono text-white mt-1">
                  {canCostos ? `C$ ${fmt2(selectedKardexProduct.cost)}` : '••••••'}
                </div>
              </div>

              <div>
                <span className="text-[10px] text-slate-400 uppercase tracking-widest font-mono block">VALORIZACIÓN TOTAL STOCK</span>
                <div className="text-2xl font-bold font-mono text-amber-400 mt-1">
                  {canCostos ? `C$ ${fmt2(safeNum(selectedKardexProduct.stock) * safeNum(selectedKardexProduct.cost))}` : '••••••'}
                </div>
              </div>
            </div>
          )}

          {/* Kardex Detailed Table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider font-mono">
                Movimientos Kardex Valorizado ({valuationMethod.toUpperCase()})
              </h4>
              <span className="text-xs text-slate-400 font-mono">{kardexLedger.length} registros</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                    <th className="py-2.5 px-4" rowSpan={2}>Fecha</th>
                    <th className="py-2.5 px-4" rowSpan={2}>Concepto / Referencia</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-200" colSpan={3}>ENTRADAS</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-200" colSpan={3}>SALIDAS</th>
                    <th className="py-2.5 px-3 text-center border-l border-slate-200 bg-slate-100/60" colSpan={3}>SALDOS</th>
                  </tr>
                  <tr className="border-b border-slate-100 text-[9px] uppercase text-slate-400 font-mono">
                    <th className="py-1 px-2 text-center border-l border-slate-200">Cant</th>
                    <th className="py-1 px-2 text-right">Costo</th>
                    <th className="py-1 px-2 text-right">Total</th>
                    <th className="py-1 px-2 text-center border-l border-slate-200">Cant</th>
                    <th className="py-1 px-2 text-right">Costo</th>
                    <th className="py-1 px-2 text-right">Total</th>
                    <th className="py-1 px-2 text-center border-l border-slate-200 bg-slate-100/60">Cant</th>
                    <th className="py-1 px-2 text-right bg-slate-100/60">Costo Prom</th>
                    <th className="py-1 px-2 text-right bg-slate-100/60">Valor Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-mono">
                  {kardexLedger.map(row => (
                    <tr key={row.id} className="hover:bg-slate-50/50 transition">
                      <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatKardexDate(row.date)}</td>
                      <td className="py-2.5 px-4 font-sans text-slate-800">
                        <span className="font-bold block">{row.concept}</span>
                        <span className="text-[10px] text-slate-400 font-mono">Ref: {row.reference}</span>
                      </td>

                      {/* ENTRADAS */}
                      <td className="py-2.5 px-2 text-center border-l border-slate-200 text-emerald-600 font-bold">
                        {row.isIngreso ? row.quantity : '-'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-500">
                        {row.isIngreso ? (canCostos ? `C$ ${fmt2(row.unitCost)}` : '••••') : '-'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700 font-bold">
                        {row.isIngreso ? (canCostos ? `C$ ${fmt2(row.totalValue)}` : '••••') : '-'}
                      </td>

                      {/* SALIDAS */}
                      <td className="py-2.5 px-2 text-center border-l border-slate-200 text-rose-600 font-bold">
                        {!row.isIngreso ? row.quantity : '-'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-500">
                        {!row.isIngreso ? (canCostos ? `C$ ${fmt2(row.unitCost)}` : '••••') : '-'}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700 font-bold">
                        {!row.isIngreso ? (canCostos ? `C$ ${fmt2(row.totalValue)}` : '••••') : '-'}
                      </td>

                      {/* SALDOS */}
                      <td className="py-2.5 px-2 text-center border-l border-slate-200 bg-slate-50/60 text-slate-800 font-extrabold">
                        {row.runningStock}
                      </td>
                      <td className="py-2.5 px-2 text-right bg-slate-50/60 text-slate-600">
                        {canCostos ? `C$ ${fmt2(row.avgCost)}` : '••••'}
                      </td>
                      <td className="py-2.5 px-2 text-right bg-slate-50/60 text-slate-900 font-bold">
                        {canCostos ? `C$ ${fmt2(row.runningTotalCost)}` : '••••'}
                      </td>
                    </tr>
                  ))}

                  {kardexLedger.length === 0 && (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-400 font-sans">
                        No hay movimientos registrados para este producto.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          UTILIDADES -> UTILIDADES Y MARGENES
          ========================================================================= */}
      {activeMainTab === 'utilidades' && utilSubTab === 'utilidades' && (
        <div className="space-y-6">
          {/* Target Margin Assistant Banner */}
          <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-2xl p-5 shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-white/10 rounded-xl text-amber-400">
                <Sparkles size={24} />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-white">Asistente de Márgenes Comercial & Rentabilidad</h3>
                <p className="text-xs text-slate-300 mt-0.5">Analiza la utilidad bruta por producto y calcula precios de venta óptimos</p>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-white/10 p-2 rounded-xl border border-white/20">
              <span className="text-xs text-slate-200 font-medium whitespace-nowrap">Margen Objetivo Sugerido:</span>
              <div className="flex items-center gap-1">
                {[25, 35, 45, 50].map(pct => (
                  <button
                    key={pct}
                    onClick={() => setTargetMarginPercent(pct)}
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                      targetMarginPercent === pct ? 'bg-amber-400 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Table Filters */}
          <div className="bg-white rounded-2xl border border-slate-100 p-4 flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <div className="relative w-full sm:flex-1 sm:max-w-xs sm:min-w-[200px]">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Buscar producto por nombre o código..."
                  value={utilidadSearch}
                  onChange={(e) => setUtilidadSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 rounded-xl text-xs border border-slate-200 focus:outline-none"
                />
              </div>

              <select
                value={marginCategoryFilter}
                onChange={(e) => setMarginCategoryFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 focus:outline-none cursor-pointer"
              >
                <option value="Todos">Todas las Categorías</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>

              <select
                value={marginHealthFilter}
                onChange={(e) => setMarginHealthFilter(e.target.value as any)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 focus:outline-none cursor-pointer"
              >
                <option value="todos">Todos los Estados</option>
                <option value="optimo">Margen Saludable (&gt;20%)</option>
                <option value="bajo">Margen Bajo (&lt;20%)</option>
                <option value="critico">Margen Crítico / Negativo</option>
              </select>
            </div>
          </div>

          {/* Profit Table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                    <th className="py-3 px-5">Código</th>
                    <th className="py-3 px-3">Producto</th>
                    <th className="py-3 px-3">Categoría</th>
                    <th className="py-3 px-4 text-right">Costo C$</th>
                    <th className="py-3 px-4 text-right">Precio Venta C$</th>
                    <th className="py-3 px-4 text-right">Utilidad Unitaria C$</th>
                    <th className="py-3 px-4 text-center">% Margen (Venta)</th>
                    <th className="py-3 px-4 text-center">% Markup (Costo)</th>
                    <th className="py-3 px-5 text-center">Acción Precio Sugerido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                  {profitAnalysisList.map(item => {
                    const suggestedPrice = item.cost > 0 ? Number((item.cost / (1 - targetMarginPercent / 100)).toFixed(2)) : 0;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/40 transition">
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-600">{item.code}</td>
                        <td className="py-3 px-3 font-semibold text-slate-800">{item.name}</td>
                        <td className="py-3 px-3 text-xs text-slate-500">{item.category}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">C$ {fmt2(item.cost)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-800">C$ {fmt2(item.price)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                          C$ {fmt2(item.gainUnit)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`text-xs font-bold font-mono px-2 py-0.5 rounded-full ${
                            item.healthStatus === 'optimo'
                              ? 'bg-emerald-100 text-emerald-700'
                              : item.healthStatus === 'bajo'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-rose-100 text-rose-700'
                          }`}>
                            {fmt1(item.marginPercent)}%
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-slate-500 text-xs">
                          {fmt1(item.markupPercent)}%
                        </td>
                        <td className="py-3 px-5 text-center">
                          <button
                            onClick={() => handleApplyTargetMarginToProduct(item, targetMarginPercent)}
                            className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-xl font-bold transition flex items-center gap-1 mx-auto"
                            title={`Fijar precio en C$ ${suggestedPrice}`}
                          >
                            <Calculator size={13} />
                            <span>Aplicar {targetMarginPercent}% (C$ {suggestedPrice})</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {profitAnalysisList.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        No se encontraron productos para el filtro de utilidades.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          UTILIDADES -> AJUSTES DE INVENTARIO (PERDIDAS, ROBO, DAÑADO, SOBRANTES)
          ========================================================================= */}
      {activeMainTab === 'utilidades' && utilSubTab === 'ajustes' && (
        <div className="space-y-6">
          <SiroInventorySpaceManager mode="adjust" products={products} />
          <div className="flex items-center justify-between bg-white p-5 rounded-2xl border border-slate-100">
            <div>
              <h3 className="font-extrabold text-slate-850 text-base flex items-center gap-2">
                <ShieldAlert className="text-rose-600" size={20} />
                Ajustes de Inventario y Control de Mermas
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Registra ajustes por material dañado, robos, mermas, pérdidas o sobrantes de auditoría
              </p>
            </div>
            {canAjustes && (
              <button
                onClick={() => setShowAdjustmentForm(true)}
                className="py-2 px-3.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs"
              >
                <Plus size={15} />
                <span>Nuevo Ajuste de Inventario</span>
              </button>
            )}
          </div>

          {/* Adjustments History Table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider font-mono">
                Historial de Ajustes Realizados
              </h4>
              <span className="text-xs text-slate-400 font-mono">{adjustments.length} registros</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-400 font-semibold tracking-wider font-mono">
                    <th className="py-3 px-5">N° Ajuste</th>
                    <th className="py-3 px-3">Fecha</th>
                    <th className="py-3 px-3">Producto / SKU</th>
                    <th className="py-3 px-3 text-center">Tipo</th>
                    <th className="py-3 px-4">Causa / Motivo</th>
                    <th className="py-3 px-4 text-center">Cant.</th>
                    <th className="py-3 px-4 text-right">Costo Total C$</th>
                    <th className="py-3 px-4">Responsable</th>
                    <th className="py-3 px-5 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                  {adjustments.map(adj => {
                    const isEntrada = adj.type === 'entrada';
                    const reasonLabels: Record<InventoryAdjustment['reason'], string> = {
                      material_danado: 'Material Dañado / Caducado',
                      robo: 'Robo / Hurto',
                      perdida: 'Pérdida / Faltante',
                      sobrante: 'Sobrante de Inventario',
                      vencimiento: 'Vencimiento',
                      consumo_interno: 'Consumo Interno',
                      otro: 'Otro Motivo'
                    };

                    return (
                      <tr key={adj.id} className="hover:bg-slate-50/40 transition">
                        <td className="py-3 px-5 font-mono text-xs font-bold text-slate-700">{adj.code}</td>
                        <td className="py-3 px-3 text-xs font-mono text-slate-500">{adj.date}</td>
                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-800 block">{adj.productName}</span>
                          <span className="text-[10px] text-slate-400 font-mono">SKU: {adj.productCode}</span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            isEntrada ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}>
                            {adj.type === 'entrada' ? 'ENTRADA (+)' : 'SALIDA (-)'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-xs bg-slate-100 text-slate-700 font-medium px-2 py-0.5 rounded-md block w-fit">
                            {reasonLabels[adj.reason] || adj.reason}
                          </span>
                          {adj.notes && <span className="text-[10px] text-slate-400 block mt-0.5">{adj.notes}</span>}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold">
                          <span className={isEntrada ? 'text-emerald-600' : 'text-rose-600'}>
                            {isEntrada ? '+' : '-'}{adj.quantity}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-800">
                          C$ {fmt2(adj.totalCost)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">{adj.user || 'Sistema'}</td>
                        <td className="py-3 px-5 text-center">
                          <button
                            onClick={() => setSelectedVoucherAdj(adj)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition"
                            title="Ver Comprobante de Ajuste"
                          >
                            <FileText size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {adjustments.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        No hay ajustes de inventario registrados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          DRAWER LATERAL DERECHO: CREAR / EDITAR PRODUCTO (CATALOGO)
          ========================================================================= */}
      <AnimatePresence>
        {showFormModal && (() => {
          const cleanCodeTrim = String(code || '').trim();
          const duplicateProd = cleanCodeTrim
            ? products.find(p => String(p.code || '').trim().toLowerCase() === cleanCodeTrim.toLowerCase() && p.id !== editingProductId)
            : undefined;
          const safePriceVal = safeNum(price);
          const safeCostVal = safeNum(cost);
          const unitGain = safePriceVal - safeCostVal;
          const marginPct = safePriceVal > 0 ? (unitGain / safePriceVal) * 100 : 0;
          const markupPct = safeCostVal > 0 ? (unitGain / safeCostVal) * 100 : 0;
          const ivaAmt = taxType === 'iva_15' ? Number((safePriceVal * 0.15).toFixed(2)) : 0;
          const finalPublicPrice = Number((safePriceVal + ivaAmt).toFixed(2));
          const hasNegativeMargin = safePriceVal > 0 && safeCostVal > 0 && safePriceVal < safeCostVal;
          const hasCurrentUnitInList = units.some(u => String(u?.code || '').toUpperCase() === String(unit || '').toUpperCase());

          return (
            <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                onClick={() => setShowFormModal(false)}
                className="fixed inset-0 bg-slate-950/55 cursor-pointer"
              />
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="product-modal-title"
                className="drawer-gpu relative z-55 w-full md:w-[600px] lg:w-[650px] max-w-full h-full bg-white shadow-2xl border-l border-slate-200 overflow-hidden flex flex-col text-slate-900"
              >
                {/* Cabecera */}
                <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
                  <div>
                    <h3 id="product-modal-title" className="text-base font-bold tracking-tight">
                      {editingProductId ? 'Modificar Ficha de Producto' : 'Ingresar Producto Nuevo'}
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {editingProductId
                        ? 'Actualiza datos comerciales y precios; el stock se ajusta solo mediante compras, ventas o ajustes.'
                        : 'Registra identificación, costos, precios de venta y ubicación inicial en bodega.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFormModal(false)}
                    aria-label="Cerrar panel"
                    className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer shrink-0"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Cuerpo del formulario */}
                <form onSubmit={handleSubmitForm} className="flex-1 overflow-y-auto flex flex-col">
                  <div className="p-6 space-y-5 flex-1">
                    {formError && (
                      <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium text-rose-800">
                        <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                        <span>{formError}</span>
                      </div>
                    )}

                    {/* Sección 1: Identificación y Clasificación */}
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-bold text-slate-900 tracking-tight uppercase">
                          01. Identificación y Clasificación
                        </h4>
                        <span className="text-[11px] text-slate-400">Campos con * obligatorios</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                        <div className="sm:col-span-5">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Código / SKU o Barra *
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              required
                              placeholder="Ej. 75010001"
                              value={code}
                              onChange={(e) => {
                                setCode(e.target.value);
                                if (formError) setFormError('');
                              }}
                              className={`w-full h-10 px-3 bg-slate-50 border rounded-xl text-slate-900 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 ${
                                duplicateProd ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setCode((Math.floor(10000000 + Math.random() * 90000000)).toString());
                                if (formError) setFormError('');
                              }}
                              title="Generar código SKU automático"
                              className="h-10 w-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl transition cursor-pointer shrink-0"
                            >
                              <RefreshCw size={14} />
                            </button>
                          </div>
                          {duplicateProd && (
                            <p className="text-[11px] text-rose-600 font-medium mt-1">
                              Ya existe en catálogo ({duplicateProd.name})
                            </p>
                          )}
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Unidad de Medida
                          </label>
                          <select
                            value={unit}
                            onChange={(e) => setUnit(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                          >
                            {!hasCurrentUnitInList && unit && (
                              <option value={unit}>{unit}</option>
                            )}
                            {units.map(u => (
                              <option key={u.id} value={u.code}>{u.code} - {u.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Stock Mínimo
                          </label>
                          <input
                            type="number"
                            min="0"
                            required
                            value={minStock}
                            onChange={(e) => setMinStock(Math.max(0, parseInt(e.target.value) || 0))}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-sm font-mono tabular-nums text-right focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          Nombre Comercial del Producto *
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus={!editingProductId}
                          placeholder="Ej. Tubo PVC 1/2 Potable, Mouse Inalámbrico, Taladro..."
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (formError) setFormError('');
                          }}
                          className="w-full h-10 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Categoría Principal
                          </label>
                          <select
                            value={category}
                            onChange={(e) => {
                              setCategory(e.target.value);
                              setSubcategory('');
                            }}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                          >
                            {categories.map(cat => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Subcategoría (Opc.)
                          </label>
                          <select
                            value={subcategory}
                            onChange={(e) => setSubcategory(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                          >
                            <option value="">-- Ninguna --</option>
                            {availableSubcategoriesForCat.map(s => (
                              <option key={s.id} value={s.name}>{s.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Marca (Opc.)
                          </label>
                          <select
                            value={brand}
                            onChange={(e) => setBrand(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                          >
                            <option value="">-- Sin marca --</option>
                            {brand && !brands.some(b => b.name.toLowerCase() === brand.toLowerCase()) && (
                              <option value={brand}>{brand}</option>
                            )}
                            {brands.map(b => (
                              <option key={b.id} value={b.name}>{b.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          Descripción o Especificación Técnica (Opcional)
                        </label>
                        <input
                          type="text"
                          placeholder="Presentación, calibre, modelo o referencia adicional..."
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          className="w-full h-10 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>
                    </div>

                    {/* Divisor */}
                    <div className="border-t border-slate-200/80" />

                    {/* Sección 2: Costos, Precios e Impuestos */}
                    <div className="space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-bold text-slate-900 tracking-tight uppercase">
                          02. Costos, Precios e Impuesto
                        </h4>
                        <div className="flex items-center gap-2 flex-wrap">
                          {canCostos && cost > 0 && (
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-slate-500 mr-0.5">Margen rápido:</span>
                              {[20, 25, 30, 40].map(pct => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => setPrice(Number((cost * (1 + pct / 100)).toFixed(2)))}
                                  className="px-2 py-0.5 text-[11px] font-mono tabular-nums font-semibold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 rounded-lg transition cursor-pointer whitespace-nowrap"
                                >
                                  +{pct}%
                                </button>
                              ))}
                            </div>
                          )}
                          <span className="inline-flex items-center px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-[11px] font-semibold whitespace-nowrap">
                            Cuota Fija · Sin IVA (0%)
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Costo Compra (C$) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            min="0"
                            disabled={!canCostos}
                            placeholder={canCostos ? '0.00' : 'Restringido'}
                            value={!canCostos ? '' : cost === 0 ? '' : cost}
                            onChange={(e) => { if (canCostos) setCost(parseFloat(e.target.value) || 0); }}
                            className={`w-full h-10 px-3 border border-slate-200 rounded-xl text-sm font-mono tabular-nums text-right focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 ${
                              !canCostos ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-slate-50 text-slate-900'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Precio Venta (C$) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            min="0"
                            placeholder="0.00"
                            value={price === 0 ? '' : price}
                            onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-sm font-mono tabular-nums font-bold text-right focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Precio Mayorista (Opc.)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            value={wholesalePrice === 0 ? '' : wholesalePrice}
                            onChange={(e) => setWholesalePrice(parseFloat(e.target.value) || 0)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-sm font-mono tabular-nums text-right focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>

                      {/* Resumen estructurado en tiempo real de rentabilidad y precio final */}
                      <div className="bg-slate-50 border border-slate-200/90 rounded-xl px-4 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                        <div className="flex sm:flex-col items-center sm:items-start justify-between gap-0.5">
                          <span className="text-[11px] font-medium text-slate-500">Utilidad unitaria</span>
                          <span className={`text-xs font-bold font-mono tabular-nums ${hasNegativeMargin ? 'text-rose-600' : 'text-emerald-700'}`}>
                            {canCostos ? `C$ ${unitGain.toFixed(2)}` : 'Restringido'}
                          </span>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-start justify-between gap-0.5 sm:border-l sm:border-slate-200 sm:pl-3">
                          <span className="text-[11px] font-medium text-slate-500">Margen de ganancia</span>
                          <span className={`text-xs font-bold font-mono tabular-nums ${hasNegativeMargin ? 'text-rose-600' : 'text-slate-900'}`}>
                            {canCostos ? (
                              <>
                                {marginPct.toFixed(1)}%
                                {cost > 0 && (
                                  <span className="text-[10.5px] text-slate-400 font-normal ml-1">
                                    ({markupPct.toFixed(1)}% s/costo)
                                  </span>
                                )}
                              </>
                            ) : 'Restringido'}
                          </span>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-0.5 sm:border-l sm:border-slate-200 sm:pl-3">
                          <span className="text-[11px] font-medium text-slate-500">
                            {taxType === 'iva_15'
                              ? `Precio Público (+IVA C$ ${ivaAmt.toFixed(2)})`
                              : 'Precio Público (Sin IVA)'}
                          </span>
                          <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                            C$ {finalPublicPrice.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {hasNegativeMargin && (
                        <p className="text-xs text-rose-600 font-medium flex items-center gap-1.5">
                          <AlertTriangle size={14} className="shrink-0" />
                          <span>Atención: El precio de venta es menor que el costo de compra.</span>
                        </p>
                      )}
                    </div>

                    {/* Divisor */}
                    <div className="border-t border-slate-200/80" />

                    {/* Sección 3: Inventario y Bodega */}
                    <div className="space-y-3.5">
                      <h4 className="text-xs font-bold text-slate-900 tracking-tight uppercase">
                        03. Inventario y Ubicación en Bodega
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                        <div className="sm:col-span-3">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            {editingProductId ? 'Stock Actual' : 'Existencia Inicial'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            required
                            disabled={Boolean(editingProductId)}
                            value={stock}
                            onChange={(e) => { if (!editingProductId) setStock(Math.max(0, parseInt(e.target.value) || 0)); }}
                            className={`w-full h-10 px-3 border border-slate-200 rounded-xl text-sm font-mono tabular-nums text-right focus:outline-none ${
                              editingProductId
                                ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                                : 'bg-slate-50 text-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500'
                            }`}
                          />
                        </div>

                        <div className="sm:col-span-5">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Bodega / Almacén *
                          </label>
                          <select
                            value={bodega}
                            onChange={(e) => setBodega(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                          >
                            {bodegas.map(b => (
                              <option key={b.id} value={b.name}>{b.code} - {b.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5 whitespace-nowrap">
                            Ubicación Física
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. Pasillo 3, Estante B2"
                            value={ubicacionBodega}
                            onChange={(e) => setUbicacionBodega(e.target.value)}
                            className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>

                      {editingProductId && (
                        <p className="text-[11px] text-slate-500">
                          Las existencias no se editan manualmente aquí; se actualizan automáticamente con Compras, Ventas o Ajustes auditados.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Pie de acciones fijo abajo */}
                  <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowFormModal(false)}
                      className="h-10 px-5 border border-slate-200 bg-white text-slate-700 rounded-xl font-semibold text-xs hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="h-10 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs whitespace-nowrap"
                    >
                      {editingProductId ? 'Guardar Cambios' : 'Guardar Producto'}
                    </button>
                  </div>
                </form>
              </motion.aside>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* =========================================================================
          MODAL: CREAR / EDITAR UNIDAD DE MEDIDA
          ========================================================================= */}
      {showUnitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <Scale size={18} className="text-blue-400" />
                <span>{editUnitId ? 'Editar Unidad de Medida' : 'Nueva Unidad de Medida'}</span>
              </span>
              <button type="button" onClick={() => setShowUnitModal(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleSaveUnit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. UND, CAJA, LT"
                    value={unitCodeInput}
                    onChange={(e) => setUnitCodeInput(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Abreviatura</label>
                  <input
                    type="text"
                    placeholder="Ej. und, cj, lt"
                    value={unitAbbrInput}
                    onChange={(e) => setUnitAbbrInput(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nombre Descriptivo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Unidad, Caja de 12, Litro"
                  value={unitNameInput}
                  onChange={(e) => setUnitNameInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowUnitModal(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs"
                >
                  {editUnitId ? 'Guardar Cambios' : 'Guardar Unidad'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREAR / EDITAR MARCA
          ========================================================================= */}
      {showBrandModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <Tag size={18} className="text-blue-400" />
                <span>{editBrandId ? 'Editar Marca' : 'Nueva Marca'}</span>
              </span>
              <button type="button" onClick={() => setShowBrandModal(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleSaveBrand} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nombre de la Marca *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Samsung, Bosch, Truper, Dell"
                  value={brandNameInput}
                  onChange={(e) => setBrandNameInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Descripción / Fabricante (Opcional)</label>
                <input
                  type="text"
                  placeholder="Ej. Línea industrial, herramientas manuales..."
                  value={brandDescInput}
                  onChange={(e) => setBrandDescInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowBrandModal(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs"
                >
                  {editBrandId ? 'Guardar Cambios' : 'Guardar Marca'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREAR CATEGORIA
          ========================================================================= */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <Layers size={18} className="text-emerald-400" />
                <span>Nueva Categoría Principal</span>
              </span>
              <button onClick={() => setShowCategoryModal(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleAddCategorySubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nombre de la Categoría *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ferretería, Electrónica, Repuestos"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  autoFocus
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-xs"
                >
                  Guardar Categoría
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREAR SUBCATEGORIA
          ========================================================================= */}
      {showSubcatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span>Nueva Subcategoría</span>
              <button onClick={() => setShowSubcatModal(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleAddSubcategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Categoría Padre *</label>
                <select
                  value={newSubcatCategory}
                  onChange={(e) => setNewSubcatCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none cursor-pointer"
                >
                  {categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Nombre de la Subcategoría *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Accesorios de Red, Bebidas Frías"
                  value={newSubcatName}
                  onChange={(e) => setNewSubcatName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Descripción Opcional</label>
                <input
                  type="text"
                  placeholder="Breve detalle explicativo..."
                  value={newSubcatDesc}
                  onChange={(e) => setNewSubcatDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSubcatModal(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Guardar Subcategoría
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: REGISTRAR MOVIMIENTO MANUAL
          ========================================================================= */}
      {showManualMovModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span>Registrar Movimiento Manual</span>
              <button onClick={() => setShowManualMovModal(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleCreateManualMovement} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Producto *</label>
                <select
                  value={movProductId}
                  onChange={(e) => setMovProductId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                >
                  {products.map(p => (
                    <option key={p.id} value={p.id}>{p.code} - {p.name} (Stock: {p.stock})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Tipo Movimiento</label>
                  <select
                    value={movType}
                    onChange={(e) => setMovType(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none cursor-pointer"
                  >
                    <option value="entrada">Entrada (+ Ingreso)</option>
                    <option value="salida">Salida (- Egreso)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Cantidad *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={movQty}
                    onChange={(e) => setMovQty(parseInt(e.target.value) || 1)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-mono focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Concepto / Motivo</label>
                <input
                  type="text"
                  placeholder="e.g. Traslado de sucursal, Donación, Consumo"
                  value={movConcept}
                  onChange={(e) => setMovConcept(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Documento / Referencia</label>
                <input
                  type="text"
                  placeholder="e.g. DOC-88192"
                  value={movRef}
                  onChange={(e) => setMovRef(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-mono focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowManualMovModal(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Guardar Movimiento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: NUEVO AJUSTE DE INVENTARIO (DAÑO, ROBO, PERDIDA, SOBRANTE)
          ========================================================================= */}
      {showAdjustmentForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-rose-950 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span className="flex items-center gap-2">
                <ShieldAlert size={18} className="text-rose-400" />
                Registrar Ajuste de Inventario / Mermas
              </span>
              <button onClick={() => setShowAdjustmentForm(false)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleCreateAdjustment} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Producto a Ajustar *</label>
                <select
                  value={adjProductId}
                  onChange={(e) => setAdjProductId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                >
                  {products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.code} - {p.name} (Stock Actual: {safeNum(p.stock)} unids | Costo C$ {fmt2(p.cost)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Tipo de Ajuste *</label>
                  <select
                    value={adjType}
                    onChange={(e) => {
                      const t = e.target.value as 'entrada' | 'salida';
                      setAdjType(t);
                      if (t === 'entrada') setAdjReason('sobrante');
                      else setAdjReason('material_danado');
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="salida">Salida / Rebaja (- Merma)</option>
                    <option value="entrada">Entrada / Incremento (+ Sobrante)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Motivo / Causa Específica *</label>
                  <select
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none cursor-pointer"
                  >
                    {adjType === 'salida' ? (
                      <>
                        <option value="material_danado">Material Dañado / Mal Estado</option>
                        <option value="robo">Robo / Hurto en Local</option>
                        <option value="perdida">Pérdida / Faltante en Conteo</option>
                        <option value="vencimiento">Vencimiento / Caducidad</option>
                        <option value="consumo_interno">Consumo Interno / Muestra</option>
                        <option value="otro">Otro Motivo</option>
                      </>
                    ) : (
                      <>
                        <option value="sobrante">Sobrante de Inventario / Conteo</option>
                        <option value="otro">Ingreso por Reclasificación</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Cantidad de Unidades *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={adjQty}
                    onChange={(e) => setAdjQty(parseInt(e.target.value) || 1)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm font-mono font-bold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Usuario Auditor / Responsable</label>
                  <input
                    type="text"
                    value={adjUser}
                    onChange={(e) => setAdjUser(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Observaciones / Justificación de Auditoría</label>
                <textarea
                  rows={2}
                  placeholder="Detalle el estado del material, circunstancias o número de acta..."
                  value={adjNotes}
                  onChange={(e) => setAdjNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none"
                />
              </div>

              <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex justify-between items-center text-xs">
                <span className="text-rose-800 font-medium">Impacto Financiero del Ajuste:</span>
                <span className="font-mono text-rose-950 font-bold">
                  C$ {fmt2(safeNum(products.find(p => p.id === adjProductId)?.cost) * safeNum(adjQty))}
                </span>
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAdjustmentForm(false)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Confirmar y Aplicar Ajuste
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: COMPROBANTE DE AJUSTE DE INVENTARIO (IMPRESION)
          ========================================================================= */}
      {selectedVoucherAdj && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-sm">
              <span>Comprobante de Ajuste {selectedVoucherAdj.code}</span>
              <button onClick={() => setSelectedVoucherAdj(null)} className="text-slate-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <div className="p-6 space-y-4" id="printable-voucher">
              <div className="border-b border-slate-200 pb-3 flex justify-between items-start">
                <div>
                  <h3 className="font-black text-slate-850 text-base">COMPROBANTE DE AJUSTE DE INVENTARIO</h3>
                  <span className="text-xs text-slate-500 font-mono">Control Interno de Mermas y Existencias</span>
                </div>
                <div className="text-right font-mono">
                  <span className="text-xs text-slate-400 block">N° ACTA</span>
                  <span className="font-bold text-slate-900 text-sm">{selectedVoucherAdj.code}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-400 font-bold uppercase block">Fecha de Emisión:</span>
                  <span className="font-semibold text-slate-800 font-mono">{selectedVoucherAdj.date}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase block">Responsable:</span>
                  <span className="font-semibold text-slate-800">{selectedVoucherAdj.user || 'Auditor'}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase block">Tipo de Ajuste:</span>
                  <span className={`font-bold uppercase ${selectedVoucherAdj.type === 'entrada' ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {selectedVoucherAdj.type === 'entrada' ? 'Entrada (+)' : 'Salida (-)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase block">Causa / Motivo:</span>
                  <span className="font-semibold text-slate-800">{String(selectedVoucherAdj.reason || '').replace(/_/g, ' ')}</span>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <span className="text-slate-400 font-bold uppercase block mb-1">Producto Afectado:</span>
                <div className="font-bold text-slate-800">{selectedVoucherAdj.productName}</div>
                <div className="text-slate-500 font-mono">SKU: {selectedVoucherAdj.productCode}</div>
                <div className="mt-2 pt-2 border-t border-slate-200 flex justify-between font-mono">
                  <span>Cantidad: <strong>{safeNum(selectedVoucherAdj.quantity)} unids</strong></span>
                  <span>Costo Unit: <strong>C$ {fmt2(selectedVoucherAdj.unitCost)}</strong></span>
                  <span>Total Impacto: <strong className="text-slate-900">C$ {fmt2(selectedVoucherAdj.totalCost)}</strong></span>
                </div>
              </div>

              {selectedVoucherAdj.notes && (
                <div className="text-xs">
                  <span className="text-slate-400 font-bold uppercase block">Justificación / Observaciones:</span>
                  <p className="text-slate-700 italic bg-amber-50/50 p-2 rounded-lg border border-amber-100 mt-1">{selectedVoucherAdj.notes}</p>
                </div>
              )}

              <div className="pt-8 border-t border-slate-200 grid grid-cols-2 gap-8 text-center text-xs">
                <div>
                  <div className="border-b border-slate-400 w-3/4 mx-auto mb-1"></div>
                  <span className="text-slate-500 font-medium">Firma Responsable Auditoría</span>
                </div>
                <div>
                  <div className="border-b border-slate-400 w-3/4 mx-auto mb-1"></div>
                  <span className="text-slate-500 font-medium">Firma Supervisor de Bodega</span>
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedVoucherAdj(null)}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Printer size={14} />
                  <span>Imprimir Comprobante</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREAR / EDITAR BODEGA O ALMACÉN
          ========================================================================= */}
      {showBodegaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden">
            <div className="p-5 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Warehouse size={20} />
                <h3 className="font-extrabold text-base">
                  {editBodegaId ? 'Editar Nombre de Bodega' : 'Nueva Bodega / Almacén'}
                </h3>
              </div>
              <button
                onClick={() => {
                  setShowBodegaModal(false);
                  setEditBodegaId(null);
                }}
                className="p-1 hover:bg-white/20 rounded-full transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveBodega} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Código *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="BOD-01"
                    value={bodegaCode}
                    onChange={(e) => setBodegaCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 text-xs font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nombre de la Bodega *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Bodega Principal - Central"
                    value={bodegaName}
                    onChange={(e) => setBodegaName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Ubicación Física o Sucursal
                </label>
                <input
                  type="text"
                  placeholder="e.g. Edificio Norte, Planta Baja, Estantes A-D"
                  value={bodegaLocation}
                  onChange={(e) => setBodegaLocation(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Responsable / Encargado de Bodega
                </label>
                <input
                  type="text"
                  placeholder="e.g. Carlos Martínez"
                  value={bodegaManager}
                  onChange={(e) => setBodegaManager(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowBodegaModal(false);
                    setEditBodegaId(null);
                  }}
                  className="flex-1 py-2 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition shadow-xs cursor-pointer"
                >
                  {editBodegaId ? 'Guardar Cambios' : 'Crear Bodega'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: VISTA PREVIA Y CONFIRMACIÓN DE IMPORTACIÓN MASIVA DESDE EXCEL / CSV
          ========================================================================= */}
      {showImportPreviewModal && importPreviewProducts && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/60 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-5xl w-full shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-700 to-indigo-800 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-white/10 rounded-2xl">
                  <FileSpreadsheet size={24} className="text-emerald-300" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base sm:text-lg leading-tight">
                    Vista Previa de Importación Masiva Excel
                  </h3>
                  <p className="text-xs text-blue-100 mt-0.5 font-mono">
                    Se detectaron {importPreviewProducts.length} productos listos para procesar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImportPreviewModal(false);
                  setImportPreviewProducts(null);
                }}
                className="p-1.5 hover:bg-white/20 rounded-full transition cursor-pointer text-slate-200"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Subheader Options */}
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Modo de Importación:</span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                    <input
                      type="radio"
                      name="importMode"
                      value="merge"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <span>Combinar y Actualizar (Recomendado)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-rose-700">
                    <input
                      type="radio"
                      name="importMode"
                      value="replace"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>Reemplazar Catálogo Existente</span>
                  </label>
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-200 p-2.5 rounded-xl text-blue-900 text-[11px] max-w-md">
                {importMode === 'merge' ? (
                  <span><strong>Modo Combinar:</strong> Conserva los productos actuales. Si el Código/SKU coincide con uno existente, actualizará sus datos. Los códigos nuevos se agregarán al catálogo.</span>
                ) : (
                  <span className="text-rose-900"><strong>Modo Reemplazar:</strong> ⚠️ Borrará todo el catálogo actual y lo sustituirá únicamente con los productos de este archivo.</span>
                )}
              </div>
            </div>

            {/* Table of products preview */}
            <div className="flex-1 overflow-x-auto overflow-y-auto p-4 max-h-[50vh] bg-white">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100 text-[10px] uppercase text-slate-500 font-bold tracking-wider font-mono sticky top-0 z-10">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Código / SKU</th>
                    <th className="py-2.5 px-3">Nombre del Producto</th>
                    <th className="py-2.5 px-3">Categoría / Subcat</th>
                    <th className="py-2.5 px-3 text-right">P. Contado</th>
                    <th className="py-2.5 px-3 text-right">P. Mayorista</th>
                    <th className="py-2.5 px-3 text-right">Costo</th>
                    <th className="py-2.5 px-3 text-center">Stock</th>
                    <th className="py-2.5 px-3 text-center">Bodega</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {importPreviewProducts.map((p, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition">
                      <td className="py-2 px-3 font-mono text-[10px] text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-3 font-mono font-bold text-slate-800">{p.code}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{p.name}</td>
                      <td className="py-2 px-3">
                        <span className="bg-slate-100 px-2 py-0.5 rounded text-[10px] text-slate-600 font-medium">
                          {p.category} {p.subcategory ? `• ${p.subcategory}` : ''}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-blue-900">C$ {fmt2(p.price)}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                        {safeNum(p.wholesalePrice) > 0 ? `C$ ${fmt2(p.wholesalePrice)}` : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600">C$ {fmt2(p.cost)}</td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-slate-800">{p.stock}</td>
                      <td className="py-2 px-3 text-center text-[10px] font-semibold text-slate-600">{p.bodega}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-100 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-600 font-medium">
                Total a procesar: <strong className="text-slate-900 font-mono">{importPreviewProducts.length}</strong> productos
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowImportPreviewModal(false);
                    setImportPreviewProducts(null);
                  }}
                  className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-xs transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImportProducts}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 size={16} />
                  <span>Confirmar e Importar ({importPreviewProducts.length})</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmConfig}
        onCancel={() => setConfirmConfig(null)}
        onConfirm={async () => {
          if (!confirmConfig) return;
          await confirmConfig.onConfirm();
          setConfirmConfig(null);
        }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        confirmLabel={confirmConfig?.confirmLabel || 'Confirmar'}
        variant={confirmConfig?.variant || 'danger'}
      />
    </div>
  );
}
