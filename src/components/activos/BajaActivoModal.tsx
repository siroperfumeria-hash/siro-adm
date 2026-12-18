import React, { useState } from 'react';
import { X, Trash2, DollarSign, AlertTriangle, ArrowRight } from 'lucide-react';
import { ActivoFijo } from '../../types';
import { activosFijosService } from '../../services/activosFijosService';
import { hoyLocal } from '../../utils/dateUtils';

interface BajaActivoModalProps {
  isOpen: boolean;
  onClose: () => void;
  activo: ActivoFijo | null;
  onSuccess: (mensaje: string) => void;
}

export default function BajaActivoModal({
  isOpen,
  onClose,
  activo,
  onSuccess
}: BajaActivoModalProps) {
  const [tipoBaja, setTipoBaja] = useState<'DESECHO' | 'VENTA' | 'PERDIDA'>('DESECHO');
  const [fechaBaja, setFechaBaja] = useState(hoyLocal());
  const [motivo, setMotivo] = useState('');
  const [precioVenta, setPrecioVenta] = useState<number>(0);
  const [metodoCobro, setMetodoCobro] = useState<'EFECTIVO' | 'BANCO' | 'CREDITO'>('BANCO');
  const [formError, setFormError] = useState('');

  if (!isOpen || !activo) return null;

  const depAcumulada = activosFijosService.getDepreciacionAcumulada(activo, fechaBaja);
  const valorEnLibros = activosFijosService.getValorEnLibros(activo, fechaBaja);
  const gananciaPerdida = tipoBaja === 'VENTA' ? Number((precioVenta - valorEnLibros).toFixed(2)) : -valorEnLibros;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!motivo.trim()) {
      setFormError('Por favor ingrese el motivo de la baja o desincorporación.');
      return;
    }

    const res = activosFijosService.darDeBaja(
      activo.id,
      `${tipoBaja}: ${motivo}`,
      fechaBaja,
      tipoBaja === 'VENTA' ? precioVenta : 0,
      'Administrador',
      {
        metodoCobro: tipoBaja === 'VENTA' ? metodoCobro : undefined,
        cuentaCobroCodigo: tipoBaja === 'VENTA'
          ? (metodoCobro === 'EFECTIVO' ? '1101-01-0001' : (metodoCobro === 'BANCO' ? '1101-01-0003-01' : '1103-01'))
          : undefined
      }
    );

    if (res && res.success) {
      onSuccess(res.message);
      onClose();
    } else {
      setFormError(res?.message || 'No se pudo procesar la baja del activo.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        
        {/* Cabecera */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-rose-50/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-600/10 border border-rose-500/20 text-rose-600 flex items-center justify-center shrink-0">
              <Trash2 size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Dar de Baja / Desincorporar Activo
              </h3>
              <p className="text-xs text-slate-500 font-mono truncate">
                {activo.codigo} • {activo.nombre}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-xl transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulario */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}
          
          {/* Resumen Contable a la fecha */}
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-2 text-center">
            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">Costo Original</span>
              <span className="text-xs font-bold text-slate-800 font-mono">
                C$ {activo.costoAdquisicion.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">Deprec. Acumulada</span>
              <span className="text-xs font-bold text-rose-600 font-mono">
                - C$ {depAcumulada.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block font-semibold">Valor en Libros</span>
              <span className="text-xs font-bold text-emerald-700 font-mono">
                C$ {valorEnLibros.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Operación *</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 'DESECHO', label: 'Desecho / Obsolescencia' },
                { id: 'VENTA', label: 'Venta de Activo' },
                { id: 'PERDIDA', label: 'Robo / Siniestro' },
              ].map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTipoBaja(item.id as any)}
                  className={`p-2 rounded-xl text-xs font-bold border transition cursor-pointer text-center ${
                    tipoBaja === item.id
                      ? 'bg-rose-50 border-rose-500 text-rose-700 ring-1 ring-rose-500'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha de Baja *</label>
              <input
                type="date"
                required
                value={fechaBaja}
                onChange={e => setFechaBaja(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            {tipoBaja === 'VENTA' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Precio de Venta (C$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={precioVenta || ''}
                  onChange={e => setPrecioVenta(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500 font-mono font-bold"
                />
              </div>
            )}
          </div>

          {tipoBaja === 'VENTA' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Destino de Cobro / Contrapartida *</label>
              <select
                value={metodoCobro}
                onChange={e => setMetodoCobro(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500 bg-white"
              >
                <option value="BANCO">Banco - BAC Cuenta Corriente (1101-01-0003-01)</option>
                <option value="EFECTIVO">Caja General en Efectivo (1101-01-0001)</option>
                <option value="CREDITO">Cuentas por Cobrar Comerciales / Crédito (1103-01)</option>
              </select>
            </div>
          )}

          {tipoBaja === 'VENTA' && (
            <div className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs ${
              gananciaPerdida >= 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}>
              <span>Resultado de la Venta de Activo:</span>
              <span className="font-mono font-bold text-sm">
                {gananciaPerdida >= 0 ? '+ C$ ' : '- C$ '}
                {Math.abs(gananciaPerdida).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                {' '}({gananciaPerdida >= 0 ? 'Utilidad en Venta de Activo' : 'Pérdida en Venta de Activo'})
              </span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Motivo y Justificación Legal *</label>
            <textarea
              required
              rows={3}
              value={motivo}
              onChange={e => setMotivo(e.target.value)}
              placeholder="Explique las causas técnicas, acta de desecho o factura de venta..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
            />
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-xl transition cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={15} />
              <span>Confirmar Baja</span>
            </button>
          </div>

        </form>

      </div>
    </div>
  );
}
