import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  ImagePlus,
  Layers,
  Package,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Product, SiroCategory, SiroCollection } from '../types';
import { siroApiFetch, uploadSiroImageFile } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';

interface SiroCollectionsViewProps {
  products: Product[];
}

export default function SiroCollectionsView({ products }: SiroCollectionsViewProps) {
  const { can } = useUserPermissions();
  const canEdit = can('colecciones.editar') || can('inventario.crear');

  const [collections, setCollections] = useState<SiroCollection[]>([]);
  const [categories, setCategories] = useState<SiroCategory[]>([]);
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiroCollection | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SiroCollection | null>(null);

  const [form, setForm] = useState({
    name: '',
    slug: '',
    description: '',
    coverImage: '',
    category: '',
    isActive: true,
    productIds: [] as string[],
    layout: 'grid' as 'grid' | 'editorial' | 'carousel',
    subtitle: '',
    accentColor: '#059669',
    featured: false,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [colRes, catRes, prodRes] = await Promise.all([
        siroApiFetch<{ collections: SiroCollection[] }>('/api/siro/collections'),
        siroApiFetch<{ categories: SiroCategory[] }>('/api/siro/categories'),
        siroApiFetch<{ products: Product[] }>('/api/siro/products?includeArchived=true').catch(() => ({ products: [] as Product[] })),
      ]);
      setCollections(Array.isArray(colRes?.collections) ? colRes.collections : []);
      setCategories(Array.isArray(catRes?.categories) ? catRes.categories : []);
      setLiveProducts(Array.isArray(prodRes?.products) ? prodRes.products : []);
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error cargando colecciones.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useSiroRealtime(['collections', 'categories', 'products'], () => {
    void loadData();
  });

  const displayProducts = liveProducts.length > 0 ? liveProducts : products;

  const activeProducts = useMemo(
    () => displayProducts.filter((p) => String(p.productStatus || 'activo').toLowerCase() !== 'archivado'),
    [displayProducts]
  );

  const filteredPickerProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return activeProducts;
    return activeProducts.filter((p) =>
      [p.name, p.brand, p.code, p.olfactoryFamily].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }, [activeProducts, productSearch]);

  const openCreate = () => {
    setEditing(null);
    setProductSearch('');
    setForm({
      name: '',
      slug: '',
      description: '',
      coverImage: '',
      category: '',
      isActive: true,
      productIds: [],
      layout: 'grid',
      subtitle: '',
      accentColor: '#059669',
      featured: false,
    });
    setModalOpen(true);
  };

  const openEdit = (col: SiroCollection) => {
    setEditing(col);
    setProductSearch('');
    setForm({
      name: col.name,
      slug: col.slug,
      description: col.description || '',
      coverImage: col.coverImage || '',
      category: col.category || '',
      isActive: col.isActive !== false,
      productIds: Array.isArray(col.productIds) ? [...col.productIds] : [],
      layout: col.visualConfig?.layout || 'grid',
      subtitle: col.visualConfig?.subtitle || '',
      accentColor: col.visualConfig?.accentColor || '#059669',
      featured: Boolean(col.visualConfig?.featured),
    });
    setModalOpen(true);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const imageUrl = await uploadSiroImageFile(file);
      setForm((f) => ({ ...f, coverImage: imageUrl }));
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error subiendo portada.' });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const payload = {
        name: form.name,
        slug: form.slug || undefined,
        description: form.description,
        coverImage: form.coverImage,
        category: form.category,
        isActive: form.isActive,
        productIds: form.productIds,
        visualConfig: {
          layout: form.layout,
          subtitle: form.subtitle,
          accentColor: form.accentColor,
          featured: form.featured,
        },
      };
      if (editing) {
        await siroApiFetch(`/api/siro/collections/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Colección "${form.name}" actualizada.` });
      } else {
        await siroApiFetch('/api/siro/collections', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Colección "${form.name}" creada.` });
      }
      setModalOpen(false);
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando colección.' });
    }
  };

  const persistReorder = async (nextOrder: SiroCollection[]) => {
    setCollections(nextOrder);
    try {
      await siroApiFetch('/api/siro/collections/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: nextOrder.map((c) => c.id) }),
      });
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error reordenando colecciones.' });
      await loadData();
    }
  };

  const moveCollection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= collections.length) return;
    const copy = [...collections];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    void persistReorder(copy);
  };

  const handleDropOn = (targetId: string) => {
    if (!draggingId || draggingId === targetId) return;
    const fromIdx = collections.findIndex((c) => c.id === draggingId);
    const toIdx = collections.findIndex((c) => c.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...collections];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setDraggingId(null);
    void persistReorder(copy);
  };

  const handleToggleActive = async (col: SiroCollection) => {
    try {
      await siroApiFetch(`/api/siro/collections/${col.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !(col.isActive !== false) }),
      });
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error cambiando visibilidad.' });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await siroApiFetch(`/api/siro/collections/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setBanner({ type: 'ok', text: 'Colección eliminada.' });
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error eliminando colección.' });
    }
  };

  const toggleProductInForm = (p: Product) => {
    const pidLower = String(p.id || '').trim().toLowerCase();
    const codeLower = String(p.code || '').trim().toLowerCase();
    const matches = (raw: string) => {
      const t = String(raw || '').trim().toLowerCase();
      return Boolean(t && (t === pidLower || (codeLower && t === codeLower)));
    };
    setForm((f) => ({
      ...f,
      productIds: f.productIds.some(matches)
        ? f.productIds.filter((id) => !matches(id))
        : [...f.productIds, p.id],
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
        <div>
          <div className="text-xs text-slate-500">Curaduría Visual · Catálogo Digital</div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
            Editor Visual de Colecciones
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Crea, ordena (arrastrando o con flechas), asigna perfumes y publica colecciones hacia la API pública.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            <span>Nueva Colección</span>
          </button>
        )}
      </div>

      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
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

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          Cargando colecciones visuales...
        </div>
      ) : collections.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
          <Layers size={28} className="mx-auto text-slate-400" />
          <p className="text-sm font-semibold text-slate-900">Aún no hay colecciones configuradas</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Agrupa perfumes por temporada, familia olfativa o campaña editorial para destacarlos en el Catálogo Digital.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2 bg-emerald-600 text-white text-xs font-semibold rounded-xl hover:bg-emerald-700 cursor-pointer"
            >
              Crear Primera Colección
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {collections.map((col, idx) => (
            <div
              key={col.id}
              draggable={canEdit}
              onDragStart={() => setDraggingId(col.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDropOn(col.id)}
              className={`bg-white border rounded-2xl overflow-hidden flex flex-col transition ${
                draggingId === col.id ? 'border-emerald-500 opacity-75' : 'border-slate-200'
              }`}
            >
              {/* Cover Image */}
              <div className="h-40 bg-slate-100 relative overflow-hidden flex items-center justify-center border-b border-slate-200">
                {col.coverImage ? (
                  <img
                    src={col.coverImage}
                    alt={col.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center text-slate-400 text-xs gap-1">
                    <Layers size={24} />
                    <span>Sin portada</span>
                  </div>
                )}
                {canEdit && (
                  <div className="absolute top-2.5 left-2.5 px-2 py-1 rounded-lg bg-white/90 text-slate-700 text-[11px] font-mono inline-flex items-center gap-1 border border-slate-200">
                    <GripVertical size={12} />
                    <span>#{idx + 1}</span>
                  </div>
                )}
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>{col.isActive !== false ? 'Publicada' : 'Borrador'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{col.category || 'General'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{col.productIds?.length || 0} perfumes</span>
                  </div>
                  <h2 className="text-base font-bold text-slate-950 mt-1">{col.name}</h2>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                    {col.description || 'Sin descripción editorial.'}
                  </p>
                </div>

                {canEdit && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveCollection(idx, -1)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        title="Subir orden"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === collections.length - 1}
                        onClick={() => moveCollection(idx, 1)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        title="Bajar orden"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(col)}
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title={col.isActive !== false ? 'Ocultar' : 'Publicar'}
                      >
                        {col.isActive !== false ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                    </div>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(col)}
                        className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(col)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"
                        title="Eliminar"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Create/Edit Collection */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl p-5 space-y-4 my-auto max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editing ? `Editar: ${editing.name}` : 'Nueva Colección Visual'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. Oud & Nocturne"
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Slug URL</label>
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                  placeholder="oud-nocturne (automático si se omite)"
                  className="w-full h-10 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Descripción</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full p-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Categoría</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">General</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Estilo de presentación</label>
                <select
                  value={form.layout}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, layout: e.target.value as 'grid' | 'editorial' | 'carousel' }))
                  }
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="grid">Cuadrícula</option>
                  <option value="editorial">Editorial</option>
                  <option value="carousel">Carrusel</option>
                </select>
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block font-medium text-slate-700">Imagen de Portada</label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer font-medium">
                    <ImagePlus size={14} />
                    <span>{uploadingCover ? 'Subiendo...' : 'Subir Portada (PNG/JPG)'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      onChange={handleCoverUpload}
                      className="hidden"
                    />
                  </label>
                  {form.coverImage && (
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, coverImage: '' }))}
                      className="text-rose-600 hover:underline cursor-pointer"
                    >
                      Quitar portada
                    </button>
                  )}
                </div>
                {form.coverImage && (
                  <img
                    src={form.coverImage}
                    alt="Vista previa portada"
                    className="h-28 w-full object-cover rounded-xl border border-slate-200"
                  />
                )}
              </div>

              <div className="sm:col-span-2 flex items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                  <span>Publicada en Catálogo Digital</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.featured}
                    onChange={(e) => setForm((f) => ({ ...f, featured: e.target.checked }))}
                  />
                  <span>Destacada</span>
                </label>
              </div>

              {/* Product picker */}
              <div className="sm:col-span-2 border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900">
                    Perfumes asignados ({form.productIds.length})
                  </label>
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Filtrar perfumes..."
                    className="w-56 h-8 px-2.5 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {filteredPickerProducts.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">
                      <Package size={16} className="mx-auto mb-1" />
                      No hay perfumes disponibles para asignar.
                    </div>
                  ) : (
                    filteredPickerProducts.map((p) => {
                      const pidLower = String(p.id || '').trim().toLowerCase();
                      const codeLower = String(p.code || '').trim().toLowerCase();
                      const selected = form.productIds.some((raw) => {
                        const t = String(raw || '').trim().toLowerCase();
                        return Boolean(t && (t === pidLower || (codeLower && t === codeLower)));
                      });
                      return (
                        <label
                          key={p.id}
                          className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleProductInForm(p)}
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 truncate">{p.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {p.brand || 'SIRO'} · {p.code}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono tabular-nums text-slate-700 shrink-0">
                            ${Number(p.price || 0).toFixed(2)}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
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
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 cursor-pointer"
              >
                Guardar Colección
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950">Eliminar colección "{deleteTarget.name}"</h3>
            <p className="text-xs text-slate-600">Los perfumes permanecerán intactos en el catálogo.</p>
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
                className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-xl hover:bg-rose-700 cursor-pointer"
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
