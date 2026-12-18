import React, { useMemo } from 'react';
import {
  X,
  ArrowRight,
  ExternalLink,
  User,
  Calendar,
  FileText,
  Landmark,
  ArrowUpCircle,
  ArrowDownCircle,
  Ban,
} from 'lucide-react';
import { MovimientoFinanciero } from '../../types';
import { accountingEngine } from '../../services/accountingEngine';
import { formatMoney } from '../../utils/formatters';

export interface BankAccountBrief {
  id: string;
  codigo?: string;
  nombre: string;
  banco?: string;
  numeroCuenta?: string;
  moneda?: 'NIO' | 'USD' | string;
}

export const ORIGIN_MODULE_META: Record<
  string,
  { label: string; tabId?: string; tabLabel?: string }
> = {
  VENTAS: { label: 'Ventas', tabId: 'ventas', tabLabel: 'Ir a Ventas' },
  CXC: { label: 'Cuentas por Cobrar', tabId: 'cuentas_por_cobrar', tabLabel: 'Ir a CxC' },
  COMPRAS: { label: 'Compras', tabId: 'compras', tabLabel: 'Ir a Compras' },
  CXP: { label: 'Cuentas por Pagar', tabId: 'cuentas_por_pagar', tabLabel: 'Ir a CxP' },
  GASTOS: { label: 'Gastos', tabId: 'gastos', tabLabel: 'Ir a Gastos' },
  BANCOS: { label: 'Bancos', tabId: 'bancos', tabLabel: 'Ir a Bancos' },
  CAJA: { label: 'Caja', tabId: 'caja', tabLabel: 'Ir a Caja' },
  INVENTARIO: { label: 'Inventario', tabId: 'inventario', tabLabel: 'Ir a Inventario' },
  PLANILLA: { label: 'Planilla', tabId: 'planilla', tabLabel: 'Ir a Planilla' },
  ACTIVOS_FIJOS: { label: 'Equipos y Activos', tabId: 'activos_fijos', tabLabel: 'Ir a Equipos' },
  TRIBUTOS: { label: 'Impuestos', tabId: 'tributos', tabLabel: 'Ir a Impuestos' },
  NOTAS: { label: 'Notas Crédito / Débito', tabId: 'notas_credito_debito', tabLabel: 'Ir a Notas' },
  CAPITAL: { label: 'Capital y Ajustes' },
  MANUAL: { label: 'Registro Histórico' },
};

export function resolveTransferRoute(
  m: MovimientoFinanciero,
  bankAccounts: BankAccountBrief[]
): { originLabel: string; destLabel: string } | null {
  if (m.tipo !== 'TRANSFERENCIA') return null;

  const findBankLabel = (idOrCode?: string, fallbackName?: string) => {
    if (fallbackName && fallbackName.trim()) return fallbackName.trim();
    if (!idOrCode) return 'Cuenta Bancaria';
    const match = bankAccounts.find(
      (b) => String(b.id) === String(idOrCode) || String(b.codigo || '') === String(idOrCode)
    );
    return match ? match.nombre : String(idOrCode);
  };

  let originLabel = 'Caja General';
  if (m.origenFondos === 'BANCO') {
    originLabel = findBankLabel(m.cuentaBancariaId, m.cuentaBancariaNombre);
  } else if (m.origenFondos === 'CAJA') {
    originLabel = 'Caja General';
  } else if (m.medioPago === 'BANCO') {
    originLabel = findBankLabel(m.cuentaBancariaId, m.cuentaBancariaNombre);
  }

  let destLabel = 'Cuenta Destino';
  if (m.destinoFondos === 'CAJA') {
    destLabel = 'Caja General';
  } else if (m.destinoFondos === 'BANCO') {
    destLabel = findBankLabel(
      m.cuentaDestinoId || (m.origenFondos === 'CAJA' ? m.cuentaBancariaId : undefined),
      m.cuentaDestinoNombre || (m.origenFondos === 'CAJA' ? m.cuentaBancariaNombre : undefined)
    );
  } else if (m.cuentaDestinoId || m.cuentaDestinoNombre) {
    destLabel = findBankLabel(m.cuentaDestinoId, m.cuentaDestinoNombre);
  } else {
    destLabel = m.origenFondos === 'CAJA' ? 'Banco' : 'Caja General';
  }

  return { originLabel, destLabel };
}

export function resolveUsdInfo(
  m: MovimientoFinanciero,
  bankAccounts: BankAccountBrief[],
  exchangeRate: number
): { isUsd: boolean; usdAmount: number; displayNio: number } {
  const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;
  const matchedOrigin = bankAccounts.find(
    (b) =>
      (m.cuentaBancariaId &&
        (String(b.id) === String(m.cuentaBancariaId) ||
          String(b.codigo || '') === String(m.cuentaBancariaId))) ||
      (m.cuentaBancariaNombre && b.nombre === m.cuentaBancariaNombre)
  );
  const nameHasUsd =
    /\(USD\)/i.test(String(m.cuentaBancariaNombre || '')) ||
    /\(USD\)/i.test(String(m.cuentaDestinoNombre || ''));
  const isAccountUsd =
    String(m.moneda || '').toUpperCase() === 'USD' ||
    String(matchedOrigin?.moneda || '').toUpperCase() === 'USD' ||
    nameHasUsd;

  if (!isAccountUsd) {
    return { isUsd: false, usdAmount: 0, displayNio: m.monto };
  }

  if (String(m.moneda || '').toUpperCase() === 'USD') {
    return {
      isUsd: true,
      usdAmount: m.monto,
      displayNio: Math.round(m.monto * safeRate * 100) / 100,
    };
  }
  return {
    isUsd: true,
    usdAmount: Math.round((m.monto / safeRate) * 100) / 100,
    displayNio: m.monto,
  };
}

interface AccountingMovementDetailDrawerProps {
  movement: MovimientoFinanciero | null;
  bankAccounts: BankAccountBrief[];
  exchangeRate: number;
  isPeriodoAbierto: boolean;
  canAnularCapital?: boolean;
  onAnularCapital?: (movement: MovimientoFinanciero) => void;
  onClose: () => void;
  onNavigateToTab?: (tab: string) => void;
}

export default function AccountingMovementDetailDrawer({
  movement,
  bankAccounts,
  exchangeRate,
  isPeriodoAbierto,
  canAnularCapital = false,
  onAnularCapital,
  onClose,
  onNavigateToTab,
}: AccountingMovementDetailDrawerProps) {
  const partidas = useMemo(
    () => (movement ? accountingEngine.getPartidasAmigables(movement) : []),
    [movement]
  );

  if (!movement) return null;

  const isAnulado = movement.estado === 'ANULADO';
  const isIngreso = movement.tipo === 'INGRESO';
  const isEgreso = movement.tipo === 'EGRESO';
  const isTraslado =
    Boolean(movement.esTrasladoInterno) ||
    movement.tipo === 'TRANSFERENCIA' ||
    movement.categoriaId === 'cat_trf_cuentas';
  const isFxLine =
    movement.categoriaId === 'cat_ing_ganancia_cambiaria' ||
    movement.categoriaId === 'cat_egr_perdida_cambiaria';
  const isCapital = movement.moduloOrigen === 'CAPITAL';

  const originMeta = ORIGIN_MODULE_META[movement.moduloOrigen] || { label: movement.moduloOrigen };
  const route = resolveTransferRoute(movement, bankAccounts);
  const usdInfo = resolveUsdInfo(movement, bankAccounts, exchangeRate);

  const subio = partidas.filter((p) => p.direccion === 'AUMENTA');
  const bajo = partidas.filter((p) => p.direccion === 'DISMINUYE');

  const formattedTimestamp = movement.creadoEn
    ? new Date(movement.creadoEn).toLocaleString('es-NI', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : movement.fecha;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end print:hidden"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white h-full border-l border-slate-200 shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
              <span className="font-semibold text-slate-800">{movement.numero}</span>
              <span aria-hidden="true">·</span>
              <span>{movement.fecha}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  isAnulado
                    ? 'text-red-700 font-semibold'
                    : isTraslado
                    ? 'text-amber-700 font-semibold'
                    : isIngreso
                    ? 'text-emerald-700 font-semibold'
                    : isEgreso
                    ? 'text-red-700 font-semibold'
                    : 'text-slate-700 font-semibold'
                }
              >
                {isAnulado
                  ? 'Anulado'
                  : isTraslado
                  ? 'Traslado interno'
                  : isIngreso
                  ? 'Entrada'
                  : isEgreso
                  ? 'Salida'
                  : 'Ajuste'}
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1 leading-snug">
              {movement.categoriaNombre}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Cerrar detalle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* Monto principal */}
          <div className="pb-4 border-b border-slate-100">
            <div className="text-[11px] font-semibold text-slate-500">Monto del movimiento</div>
            <div
              className={`text-2xl font-black font-mono tabular-nums mt-0.5 ${
                isAnulado
                  ? 'text-slate-400 line-through'
                  : isTraslado
                  ? 'text-slate-900'
                  : isIngreso
                  ? 'text-emerald-700'
                  : isEgreso
                  ? 'text-red-700'
                  : 'text-slate-900'
              }`}
            >
              {isIngreso && !isTraslado ? '+' : isEgreso && !isTraslado ? '-' : ''}C${' '}
              {formatMoney(usdInfo.displayNio)}
            </div>
            {usdInfo.isUsd && (
              <div className="text-xs font-mono tabular-nums text-slate-500 mt-1">
                Referencia en dólares: $ {formatMoney(usdInfo.usdAmount)} USD (T.C. C$ {exchangeRate.toFixed(4)})
              </div>
            )}
            {movement.subtipoCapital === 'PAGO_PRESTAMO' &&
              (Number(movement.montoCapital || 0) > 0 || Number(movement.montoInteres || 0) > 0) && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 font-mono tabular-nums">
                  <span>Abono a capital: C$ {formatMoney(Number(movement.montoCapital || 0))}</span>
                  <span aria-hidden="true">·</span>
                  <span>Intereses: C$ {formatMoney(Number(movement.montoInteres || 0))}</span>
                </div>
              )}
          </div>

          {/* Impacto amigable: Qué subió / Qué bajó */}
          {partidas.length > 0 && (
            <div className="pb-4 border-b border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Cómo afectó a tu negocio
                </span>
                <span className="text-[11px] text-emerald-700 font-medium">
                  Balance interno verificado
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                    <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                    Qué subió
                  </div>
                  {subio.length === 0 ? (
                    <div className="text-[11px] text-slate-400">Sin incrementos directos</div>
                  ) : (
                    <div className="space-y-1.5">
                      {subio.map((p, i) => (
                        <div key={`${p.rubro}-${i}`} className="flex items-start justify-between gap-2">
                          <span className="text-slate-700 leading-snug">{p.etiqueta}</span>
                          <span className="font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                            +C$ {formatMoney(p.monto)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-red-700">
                    <ArrowDownCircle className="w-3.5 h-3.5 shrink-0" />
                    Qué bajó
                  </div>
                  {bajo.length === 0 ? (
                    <div className="text-[11px] text-slate-400">Sin disminuciones directas</div>
                  ) : (
                    <div className="space-y-1.5">
                      {bajo.map((p, i) => (
                        <div key={`${p.rubro}-${i}`} className="flex items-start justify-between gap-2">
                          <span className="text-slate-700 leading-snug">{p.etiqueta}</span>
                          <span className="font-mono tabular-nums font-bold text-red-700 whitespace-nowrap">
                            -C$ {formatMoney(p.monto)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {isTraslado && (
                <p className="text-[11px] text-slate-500">
                  Movimiento neutro entre tus propias cuentas: no suma a tus ventas ni infla tus gastos ni tu flujo de efectivo.
                </p>
              )}
            </div>
          )}

          {/* Ruta de transferencia */}
          {route && (
            <div className="pb-4 border-b border-slate-100">
              <div className="text-[11px] font-semibold text-slate-500 mb-2">Ruta del traslado</div>
              <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-slate-800 font-semibold">
                <span className="truncate">{route.originLabel}</span>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{route.destLabel}</span>
              </div>
            </div>
          )}

          {/* Metadatos del movimiento */}
          <div className="space-y-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-[11px] font-semibold text-slate-500">Descripción</div>
              <div className="text-sm font-medium text-slate-900 mt-0.5 leading-relaxed">
                {movement.concepto}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Módulo de origen</div>
                <div className="font-semibold text-slate-900 mt-0.5">{originMeta.label}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Medio / Cuenta</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {isFxLine
                    ? 'Diferencial cambiario (sin efecto en efectivo)'
                    : movement.cuentaBancariaNombre || movement.medioPago}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Persona o entidad</div>
                <div className="text-slate-800 mt-0.5">{movement.terceroNombre || '—'}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Mes</div>
                <div className="font-mono text-slate-800 mt-0.5">
                  {movement.periodo} · {isPeriodoAbierto ? 'Abierto' : 'Cerrado'}
                </div>
              </div>
            </div>

            {movement.notas && (
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Notas / Referencia</div>
                <div className="text-slate-700 mt-0.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  {movement.notas}
                </div>
              </div>
            )}
          </div>

          {/* Información de auditoría */}
          <div className="space-y-2 pb-4 border-b border-slate-100 text-slate-600">
            <div className="flex items-center gap-2">
              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                Registrado por <strong className="text-slate-800">{movement.usuario || 'Sistema'}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-mono tabular-nums">{formattedTimestamp}</span>
            </div>
            {movement.referenciaId && (
              <div className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  Documento vinculado: <span className="font-mono text-slate-800">{movement.referenciaId}</span>
                </span>
              </div>
            )}
            {isAnulado && (
              <div className="mt-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 space-y-1">
                <div className="font-bold">Movimiento anulado (conservado para historial)</div>
                <div>Motivo: {movement.motivoAnulacion || 'Sin motivo registrado'}</div>
                <div className="text-[11px] text-red-700">
                  Por {movement.anuladoPor || 'Usuario'}
                  {movement.fechaAnulacion
                    ? ` · ${new Date(movement.fechaAnulacion).toLocaleString('es-NI')}`
                    : ''}
                </div>
              </div>
            )}
          </div>

          {/* Trazabilidad y protección de integridad */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-start gap-2">
              <Landmark className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-slate-900">
                  {isCapital ? 'Movimiento de capital y ajustes' : 'Registro automático conectado'}
                </div>
                <p className="text-slate-600 leading-relaxed">
                  {originMeta.tabId ? (
                    <>
                      Este movimiento vino automáticamente de <strong>{originMeta.label}</strong>. Para mantener
                      siempre exactos tus saldos, cualquier corrección o anulación se hace directamente en ese módulo.
                    </>
                  ) : isCapital ? (
                    <>
                      Registrado desde las acciones guiadas de Capital y Ajustes. Nunca se borra del historial; si
                      necesitas revertirlo mientras el mes siga abierto, puedes anularlo dejando el motivo registrado.
                    </>
                  ) : (
                    <>
                      Registro histórico en solo lectura. Los movimientos operativos siempre nacen desde Ventas,
                      Compras, Gastos, Caja, Bancos o Planilla.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {originMeta.tabId && onNavigateToTab && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToTab(originMeta.tabId!);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {originMeta.tabLabel || `Ir a ${originMeta.label}`}
                </button>
              )}
              {isCapital && !isAnulado && isPeriodoAbierto && canAnularCapital && onAnularCapital && (
                <button
                  type="button"
                  onClick={() => onAnularCapital(movement)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Anular movimiento
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500">
            {originMeta.tabId
              ? `Gestionable desde ${originMeta.label}`
              : isCapital
              ? isPeriodoAbierto
                ? 'Mes abierto · Anulable con motivo'
                : 'Mes cerrado · Bloqueado'
              : 'Registro solo lectura'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
