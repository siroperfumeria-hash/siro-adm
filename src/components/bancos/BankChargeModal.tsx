import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Percent, X } from 'lucide-react';
import { SubtipoAjusteBancario } from '../../types';
import { OperationalBankAccountOption } from '../../utils/systemOptions';
import { formatMoney } from '../../utils/formatters';

export interface BankChargeSubmission {
  codigoCuenta: string;
  direction: 'DEBITO' | 'CREDITO';
  subtipoBancario: SubtipoAjusteBancario;
  monto: number;
  fecha: string;
  referencia: string;
  concepto: string;
  contrapartidaCodigo: string;
  contrapartidaNombre: string;
}

interface BankChargeModalProps {
  open: boolean;
  onClose: () => void;
  bankAccounts: OperationalBankAccountOption[];
  accountBalances: Record<string, { saldo: number; ingresos: number; egresos: number; totalMovs: number }>;
  exchangeRate: number;
  submitting: boolean;
  externalError?: string;
  onSubmit: (payload: BankChargeSubmission) => Promise<void>;
}

const CHARGE_OPTIONS: Array<{
  id: SubtipoAjusteBancario;
  direction: 'DEBITO' | 'CREDITO';
  label: string;
  shortDesc: string;
  defaultConcept: string;
  contrapartidaCodigo: string;
  contrapartidaNombre: string;
}> = [
  {
    id: 'COMISION_TRANSFERENCIA',
    direction: 'DEBITO',
    label: 'Comisión por Transferencia',
    shortDesc: 'ACH, UniRed, transferencias locales o internacionales',
    defaultConcept: 'Comisión bancaria por transferencia ACH / UniRed',
    contrapartidaCodigo: '6102-01',
    contrapartidaNombre: 'Gastos Financieros — Comisiones Bancarias'
  },
  {
    id: 'COMISION_POS',
    direction: 'DEBITO',
    label: 'Comisión POS / Tarjeta',
    shortDesc: 'Descuento por procesamiento de pagos con tarjeta',
    defaultConcept: 'Comisión bancaria por procesamiento POS / Tarjeta',
    contrapartidaCodigo: '6102-02',
    contrapartidaNombre: 'Gastos Financieros — Comisiones POS y Tarjetas'
  },
  {
    id: 'MANTENIMIENTO_CUENTA',
    direction: 'DEBITO',
    label: 'Mantenimiento de Cuenta',
    shortDesc: 'Cargo mensual de manejo de cuenta o saldo mínimo',
    defaultConcept: 'Cargo bancario por mantenimiento mensual de cuenta',
    contrapartidaCodigo: '6102-03',
    contrapartidaNombre: 'Gastos Financieros — Mantenimiento de Cuenta'
  },
  {
    id: 'NOTA_DEBITO',
    direction: 'DEBITO',
    label: 'Otra Nota de Débito',
    shortDesc: 'Chequera, certificación bancaria o cargo diverso',
    defaultConcept: 'Nota de débito bancaria',
    contrapartidaCodigo: '6102-04',
    contrapartidaNombre: 'Gastos Financieros — Notas de Débito Bancarias'
  },
  {
    id: 'INTERES_GANADO',
    direction: 'CREDITO',
    label: 'Intereses Ganados',
    shortDesc: 'Rendimientos o intereses abonados por el banco',
    defaultConcept: 'Abono de intereses bancarios del período',
    contrapartidaCodigo: '4201-01',
    contrapartidaNombre: 'Productos Financieros — Intereses Bancarios Ganados'
  },
  {
    id: 'NOTA_CREDITO',
    direction: 'CREDITO',
    label: 'Nota de Crédito / Reverso',
    shortDesc: 'Devolución de comisión o abono bancario acreditado',
    defaultConcept: 'Nota de crédito / reverso bancario',
    contrapartidaCodigo: '4201-02',
    contrapartidaNombre: 'Productos Financieros — Notas de Crédito Bancarias'
  }
];

export default function BankChargeModal({
  open,
  onClose,
  bankAccounts,
  accountBalances,
  exchangeRate,
  submitting,
  externalError,
  onSubmit
}: BankChargeModalProps) {
  const [direction, setDirection] = useState<'DEBITO' | 'CREDITO'>('DEBITO');
  const [subtipo, setSubtipo] = useState<SubtipoAjusteBancario>('COMISION_TRANSFERENCIA');
  const [codigoCuenta, setCodigoCuenta] = useState<string>(bankAccounts[0]?.codigo || '');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(() => new Date().toISOString().split('T')[0]);
  const [referencia, setReferencia] = useState('');
  const [concepto, setConcepto] = useState('Comisión bancaria por transferencia ACH / UniRed');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (open) {
      const firstCode = bankAccounts[0]?.codigo || '';
      setCodigoCuenta(prev => (prev && bankAccounts.some(b => b.codigo === prev) ? prev : firstCode));
      setDirection('DEBITO');
      setSubtipo('COMISION_TRANSFERENCIA');
      setMonto('');
      setFecha(new Date().toISOString().split('T')[0]);
      setReferencia('');
      setConcepto('Comisión bancaria por transferencia ACH / UniRed');
      setLocalError('');
    }
  }, [open, bankAccounts]);

  if (!open) return null;

  const filteredOptions = CHARGE_OPTIONS.filter(o => o.direction === direction);
  const selectedOpt = CHARGE_OPTIONS.find(o => o.id === subtipo) || filteredOptions[0];
  const selectedAcc = bankAccounts.find(b => b.codigo === codigoCuenta) || bankAccounts[0];
  const isUsd = String(selectedAcc?.moneda || 'NIO').toUpperCase() === 'USD';
  const currSymbol = isUsd ? '$' : 'C$';
  const saldoDisponible = accountBalances[selectedAcc?.codigo || '']?.saldo || 0;
  const montoNum = Number(monto) || 0;
  const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;
  const isOverdraft = direction === 'DEBITO' && montoNum > saldoDisponible + 0.005;

  const handleDirectionChange = (nextDir: 'DEBITO' | 'CREDITO') => {
    setDirection(nextDir);
    const firstOpt = CHARGE_OPTIONS.find(o => o.direction === nextDir)!;
    setSubtipo(firstOpt.id);
    setConcepto(firstOpt.defaultConcept);
    setLocalError('');
  };

  const handleSubtipoChange = (nextId: SubtipoAjusteBancario) => {
    setSubtipo(nextId);
    const found = CHARGE_OPTIONS.find(o => o.id === nextId);
    if (found) setConcepto(found.defaultConcept);
    setLocalError('');
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (!selectedAcc) {
      setLocalError('Seleccione una cuenta bancaria activa.');
      return;
    }
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setLocalError('Ingrese un monto válido mayor a cero.');
      return;
    }
    if (isOverdraft) {
      setLocalError(`El cargo excede el saldo disponible de la cuenta (${currSymbol} ${formatMoney(saldoDisponible)}).`);
      return;
    }
    if (concepto.trim().length < 3) {
      setLocalError('Ingrese una descripción o concepto claro para el movimiento.');
      return;
    }

    await onSubmit({
      codigoCuenta: selectedAcc.codigo,
      direction,
      subtipoBancario: selectedOpt.id,
      monto: Number(montoNum.toFixed(2)),
      fecha,
      referencia: referencia.trim(),
      concepto: concepto.trim(),
      contrapartidaCodigo: selectedOpt.contrapartidaCodigo,
      contrapartidaNombre: selectedOpt.contrapartidaNombre
    });
  };

  const displayError = localError || externalError;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 my-auto max-h-[92dvh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-amber-600 shrink-0" />
              <h3 className="text-base font-black text-slate-900 tracking-tight">
                Cargos e Intereses Bancarios
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Notas de débito por comisiones/mantenimiento y notas de crédito por intereses del banco.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer shrink-0"
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
        </div>

        {displayError && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium rounded-xl flex items-start gap-2">
            <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-3.5 text-xs">
          {/* Tipo: Nota de Débito vs Nota de Crédito */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
              Naturaleza del ajuste bancario *
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleDirectionChange('DEBITO')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  direction === 'DEBITO'
                    ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-rose-700">
                  <ArrowDownLeft size={14} />
                  <span>Nota de Débito (-)</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Comisiones, POS o mantenimiento</div>
              </button>

              <button
                type="button"
                onClick={() => handleDirectionChange('CREDITO')}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  direction === 'CREDITO'
                    ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/20'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-emerald-700">
                  <ArrowUpRight size={14} />
                  <span>Nota de Crédito (+)</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Intereses ganados o reversos</div>
              </button>
            </div>
          </div>

          {/* Motivo tipificado */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
              Motivo bancario tipificado *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {filteredOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSubtipoChange(opt.id)}
                  className={`px-3 py-2 rounded-lg border text-left transition cursor-pointer ${
                    subtipo === opt.id
                      ? direction === 'DEBITO'
                        ? 'border-rose-400 bg-rose-50/50 text-slate-900'
                        : 'border-emerald-400 bg-emerald-50/50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-semibold text-xs leading-tight">{opt.label}</div>
                  <div className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">{opt.shortDesc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Cuenta bancaria */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-700">Cuenta bancaria afectada *</label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                Disp: <strong className="text-slate-800">{currSymbol} {formatMoney(saldoDisponible)}</strong>
              </span>
            </div>
            <select
              value={codigoCuenta}
              onChange={(e) => setCodigoCuenta(e.target.value)}
              className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
            >
              {bankAccounts.map((acc) => {
                const accUsd = String(acc.moneda || 'NIO').toUpperCase() === 'USD';
                const sym = accUsd ? '$' : 'C$';
                const bal = accountBalances[acc.codigo]?.saldo || 0;
                return (
                  <option key={acc.codigo} value={acc.codigo}>
                    {acc.banco} — {acc.numeroCuenta || 'S/N'} ({accUsd ? 'USD' : 'NIO'}) · Disp: {sym} {formatMoney(bal)}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Monto y Fecha */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Monto ({isUsd ? '$ USD' : 'C$ NIO'}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                className={`w-full h-9 px-3 border rounded-lg font-mono tabular-nums font-bold text-slate-900 focus:outline-none ${
                  isOverdraft ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200 focus:border-blue-500'
                }`}
              />
              {montoNum > 0 && (
                <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-1">
                  {isUsd
                    ? `≈ C$ ${formatMoney(montoNum * safeRate)} NIO`
                    : `≈ $ ${formatMoney(montoNum / safeRate)} USD`}{' '}
                  (T.C. {safeRate.toFixed(4)})
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Fecha del estado de cuenta *</label>
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Referencia y Concepto */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                N° Nota / Referencia Bancaria
              </label>
              <input
                type="text"
                placeholder={direction === 'DEBITO' ? 'Ej: ND-004512' : 'Ej: NC-009812'}
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                className="w-full h-9 px-3 border border-slate-200 rounded-lg font-mono text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Cuenta contable asignada</label>
              <div className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center text-[11px] text-slate-600 truncate" title={selectedOpt.contrapartidaNombre}>
                <span className="font-mono font-bold text-slate-700 mr-1.5">{selectedOpt.contrapartidaCodigo}</span>
                <span className="truncate">{selectedOpt.contrapartidaNombre}</span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Concepto / Detalle *</label>
            <input
              type="text"
              required
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Describa el cargo o abono reflejado en el estado de cuenta..."
              className="w-full h-9 px-3 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold rounded-lg hover:bg-slate-50 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || isOverdraft}
              className={`px-4 py-2 text-white font-semibold rounded-lg transition cursor-pointer disabled:opacity-50 ${
                direction === 'DEBITO'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {submitting
                ? 'Registrando...'
                : direction === 'DEBITO'
                  ? 'Registrar Nota de Débito'
                  : 'Registrar Nota de Crédito'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
