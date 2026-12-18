import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  RotateCcw,
  Search,
  XCircle
} from 'lucide-react';
import { ChequeTrackingMeta, EstadoChequeBancario, MovimientoBanco } from '../../types';
import { OperationalBankAccountOption } from '../../utils/systemOptions';
import { formatMoney } from '../../utils/formatters';

interface BankChecksTransitPanelProps {
  movements: MovimientoBanco[];
  bankAccounts: OperationalBankAccountOption[];
  chequesEstado: Record<string, ChequeTrackingMeta>;
  exchangeRate: number;
  canUpdateStatus: boolean;
  onUpdateCheckStatus: (movId: string, estado: EstadoChequeBancario, fechaCobro?: string) => Promise<void>;
  onSelectMovement: (mov: MovimientoBanco) => void;
}

const isCheckMovement = (m: MovimientoBanco): boolean => {
  const method = String(m.metodoPago || '').toLowerCase();
  const ref = String(m.referencia || '').toLowerCase();
  const concept = String(m.concepto || '').toLowerCase();
  return (
    method.includes('cheque') ||
    ref.startsWith('chq') ||
    concept.includes('cheque') ||
    Boolean(m.estadoCheque)
  );
};

export default function BankChecksTransitPanel({
  movements,
  bankAccounts,
  chequesEstado,
  exchangeRate,
  canUpdateStatus,
  onUpdateCheckStatus,
  onSelectMovement
}: BankChecksTransitPanelProps) {
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('TODAS');
  const [directionFilter, setDirectionFilter] = useState<'TODOS' | 'EMITIDOS' | 'RECIBIDOS'>('TODOS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | EstadoChequeBancario>('TODOS');
  const [busyId, setBusyId] = useState<string | null>(null);

  const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;

  const checkEntries = useMemo(() => {
    return movements
      .filter(isCheckMovement)
      .map((m) => {
        const key = String(m.id);
        const tracked = chequesEstado[key];
        const resolvedStatus: EstadoChequeBancario =
          tracked?.estado || m.estadoCheque || (m.conciliado ? 'COBRADO' : 'EMITIDO');
        const matchedAcc = bankAccounts.find(
          (b) => b.codigo === m.codigoCuenta || String(b.id) === String(m.cuentaBancariaId)
        );
        const currency = String(m.moneda || matchedAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const isIncoming = m.tipo === 'DEPOSITO';
        return {
          mov: m,
          status: resolvedStatus,
          isIncoming,
          fechaCobro: tracked?.fechaCobro,
          actualizadoPor: tracked?.actualizadoPor,
          account: matchedAcc,
          currency
        };
      });
  }, [movements, chequesEstado, bankAccounts]);

  const kpis = useMemo(() => {
    let emitidosTransitoCount = 0;
    let emitidosTransitoNIO = 0;
    let emitidosTransitoUSD = 0;

    let recibidosTransitoCount = 0;
    let recibidosTransitoNIO = 0;
    let recibidosTransitoUSD = 0;

    let cobradosCount = 0;
    let cobradosTotalNIO = 0;
    let anuladosCount = 0;

    checkEntries.forEach((entry) => {
      const amount = Number(entry.mov.monto || 0);
      if (entry.status === 'EMITIDO') {
        if (entry.isIncoming) {
          recibidosTransitoCount += 1;
          if (entry.currency === 'USD') recibidosTransitoUSD += amount;
          else recibidosTransitoNIO += amount;
        } else {
          emitidosTransitoCount += 1;
          if (entry.currency === 'USD') emitidosTransitoUSD += amount;
          else emitidosTransitoNIO += amount;
        }
      } else if (entry.status === 'COBRADO') {
        cobradosCount += 1;
        cobradosTotalNIO += entry.currency === 'USD' ? amount * safeRate : amount;
      } else if (entry.status === 'ANULADO') {
        anuladosCount += 1;
      }
    });

    return {
      total: checkEntries.length,
      emitidosTransitoCount,
      emitidosTransitoNIO,
      emitidosTransitoUSD,
      recibidosTransitoCount,
      recibidosTransitoNIO,
      recibidosTransitoUSD,
      cobradosCount,
      cobradosTotalNIO,
      anuladosCount
    };
  }, [checkEntries, safeRate]);

  const filteredChecks = useMemo(() => {
    return checkEntries.filter((entry) => {
      if (accountFilter !== 'TODAS' && entry.mov.codigoCuenta !== accountFilter) return false;
      if (directionFilter === 'EMITIDOS' && entry.isIncoming) return false;
      if (directionFilter === 'RECIBIDOS' && !entry.isIncoming) return false;
      if (statusFilter !== 'TODOS' && entry.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          (entry.mov.referencia || '').toLowerCase().includes(q) ||
          (entry.mov.concepto || '').toLowerCase().includes(q) ||
          (entry.mov.beneficiario || '').toLowerCase().includes(q) ||
          (entry.account?.banco || entry.mov.nombreBanco || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [checkEntries, accountFilter, directionFilter, statusFilter, search]);

  const handleStatusChange = async (movId: string, nextStatus: EstadoChequeBancario) => {
    if (!canUpdateStatus) return;
    setBusyId(movId);
    try {
      await onUpdateCheckStatus(
        movId,
        nextStatus,
        nextStatus === 'COBRADO' ? new Date().toISOString().slice(0, 10) : undefined
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2.5 animate-fadeIn">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-xs">
        <div className="lg:border-r border-slate-100 lg:pr-3">
          <div className="text-[11px] font-semibold text-amber-700">Emitidos en Tránsito (Salidas)</div>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="text-base font-mono font-black text-amber-900 tabular-nums">
              {kpis.emitidosTransitoCount}
            </span>
            <span className="text-xs font-mono font-bold text-rose-700 tabular-nums">
              - C$ {formatMoney(kpis.emitidosTransitoNIO)}
              {kpis.emitidosTransitoUSD > 0 ? ` · $ ${formatMoney(kpis.emitidosTransitoUSD)}` : ''}
            </span>
          </div>
        </div>

        <div className="lg:border-r border-slate-100 lg:pr-3">
          <div className="text-[11px] font-semibold text-blue-700">Recibidos en Tránsito (Entradas)</div>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="text-base font-mono font-black text-blue-900 tabular-nums">
              {kpis.recibidosTransitoCount}
            </span>
            <span className="text-xs font-mono font-bold text-emerald-700 tabular-nums">
              + C$ {formatMoney(kpis.recibidosTransitoNIO)}
              {kpis.recibidosTransitoUSD > 0 ? ` · $ ${formatMoney(kpis.recibidosTransitoUSD)}` : ''}
            </span>
          </div>
        </div>

        <div className="lg:border-r border-slate-100 lg:pr-3">
          <div className="text-[11px] font-semibold text-emerald-700">Cobrados / Liberados</div>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="text-base font-mono font-black text-emerald-800 tabular-nums">
              {kpis.cobradosCount}
            </span>
            <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
              C$ {formatMoney(kpis.cobradosTotalNIO)}
            </span>
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold text-slate-500">Anulados / Total Cheques</div>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="text-base font-mono font-black text-rose-700 tabular-nums">
              {kpis.anuladosCount} anulados
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {kpis.total} total
            </span>
          </div>
        </div>
      </div>

      {/* Filter Toolbar & Checks Table */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <FileText className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs font-bold text-slate-800">Control de Cheques en Tránsito (Emitidos y Recibidos)</span>
            <span className="text-[11px] font-mono text-slate-500">· {filteredChecks.length} cheques</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="N° cheque, cliente/proveedor o banco..."
                className="pl-8 pr-3 py-1 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-blue-500 w-52"
              />
            </div>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="TODAS">Todas las Cuentas</option>
              {bankAccounts.map((acc) => (
                <option key={acc.codigo} value={acc.codigo}>
                  {acc.banco} — {acc.numeroCuenta} ({acc.moneda || 'NIO'})
                </option>
              ))}
            </select>

            <select
              value={directionFilter}
              onChange={(e) => setDirectionFilter(e.target.value as 'TODOS' | 'EMITIDOS' | 'RECIBIDOS')}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="TODOS">Emitidos y Recibidos</option>
              <option value="EMITIDOS">Solo Emitidos (Salidas)</option>
              <option value="RECIBIDOS">Solo Recibidos (Entradas)</option>
            </select>

            <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-xs font-semibold">
              {([
                { id: 'TODOS', label: 'Todos' },
                { id: 'EMITIDO', label: 'En Tránsito' },
                { id: 'COBRADO', label: 'Cobrados' },
                { id: 'ANULADO', label: 'Anulados' }
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-0.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-auto max-h-[60dvh] min-h-[260px]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[10.5px] uppercase tracking-wider">
              <tr>
                <th className="px-3 py-2 whitespace-nowrap">Tipo</th>
                <th className="px-3 py-2 whitespace-nowrap">N° Cheque</th>
                <th className="px-3 py-2 whitespace-nowrap">Fecha</th>
                <th className="px-3 py-2 whitespace-nowrap">Cuenta Bancaria</th>
                <th className="px-3 py-2 min-w-[200px]">Contraparte / Concepto</th>
                <th className="px-3 py-2 text-center whitespace-nowrap">Módulo</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Monto</th>
                <th className="px-3 py-2 text-center whitespace-nowrap">Estado</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredChecks.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-12 text-center text-slate-400">
                    <div className="max-w-lg mx-auto space-y-1.5">
                      <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="font-semibold text-slate-600 text-sm">No se encontraron cheques registrados</p>
                      <p className="text-xs text-slate-400">
                        Todos los cobros y pagos con método Cheque en Ventas, Cobros (CxC), Compras, Cuentas por Pagar, Gastos o Traslados llegan automáticamente aquí como Cheques en Tránsito hasta confirmar su cobro o liberación en el banco.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredChecks.map(({ mov, status, isIncoming, fechaCobro, account, currency }) => {
                  const sym = currency === 'USD' ? '$' : 'C$';
                  const amount = Number(mov.monto || 0);
                  const dt = new Date(mov.fecha);
                  const dateLabel = isNaN(dt.getTime())
                    ? '—'
                    : dt.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' });
                  const movKey = String(mov.id);
                  const isBusy = busyId === movKey;

                  return (
                    <tr
                      key={movKey}
                      onClick={() => onSelectMovement(mov)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="px-3 py-2 whitespace-nowrap">
                        {isIncoming ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                            <ArrowUpRight size={13} className="text-emerald-600" /> Recibido
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                            <ArrowDownLeft size={13} className="text-rose-600" /> Emitido
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {mov.referencia || 'S/N'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {dateLabel}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-semibold text-slate-800 leading-tight">
                          {account?.banco || mov.nombreBanco || 'Banco'}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-500">
                          {account?.numeroCuenta || mov.codigoCuenta || '—'} · {currency}
                        </div>
                      </td>
                      <td className="px-3 py-2 max-w-xs">
                        <div className="font-semibold text-slate-900 truncate" title={mov.beneficiario || mov.concepto}>
                          {mov.beneficiario || (isIncoming ? 'Cliente' : 'Beneficiario no especificado')}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate" title={mov.concepto}>
                          {mov.concepto}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap text-[11px] font-semibold text-slate-600">
                        {!mov.moduloOrigen || String(mov.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : mov.moduloOrigen}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className={`font-bold ${
                          status === 'ANULADO'
                            ? 'line-through text-slate-400'
                            : isIncoming ? 'text-emerald-700' : 'text-rose-700'
                        }`}>
                          {isIncoming ? '+' : '-'} {sym} {formatMoney(amount)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {currency === 'USD'
                            ? `≈ C$ ${formatMoney(amount * safeRate)} NIO`
                            : `≈ $ ${formatMoney(amount / safeRate)} USD`}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        {status === 'EMITIDO' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800">
                            <Clock size={12} className="text-amber-600" /> En Tránsito
                          </span>
                        ) : status === 'COBRADO' ? (
                          <div className="inline-flex flex-col items-center">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 size={12} className="text-emerald-600" /> {isIncoming ? 'Liberado' : 'Cobrado'}
                            </span>
                            {fechaCobro && (
                              <span className="text-[10px] font-mono text-slate-400">{fechaCobro}</span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                            <XCircle size={12} className="text-rose-600" /> Anulado
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {canUpdateStatus && status === 'EMITIDO' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusChange(movKey, 'COBRADO')}
                                className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                title={
                                  isIncoming
                                    ? 'Confirmar que el cheque fue acreditado/liberado en el banco y conciliar'
                                    : 'Confirmar que el cheque fue cobrado en el banco y conciliar'
                                }
                              >
                                {isIncoming ? 'Liberado' : 'Cobrado'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusChange(movKey, 'ANULADO')}
                                className="px-2 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                title="Anular cheque (lo excluye de saldos y conciliación)"
                              >
                                Anular
                              </button>
                            </>
                          )}
                          {canUpdateStatus && status !== 'EMITIDO' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleStatusChange(movKey, 'EMITIDO')}
                              className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                              title="Volver a estado En Tránsito"
                            >
                              <RotateCcw size={11} /> Tránsito
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectMovement(mov)}
                            className="p-1.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded-md transition cursor-pointer"
                            title="Ver detalle y comprobante"
                          >
                            <Eye size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
