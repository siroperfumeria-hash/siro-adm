import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Copy,
  Edit3,
  History,
  ImagePlus,
  Package,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InventoryMovement,
  Product,
  SiroAttribute,
  SiroCategory,
  SiroCollection,
} from '../types';
import { siroApiFetch, uploadSiroImageFile } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';

interface SiroProductsViewProps {
  products: Product[];
  onRefreshProducts: () => void;
}

export default function SiroProductsView({ products, onRefreshProducts }: SiroProductsViewProps) {
  const { can } = useUserPermissions();
  const canCreate = can('productos.crear') || can('inventario.crear');
  const canEdit = can('productos.editar') || can('inventario.crear');
  const canDelete = can('productos.eliminar') || can('inventario.crear');

  const [serverProducts, setServerProducts] = useState<Product[]>([]);
  const [attributes, setAttributes] = useState<SiroAttribute[]>([]);
  const [categories, setCategories] = useState<SiroCategory[]>([]);
  const [collections, setCollections] = useState<SiroCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Filters
  const [q, setQ] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos_activos' | 'activo' | 'borrador' | 'agotado' | 'archivado'>('todos_activos');

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  // History drawer
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [historyMovements, setHistoryMovements] = useState<InventoryMovement[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Quick price/stock modal
  const [quickTarget, setQuickTarget] = useState<Product | null>(null);
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCost, setQuickCost] = useState('');
  const [quickStock, setQuickStock] = useState('');

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    brand: 'SIRO',
    description: '',
    cost: 0,
    price: 0,
    stock: 0,
    minStock: 5,
    category: 'Perfumería',
    collection: '',
    gender: 'Unisex',
    olfactoryFamily: '',
    topNotes: '',
    heartNotes: '',
    baseNotes: '',
    size: '100 ml',
    bodega: 'Bodega Principal',
    mainImage: '',
    galleryImages: [] as string[],
    productStatus: 'activo' as NonNullable<Product['productStatus']>,
    customAttributes: {} as Record<string, any>,
  });

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, attrRes, catRes, colRes] = await Promise.all([
        siroApiFetch<{ products: Product[] }>('/api/siro/products?includeArchived=true'),
        siroApiFetch<{ attributes: SiroAttribute[] }>('/api/siro/attributes'),
        siroApiFetch<{ categories: SiroCategory[] }>('/api/siro/categories'),
        siroApiFetch<{ collections: SiroCollection[] }>('/api/siro/collections'),
      ]);
      setServerProducts(Array.isArray(prodRes?.products) ? prodRes.products : []);
      setAttributes(Array.isArray(attrRes?.attributes) ? attrRes.attributes.filter((a) => a.isActive) : []);
      setCategories(Array.isArray(catRes?.categories) ? catRes.categories.filter((c) => c.isActive) : []);
      setCollections(Array.isArray(colRes?.collections) ? colRes.collections : []);
    } catch {
      setServerProducts(products);
    } finally {
      setLoading(false);
    }
  }, [products]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useSiroRealtime(['products', 'inventory', 'attributes', 'categories', 'collections'], () => {
    void loadCatalog();
  });

  const displayProducts = serverProducts.length > 0 ? serverProducts : products;

  const brands = useMemo(
    () => Array.from(new Set(displayProducts.map((p) => p.brand).filter(Boolean) as string[])).sort(),
    [displayProducts]
  );

  const categoryOptions = useMemo(() => {
    const names = new Set<string>(['Perfumería', 'Perfumería Árabe', 'Diseñador', 'Nicho', 'Decants']);
    categories.forEach((c) => names.add(c.name));
    displayProducts.forEach((p) => { if (p.category) names.add(p.category); });
    return Array.from(names).sort();
  }, [categories, displayProducts]);

  const filteredProducts = useMemo(() => {
    const query = q.trim().toLowerCase();
    return displayProducts.filter((p) => {
      const st = p.productStatus || (Number(p.stock || 0) <= 0 ? 'agotado' : 'activo');
      if (statusFilter === 'todos_activos') {
        if (st === 'archivado') return false;
      } else if (st !== statusFilter) {
        return false;
      }
      if (brandFilter && (p.brand || '') !== brandFilter) return false;
      if (categoryFilter && (p.category || '') !== categoryFilter) return false;
      if (collectionFilter && (p.collection || '') !== collectionFilter) return false;
      if (!query) return true;
      return [p.name, p.code, p.brand, p.olfactoryFamily, p.topNotes, p.heartNotes, p.baseNotes, p.collection]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(query));
    });
  }, [displayProducts, q, brandFilter, categoryFilter, collectionFilter, statusFilter]);

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      code: '',
      name: '',
      brand: 'SIRO',
      description: '',
      cost: 0,
      price: 0,
      stock: 0,
      minStock: 5,
      category: categoryOptions[0] || 'Perfumería',
      collection: '',
      gender: 'Unisex',
      olfactoryFamily: '',
      topNotes: '',
      heartNotes: '',
      baseNotes: '',
      size: '100 ml',
      bodega: 'Bodega Principal',
      mainImage: '',
      galleryImages: [],
      productStatus: 'activo',
      customAttributes: {},
    });
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditing(p);
    setForm({
      code: p.code || '',
      name: p.name || '',
      brand: p.brand || 'SIRO',
      description: p.description || '',
      cost: Number(p.cost || 0),
      price: Number(p.price || 0),
      stock: Number(p.stock || 0),
      minStock: Number(p.minStock || 5),
      category: p.category || 'Perfumería',
      collection: p.collection || '',
      gender: p.gender || 'Unisex',
      olfactoryFamily: p.olfactoryFamily || '',
      topNotes: p.topNotes || '',
      heartNotes: p.heartNotes || '',
      baseNotes: p.baseNotes || '',
      size: p.size || '100 ml',
      bodega: p.bodega || 'Bodega Principal',
      mainImage: p.mainImage || '',
      galleryImages: Array.isArray(p.galleryImages) ? [...p.galleryImages] : [],
      productStatus: p.productStatus || 'activo',
      customAttributes: p.customAttributes && typeof p.customAttributes === 'object' ? { ...p.customAttributes } : {},
    });
    setModalOpen(true);
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>, asMain: boolean) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length === 0) return;
    setUploadingImg(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const url = await uploadSiroImageFile(file);
        urls.push(url);
      }
      setForm((prev) => {
        if (asMain && urls[0]) {
          const rest = urls.slice(1);
          return {
            ...prev,
            mainImage: urls[0],
            galleryImages: Array.from(new Set([...prev.galleryImages, ...rest])).slice(0, 12),
          };
        }
        const merged = Array.from(new Set([...prev.galleryImages, ...urls])).slice(0, 12);
        return {
          ...prev,
          mainImage: prev.mainImage || merged[0] || '',
          galleryImages: merged,
        };
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error subiendo imagen.' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      if (editing) {
        await siroApiFetch(`/api/siro/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setBanner({ type: 'ok', text: `Producto "${form.name}" actualizado.` });
      } else {
        await siroApiFetch('/api/siro/products', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setBanner({ type: 'ok', text: `Producto "${form.name}" registrado.` });
      }
      setModalOpen(false);
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error guardando producto.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (p: Product) => {
    try {
      await siroApiFetch(`/api/siro/products/${p.id}/duplicate`, { method: 'POST' });
      setBanner({ type: 'ok', text: `Producto "${p.name}" duplicado como borrador.` });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error duplicando producto.' });
    }
  };

  const handleToggleArchive = async (p: Product) => {
    const isArchived = p.productStatus === 'archivado';
    try {
      await siroApiFetch(`/api/siro/products/${p.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: !isArchived }),
      });
      setBanner({
        type: 'ok',
        text: isArchived ? `Producto "${p.name}" reactivado.` : `Producto "${p.name}" archivado.`,
      });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error actualizando estado.' });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await siroApiFetch(`/api/siro/products/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setBanner({ type: 'ok', text: 'Producto eliminado permanentemente.' });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error eliminando producto.' });
    }
  };

  const openQuickModal = (p: Product) => {
    setQuickTarget(p);
    setQuickPrice(String(p.price ?? 0));
    setQuickCost(String(p.cost ?? 0));
    setQuickStock(String(p.stock ?? 0));
  };

  const handleSaveQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTarget) return;
    try {
      await siroApiFetch(`/api/siro/products/${quickTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          price: Number(quickPrice || 0),
          cost: Number(quickCost || 0),
          stock: Number(quickStock || 0),
        }),
      });
      setQuickTarget(null);
      setBanner({ type: 'ok', text: `Precios y existencias actualizados para "${quickTarget.name}".` });
      await loadCatalog();
      onRefreshProducts();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error en actualización rápida.' });
    }
  };

  const openHistoryDrawer = async (p: Product) => {
    setHistoryProduct(p);
    setLoadingHistory(true);
    try {
      const movs = await siroApiFetch<InventoryMovement[]>('/api/sync/movimientos_inventario');
      const list = Array.isArray(movs)
        ? movs.filter((m) => m.productId === p.id || m.productCode === p.code)
        : [];
      list.sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''));
      setHistoryMovements(list);
    } catch {
      setHistoryMovements([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const renderDynamicAttrInput = (attr: SiroAttribute) => {
    const val = form.customAttributes[attr.key];
    const setVal = (next: any) =>
      setForm((prev) => ({
        ...prev,
        customAttributes: { ...prev.customAttributes, [attr.key]: next },
      }));

    if (attr.fieldType === 'descripcion') {
      return (
        <textarea
          rows={2}
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full p-2.5 border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'numero' || attr.fieldType === 'precio') {
      return (
        <input
          type="number"
          step={attr.fieldType === 'precio' ? '0.01' : 'any'}
          required={attr.required}
          value={val ?? ''}
          onChange={(e) => setVal(e.target.value === '' ? '' : Number(e.target.value))}
          className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'fecha') {
      return (
        <input
          type="date"
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
        />
      );
    }
    if (attr.fieldType === 'seleccion_unica') {
      return (
        <select
          required={attr.required}
          value={String(val || '')}
          onChange={(e) => setVal(e.target.value)}
          className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white text-xs"
        >
          <option value="">Seleccionar...</option>
          {(attr.options || []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }
    if (attr.fieldType === 'seleccion_multiple') {
      const selected: string[] = Array.isArray(val) ? val : [];
      return (
        <div className="flex flex-wrap gap-2">
          {(attr.options || []).map((opt) => {
            const active = selected.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() =>
                  setVal(active ? selected.filter((x) => x !== opt) : [...selected, opt])
                }
                className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }
    if (attr.fieldType === 'imagen') {
      return (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={String(val || '')}
            onChange={(e) => setVal(e.target.value)}
            placeholder="URL o subir archivo..."
            className="flex-1 h-9 px-3 border border-slate-200 rounded-xl text-xs"
          />
          <label className="px-2.5 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer text-[11px]">
            Subir
            <input
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const url = await uploadSiroImageFile(f);
                setVal(url);
              }}
            />
          </label>
        </div>
      );
    }
    return (
      <input
        type="text"
        required={attr.required}
        value={String(val || '')}
        onChange={(e) => setVal(e.target.value)}
        className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
      />
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Catálogo Maestro de Perfumería SIRO</div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
            Gestión de Perfumes y Productos
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Notas olfativas, colecciones, galería de imágenes, precios, existencias y atributos dinámicos.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            <span>Nuevo Perfume</span>
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar nombre, código o notas..."
            className="w-full h-9 pl-8 pr-3 border border-slate-200 rounded-xl text-xs"
          />
        </div>
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="">Todas las marcas</option>
          {brands.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="">Todas las categorías</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={collectionFilter}
          onChange={(e) => setCollectionFilter(e.target.value)}
          className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="">Todas las colecciones</option>
          {collections.map((c) => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="h-9 px-3 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="todos_activos">Activos / Borrador / Agotados</option>
          <option value="activo">Solo Activos</option>
          <option value="agotado">Agotados</option>
          <option value="borrador">Borradores</option>
          <option value="archivado">Archivados</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading && displayProducts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">Cargando catálogo de perfumes...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Package size={28} className="mx-auto text-slate-400" />
            <p className="text-sm font-semibold text-slate-900">Sin perfumes para los filtros seleccionados</p>
            <p className="text-xs text-slate-500">
              Registra tu primer perfume con ficha olfativa, tamaño, costos y galería de fotos.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Perfume</th>
                  <th className="py-2.5 px-3">Marca / Línea</th>
                  <th className="py-2.5 px-3">Familia / Notas</th>
                  <th className="py-2.5 px-3 text-right">Costo</th>
                  <th className="py-2.5 px-3 text-right">Precio</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const stockNum = Number(p.stock || 0);
                  const st = p.productStatus || (stockNum <= 0 ? 'agotado' : 'activo');
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                            {p.mainImage ? (
                              <img
                                src={p.mainImage}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Package size={16} className="text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-950 truncate max-w-[220px]">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {p.code}
                              {p.size ? ` · ${p.size}` : ''}
                              {p.gender ? ` · ${p.gender}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div className="font-medium">{p.brand || 'SIRO'}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.category}
                          {p.collection ? ` · ${p.collection}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[220px]">
                        <div className="truncate font-medium text-slate-800">
                          {p.olfactoryFamily || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {[p.topNotes, p.heartNotes, p.baseNotes].filter(Boolean).join(' · ') || 'Sin notas'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        ${Number(p.cost || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-950">
                        ${Number(p.price || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => openQuickModal(p)}
                          className={`font-bold underline decoration-dotted cursor-pointer ${
                            stockNum <= 0
                              ? 'text-rose-600'
                              : stockNum <= Number(p.minStock || 5)
                              ? 'text-amber-600'
                              : 'text-slate-900'
                          }`}
                          title="Editar precio y stock rápido"
                        >
                          {stockNum}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={
                            st === 'activo'
                              ? 'text-emerald-700 font-semibold'
                              : st === 'agotado'
                              ? 'text-rose-700 font-semibold'
                              : st === 'archivado'
                              ? 'text-slate-400'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {st === 'activo'
                            ? 'Activo'
                            : st === 'agotado'
                            ? 'Agotado'
                            : st === 'archivado'
                            ? 'Archivado'
                            : 'Borrador'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openHistoryDrawer(p)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            title="Historial de movimientos"
                          >
                            <History size={14} />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer"
                              title="Editar"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          {canCreate && (
                            <button
                              type="button"
                              onClick={() => void handleDuplicate(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-100 cursor-pointer"
                              title="Duplicar"
                            >
                              <Copy size={14} />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                              title={st === 'archivado' ? 'Restaurar' : 'Archivar'}
                            >
                              <Archive size={14} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl p-5 space-y-4 my-auto max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editing ? `Editar Perfume · ${editing.code}` : 'Registrar Nuevo Perfume'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Nombre del perfume *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. Lattafa Khamrah Qahwa EDP 100ml"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">SKU / Código</label>
                <input
                  type="text"
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="Automático si se omite"
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Marca</label>
                <input
                  type="text"
                  value={form.brand}
                  onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Categoría</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  {categoryOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Colección</label>
                <select
                  value={form.collection}
                  onChange={(e) => setForm((f) => ({ ...f, collection: e.target.value }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">Sin colección</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Género</label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="Unisex">Unisex</option>
                  <option value="Masculino">Masculino</option>
                  <option value="Femenino">Femenino</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Familia olfativa</label>
                <input
                  type="text"
                  value={form.olfactoryFamily}
                  onChange={(e) => setForm((f) => ({ ...f, olfactoryFamily: e.target.value }))}
                  placeholder="Ej. Oriental Vainilla"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tamaño / Volumen</label>
                <input
                  type="text"
                  value={form.size}
                  onChange={(e) => setForm((f) => ({ ...f, size: e.target.value }))}
                  placeholder="100 ml / 50 ml"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Notas de salida</label>
                <input
                  type="text"
                  value={form.topNotes}
                  onChange={(e) => setForm((f) => ({ ...f, topNotes: e.target.value }))}
                  placeholder="Canela, Cardamomo, Jengibre"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Notas de corazón</label>
                <input
                  type="text"
                  value={form.heartNotes}
                  onChange={(e) => setForm((f) => ({ ...f, heartNotes: e.target.value }))}
                  placeholder="Praliné, Flores blancas"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Notas de fondo</label>
                <input
                  type="text"
                  value={form.baseNotes}
                  onChange={(e) => setForm((f) => ({ ...f, baseNotes: e.target.value }))}
                  placeholder="Café, Vainilla, Benjuí"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de compra</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.cost}
                  onChange={(e) => setForm((f) => ({ ...f, cost: Number(e.target.value || 0) }))}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de venta</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: Number(e.target.value || 0) }))}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Stock</label>
                  <input
                    type="number"
                    min={0}
                    value={form.stock}
                    onChange={(e) => setForm((f) => ({ ...f, stock: Number(e.target.value || 0) }))}
                    className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={form.productStatus}
                    onChange={(e) => setForm((f) => ({ ...f, productStatus: e.target.value as any }))}
                    className="w-full h-9 px-2 border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="activo">Activo</option>
                    <option value="borrador">Borrador</option>
                    <option value="agotado">Agotado</option>
                    <option value="archivado">Archivado</option>
                  </select>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Descripción comercial</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>

              {/* Image Management */}
              <div className="sm:col-span-3 border-t border-slate-200 pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">Fotografía Principal y Galería</span>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer">
                      <ImagePlus size={14} />
                      <span>{uploadingImg ? 'Subiendo...' : 'Subir Principal'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                        className="hidden"
                        onChange={(e) => void handleUploadImages(e, true)}
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer">
                      <Plus size={14} />
                      <span>Agregar a Galería</span>
                      <input
                        type="file"
                        multiple
                        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                        className="hidden"
                        onChange={(e) => void handleUploadImages(e, false)}
                      />
                    </label>
                  </div>
                </div>

                {(form.mainImage || form.galleryImages.length > 0) && (
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {form.mainImage && (
                      <div className="relative w-20 h-20 rounded-xl border-2 border-emerald-600 overflow-hidden">
                        <img src={form.mainImage} alt="Principal" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, mainImage: '' }))}
                          className="absolute top-1 right-1 p-0.5 rounded bg-slate-950/75 text-white cursor-pointer"
                          title="Quitar imagen principal"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    )}
                    {form.galleryImages
                      .filter((u) => u !== form.mainImage)
                      .map((url, idx) => (
                        <div key={idx} className="relative w-20 h-20 rounded-xl border border-slate-200 overflow-hidden group">
                          <img src={url} alt={`Galería ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, mainImage: url }))}
                            className="absolute bottom-1 left-1 p-0.5 rounded bg-slate-950/75 text-white cursor-pointer"
                            title="Establecer como principal"
                          >
                            <Star size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                galleryImages: f.galleryImages.filter((g) => g !== url),
                              }))
                            }
                            className="absolute top-1 right-1 p-0.5 rounded bg-slate-950/75 text-white cursor-pointer"
                            title="Quitar de galería"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Dynamic Attributes */}
              {attributes.length > 0 && (
                <div className="sm:col-span-3 border-t border-slate-200 pt-3 space-y-3">
                  <span className="font-semibold text-slate-900 block">Atributos Personalizados</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {attributes.map((attr) => (
                      <div key={attr.id}>
                        <label className="block font-medium text-slate-700 mb-1">
                          {attr.name}
                          {attr.required ? ' *' : ''}
                        </label>
                        {renderDynamicAttrInput(attr)}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar Perfume'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Price / Stock Modal */}
      {quickTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveQuick}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-950">Actualización rápida · {quickTarget.name}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de compra</label>
                <input
                  type="number"
                  step="0.01"
                  value={quickCost}
                  onChange={(e) => setQuickCost(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Precio de venta</label>
                <input
                  type="number"
                  step="0.01"
                  value={quickPrice}
                  onChange={(e) => setQuickPrice(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Existencias disponibles</label>
                <input
                  type="number"
                  min={0}
                  value={quickStock}
                  onChange={(e) => setQuickStock(e.target.value)}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                Movimientos · {historyProduct.name}
              </h3>
              <button type="button" onClick={() => setHistoryProduct(null)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>
            {loadingHistory ? (
              <div className="py-6 text-center text-xs text-slate-500">Cargando historial...</div>
            ) : historyMovements.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Sin movimientos registrados aún.</div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                {historyMovements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {m.type.toUpperCase()} ({m.quantity}) · {m.concept}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {m.date?.slice(0, 16).replace('T', ' ')} · {m.user}
                      </div>
                    </div>
                    <div className="font-mono text-right text-slate-700 shrink-0">
                      {m.previousStock} → {m.newStock}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950">Eliminar "{deleteTarget.name}"</h3>
            <p className="text-xs text-slate-600">
              Si prefieres conservar el historial de ventas sin eliminarlo, usa la opción "Archivar".
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-xl cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
