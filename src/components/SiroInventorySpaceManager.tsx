import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Plus, Trash2, Warehouse, X } from 'lucide-react';
import type { Bodega, Product } from '../types';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';
import { useUserPermissions } from '../hooks/useUserPermissions';

interface SiroInventorySpaceManagerProps {
  mode: 'spaces' | 'adjust';
  products: Product[];
  onRefreshInventory?: () => void;
}

export default function SiroInventorySpaceManager({
  mode,
  products,
  onRefreshInventory,
}: SiroInventorySpaceManagerProps) {
  const { can } = useUserPermissions();
  const canAdjust = can('inventario.ajustes') || can('inventario.crear');
  const canManageSpaces = can('inventario.crear') || can('inventario.ajustes');

  const [spaces, setSpaces] = useState<Bodega[]>([]);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Space modal
  const [spaceModalOpen, setSpaceModalOpen] = useState(false);
  const [editingSpace, setEditingSpace] = useState<Bodega | null>(null);
  const [spaceForm, setSpaceForm] = useState({
    code: '',
    name: '',
    description: '',
    location: '',
    capacity: 500,
    manager: '',
    status: 'Activa' as NonNullable<Bodega['status']>,
  });

  // Transactional adjustment form
  const [adjForm, setAdjForm] = useState({
    productId: '',
    type: 'entrada',
    quantity: 1,
    reason: 'Recepción de proveedor',
    notes: '',
    targetSpace: '',
  });
  const [submittingAdj, setSubmittingAdj] = useState(false);

  const loadSpaces = useCallback(async () => {
    try {
      const res = await siroApiFetch<{ spaces: Bodega[] }>('/api/siro/spaces');
      setSpaces(Array.isArray(res?.spaces) ? res.spaces : []);
    } catch {
      // Ignore if unauthorized
    }
  }, []);

  useEffect(() => {
    void loadSpaces();
  }, [loadSpaces]);

  useSiroRealtime(['spaces', 'inventory'], () => {
    void loadSpaces();
  });

  const openNewSpace = () => {
    setEditingSpace(null);
    setSpaceForm({
      code: `ESP-${String(spaces.length + 1).padStart(2, '0')}`,
      name: '',
      description: '',
      location: '',
      capacity: 500,
      manager: '',
      status: 'Activa',
    });
    setSpaceModalOpen(true);
  };

  const openEditSpace = (sp: Bodega) => {
    setEditingSpace(sp);
    setSpaceForm({
      code: sp.code,
      name: sp.name,
      description: sp.description || '',
      location: sp.location || '',
      capacity: Number(sp.capacity ?? 0),
      manager: sp.manager || '',
      status: sp.status || 'Activa',
    });
    setSpaceModalOpen(true);
  };

  const handleSaveSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      if (editingSpace) {
        await siroApiFetch(`/api/siro/spaces/${editingSpace.id}`, {
          method: 'PUT',
          body: JSON.stringify(spaceForm),
        });
        setBanner({ type: 'ok', text: `Espacio "${spaceForm.name}" actualizado.` });
      } else {
        await siroApiFetch('/api/siro/spaces', {
          method: 'POST',
          body: JSON.stringify(spaceForm),
        });
        setBanner({ type: 'ok', text: `Espacio "${spaceForm.name}" creado.` });
      }
      setSpaceModalOpen(false);
      await loadSpaces();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error guardando espacio.' });
    }
  };

  const handleDeleteSpace = async (id: string) => {
    try {
      await siroApiFetch(`/api/siro/spaces/${id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: 'Espacio eliminado.' });
      await loadSpaces();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error eliminando espacio.' });
    }
  };

  const handleTransactionalAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAdj(true);
    setBanner(null);
    try {
      const res = await siroApiFetch<{ product: Product }>('/api/siro/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify(adjForm),
      });
      setBanner({
        type: 'ok',
        text: `Movimiento aplicado. Existencia actual de ${res.product.name}: ${res.product.stock} uds.`,
      });
      setAdjForm((f) => ({ ...f, notes: '' }));
      onRefreshInventory?.();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Error ejecutando movimiento de inventario.' });
    } finally {
      setSubmittingAdj(false);
    }
  };

  return (
    <div className="space-y-4">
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

      {mode === 'spaces' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                <Warehouse size={16} className="text-emerald-600" />
                <span>Espacios de Almacenamiento Centralizados (SIRO)</span>
              </h3>
              <p className="text-xs text-slate-500">
                Administra vitrinas, estantes y bodegas con capacidad, ubicación y estado sincronizados en base de datos.
              </p>
            </div>
            {canManageSpaces && (
              <button
                type="button"
                onClick={openNewSpace}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                <Plus size={14} />
                <span>Nuevo Espacio</span>
              </button>
            )}
          </div>

          {spaces.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No hay espacios registrados en servidor. Crea vitrinas, almacenes o estanterías.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2 px-3">Identificador</th>
                    <th className="py-2 px-3">Nombre y Descripción</th>
                    <th className="py-2 px-3">Ubicación</th>
                    <th className="py-2 px-3 text-right">Capacidad</th>
                    <th className="py-2 px-3">Estado</th>
                    <th className="py-2 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {spaces.map((sp) => (
                    <tr key={sp.id}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{sp.code}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-950">{sp.name}</div>
                        {sp.description && <div className="text-[11px] text-slate-500">{sp.description}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{sp.location || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                        {sp.capacity ?? 0} uds
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{sp.status || 'Activa'}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {canManageSpaces && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSpace(sp)}
                              className="px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSpace(sp.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                              title="Eliminar espacio"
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

      {mode === 'adjust' && canAdjust && (
        <form
          onSubmit={handleTransactionalAdjust}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
              <ArrowRightLeft size={16} className="text-emerald-600" />
              <span>Movimiento Transaccional de Inventario (Con bloqueo contra stock negativo)</span>
            </h3>
            <p className="text-xs text-slate-500">
              Registra entradas, salidas, ajustes, pérdidas, productos dañados o traslados entre espacios.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs items-end">
            <div className="lg:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Perfume / Producto *</label>
              <select
                required
                value={adjForm.productId}
                onChange={(e) => setAdjForm((f) => ({ ...f, productId: e.target.value }))}
                className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
              >
                <option value="">Seleccionar producto...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stock: {p.stock})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Operación</label>
              <select
                value={adjForm.type}
                onChange={(e) => setAdjForm((f) => ({ ...f, type: e.target.value }))}
                className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
              >
                <option value="entrada">Entrada de mercancía</option>
                <option value="salida">Salida</option>
                <option value="ajuste_positivo">Ajuste (+)</option>
                <option value="ajuste_negativo">Ajuste (-)</option>
                <option value="danado">Producto dañado</option>
                <option value="perdida">Pérdida / Merma</option>
                <option value="traslado">Traslado de espacio</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cantidad</label>
              <input
                type="number"
                min={1}
                step="1"
                required
                value={adjForm.quantity}
                onChange={(e) => setAdjForm((f) => ({ ...f, quantity: Number(e.target.value || 1) }))}
                className="w-full h-10 px-3 font-mono border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {adjForm.type === 'traslado' ? 'Espacio destino *' : 'Motivo / Nota'}
              </label>
              {adjForm.type === 'traslado' ? (
                <select
                  required
                  value={adjForm.targetSpace}
                  onChange={(e) => setAdjForm((f) => ({ ...f, targetSpace: e.target.value }))}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">Elegir espacio...</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                  <option value="Bodega Principal">Bodega Principal</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={adjForm.reason}
                  onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Motivo del movimiento"
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl"
                />
              )}
            </div>
            <div>
              <button
                type="submit"
                disabled={submittingAdj || !adjForm.productId}
                className="w-full h-10 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                {submittingAdj ? 'Aplicando...' : 'Aplicar Movimiento'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Space Modal */}
      {spaceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSpace}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {editingSpace ? 'Editar Espacio' : 'Nuevo Espacio de Almacenamiento'}
              </h3>
              <button type="button" onClick={() => setSpaceModalOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Identificador</label>
                <input
                  type="text"
                  value={spaceForm.code}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, code: e.target.value }))}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Estado</label>
                <select
                  value={spaceForm.status}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, status: e.target.value as any }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="Activa">Activa</option>
                  <option value="Mantenimiento">Mantenimiento</option>
                  <option value="Inactiva">Inactiva</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={spaceForm.name}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ej. Vitrina Árabe Principal"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Ubicación</label>
                <input
                  type="text"
                  value={spaceForm.location}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Sucursal Central · Pasillo B"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Capacidad (uds)</label>
                <input
                  type="number"
                  min={0}
                  value={spaceForm.capacity}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, capacity: Number(e.target.value || 0) }))}
                  className="w-full h-9 px-3 font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Responsable</label>
                <input
                  type="text"
                  value={spaceForm.manager}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, manager: e.target.value }))}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Descripción</label>
                <textarea
                  rows={2}
                  value={spaceForm.description}
                  onChange={(e) => setSpaceForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full p-2.5 border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSpaceModalOpen(false)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl cursor-pointer"
              >
                Guardar Espacio
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
