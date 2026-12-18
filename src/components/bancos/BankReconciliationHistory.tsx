import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, History, Printer, ChevronDown, ChevronUp, Lock } from 'lucide-react';
import { ConciliacionBancariaCerrada } from '../../types';
import { formatMoney } from '../../utils/formatters';

interface BankReconciliationHistoryProps {
  closures: ConciliacionBancariaCerrada[];
  selectedAccountCodigo?: string;
  onPrintClosure: (closure: ConciliacionBancariaCerrada) => void;
}

export default function BankReconciliationHistory({
  closures,
  selectedAccountCodigo,
  onPrintClosure
}: BankReconciliationHistoryProps) {
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const visibleClosures = showAllAccounts || !selectedAccountCodigo
    ? closures
    : closures.filter(c => c.cuentaCodigo === selectedAccountCodigo);

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-slate-600 shrink-0" />
          <span className="text-xs font-bold text-slate-900">
            Historial de Conciliaciones Cerradas
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            · {visibleClosures.length} {visibleClosures.length === 1 ? 'cierre' : 'cierres'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedAccountCodigo && closures.length > visibleClosures.length && (
            <button
              type="button"
              onClick={() => setShowAllAccounts(prev => !prev)}
              className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              {showAllAccounts ? 'Solo cuenta actual' : `Ver todas las cuentas (${closures.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(prev => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md cursor-pointer"
          >
            {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            <span>{collapsed ? 'Mostrar' : 'Ocultar'}</span>
          </button>
        </div>
      </div>

      {!collapsed && (
        visibleClosures.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-400">
            Aún no hay cierres mensuales registrados para esta cuenta. Cuando completes el cotejo del mes, usa{' '}
            <strong className="text-slate-600">Cerrar Conciliación del Período</strong> para guardar el corte oficial.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-500 font-bold text-[10px] uppercase tracking-wider">
                <tr>
                  <th className="px-3 py-2 whitespace-nowrap">Período</th>
                  <th className="px-3 py-2 whitespace-nowrap">Cuenta Bancaria</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Saldo Libros</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Saldo Extracto</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Extracto Ajustado</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Diferencia</th>
                  <th className="px-3 py-2 text-center whitespace-nowrap">Estado</th>
                  <th className="px-3 py-2 whitespace-nowrap">Cerrado por</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">Acta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {visibleClosures.map((c) => {
                  const sym = c.moneda === 'USD' ? '$' : 'C$';
                  const closedDate = new Date(c.cerradoEn);
                  const closedLabel = isNaN(closedDate.getTime())
                    ? c.fechaCorte
                    : closedDate.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' });
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 font-mono font-bold text-slate-900">
                          <Lock size={11} className="text-slate-400" />
                          <span>{c.periodo}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">Corte: {c.fechaCorte}</div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-semibold text-slate-800 max-w-[200px] truncate" title={c.cuentaNombre}>
                          {c.cuentaNombre}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {c.conciliadosCount}/{c.totalMovimientos} verificados · T.C. {Number(c.tasaCambio || 36.6243).toFixed(4)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {sym} {formatMoney(c.saldoLibros)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {sym} {formatMoney(c.saldoExtracto)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {sym} {formatMoney(c.saldoAjustadoExtracto)}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                        c.estaCuadrado ? 'text-emerald-700' : 'text-amber-700'
                      }`}>
                        {sym} {formatMoney(c.diferencia)}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        {c.estaCuadrado ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                            <CheckCircle2 size={12} /> Cuadrada
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                            <AlertTriangle size={12} /> Con Diferencia
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="text-[11px] font-medium text-slate-700 max-w-[140px] truncate" title={c.cerradoPor}>
                          {c.cerradoPor}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">{closedLabel}</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onPrintClosure(c)}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md text-[11px] font-semibold transition cursor-pointer"
                          title="Imprimir acta formal de este cierre mensual"
                        >
                          <Printer size={12} />
                          <span>Acta</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
