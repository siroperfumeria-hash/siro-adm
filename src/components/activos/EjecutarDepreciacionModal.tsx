import React, { useState, useMemo } from 'react';
import { X, Play, AlertTriangle, CheckCircle, Calculator, Calendar, FileText, ArrowRight } from 'lucide-react';
import { activosFijosService } from '../../services/activosFijosService';
import { accountingEngine } from '../../services/accountingEngine';
import { hoyLocal, periodoDe } from '../../utils/dateUtils';

interface EjecutarDepreciacionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (mensaje: string) => void;
}

export default function EjecutarDepreciacionModal({
  isOpen,
  onClose,
  onSuccess
}: EjecutarDepreciacionModalProps) {
  const [periodo, setPeriodo] = useState(() => periodoDe(hoyLocal()));
  const [usuario, setUsuario] = useState('Administrador');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Verificar estado del período contable
  const isPeriodoAbierto = useMemo(() => {
    return accountingEngine.isPeriodoOpen(periodo);
  }, [periodo]);

  // Verificar si ya se corrió la depreciación de este período
  const corridaExistente = useMemo(() => {
    return activosFijosService.getCorridas().find(c => c.periodo === periodo);
  }, [periodo]);

  // Activos a depreciar y cálculo en vivo
  const preview = useMemo(() => {
    const fCorte = `${periodo}-28`;
    const activos = activosFijosService.getActivos().filter(a => {
      if (a.categoria === 'TERRENOS' || a.vidaUtilAnios <= 0) return false;
      if (a.estado !== 'ACTIVO' && a.estado !== 'EN_MANTENIMIENTO') return false;
      if (a.fechaAdquisicion > fCorte) return false;
      const depAcum = activosFijosService.getDepreciacionAcumulada(a, fCorte);
      const base = activosFijosService.getBaseDepreciable(a);
      return depAcum < base;
    });

    let total = 0;
    const items = activos.map(a => {
      const cuota = activosFijosService.getCuotaMensual(a);
      total += cuota;
      return {
        activo: a,
        cuota
      };
    });

    return {
      activos: items,
      totalMes: total,
      cantidad: items.length
    };
  }, [periodo]);

  if (!isOpen) return null;

  const handleEjecutar = () => {
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const res = activosFijosService.generarAsientoMensual(periodo, usuario);
      if (res.success) {
        onSuccess(res.message);
        onClose();
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error inesperado al generar el asiento de depreciación.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        
        {/* Cabecera */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/10 border border-emerald-500/20 text-emerald-600 flex items-center justify-center">
              <Calculator size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Ejecutar Depreciación Mensual
              </h3>
              <p className="text-xs text-slate-500">
                Cálculo y generación automática del asiento contable en el Libro Diario
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-xl transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          
          {/* Selector de Período y Usuario */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <Calendar size={14} className="text-emerald-600" />
                <span>Período Fiscal Mensual (YYYY-MM) *</span>
              </label>
              <input
                type="month"
                required
                value={periodo}
                onChange={e => setPeriodo(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-slate-800"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <FileText size={14} className="text-slate-400" />
                <span>Registrado Por (Auditoría)</span>
              </label>
              <input
                type="text"
                value={usuario}
                onChange={e => setUsuario(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              />
            </div>
          </div>

          {/* Validaciones de período */}
          {!isPeriodoAbierto && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-800">
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-bold">Período Contable Bloqueado</strong>
                El período fiscal <strong>{periodo}</strong> está CERRADO. Para registrar la depreciación debe reabrir el período en el módulo de Contabilidad.
              </div>
            </div>
          )}

          {corridaExistente && (
            <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl flex items-start gap-2.5 text-xs text-sky-800">
              <CheckCircle size={18} className="text-sky-600 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-bold">Depreciación Ya Contabilizada</strong>
                La depreciación del período <strong>{periodo}</strong> ya fue ejecutada previamente mediante el <strong>Asiento #{corridaExistente.numeroAsiento || corridaExistente.asientoId}</strong> el día {corridaExistente.fechaEjecucion} por C$ {corridaExistente.totalDepreciado.toLocaleString('es-NI', { minimumFractionDigits: 2 })}.
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-800">
              <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-bold">No se puede procesar</strong>
                {errorMsg}
              </div>
            </div>
          )}

          {/* Resumen del Asiento en vivo */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase font-mono tracking-wider text-emerald-400 font-bold block">
                  Vista Previa del Asiento de Partida Doble
                </span>
                <span className="text-xs font-semibold text-slate-200">
                  {preview.cantidad} activos seleccionados para amortización
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-400 uppercase font-mono block">Importe Total</span>
                <span className="text-sm font-mono font-bold text-emerald-400">
                  C$ {preview.totalMes.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-mono sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5">Código / Activo</th>
                    <th className="p-2.5">Categoría</th>
                    <th className="p-2.5">Cta. Gasto (Debe)</th>
                    <th className="p-2.5">Cta. Deprec. (Haber)</th>
                    <th className="p-2.5 text-right">Cuota Mensual (C$)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.activos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400 italic">
                        No hay activos pendientes de amortizar para este período.
                      </td>
                    </tr>
                  ) : (
                    preview.activos.map(({ activo, cuota }) => (
                      <tr key={activo.id} className="hover:bg-slate-50/80">
                        <td className="p-2.5 font-medium text-slate-800">
                          <span className="font-mono text-[11px] text-emerald-600 block">{activo.codigo}</span>
                          <span className="truncate block max-w-xs">{activo.nombre}</span>
                        </td>
                        <td className="p-2.5 text-slate-500 font-mono text-[10px]">
                          {activo.categoria}
                        </td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-600">
                          {activo.cuentaGastoDeprecCodigo || '6101-06-0001'}
                        </td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-600">
                          {activo.cuentaDeprecAcumCodigo || '1202-04'}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                          C$ {cuota.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1.5 text-emerald-700">
                <CheckCircle size={14} className="text-emerald-600" />
                Partida doble cuadrada: Debe = C$ {preview.totalMes.toFixed(2)} | Haber = C$ {preview.totalMes.toFixed(2)}
              </span>
              <span className="font-mono text-emerald-700 font-bold">Diferencia: C$ 0.00</span>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-xl transition cursor-pointer"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleEjecutar}
            disabled={!isPeriodoAbierto || Boolean(corridaExistente) || preview.activos.length === 0 || isSubmitting}
            className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Play size={15} />
            <span>{isSubmitting ? 'Contabilizando...' : 'Contabilizar Asiento Mensual'}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
