import React, { useCallback, useEffect, useState } from 'react';
import { FolderTree, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type { SiroAttribute, SiroAttributeFieldType, SiroCategory } from '../types';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';

const FIELD_TYPE_LABELS: Record<SiroAttributeFieldType, string> = {
  texto: 'Texto corto',
  numero: 'Numérico',
  precio: 'Precio / Monto',
  imagen: 'Imagen (URL / archivo)',
  seleccion_unica: 'Lista de selección única',
  seleccion_multiple: 'Selección múltiple',
  fecha: 'Fecha',
  descripcion: 'Descripción extensa',
};

export default function SiroAttributesView() {
  const { can } = useUserPermissions();
  const canEdit = can('atributos.editar') || can('inventario.crear');

  const [subTab, setSubTab] = useState<'atributos' | 'categorias'>('atributos');
  const [attributes, setAttributes] = useState<SiroAttribute[]>([]);
  const [categories, setCategories] = useState<SiroCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Attribute Modal
  const [attrModalOpen, setAttrModalOpen] = useState(false);
  const [editingAttr, setEditingAttr] = useState<SiroAttribute | null>(null);
  const [attrForm, setAttrForm] = useState({
    name: '',
    key: '',
    fieldType: 'texto' as SiroAttributeFieldType,
    required: false,
    optionsText: '',
    displayOrder: 0,
    isActive: true,
  });

  // Category Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<SiroCategory | null>(null);
  const [catForm, setCatForm] = useState({
    name: '',
    slug: '',
    description: '',
    displayOrder: 0,
    isActive: true,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [attrRes, catRes] = await Promise.all([
        siroApiFetch<{ attributes: SiroAttribute[] }>('/api/siro/attributes'),
        siroApiFetch<{ categories: SiroCategory[] }>('/api/siro/categories'),
      ]);
      setAttributes(Array.isArray(attrRes?.attributes) ? attrRes.attributes : []);
      setCategories(Array.isArray(catRes?.categories) ? catRes.categories : []);
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error cargando atributos y categorías.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useSiroRealtime(['attributes', 'categories'], () => {
    void loadData();
  });

  const openNewAttr = () => {
    setEditingAttr(null);
    setAttrForm({
      name: '',
      key: '',
      fieldType: 'texto',
      required: false,
      optionsText: '',
      displayOrder: attributes.length,
      isActive: true,
    });
    setAttrModalOpen(true);
  };

  const openEditAttr = (attr: SiroAttribute) => {
    setEditingAttr(attr);
    setAttrForm({
      name: attr.name,
      key: attr.key,
      fieldType: attr.fieldType,
      required: attr.required,
      optionsText: (attr.options || []).join(', '),
      displayOrder: Number(attr.displayOrder || 0),
      isActive: attr.isActive,
    });
    setAttrModalOpen(true);
  };

  const handleSaveAttr = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const options = attrForm.optionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: attrForm.name,
        key: attrForm.key || undefined,
        fieldType: attrForm.fieldType,
        required: attrForm.required,
        options,
        displayOrder: attrForm.displayOrder,
        isActive: attrForm.isActive,
      };
      if (editingAttr) {
        await siroApiFetch(`/api/siro/attributes/${editingAttr.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Atributo "${attrForm.name}" actualizado.` });
      } else {
        await siroApiFetch('/api/siro/attributes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Atributo "${attrForm.name}" creado.` });
      }
      setAttrModalOpen(false);
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando atributo.' });
    }
  };

  const handleDeleteAttr = async (id: string) => {
    try {
      await siroApiFetch(`/api/siro/attributes/${id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: 'Atributo eliminado.' });
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error eliminando atributo.' });
    }
  };

  const openNewCat = () => {
    setEditingCat(null);
    setCatForm({
      name: '',
      slug: '',
      description: '',
      displayOrder: categories.length,
      isActive: true,
    });
    setCatModalOpen(true);
  };

  const openEditCat = (cat: SiroCategory) => {
    setEditingCat(cat);
    setCatForm({
      name: cat.name,
      slug: cat.slug,
      description: cat.description || '',
      displayOrder: Number(cat.displayOrder || 0),
      isActive: cat.isActive,
    });
    setCatModalOpen(true);
  };

  const handleSaveCat = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const payload = {
        name: catForm.name,
        slug: catForm.slug || undefined,
        description: catForm.description,
        displayOrder: catForm.displayOrder,
        isActive: catForm.isActive,
      };
      if (editingCat) {
        await siroApiFetch(`/api/siro/categories/${editingCat.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Categoría "${catForm.name}" actualizada.` });
      } else {
        await siroApiFetch('/api/siro/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBanner({ type: 'ok', text: `Categoría "${catForm.name}" creada.` });
      }
      setCatModalOpen(false);
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error guardando categoría.' });
    }
  };

  const handleDeleteCat = async (id: string) => {
    try {
      await siroApiFetch(`/api/siro/categories/${id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: 'Categoría eliminada.' });
      await loadData();
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error eliminando categoría.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
        <div>
          <div className="text-xs text-slate-500">Estructura Dinámica del Catálogo</div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
            Atributos y Categorías
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Define campos personalizados para tus perfumes (concentración, duración, temporada, etc.) y categorías comerciales.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('atributos')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
              subTab === 'atributos' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal size={14} />
            <span>Atributos ({attributes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('categorias')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
              subTab === 'categorias' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderTree size={14} />
            <span>Categorías ({categories.length})</span>
          </button>
        </div>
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

      {subTab === 'atributos' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-950">Atributos Personalizados de Perfumería</h2>
              <p className="text-xs text-slate-500">
                Los atributos activos aparecen automáticamente en el formulario de productos y en /api/catalog/v1/attributes.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={openNewAttr}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus size={14} />
                <span>Nuevo Atributo</span>
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Cargando atributos...</div>
          ) : attributes.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No hay atributos personalizados creados aún.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Orden</th>
                    <th className="py-2.5 px-3">Nombre / Clave</th>
                    <th className="py-2.5 px-3">Tipo de Campo</th>
                    <th className="py-2.5 px-3">Opciones / Regla</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attributes.map((attr) => (
                    <tr key={attr.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {attr.displayOrder}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-950">{attr.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{attr.key}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {FIELD_TYPE_LABELS[attr.fieldType] || attr.fieldType}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <span>{attr.required ? 'Obligatorio' : 'Opcional'}</span>
                        {attr.options && attr.options.length > 0 && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{attr.options.join(', ')}</span>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={attr.isActive ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {attr.isActive ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {canEdit && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditAttr(attr)}
                              className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteAttr(attr.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'categorias' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-950">Categorías Comerciales SIRO</h2>
              <p className="text-xs text-slate-500">
                Organiza líneas de perfumería (Árabes, Diseñador, Nicho, Decants, Sets de Regalo).
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={openNewCat}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Plus size={14} />
                <span>Nueva Categoría</span>
              </button>
            )}
          </div>

          {categories.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No hay categorías personalizadas creadas aún.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Orden</th>
                    <th className="py-2.5 px-3">Nombre</th>
                    <th className="py-2.5 px-3">Slug</th>
                    <th className="py-2.5 px-3">Descripción</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map((cat) => (
                    <tr key={cat.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                        {cat.displayOrder}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-950">{cat.name}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{cat.slug}</td>
                      <td className="py-2.5 px-3 text-slate-600">{cat.description || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span className={cat.isActive ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                          {cat.isActive ? 'Activa' : 'Inactiva'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {canEdit && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCat(cat)}
                              className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCat(cat.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Attribute Modal */}
      {attrModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAttr}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editingAttr ? 'Editar Atributo' : 'Nuevo Atributo'}
              </h3>
              <button type="button" onClick={() => setAttrModalOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={attrForm.name}
                  onChange={(e) => setAttrForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. Concentración"
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tipo de dato</label>
                  <select
                    value={attrForm.fieldType}
                    onChange={(e) =>
                      setAttrForm((f) => ({ ...f, fieldType: e.target.value as SiroAttributeFieldType }))
                    }
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                  >
                    {Object.entries(FIELD_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Orden</label>
                  <input
                    type="number"
                    value={attrForm.displayOrder}
                    onChange={(e) =>
                      setAttrForm((f) => ({ ...f, displayOrder: Number(e.target.value || 0) }))
                    }
                    className="w-full h-10 px-3 font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              {(attrForm.fieldType === 'seleccion_unica' ||
                attrForm.fieldType === 'seleccion_multiple') && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Opciones (separadas por coma)
                  </label>
                  <input
                    type="text"
                    value={attrForm.optionsText}
                    onChange={(e) => setAttrForm((f) => ({ ...f, optionsText: e.target.value }))}
                    placeholder="EDP, EDT, Extrait, Elixir"
                    className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                  />
                </div>
              )}
              <div className="flex items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attrForm.required}
                    onChange={(e) => setAttrForm((f) => ({ ...f, required: e.target.checked }))}
                  />
                  <span>Campo obligatorio</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attrForm.isActive}
                    onChange={(e) => setAttrForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                  <span>Activo</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAttrModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Category Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCat}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editingCat ? 'Editar Categoría' : 'Nueva Categoría'}
              </h3>
              <button type="button" onClick={() => setCatModalOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={catForm.name}
                  onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. Perfumería Árabe"
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Descripción</label>
                <input
                  type="text"
                  value={catForm.description}
                  onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Orden</label>
                  <input
                    type="number"
                    value={catForm.displayOrder}
                    onChange={(e) =>
                      setCatForm((f) => ({ ...f, displayOrder: Number(e.target.value || 0) }))
                    }
                    className="w-full h-10 px-3 font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer pt-5">
                  <input
                    type="checkbox"
                    checked={catForm.isActive}
                    onChange={(e) => setCatForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                  <span>Activa</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
