import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Landmark, 
  ArrowUpRight, 
  ArrowDownLeft, 
  ArrowLeftRight,
  ShieldCheck, 
  Plus, 
  CheckCircle2, 
  RefreshCw, 
  Search,
  Filter,
  DollarSign,
  Calendar,
  Check,
  X,
  CreditCard,
  FileText,
  Download,
  AlertCircle,
  TrendingUp,
  Tag,
  Eye,
  ExternalLink,
  HelpCircle,
  Building,
  UserCheck,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronUp,
  Printer,
  Pencil,
  Trash2,
  Percent,
  Paperclip,
  Lock,
  FileSpreadsheet
} from 'lucide-react';
import {
  Invoice,
  Purchase,
  CuentaBancaria,
  MovimientoBanco,
  Gasto,
  AsientoContable,
  ChequeTrackingMeta,
  ConciliacionBancariaCerrada,
  EstadoChequeBancario,
  MovimientoComprobante
} from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { accountingEngine } from '../services/accountingEngine';
import {
  getOperationalBankAccounts,
  getAllStoredBankAccounts,
  saveStoredBankAccounts,
  getSystemExchangeRate,
  OperationalBankAccountOption
} from '../utils/systemOptions';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { formatMoney } from '../utils/formatters';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { sanitizeCsvCell } from '../utils/sanitizeExport';
import BankChargeModal, { BankChargeSubmission } from './bancos/BankChargeModal';
import BankChecksTransitPanel from './bancos/BankChecksTransitPanel';
import BankReconciliationHistory from './bancos/BankReconciliationHistory';
import BankMovementDetailDrawer from './bancos/BankMovementDetailDrawer';

const resolveBankAccount = (code: string, list: OperationalBankAccountOption[]) => {
  if (!code) return list[0];
  return list.find(b => b.codigo === code || b.id === code) || list[0];
};

const parseBankDate = (raw?: string): Date => {
  const s = String(raw || '').trim();
  if (!s) return new Date(NaN);
  // Evitar desfase de zona horaria (-1 día a las 6:00 p. m.) cuando solo viene YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(`${s}T12:00:00`);
  }
  return new Date(s);
};

type BankMethodKind = 'TARJETA' | 'TRANSFERENCIA' | 'CHEQUE' | 'EFECTIVO' | 'APERTURA' | 'AJUSTE_BANCARIO';

const resolveBankMethodMeta = (m: MovimientoBanco): { kind: BankMethodKind; label: string; badgeClass: string } => {
  const rawMethod = String(m.metodoPago || '').trim().toLowerCase();
  const rawRef = String(m.referencia || '').trim().toLowerCase();
  const rawConcept = String(m.concepto || '').trim().toLowerCase();

  if (m.subtipoBancario || rawMethod.includes('nota de') || rawMethod.includes('cargo bancario') || rawMethod.includes('interés') || rawMethod.includes('interes bancario')) {
    const isCredit = m.tipo === 'DEPOSITO' || m.subtipoBancario === 'INTERES_GANADO' || m.subtipoBancario === 'NOTA_CREDITO';
    return {
      kind: 'AJUSTE_BANCARIO',
      label: isCredit ? 'Nota de Crédito' : 'Nota de Débito',
      badgeClass: isCredit
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-rose-50 text-rose-800 border-rose-200'
    };
  }

  if (
    rawMethod.includes('tarjeta') ||
    rawMethod.includes('card') ||
    rawMethod.includes('pos') ||
    rawMethod.includes('debito') ||
    rawMethod.includes('débito') ||
    rawMethod.includes('credito') ||
    rawMethod.includes('crédito')
  ) {
    return {
      kind: 'TARJETA',
      label: 'Tarjeta',
      badgeClass: 'bg-violet-50 text-violet-800 border-violet-200'
    };
  }

  if (
    rawMethod.includes('cheque') ||
    rawRef.startsWith('chq') ||
    rawConcept.includes('cheque')
  ) {
    return {
      kind: 'CHEQUE',
      label: 'Cheque',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }

  if (
    rawMethod.includes('transferencia') ||
    rawMethod.includes('ach') ||
    rawMethod.includes('unired') ||
    rawMethod.includes('banco') ||
    m.tipo === 'TRANSFERENCIA' ||
    rawRef.includes('ach') ||
    rawRef.includes('transf')
  ) {
    return {
      kind: 'TRANSFERENCIA',
      label: 'Transferencia',
      badgeClass: 'bg-sky-50 text-sky-800 border-sky-200'
    };
  }

  if (
    rawMethod.includes('apertura') ||
    rawRef === 'apertura' ||
    rawConcept.includes('saldo inicial de apertura')
  ) {
    return {
      kind: 'APERTURA',
      label: 'Apertura',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200'
    };
  }

  if (
    rawMethod.includes('efectivo') ||
    rawMethod.includes('ventanilla') ||
    m.origenDineroTipo === 'CAJA_GENERAL' ||
    m.destinoDineroTipo === 'CAJA_GENERAL' ||
    m.destinoDineroTipo === 'CAJA_CHICA'
  ) {
    return {
      kind: 'EFECTIVO',
      label: 'Efectivo / Ventanilla',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  }

  return {
    kind: 'TRANSFERENCIA',
    label: 'Transferencia',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200'
  };
};

const dedupeBankMovements = (items: MovimientoBanco[]): MovimientoBanco[] => {
  const result: MovimientoBanco[] = [];
  const seenIds = new Set<string>();
  const seenAsientoIds = new Map<string, number>();
  const seenSignatures = new Map<string, number>();

  const richnessScore = (m: MovimientoBanco): number => {
    let score = 0;
    if (String(m.fecha || '').includes('T')) score += 4;
    if (m.beneficiario && m.beneficiario.trim() && m.beneficiario.trim() !== '—') score += 3;
    if (m.asientoId || m.numeroAsiento) score += 2;
    if (m.origenDineroTipo || m.destinoDineroTipo) score += 2;
    if (m.cuentaContrapartidaNombre) score += 1;
    return score;
  };

  const mergeRich = (existing: MovimientoBanco, incoming: MovimientoBanco): MovimientoBanco => {
    const preferIncoming = richnessScore(incoming) > richnessScore(existing);
    const primary = preferIncoming ? incoming : existing;
    const secondary = preferIncoming ? existing : incoming;
    return {
      ...secondary,
      ...primary,
      fecha: String(primary.fecha || '').includes('T')
        ? primary.fecha
        : (String(secondary.fecha || '').includes('T') ? secondary.fecha : primary.fecha),
      beneficiario: (primary.beneficiario && primary.beneficiario !== '—')
        ? primary.beneficiario
        : secondary.beneficiario,
      asientoId: primary.asientoId || secondary.asientoId,
      numeroAsiento: primary.numeroAsiento || secondary.numeroAsiento,
      origenDineroTipo: primary.origenDineroTipo || secondary.origenDineroTipo,
      destinoDineroTipo: primary.destinoDineroTipo || secondary.destinoDineroTipo,
      cuentaContrapartidaCodigo: primary.cuentaContrapartidaCodigo || secondary.cuentaContrapartidaCodigo,
      cuentaContrapartidaNombre: primary.cuentaContrapartidaNombre || secondary.cuentaContrapartidaNombre,
      nombreBanco: primary.nombreBanco || secondary.nombreBanco,
      metodoPago: primary.metodoPago || secondary.metodoPago
    };
  };

  for (const m of items) {
    if (!m) continue;
    const idKey = String(m.id || '').trim();
    if (idKey && seenIds.has(idKey)) continue;

    const asientoKey = String(m.asientoId || m.numeroAsiento || '').trim();
    const refNorm = String(m.referencia || '').trim().toUpperCase();
    const accNorm = String(m.codigoCuenta || m.cuentaBancariaId || '').trim().toUpperCase();
    const tipoNorm = String(m.tipo || 'DEPOSITO').trim().toUpperCase();
    const montoNorm = Number(m.monto || 0).toFixed(2);
    const conceptoNorm = String(m.concepto || '').trim().toLowerCase();
    const sigKey = refNorm && refNorm !== 'S/N'
      ? `${tipoNorm}|${accNorm}|${montoNorm}|${conceptoNorm}|${refNorm}`
      : '';

    const matchIdx =
      (asientoKey && seenAsientoIds.has(asientoKey) ? seenAsientoIds.get(asientoKey)! : -1) !== -1
        ? seenAsientoIds.get(asientoKey)!
        : (sigKey && seenSignatures.has(sigKey) ? seenSignatures.get(sigKey)! : -1);

    if (matchIdx !== -1) {
      result[matchIdx] = mergeRich(result[matchIdx], m);
      if (idKey) seenIds.add(idKey);
      continue;
    }

    const idx = result.length;
    result.push(m);
    if (idKey) seenIds.add(idKey);
    if (asientoKey) seenAsientoIds.set(asientoKey, idx);
    if (sigKey) seenSignatures.set(sigKey, idx);
  }

  return result;
};

interface BancosViewProps {
  invoices?: Invoice[];
  purchases?: Purchase[];
  onNavigateToTab?: (tab: string) => void;
}

// Catálogo de Orígenes para Depósitos / Ingresos Manuales (sin códigos de catálogo contable)
const ORIGENES_DINERO = [
  { id: 'CAJA_GENERAL', label: 'Efectivo de Caja General / Recaudación POS', codigo: 'CAJA', descripcion: 'Efectivo recaudado de ventas en tienda o mostrador' },
  { id: 'COBRO_CLIENTE', label: 'Cobro directo a Cliente (Cuentas por Cobrar)', codigo: 'CLIENTES', descripcion: 'Pago directo recibido por transferencia o depósito de cliente' },
  { id: 'ANTICIPO_CLIENTE', label: 'Anticipo de Cliente', codigo: 'ANTICIPOS', descripcion: 'Depósito anticipado recibido de cliente antes de facturar' },
  { id: 'APORTE_CAPITAL', label: 'Aporte de Capital del Propietario', codigo: 'CAPITAL', descripcion: 'Inyección de fondos propios al negocio' },
  { id: 'PRESTAMO', label: 'Desembolso de Préstamo / Financiamiento', codigo: 'PRESTAMO', descripcion: 'Fondos recibidos de crédito o financiamiento' },
  { id: 'VENTA_DIRECTA', label: 'Venta Directa de Bienes / Servicios', codigo: 'VENTAS', descripcion: 'Ingreso operacional por venta directa' },
  { id: 'OTROS_INGRESOS', label: 'Intereses y Otros Ingresos', codigo: 'OTROS_INGRESOS', descripcion: 'Intereses ganados u otros ingresos bancarios' }
];

// Catálogo de Destinos para Retiros / Egresos Bancarios (sin códigos de catálogo contable)
const DESTINOS_RETIRO = [
  { id: 'CAJA_CHICA', label: 'Reposición de Caja Chica', codigo: 'CAJA_CHICA', descripcion: 'Dinero retirado para gastos menores de oficina' },
  { id: 'CAJA_GENERAL', label: 'Traslado a Caja General (Efectivo)', codigo: 'CAJA', descripcion: 'Retiro de efectivo para custodia física en caja' },
  { id: 'PAGO_PROVEEDOR', label: 'Pago directo a Proveedor', codigo: 'PROVEEDORES', descripcion: 'Desembolso bancario directo a proveedor' },
  { id: 'GASTO_OPERATIVO', label: 'Pago de Servicios y Gastos Operativos', codigo: 'GASTOS', descripcion: 'Servicios, suministros y gastos operativos directos' },
  { id: 'RETIRO_SOCIOS', label: 'Retiro del Propietario / Utilidades', codigo: 'RETIROS', descripcion: 'Retiro personal o distribución de utilidades' },
  { id: 'PAGO_IMPUESTOS', label: 'Pago de Cuota Fija DGI / Impuestos Alcaldía', codigo: 'IMPUESTOS', descripcion: 'Pago de Cuota Fija mensual DGI o IMI Alcaldía' }
];

export default function BancosView({
  invoices = [],
  purchases = [],
  onNavigateToTab
}: BancosViewProps) {
  const { can, canAny } = useUserPermissions();
  const canIngresos = can('banco.ingresos');
  const canEgresos = can('banco.egresos');
  const canTraslados = can('banco.traslados');
  const canConciliar = can('banco.conciliar');
  const canAjustesBancarios = canAny(['banco.conciliar', 'banco.traslados', 'banco.egresos', 'banco.ingresos']);
  const canGestionarCuentas = can('banco.crear_cuentas');
  const canExportar = canAny(['reportes.exportar', 'banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar']);

  const [allBankAccounts, setAllBankAccounts] = useState<OperationalBankAccountOption[]>(() => getAllStoredBankAccounts());
  const [accountCurrencyFilter, setAccountCurrencyFilter] = useState<'TODAS' | 'NIO' | 'USD'>('TODAS');
  const bankAccounts = useMemo(
    () => allBankAccounts.filter(b => String(b.estado || 'Activa').toLowerCase() !== 'inactiva'),
    [allBankAccounts]
  );
  const accountCurrencyCounts = useMemo(() => {
    let nio = 0;
    let usd = 0;
    allBankAccounts.forEach(b => {
      if (String(b.moneda || 'NIO').toUpperCase() === 'USD') usd += 1;
      else nio += 1;
    });
    return { nio, usd };
  }, [allBankAccounts]);
  const filteredBankAccounts = useMemo(() => {
    if (accountCurrencyFilter === 'TODAS') return allBankAccounts;
    return allBankAccounts.filter(b => {
      const curr = String(b.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
      return curr === accountCurrencyFilter;
    });
  }, [allBankAccounts, accountCurrencyFilter]);

  // Right-side Drawer state for Creating / Editing Bank Accounts
  const [showAccountDrawer, setShowAccountDrawer] = useState(false);
  const [editingAccount, setEditingAccount] = useState<OperationalBankAccountOption | null>(null);
  const [accountDrawerNotice, setAccountDrawerNotice] = useState('');
  const [accBanco, setAccBanco] = useState('');
  const [accNumeroCuenta, setAccNumeroCuenta] = useState('');
  const [accTipoCuenta, setAccTipoCuenta] = useState('Cuenta Corriente');
  const [accMoneda, setAccMoneda] = useState<'NIO' | 'USD'>('NIO');
  const [accTitular, setAccTitular] = useState('');
  const [accSaldoInicial, setAccSaldoInicial] = useState('');
  const [accEstado, setAccEstado] = useState<'Activa' | 'Inactiva'>('Activa');
  const [accSaving, setAccSaving] = useState(false);
  const [accError, setAccError] = useState('');

  // Manual movements persisted locally (auto-deduplicated on load)
  const [manualMovimientos, setManualMovimientos] = useState<MovimientoBanco[]>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_movimientos_manuales');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const cleaned = dedupeBankMovements(parsed);
          if (cleaned.length !== parsed.length) {
            localStorage.setItem('erp_bancos_movimientos_manuales', JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
    } catch {}
    return [];
  });

  // Reconciled statuses map (id -> boolean)
  const [conciliadosMap, setConciliadosMap] = useState<Record<string, boolean>>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_conciliados');
      if (stored) return JSON.parse(stored);
    } catch {}
    return {};
  });

  // Expenses loaded from erp_gastos
  const [gastos, setGastos] = useState<Gasto[]>(() => {
    try {
      const stored = localStorage.getItem('erp_gastos');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('TODAS');
  const [filterTipo, setFilterTipo] = useState<string>('TODOS');
  const [filterModulo, setFilterModulo] = useState<string>('TODOS');
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');

  // Subpestañas: 'movimientos' | 'conciliacion' | 'cheques'
  const [activeBankTab, setActiveBankTab] = useState<'movimientos' | 'conciliacion' | 'cheques'>('movimientos');

  // Historial de conciliaciones mensuales cerradas
  const [conciliacionesCerradas, setConciliacionesCerradas] = useState<ConciliacionBancariaCerrada[]>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_conciliaciones_cerradas');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  // Control de estado de cheques en tránsito
  const [chequesEstado, setChequesEstado] = useState<Record<string, ChequeTrackingMeta>>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_estados_cheques');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  // Comprobantes / vouchers adjuntos por movimiento
  const [comprobantesMap, setComprobantesMap] = useState<Record<string, MovimientoComprobante>>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_comprobantes');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  // Modal de Cargos e Intereses Bancarios
  const [showChargeModal, setShowChargeModal] = useState(false);
  const [chargeSubmitting, setChargeSubmitting] = useState(false);
  const [chargeError, setChargeError] = useState('');

  // Drawer de detalle, trazabilidad y comprobante del movimiento
  const [selectedMovementForDetail, setSelectedMovementForDetail] = useState<MovimientoBanco | null>(null);

  // Acta de cierre seleccionada para impresión
  const [printingClosure, setPrintingClosure] = useState<ConciliacionBancariaCerrada | null>(null);

  // Retraer / Plegar la sección de cuentas bancarias
  const [isAccountsCollapsed, setIsAccountsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('erp_bancos_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  // Vista de cuentas bancarias: 'list' (compacta, ahorra espacio) o 'grid' (tarjetas)
  const [bankViewMode, setBankViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const stored = localStorage.getItem('erp_bancos_view_mode');
      if (stored === 'grid' || stored === 'list') return stored;
    } catch {}
    return 'list'; // Por defecto modo lista compacto
  });

  // Estados del sub-módulo de Conciliaciones Bancarias
  const [reconciliationAccount, setReconciliationAccount] = useState<string>('');
  const [reconciliationExtractBalance, setReconciliationExtractBalance] = useState<string>('');
  const [reconciliationFilterStatus, setReconciliationFilterStatus] = useState<'TODOS' | 'PENDIENTES' | 'CONCILIADOS'>('TODOS');
  const [reconciliationPeriod, setReconciliationPeriod] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [reconciliationCutoffDate, setReconciliationCutoffDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [reconciliationNotes, setReconciliationNotes] = useState<string>('');
  const [closingReconciliation, setClosingReconciliation] = useState(false);

  // Modal for new bank movement
  const [showModal, setShowModal] = useState(false);
  const [tipo, setTipo] = useState<'DEPOSITO' | 'RETIRO' | 'TRANSFERENCIA'>('DEPOSITO');
  const [codigoCuenta, setCodigoCuenta] = useState<string>('');
  const [codigoCuentaDestino, setCodigoCuentaDestino] = useState<string>('');
  
  // Contrapartidas dinámicas
  const [origenDineroTipo, setOrigenDineroTipo] = useState<string>('CAJA_GENERAL');
  const [destinoDineroTipo, setDestinoDineroTipo] = useState<string>('CAJA_CHICA');
  const [cuentaPersonalizadaCodigo, setCuentaPersonalizadaCodigo] = useState<string>('');

  const [monto, setMonto] = useState('');
  const [tasaCambioInput, setTasaCambioInput] = useState('');
  const [concepto, setConcepto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [beneficiario, setBeneficiario] = useState('');
  const [metodoOperacion, setMetodoOperacion] = useState<string>('Transferencia');
  const [fechaMov, setFechaMov] = useState(() => new Date().toISOString().split('T')[0]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [cajaTick, setCajaTick] = useState(0);

  // Modal for inspecting accounting journal entry (Asiento Contable)
  const [inspectAsiento, setInspectAsiento] = useState<AsientoContable | null>(null);

  // General company parameters currency (Default NIO / C$)
  const [systemCurrency, setSystemCurrency] = useState<string>(() => {
    try {
      const params = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
      if (params) {
        const parsed = JSON.parse(params);
        if (parsed.monedaPrincipal === 'USD') return '$';
        if (parsed.monedaPrincipal === 'PEN') return 'S/';
        if (parsed.monedaPrincipal === 'NIO') return 'C$';
        if (parsed.monedaPrincipal) return parsed.monedaPrincipal;
      }
    } catch {}
    return 'C$';
  });

  // Tasa de cambio oficial (C$ por USD $1) desde Parámetros Generales
  const [exchangeRate, setExchangeRate] = useState<number>(() => getSystemExchangeRate());

  // Listen to currency & exchange rate changes
  useEffect(() => {
    const updateCurrency = () => {
      try {
        const params = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
        if (params) {
          const parsed = JSON.parse(params);
          if (parsed.monedaPrincipal === 'USD') setSystemCurrency('$');
          else if (parsed.monedaPrincipal === 'PEN') setSystemCurrency('S/');
          else if (parsed.monedaPrincipal === 'NIO') setSystemCurrency('C$');
          else if (parsed.monedaPrincipal) setSystemCurrency(parsed.monedaPrincipal);
          else setSystemCurrency('C$');
          setExchangeRate(getSystemExchangeRate(parsed));
        } else {
          setExchangeRate(getSystemExchangeRate());
        }
      } catch {
        setExchangeRate(getSystemExchangeRate());
      }
    };

    window.addEventListener('storage', updateCurrency);
    window.addEventListener('erp_settings_updated', updateCurrency);
    return () => {
      window.removeEventListener('storage', updateCurrency);
      window.removeEventListener('erp_settings_updated', updateCurrency);
    };
  }, []);

  const formatEquivalentAmount = (amount: number, currency: string, signPrefix = ''): string => {
    const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;
    const isUsd = String(currency || 'NIO').trim().toUpperCase() === 'USD';
    const numVal = Number(amount || 0);
    if (isUsd) {
      return `≈ ${signPrefix}C$ ${formatMoney(numVal * safeRate)}`;
    }
    return `≈ ${signPrefix}$ ${formatMoney(numVal / safeRate)}`;
  };

  const syncLocalBankDataToServer = async (
    serverCuentas?: any[],
    serverMovs?: any[]
  ): Promise<{ syncedAccounts: number; syncedMovs: number }> => {
    let syncedAccounts = 0;
    let syncedMovs = 0;
    try {
      let srvCuentas = Array.isArray(serverCuentas) ? serverCuentas : [];
      let srvMovs = Array.isArray(serverMovs) ? serverMovs : [];
      if (!serverCuentas || !serverMovs) {
        const snap = await safeFetchJson('/api/bancos');
        if (snap) {
          if (Array.isArray(snap.cuentas)) srvCuentas = snap.cuentas;
          if (Array.isArray(snap.movimientos)) srvMovs = snap.movimientos;
        }
      }

      const mutations: Array<{ id: string; collectionName: string; operation: 'UPSERT'; docId: string; data: Record<string, any> }> = [];

      const srvAccIds = new Set<string>(
        srvCuentas.flatMap((c: any) => [String(c?.id || '').trim(), String(c?.codigo || '').trim()]).filter(Boolean)
      );
      const srvAccPairs = new Set<string>(
        srvCuentas.map((c: any) =>
          `${String(c?.banco || '').trim().toLowerCase()}|${String(c?.numeroCuenta || '').trim().toLowerCase()}`
        )
      );

      const localAccounts = getAllStoredBankAccounts();
      for (const acc of localAccounts) {
        const pair = `${String(acc.banco || '').trim().toLowerCase()}|${String(acc.numeroCuenta || '').trim().toLowerCase()}`;
        if (srvAccIds.has(String(acc.id)) || srvAccIds.has(String(acc.codigo)) || srvAccPairs.has(pair)) {
          continue;
        }
        mutations.push({
          id: `sync-cta-${acc.id}`,
          collectionName: 'cuentasBancarias',
          operation: 'UPSERT',
          docId: String(acc.id),
          data: {
            id: acc.id,
            codigo: acc.codigo || acc.id,
            banco: acc.banco,
            nombre: acc.nombre,
            numeroCuenta: acc.numeroCuenta,
            tipoCuenta: acc.tipoCuenta || 'Cuenta Corriente',
            titular: acc.titular || '',
            moneda: acc.moneda || 'NIO',
            estado: acc.estado || 'Activa',
            saldoInicial: Number(acc.saldo || 0),
            saldo: Number(acc.saldo || 0)
          }
        });
      }

      const srvMovIds = new Set<string>(srvMovs.map((m: any) => String(m?.id || '').trim()).filter(Boolean));
      const srvMovSigs = new Set<string>(
        srvMovs.map((m: any) =>
          `${String(m?.tipo || '').toUpperCase()}|${String(m?.codigoCuenta || m?.cuentaBancariaId || '').toUpperCase()}|${Number(m?.monto || 0).toFixed(2)}|${String(m?.referencia || '').trim().toUpperCase()}`
        )
      );

      let localManual: MovimientoBanco[] = [];
      try {
        const raw = localStorage.getItem('erp_bancos_movimientos_manuales');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) localManual = parsed;
        }
      } catch {}

      const missingMovs = localManual
        .filter((m) => {
          if (!m || !m.id) return false;
          if (srvMovIds.has(String(m.id).trim())) return false;
          const sig = `${String(m.tipo || '').toUpperCase()}|${String(m.codigoCuenta || m.cuentaBancariaId || '').toUpperCase()}|${Number(m.monto || 0).toFixed(2)}|${String(m.referencia || '').trim().toUpperCase()}`;
          return !srvMovSigs.has(sig);
        })
        .sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));

      for (const m of missingMovs) {
        mutations.push({
          id: `sync-bm-${m.id}`,
          collectionName: 'movimientosBancos',
          operation: 'UPSERT',
          docId: String(m.id),
          data: { ...m }
        });
      }

      if (mutations.length > 0) {
        const res = await fetch('/api/sync/batch', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ mutations: mutations.slice(0, 200) })
        });
        if (res.ok) {
          const payload = await res.json().catch(() => null);
          const syncedSet = new Set<string>(Array.isArray(payload?.syncedIds) ? payload.syncedIds : []);
          syncedAccounts = mutations.filter(m => m.collectionName === 'cuentasBancarias' && syncedSet.has(m.id)).length;
          syncedMovs = mutations.filter(m => m.collectionName === 'movimientosBancos' && syncedSet.has(m.id)).length;
        }
      }
    } catch {}
    return { syncedAccounts, syncedMovs };
  };

  const refreshData = () => {
    setAllBankAccounts(getAllStoredBankAccounts());

    try {
      const storedGastos = localStorage.getItem('erp_gastos');
      if (storedGastos) setGastos(JSON.parse(storedGastos));
    } catch {}

    safeFetchJson('/api/bancos')
      .then(data => {
        if (data && Array.isArray(data.cuentas) && data.cuentas.length > 0) {
          const localAccounts = getAllStoredBankAccounts();
          const byId = new Map<string, OperationalBankAccountOption>();
          localAccounts.forEach(a => byId.set(a.id, a));
          data.cuentas.forEach((srv: any) => {
            const id = String(srv.id || srv.codigo || '').trim();
            if (!id) return;
            const banco = String(srv.banco || srv.nombre || 'Banco').trim();
            const numeroCuenta = String(srv.numeroCuenta || '').trim();
            const moneda = String(srv.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
            const tipoCuenta = String(srv.tipoCuenta || 'Cuenta Corriente').trim();
            const titular = String(srv.titular || '').trim();
            const estado = String(srv.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa';
            byId.set(id, {
              id,
              codigo: id,
              banco,
              numeroCuenta,
              tipoCuenta,
              titular,
              moneda,
              estado,
              nombre: numeroCuenta ? `${banco} — ${numeroCuenta} (${moneda})` : `${banco} (${moneda})`,
              saldo: Number(srv.saldo || 0)
            });
          });
          const merged = Array.from(byId.values());
          saveStoredBankAccounts(merged);
          setAllBankAccounts(merged);
        }

        if (data && Array.isArray(data.movimientos) && data.movimientos.length > 0) {
          setManualMovimientos(prev => {
            const combined = dedupeBankMovements([...prev, ...data.movimientos]);
            try {
              localStorage.setItem('erp_bancos_movimientos_manuales', JSON.stringify(combined));
            } catch {}
            return combined;
          });
        }

        // Si el servidor reinició almacenamiento local y le faltan cuentas o movimientos existentes en el navegador,
        // sincronizarlos automáticamente hacia el servidor para que los saldos coincidan al 100%.
        if (data) {
          void syncLocalBankDataToServer(
            Array.isArray(data.cuentas) ? data.cuentas : [],
            Array.isArray(data.movimientos) ? data.movimientos : []
          );
        }

        if (data && Array.isArray(data.conciliacionesCerradas)) {
          setConciliacionesCerradas(prev => {
            const byId = new Map<string, ConciliacionBancariaCerrada>();
            prev.forEach(c => byId.set(c.id, c));
            data.conciliacionesCerradas.forEach((c: ConciliacionBancariaCerrada) => {
              if (c?.id) byId.set(c.id, c);
            });
            const merged = Array.from(byId.values()).sort((a, b) =>
              String(b.periodo || '').localeCompare(String(a.periodo || '')) ||
              String(b.cerradoEn || '').localeCompare(String(a.cerradoEn || ''))
            );
            try { localStorage.setItem('erp_bancos_conciliaciones_cerradas', JSON.stringify(merged)); } catch {}
            return merged;
          });
        }

        if (data && data.chequesEstado && typeof data.chequesEstado === 'object') {
          setChequesEstado(prev => {
            const merged = { ...prev, ...data.chequesEstado };
            try { localStorage.setItem('erp_bancos_estados_cheques', JSON.stringify(merged)); } catch {}
            return merged;
          });
        }

        if (data && data.comprobantes && typeof data.comprobantes === 'object') {
          setComprobantesMap(prev => {
            const merged = { ...prev, ...data.comprobantes };
            try { localStorage.setItem('erp_bancos_comprobantes', JSON.stringify(merged)); } catch {}
            return merged;
          });
        }

        if (data && data.conciliadosMap && typeof data.conciliadosMap === 'object') {
          setConciliadosMap(prev => {
            const merged = { ...data.conciliadosMap, ...prev };
            try { localStorage.setItem('erp_bancos_conciliados', JSON.stringify(merged)); } catch {}
            return merged;
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshData();
    const refreshBanks = () => {
      setAllBankAccounts(getAllStoredBankAccounts());
      setCajaTick(t => t + 1);
    };
    window.addEventListener('storage', refreshBanks);
    window.addEventListener('erp_settings_updated', refreshBanks);
    const unsubscribe = accountingEngine.subscribe(refreshBanks);
    return () => {
      window.removeEventListener('storage', refreshBanks);
      window.removeEventListener('erp_settings_updated', refreshBanks);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const firstCode = bankAccounts[0]?.codigo || '';
    const secondCode = bankAccounts[1]?.codigo || bankAccounts[0]?.codigo || '';
    if (!reconciliationAccount || (bankAccounts.length > 0 && !bankAccounts.some(b => b.codigo === reconciliationAccount))) {
      setReconciliationAccount(firstCode);
    }
    if (!codigoCuenta || (bankAccounts.length > 0 && !bankAccounts.some(b => b.codigo === codigoCuenta))) {
      setCodigoCuenta(firstCode);
    }
    if (!codigoCuentaDestino || (bankAccounts.length > 0 && !bankAccounts.some(b => b.codigo === codigoCuentaDestino))) {
      setCodigoCuentaDestino(secondCode);
    }
  }, [bankAccounts]);

  // Extract all bank movements from across all operational modules
  const allExtractedMovements = useMemo(() => {
    const list: MovimientoBanco[] = [];

    // Helper to check if a method is bank-related
    const isBankPayment = (method?: string) => {
      if (!method) return false;
      const lower = method.toLowerCase();
      return (
        lower.includes('banco') ||
        lower.includes('transferencia') ||
        lower.includes('tarjeta') ||
        lower.includes('cheque')
      );
    };

    const isCheckMethod = (method?: string, ref?: string, concept?: string, explicitEstado?: EstadoChequeBancario) => {
      const lowerM = String(method || '').toLowerCase();
      const lowerR = String(ref || '').toLowerCase();
      const lowerC = String(concept || '').toLowerCase();
      return lowerM.includes('cheque') || lowerR.startsWith('chq') || lowerC.includes('cheque') || Boolean(explicitEstado);
    };

    const resolveCheckAndReconcile = (
      id: string,
      isCheck: boolean,
      rawConciliado?: boolean,
      rawEstadoCheque?: EstadoChequeBancario
    ): { conciliado: boolean; estadoCheque?: EstadoChequeBancario } => {
      if (!isCheck) {
        return {
          conciliado: conciliadosMap[id] ?? rawConciliado ?? true,
          estadoCheque: undefined
        };
      }
      const tracked = chequesEstado[id];
      const hasExplicitConcil = Object.prototype.hasOwnProperty.call(conciliadosMap, id);
      let estado: EstadoChequeBancario;
      if (tracked?.estado) {
        estado = tracked.estado;
      } else if (rawEstadoCheque) {
        estado = rawEstadoCheque;
      } else if (hasExplicitConcil) {
        estado = conciliadosMap[id] ? 'COBRADO' : 'EMITIDO';
      } else {
        // Todo cheque nace En Tránsito hasta confirmar cobro / liberación
        estado = 'EMITIDO';
      }
      const conciliado = estado === 'COBRADO' ? true : (estado === 'ANULADO' ? false : (hasExplicitConcil ? Boolean(conciliadosMap[id]) : false));
      return { conciliado, estadoCheque: estado };
    };

    const defBanco = bankAccounts[0]?.codigo || '';
    const defVentas = 'VENTAS';
    const defClientes = 'CLIENTES';
    const defInv = 'INVENTARIO';
    const defProveedores = 'PROVEEDORES';
    const defBancoNombre = bankAccounts.find(b => b.codigo === defBanco)?.nombre || 'Cuenta Bancaria';

    // 1. Extraer de VENTAS (Invoices)
    invoices.forEach(inv => {
      if (inv.status === 'reembolsada') return;
      if (isBankPayment(inv.paymentMethod)) {
        const assignedCode = inv.bankAccountCodigo || defBanco;
        const acct = resolveBankAccount(assignedCode, bankAccounts);
        const movId = `vta-${inv.id}`;
        const concept = `Venta s/ Factura N° ${inv.number} - Cliente: ${inv.client?.name || 'Cliente Mostrador'}`;
        const ref = inv.paymentReference || inv.number;
        const isChk = isCheckMethod(inv.paymentMethod, ref, concept);
        const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
        list.push({
          id: movId,
          cuentaBancariaId: acct?.id || assignedCode,
          codigoCuenta: acct?.codigo || assignedCode,
          nombreBanco: acct?.nombre || inv.bankAccountName || defBancoNombre,
          tipo: 'DEPOSITO',
          monto: Number(inv.netoACobrar || inv.total || 0),
          concepto: concept,
          referencia: ref,
          conciliado,
          estadoCheque,
          fecha: inv.date || new Date().toISOString(),
          moduloOrigen: 'VENTAS',
          metodoPago: inv.paymentMethod,
          moneda: inv.paidUSD && inv.paidUSD > 0 ? 'USD' : 'NIO',
          beneficiario: inv.client?.name || 'Cliente Mostrador',
          cuentaContrapartidaCodigo: defVentas,
          cuentaContrapartidaNombre: 'Ingresos por Ventas de Productos (Mercaderías)'
        });
      }

      // 1.1 Extraer abonos de facturas a crédito (CxC)
      if (inv.payments && inv.payments.length > 0) {
        inv.payments.forEach(pay => {
          if (pay.type === 'abono' && isBankPayment(pay.paymentMethod)) {
            const assignedCode = pay.bankAccountCodigo || defBanco;
            const acct = resolveBankAccount(assignedCode, bankAccounts);
            const movId = `cxc-${pay.id}`;
            const concept = `Abono de Cliente s/ Factura ${inv.number}: ${pay.notes || 'Cobro bancario'}`;
            const ref = pay.bankReference || pay.reference || 'Abono Banco';
            const isChk = isCheckMethod(pay.paymentMethod, ref, concept);
            const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
            list.push({
              id: movId,
              cuentaBancariaId: acct?.id || assignedCode,
              codigoCuenta: acct?.codigo || assignedCode,
              nombreBanco: acct?.nombre || pay.bankAccountName || defBancoNombre,
              tipo: 'DEPOSITO',
              monto: Number(pay.amount || 0),
              concepto: concept,
              referencia: ref,
              conciliado,
              estadoCheque,
              fecha: pay.date || inv.date,
              moduloOrigen: 'COBROS_CXC',
              metodoPago: pay.paymentMethod,
              moneda: 'NIO',
              beneficiario: inv.client?.name || 'Cliente',
              cuentaContrapartidaCodigo: defClientes,
              cuentaContrapartidaNombre: 'Clientes (Cuentas por Cobrar Comerciales)'
            });
          }
        });
      }
    });

    // 2. Extraer de COMPRAS (Purchases)
    purchases.forEach(pur => {
      if (pur.status === 'anulada') return;
      if (pur.paymentStatus === 'pagado' && isBankPayment(pur.paymentMethod)) {
        const assignedCode = pur.bankAccountCodigo || defBanco;
        const acct = resolveBankAccount(assignedCode, bankAccounts);
        const movId = `pur-${pur.id}`;
        const concept = `Pago Compra s/ Factura N° ${pur.number} - Proveedor: ${pur.supplier?.name || 'Proveedor'}`;
        const ref = pur.paymentReference || pur.number;
        const isChk = isCheckMethod(pur.paymentMethod, ref, concept);
        const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
        list.push({
          id: movId,
          cuentaBancariaId: acct?.id || assignedCode,
          codigoCuenta: acct?.codigo || assignedCode,
          nombreBanco: acct?.nombre || pur.bankAccountName || defBancoNombre,
          tipo: 'RETIRO',
          monto: Number(pur.netoAPagar || pur.total || 0),
          concepto: concept,
          referencia: ref,
          conciliado,
          estadoCheque,
          fecha: pur.date || new Date().toISOString(),
          moduloOrigen: 'COMPRAS',
          metodoPago: pur.paymentMethod,
          moneda: 'NIO',
          beneficiario: pur.supplier?.name || 'Proveedor',
          cuentaContrapartidaCodigo: defInv,
          cuentaContrapartidaNombre: 'Mercadería General y Existencias en Almacén'
        });
      }

      // 2.1 Extraer abonos de compras a crédito (CxP)
      if (pur.payments && pur.payments.length > 0) {
        pur.payments.forEach(pay => {
          if (pay.type === 'abono' && isBankPayment(pay.paymentMethod)) {
            const assignedCode = pay.bankAccountCodigo || defBanco;
            const acct = resolveBankAccount(assignedCode, bankAccounts);
            const movId = `cxp-${pay.id}`;
            const concept = `Pago a Proveedor s/ Factura ${pur.number}: ${pay.notes || 'Desembolso bancario'}`;
            const ref = pay.reference || 'Pago Banco';
            const isChk = isCheckMethod(pay.paymentMethod, ref, concept);
            const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
            list.push({
              id: movId,
              cuentaBancariaId: acct?.id || assignedCode,
              codigoCuenta: acct?.codigo || assignedCode,
              nombreBanco: acct?.nombre || pay.bankAccountName || defBancoNombre,
              tipo: 'RETIRO',
              monto: Number(pay.amount || 0),
              concepto: concept,
              referencia: ref,
              conciliado,
              estadoCheque,
              fecha: pay.date || pur.date,
              moduloOrigen: 'PAGOS_CXP',
              metodoPago: pay.paymentMethod,
              moneda: 'NIO',
              beneficiario: pur.supplier?.name || 'Proveedor',
              cuentaContrapartidaCodigo: defProveedores,
              cuentaContrapartidaNombre: 'Proveedores Nacionales (CxP Compras)'
            });
          }
        });
      }
    });

    // 3. Extraer de GASTOS OPERATIVOS (erp_gastos)
    gastos.forEach(g => {
      const estadoNorm = String(g.estado || '').trim().toUpperCase();
      if (estadoNorm === 'ANULADO') return;
      if (Array.isArray(g.pagos) && g.pagos.length > 0) {
        g.pagos.forEach((p) => {
          if (!p || Number(p.monto || 0) <= 0) return;
          if (p.origenFondos !== 'BANCO' && !isBankPayment(p.metodoPago)) return;
          const bankCode = p.cuentaBancariaId || p.cajaBanco;
          const assignedCode = (bankCode && bankAccounts.some(b => b.codigo === bankCode)) ? bankCode : defBanco;
          const acct = resolveBankAccount(assignedCode, bankAccounts);
          const movId = `gasto-${g.id}-pago-${p.id}`;
          const concept = `Abono Gasto Operativo: ${g.concepto} (${g.categoria || 'Gasto General'})`;
          const ref = p.referencia || g.numeroComprobante || g.codigo;
          const isChk = isCheckMethod(p.metodoPago, ref, concept);
          const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
          list.push({
            id: movId,
            cuentaBancariaId: acct?.id || assignedCode,
            codigoCuenta: acct?.codigo || assignedCode,
            nombreBanco: acct?.nombre || defBancoNombre,
            tipo: 'RETIRO',
            monto: Number(p.monto || 0),
            concepto: concept,
            referencia: ref,
            conciliado,
            estadoCheque,
            fecha: p.fecha || g.fecha || new Date().toISOString(),
            moduloOrigen: 'GASTOS',
            metodoPago: p.metodoPago,
            moneda: g.moneda || 'NIO',
            beneficiario: g.proveedor || g.centroCostoNombre || 'Gasto Operativo',
            cuentaContrapartidaCodigo: (g as any).cuentaContableCodigo || g.cuentaContable || '6101-08-0005',
            cuentaContrapartidaNombre: 'Gastos Operativos y Administración'
          });
        });
        return;
      }
      if (estadoNorm === 'PAGADO' && isBankPayment(g.metodoPago)) {
        const assignedCode = (g.cajaBanco && bankAccounts.some(b => b.codigo === g.cajaBanco)) ? g.cajaBanco : defBanco;
        const acct = resolveBankAccount(assignedCode, bankAccounts);
        const movId = `gasto-${g.id}`;
        const concept = `Gasto Operativo: ${g.concepto} (${g.categoria || 'Gasto General'})`;
        const ref = g.referenciaPago || g.numeroComprobante || g.codigo;
        const isChk = isCheckMethod(g.metodoPago, ref, concept);
        const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk);
        list.push({
          id: movId,
          cuentaBancariaId: acct?.id || assignedCode,
          codigoCuenta: acct?.codigo || assignedCode,
          nombreBanco: acct?.nombre || defBancoNombre,
          tipo: 'RETIRO',
          monto: Number(g.total || g.monto || 0),
          concepto: concept,
          referencia: ref,
          conciliado,
          estadoCheque,
          fecha: g.fechaPago || g.fecha || new Date().toISOString(),
          moduloOrigen: 'GASTOS',
          metodoPago: g.metodoPago,
          moneda: g.moneda || 'NIO',
          beneficiario: g.proveedor || g.centroCostoNombre || 'Gasto Operativo',
          cuentaContrapartidaCodigo: (g as any).cuentaContableCodigo || g.cuentaContable || '6101-08-0005',
          cuentaContrapartidaNombre: 'Gastos Operativos y Administración'
        });
      }
    });

    // 4. Extraer movimientos manuales de tesorería (deduplicados)
    dedupeBankMovements(manualMovimientos).forEach(m => {
      const acct = resolveBankAccount(m.codigoCuenta || '', bankAccounts);
      const movId = String(m.id);
      const isChk = isCheckMethod(m.metodoPago, m.referencia, m.concepto, m.estadoCheque);
      const { conciliado, estadoCheque } = resolveCheckAndReconcile(movId, isChk, m.conciliado, m.estadoCheque);
      list.push({
        ...m,
        conciliado,
        estadoCheque,
        nombreBanco: acct?.nombre || m.nombreBanco || 'Cuenta Bancaria',
        beneficiario: m.beneficiario || (m.tipo === 'TRANSFERENCIA'
          ? (m.nombreBancoDestino || m.codigoCuentaDestino || 'Cuenta Destino')
          : (m.cuentaContrapartidaNombre || '—'))
      });
    });

    const dedupedAll = dedupeBankMovements(list);

    // Ordenar cronológicamente (más recientes primero)
    dedupedAll.sort((a, b) => parseBankDate(b.fecha).getTime() - parseBankDate(a.fecha).getTime());

    return dedupedAll;
  }, [invoices, purchases, gastos, manualMovimientos, bankAccounts, conciliadosMap, chequesEstado]);

  // Calculate live balances per bank account
  const accountBalances = useMemo(() => {
    const balances: Record<string, { saldo: number; ingresos: number; egresos: number; totalMovs: number }> = {};

    allBankAccounts.forEach(b => {
      balances[b.codigo] = { saldo: 0, ingresos: 0, egresos: 0, totalMovs: 0 };
    });

    allExtractedMovements.forEach(m => {
      if (m.estadoCheque === 'ANULADO') return;
      const code = String(m.codigoCuenta || '').trim();
      const amount = Number(m.monto || 0);

      if (balances[code]) {
        balances[code].totalMovs += 1;
        if (m.tipo === 'DEPOSITO') {
          balances[code].saldo += amount;
          balances[code].ingresos += amount;
        } else if (m.tipo === 'RETIRO') {
          balances[code].saldo -= amount;
          balances[code].egresos += amount;
        } else if (m.tipo === 'TRANSFERENCIA') {
          balances[code].saldo -= amount;
          balances[code].egresos += amount;
        }
      }

      // Si fue transferencia entre bancos, el destino recibe DEPOSITO (convirtiendo con montoDestino o tasaCambioAplicada)
      if (m.tipo === 'TRANSFERENCIA' && (m as any).codigoCuentaDestino) {
        const destCode = String((m as any).codigoCuentaDestino).trim();
        if (balances[destCode]) {
          const originAcc = allBankAccounts.find(b => b.codigo === code || String(b.id) === String(m.cuentaBancariaId));
          const destAcc = allBankAccounts.find(b => b.codigo === destCode);
          const originCurr = String(m.moneda || originAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
          const destCurr = String(destAcc?.moneda || originCurr).toUpperCase() === 'USD' ? 'USD' : 'NIO';
          const safeRate = m.tasaCambioAplicada && m.tasaCambioAplicada > 0
            ? m.tasaCambioAplicada
            : (exchangeRate > 0 ? exchangeRate : 36.6243);
          let destAmount = amount;
          if (originCurr !== destCurr) {
            if (m.montoDestino && Number(m.montoDestino) > 0) {
              destAmount = Number(Number(m.montoDestino).toFixed(2));
            } else if (originCurr === 'NIO' && destCurr === 'USD') {
              destAmount = Number((amount / safeRate).toFixed(2));
            } else if (originCurr === 'USD' && destCurr === 'NIO') {
              destAmount = Number((amount * safeRate).toFixed(2));
            }
          }
          balances[destCode].totalMovs += 1;
          balances[destCode].saldo += destAmount;
          balances[destCode].ingresos += destAmount;
        }
      }
    });

    return balances;
  }, [allBankAccounts, allExtractedMovements, exchangeRate]);

  // Saldo acumulado (saldo corrido) cronológico por cuenta para cada movimiento
  const runningBalancesByMovId = useMemo(() => {
    const runningByAccount: Record<string, number> = {};
    allBankAccounts.forEach((b) => {
      runningByAccount[b.codigo] = 0;
    });

    const chronological = [...allExtractedMovements].sort((a, b) => {
      const diff = parseBankDate(a.fecha).getTime() - parseBankDate(b.fecha).getTime();
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });

    const map: Record<string, { originBalance: number; destBalance?: number }> = {};
    const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;

    chronological.forEach((m) => {
      const code = String(m.codigoCuenta || '').trim();
      const amount = Number(m.monto || 0);
      if (!(code in runningByAccount)) runningByAccount[code] = 0;

      if (m.estadoCheque === 'ANULADO') {
        map[String(m.id)] = { originBalance: runningByAccount[code] };
        return;
      }

      if (m.tipo === 'DEPOSITO') {
        runningByAccount[code] = Number((runningByAccount[code] + amount).toFixed(2));
      } else {
        runningByAccount[code] = Number((runningByAccount[code] - amount).toFixed(2));
      }

      let destBal: number | undefined;
      if (m.tipo === 'TRANSFERENCIA' && m.codigoCuentaDestino) {
        const destCode = String(m.codigoCuentaDestino).trim();
        if (!(destCode in runningByAccount)) runningByAccount[destCode] = 0;
        const originAcc = allBankAccounts.find(b => b.codigo === code || String(b.id) === String(m.cuentaBancariaId));
        const destAcc = allBankAccounts.find(b => b.codigo === destCode);
        const originCurr = String(m.moneda || originAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const destCurr = String(destAcc?.moneda || originCurr).toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const effRate = m.tasaCambioAplicada && m.tasaCambioAplicada > 0 ? m.tasaCambioAplicada : safeRate;
        let destAmount = amount;
        if (originCurr !== destCurr) {
          if (m.montoDestino && Number(m.montoDestino) > 0) {
            destAmount = Number(Number(m.montoDestino).toFixed(2));
          } else if (originCurr === 'NIO' && destCurr === 'USD') {
            destAmount = Number((amount / effRate).toFixed(2));
          } else if (originCurr === 'USD' && destCurr === 'NIO') {
            destAmount = Number((amount * effRate).toFixed(2));
          }
        }
        runningByAccount[destCode] = Number((runningByAccount[destCode] + destAmount).toFixed(2));
        destBal = runningByAccount[destCode];
      }

      map[String(m.id)] = {
        originBalance: runningByAccount[code],
        destBalance: destBal
      };
    });

    return map;
  }, [allBankAccounts, allExtractedMovements, exchangeRate]);

  // Cantidad de cheques actualmente en tránsito (EMITIDO)
  const checksInTransitCount = useMemo(() => {
    return allExtractedMovements.filter((m) => {
      const method = String(m.metodoPago || '').toLowerCase();
      const ref = String(m.referencia || '').toLowerCase();
      const concept = String(m.concepto || '').toLowerCase();
      const isCheck = method.includes('cheque') || ref.startsWith('chq') || concept.includes('cheque') || Boolean(m.estadoCheque);
      if (!isCheck) return false;
      const tracked = chequesEstado[String(m.id)];
      const status = tracked?.estado || m.estadoCheque || (m.conciliado ? 'COBRADO' : 'EMITIDO');
      return status === 'EMITIDO';
    }).length;
  }, [allExtractedMovements, chequesEstado]);

  // Overall KPIs
  const overallKPIs = useMemo(() => {
    let totalNIO = 0;
    let totalUSD = 0;
    let sumIngresosNIO = 0;
    let sumEgresosNIO = 0;

    bankAccounts.forEach(b => {
      const bData = accountBalances[b.codigo] || { saldo: 0, ingresos: 0, egresos: 0 };
      if (b.moneda === 'USD') {
        totalUSD += bData.saldo;
      } else {
        totalNIO += bData.saldo;
        sumIngresosNIO += bData.ingresos;
        sumEgresosNIO += bData.egresos;
      }
    });

    const conciliadosCount = allExtractedMovements.filter(m => m.conciliado).length;
    const conciliacionPercent = allExtractedMovements.length > 0
      ? Math.round((conciliadosCount / allExtractedMovements.length) * 100)
      : 100;

    return {
      totalNIO,
      totalUSD,
      sumIngresosNIO,
      sumEgresosNIO,
      totalMovimientos: allExtractedMovements.length,
      conciliadosCount,
      conciliacionPercent
    };
  }, [bankAccounts, accountBalances, allExtractedMovements]);

  // Filtered movements for table display
  const filteredMovements = useMemo(() => {
    return allExtractedMovements.filter(m => {
      // Filter by Account
      if (selectedAccountFilter !== 'TODAS') {
        const matchOrigin = String(m.codigoCuenta).trim() === selectedAccountFilter;
        const matchDest = (m as any).codigoCuentaDestino && String((m as any).codigoCuentaDestino).trim() === selectedAccountFilter;
        if (!matchOrigin && !matchDest) return false;
      }

      // Filter by Currency (Córdobas / Dólares)
      if (accountCurrencyFilter !== 'TODAS') {
        const matchedAcc = allBankAccounts.find(
          (b) => b.codigo === m.codigoCuenta || String(b.id) === String(m.cuentaBancariaId)
        );
        const movCurrency = String(m.moneda || matchedAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
        if (movCurrency !== accountCurrencyFilter) return false;
      }

      // Filter by Type
      if (filterTipo !== 'TODOS' && m.tipo !== filterTipo) return false;

      // Filter by Module
      const resolvedModulo = (!m.moduloOrigen || String(m.moduloOrigen).trim().toUpperCase() === 'TESORERIA')
        ? 'BANCOS'
        : String(m.moduloOrigen).trim().toUpperCase();
      if (filterModulo !== 'TODOS') {
        if (filterModulo === 'VENTAS' && resolvedModulo !== 'VENTAS') return false;
        if (filterModulo === 'COMPRAS' && resolvedModulo !== 'COMPRAS') return false;
        if (filterModulo === 'GASTOS' && resolvedModulo !== 'GASTOS') return false;
        if (filterModulo === 'COBROS' && resolvedModulo !== 'COBROS_CXC') return false;
        if (filterModulo === 'PAGOS' && resolvedModulo !== 'PAGOS_CXP') return false;
        if (filterModulo === 'BANCOS' && resolvedModulo !== 'BANCOS') return false;
        if (filterModulo === 'AJUSTES' && !m.subtipoBancario) return false;
      }

      // Filter by Date Range (Desde / Hasta)
      if (filterDateFrom || filterDateTo) {
        const dt = parseBankDate(m.fecha);
        if (!isNaN(dt.getTime())) {
          const y = dt.getFullYear();
          const mo = String(dt.getMonth() + 1).padStart(2, '0');
          const da = String(dt.getDate()).padStart(2, '0');
          const localDateKey = `${y}-${mo}-${da}`;
          if (filterDateFrom && localDateKey < filterDateFrom) return false;
          if (filterDateTo && localDateKey > filterDateTo) return false;
        }
      }

      // Filter by Search Query
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const inConcepto = (m.concepto || '').toLowerCase().includes(q);
        const inRef = (m.referencia || '').toLowerCase().includes(q);
        const inBanco = (m.nombreBanco || '').toLowerCase().includes(q);
        const inCodigo = (m.codigoCuenta || '').toLowerCase().includes(q);
        const inBeneficiario = (m.beneficiario || '').toLowerCase().includes(q);
        const inMonto = String(m.monto).includes(q);
        const inModulo = resolvedModulo.toLowerCase().includes(q);
        const inMetodo = resolveBankMethodMeta(m).label.toLowerCase().includes(q);
        if (!inConcepto && !inRef && !inBanco && !inCodigo && !inBeneficiario && !inMonto && !inModulo && !inMetodo) return false;
      }

      return true;
    });
  }, [allExtractedMovements, allBankAccounts, selectedAccountFilter, accountCurrencyFilter, filterTipo, filterModulo, filterDateFrom, filterDateTo, searchTerm]);

  const applyDatePreset = (preset: 'THIS_MONTH' | 'LAST_30' | 'CLEAR') => {
    const now = new Date();
    const toIso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'CLEAR') {
      setFilterDateFrom('');
      setFilterDateTo('');
      return;
    }
    if (preset === 'THIS_MONTH') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      setFilterDateFrom(toIso(firstDay));
      setFilterDateTo(toIso(now));
      return;
    }
    const thirtyDaysAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    setFilterDateFrom(toIso(thirtyDaysAgo));
    setFilterDateTo(toIso(now));
  };

  const handleAccountCurrencyFilterChange = (nextCurrency: 'TODAS' | 'NIO' | 'USD') => {
    setAccountCurrencyFilter(nextCurrency);
    if (nextCurrency !== 'TODAS' && selectedAccountFilter !== 'TODAS') {
      const currentAcc = allBankAccounts.find(b => b.codigo === selectedAccountFilter);
      const currentCurr = String(currentAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
      if (currentCurr !== nextCurrency) {
        setSelectedAccountFilter('TODAS');
      }
    }
  };

  // En Cuota Fija simplificada no hay partidas dobles por catálogo de cuentas
  const getAsientoForMovement = (_mov: MovimientoBanco): AsientoContable | undefined => {
    return undefined;
  };

  const syncConciliadosToServer = (map: Record<string, boolean>) => {
    fetch('/api/bancos/conciliados', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ map })
    }).catch(() => {});
  };

  // Verificar si el período seleccionado en conciliación ya está cerrado para la cuenta actual
  const activeClosedReconciliation = useMemo(() => {
    const targetCode = reconciliationAccount || bankAccounts[0]?.codigo || '';
    if (!targetCode || !reconciliationPeriod) return null;
    return conciliacionesCerradas.find(
      (c) => c.cuentaCodigo === targetCode && c.periodo === reconciliationPeriod
    ) || null;
  }, [conciliacionesCerradas, reconciliationAccount, bankAccounts, reconciliationPeriod]);

  const isMovementInClosedReconciliation = (mov: MovimientoBanco): boolean => {
    const code = String(mov.codigoCuenta || '').trim();
    const dt = parseBankDate(mov.fecha);
    if (isNaN(dt.getTime())) return false;
    const movPeriod = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return conciliacionesCerradas.some(
      (c) => c.cuentaCodigo === code && c.periodo === movPeriod
    );
  };

  // Toggle Reconciled Status
  const handleToggleConciliado = (movId: string | number) => {
    if (!canConciliar) return;
    const key = String(movId);
    const targetMov = allExtractedMovements.find(m => String(m.id) === key);
    if (targetMov && isMovementInClosedReconciliation(targetMov)) {
      setErrorMsg('Este movimiento pertenece a un período mensual ya cerrado en conciliación y no puede modificarse.');
      setTimeout(() => setErrorMsg(''), 5000);
      return;
    }
    const currentVerified = targetMov ? Boolean(targetMov.conciliado) : (conciliadosMap[key] ?? true);
    const nextVerified = !currentVerified;

    setConciliadosMap(prev => {
      const updated = { ...prev, [key]: nextVerified };
      try {
        localStorage.setItem('erp_bancos_conciliados', JSON.stringify(updated));
      } catch {}
      syncConciliadosToServer(updated);
      return updated;
    });

    // Si es un cheque (no anulado), mantener sincronizado su estado en Cheques en Tránsito
    if (targetMov?.estadoCheque && targetMov.estadoCheque !== 'ANULADO') {
      const nextEstado: EstadoChequeBancario = nextVerified ? 'COBRADO' : 'EMITIDO';
      const fechaCobro = nextVerified ? new Date().toISOString().slice(0, 10) : undefined;
      const meta: ChequeTrackingMeta = {
        movId: key,
        estado: nextEstado,
        fechaCobro,
        actualizadoEn: new Date().toISOString()
      };
      setChequesEstado(prev => {
        const next = { ...prev, [key]: meta };
        try { localStorage.setItem('erp_bancos_estados_cheques', JSON.stringify(next)); } catch {}
        return next;
      });
      fetch(`/api/bancos/cheques/${encodeURIComponent(key)}/estado`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ estado: nextEstado, fechaCobro })
      }).catch(() => {});
    }
  };

  // Marcar o desmarcar todos los movimientos de conciliación visibles
  const handleConciliarTodos = (movIds: (string | number)[], status: boolean) => {
    if (!canConciliar) return;
    if (activeClosedReconciliation) {
      setErrorMsg(`El período ${activeClosedReconciliation.periodo} ya se encuentra cerrado para esta cuenta.`);
      setTimeout(() => setErrorMsg(''), 5000);
      return;
    }
    setConciliadosMap(prev => {
      const updated = { ...prev };
      movIds.forEach(id => {
        updated[String(id)] = status;
      });
      try {
        localStorage.setItem('erp_bancos_conciliados', JSON.stringify(updated));
      } catch {}
      syncConciliadosToServer(updated);
      return updated;
    });

    // Sincronizar también cheques visibles al verificar o desmarcar en lote
    const nextEstado: EstadoChequeBancario = status ? 'COBRADO' : 'EMITIDO';
    const fechaCobro = status ? new Date().toISOString().slice(0, 10) : undefined;
    const checkKeys: string[] = [];
    movIds.forEach(id => {
      const key = String(id);
      const mov = allExtractedMovements.find(m => String(m.id) === key);
      if (mov?.estadoCheque && mov.estadoCheque !== 'ANULADO') {
        checkKeys.push(key);
      }
    });
    if (checkKeys.length > 0) {
      setChequesEstado(prev => {
        const next = { ...prev };
        checkKeys.forEach(key => {
          next[key] = {
            movId: key,
            estado: nextEstado,
            fechaCobro,
            actualizadoEn: new Date().toISOString()
          };
          fetch(`/api/bancos/cheques/${encodeURIComponent(key)}/estado`, {
            method: 'PUT',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ estado: nextEstado, fechaCobro })
          }).catch(() => {});
        });
        try { localStorage.setItem('erp_bancos_estados_cheques', JSON.stringify(next)); } catch {}
        return next;
      });
    }
  };

  // Movimientos correspondientes a la cuenta bancaria y período/corte seleccionado para conciliación
  const reconciliationMovements = useMemo(() => {
    return allExtractedMovements.filter(m => {
      if (m.estadoCheque === 'ANULADO') return false;
      // Filtrar por cuenta bancaria
      if (reconciliationAccount && reconciliationAccount !== 'TODAS' && m.codigoCuenta !== reconciliationAccount) {
        return false;
      }
      // Filtrar hasta la fecha de corte del período seleccionado
      if (reconciliationCutoffDate) {
        const dt = parseBankDate(m.fecha);
        if (!isNaN(dt.getTime())) {
          const localKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
          if (localKey > reconciliationCutoffDate) return false;
        }
      }
      // Filtrar por estado de conciliación
      if (reconciliationFilterStatus === 'PENDIENTES') return !m.conciliado;
      if (reconciliationFilterStatus === 'CONCILIADOS') return !!m.conciliado;
      return true;
    });
  }, [allExtractedMovements, reconciliationAccount, reconciliationCutoffDate, reconciliationFilterStatus]);

  // Cálculos de cuadratura contable para la conciliación bancaria
  const reconciliationSummary = useMemo(() => {
    const acc = bankAccounts.find(b => b.codigo === reconciliationAccount) || bankAccounts[0];
    const targetCode = acc?.codigo || accountingEngine.getConfiguredAccountCode('bancos', '');
    const currency = acc?.moneda || 'NIO';
    const currencySymbol = currency === 'USD' ? '$' : 'C$';

    // Movimientos de esta cuenta bancaria hasta la fecha de corte
    const accountMovs = allExtractedMovements.filter(m => {
      if (m.estadoCheque === 'ANULADO') return false;
      if (m.codigoCuenta !== targetCode) return false;
      if (reconciliationCutoffDate) {
        const dt = parseBankDate(m.fecha);
        if (!isNaN(dt.getTime())) {
          const localKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
          if (localKey > reconciliationCutoffDate) return false;
        }
      }
      return true;
    });

    // Saldo en libros al corte (considerando transferencias recibidas hasta el corte)
    const safeRate = exchangeRate > 0 ? exchangeRate : 36.6243;
    let saldoLibros = 0;
    allExtractedMovements.forEach((m) => {
      if (m.estadoCheque === 'ANULADO') return;
      if (reconciliationCutoffDate) {
        const dt = parseBankDate(m.fecha);
        if (!isNaN(dt.getTime())) {
          const localKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
          if (localKey > reconciliationCutoffDate) return;
        }
      }
      const amt = Number(m.monto || 0);
      if (m.codigoCuenta === targetCode) {
        if (m.tipo === 'DEPOSITO') saldoLibros += amt;
        else saldoLibros -= amt;
      }
      if (m.tipo === 'TRANSFERENCIA' && m.codigoCuentaDestino === targetCode) {
        const originAcc = allBankAccounts.find(b => b.codigo === m.codigoCuenta || String(b.id) === String(m.cuentaBancariaId));
        const originCurr = String(m.moneda || originAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const destCurr = String(currency).toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const effRate = m.tasaCambioAplicada && m.tasaCambioAplicada > 0 ? m.tasaCambioAplicada : safeRate;
        let destAmt = amt;
        if (originCurr !== destCurr) {
          if (m.montoDestino && Number(m.montoDestino) > 0) destAmt = Number(Number(m.montoDestino).toFixed(2));
          else if (originCurr === 'NIO' && destCurr === 'USD') destAmt = Number((amt / effRate).toFixed(2));
          else if (originCurr === 'USD' && destCurr === 'NIO') destAmt = Number((amt * effRate).toFixed(2));
        }
        saldoLibros += destAmt;
      }
    });
    saldoLibros = Number(saldoLibros.toFixed(2));

    const totalMovsCount = accountMovs.length;
    const conciliadosCount = accountMovs.filter(m => m.conciliado).length;
    const pendientesCount = totalMovsCount - conciliadosCount;

    // Depósitos / Ingresos en tránsito (registrados en libros pero aún pendientes en extracto)
    const depositosEnTransitoMovs = accountMovs.filter(m => !m.conciliado && m.tipo === 'DEPOSITO');
    const ingresosEnTransito = depositosEnTransitoMovs.reduce((sum, m) => sum + Number(m.monto || 0), 0);

    // Cheques / Retiros flotantes (egresos en libros pendientes de débito en extracto bancario)
    const egresosEnTransitoMovs = accountMovs.filter(m => !m.conciliado && (m.tipo === 'RETIRO' || m.tipo === 'TRANSFERENCIA'));
    const egresosEnTransito = egresosEnTransitoMovs.reduce((sum, m) => sum + Number(m.monto || 0), 0);

    // Saldo del extracto ingresado por el usuario
    const saldoExtractoNum = parseFloat(reconciliationExtractBalance) || 0;

    // Fórmula estándar de Conciliación Bancaria:
    // Saldo según Banco + Depósitos en Tránsito - Cheques/Egresos en Tránsito = Saldo en Libros
    const saldoAjustadoExtracto = saldoExtractoNum + ingresosEnTransito - egresosEnTransito;
    const diferencia = parseFloat((saldoLibros - saldoAjustadoExtracto).toFixed(2));
    const estaCuadrado = Math.abs(diferencia) < 0.01;

    return {
      account: acc,
      currency,
      currencySymbol,
      saldoLibros,
      totalMovsCount,
      conciliadosCount,
      pendientesCount,
      ingresosEnTransito,
      egresosEnTransito,
      pendientesDepositosCount: depositosEnTransitoMovs.length,
      pendientesEgresosCount: egresosEnTransitoMovs.length,
      saldoExtractoNum,
      saldoAjustadoExtracto,
      diferencia,
      estaCuadrado,
      movimientosIds: accountMovs.map(m => String(m.id))
    };
  }, [bankAccounts, allBankAccounts, reconciliationAccount, reconciliationCutoffDate, allExtractedMovements, reconciliationExtractBalance, exchangeRate]);

  // Bank Account Management Handlers (Create / Edit / Delete)
  const handleOpenCreateAccount = (notice = '') => {
    if (!canGestionarCuentas) return;
    setEditingAccount(null);
    setAccountDrawerNotice(notice);
    setAccBanco('');
    setAccNumeroCuenta('');
    setAccTipoCuenta('Cuenta Corriente');
    setAccMoneda('NIO');
    setAccTitular('');
    setAccSaldoInicial('');
    setAccEstado('Activa');
    setAccError('');
    setShowAccountDrawer(true);
  };

  const handleOpenEditAccount = (acc: OperationalBankAccountOption) => {
    if (!canGestionarCuentas) return;
    setEditingAccount(acc);
    setAccountDrawerNotice('');
    setAccBanco(acc.banco || '');
    setAccNumeroCuenta(acc.numeroCuenta || '');
    setAccTipoCuenta(acc.tipoCuenta || 'Cuenta Corriente');
    setAccMoneda(acc.moneda === 'USD' ? 'USD' : 'NIO');
    setAccTitular(acc.titular || '');
    setAccSaldoInicial('');
    setAccEstado(String(acc.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa');
    setAccError('');
    setShowAccountDrawer(true);
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGestionarCuentas) {
      setAccError('No tiene permiso para gestionar cuentas bancarias.');
      return;
    }

    const bancoClean = accBanco.trim();
    const numClean = accNumeroCuenta.trim();
    const tipoClean = accTipoCuenta.trim() || 'Cuenta Corriente';
    const titularClean = accTitular.trim();
    const saldoIni = accSaldoInicial.trim() === '' ? 0 : Number(accSaldoInicial);

    if (bancoClean.length < 2) {
      setAccError('Ingrese el nombre del banco o institución financiera.');
      return;
    }
    if (numClean.length < 2) {
      setAccError('Ingrese el número de cuenta bancaria.');
      return;
    }
    if (!editingAccount && (!Number.isFinite(saldoIni) || saldoIni < 0)) {
      setAccError('El saldo inicial de apertura debe ser un monto mayor o igual a cero.');
      return;
    }

    const duplicate = allBankAccounts.some(
      (b) =>
        b.id !== editingAccount?.id &&
        b.banco.trim().toLowerCase() === bancoClean.toLowerCase() &&
        b.numeroCuenta.trim().toLowerCase() === numClean.toLowerCase()
    );
    if (duplicate) {
      setAccError('Ya existe una cuenta registrada con el mismo banco y número de cuenta.');
      return;
    }

    setAccSaving(true);
    setAccError('');

    try {
      const targetId = editingAccount?.id || `cta-${Date.now()}`;
      const estadoFinal: 'Activa' | 'Inactiva' = editingAccount ? accEstado : 'Activa';
      const displayName = `${bancoClean} — ${numClean} (${accMoneda})`;

      const payload = {
        id: targetId,
        codigo: targetId,
        banco: bancoClean,
        nombre: displayName,
        numeroCuenta: numClean,
        tipoCuenta: tipoClean,
        titular: titularClean,
        moneda: accMoneda,
        estado: estadoFinal,
        saldoInicial: editingAccount ? undefined : Math.round(saldoIni * 100) / 100
      };

      let savedAccount: OperationalBankAccountOption = {
        id: targetId,
        codigo: targetId,
        banco: bancoClean,
        nombre: displayName,
        numeroCuenta: numClean,
        tipoCuenta: tipoClean,
        titular: titularClean,
        moneda: accMoneda,
        estado: estadoFinal,
        saldo: editingAccount ? editingAccount.saldo : Math.round(saldoIni * 100) / 100
      };

      try {
        const res = await fetch(
          editingAccount ? `/api/bancos/cuentas/${encodeURIComponent(targetId)}` : '/api/bancos/cuentas',
          {
            method: editingAccount ? 'PUT' : 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload)
          }
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Error HTTP ${res.status} al guardar la cuenta bancaria.`);
        }
        const data = await res.json().catch(() => null);
        if (data?.cuenta?.id) {
          savedAccount = {
            ...savedAccount,
            id: String(data.cuenta.id),
            codigo: String(data.cuenta.codigo || data.cuenta.id),
            nombre: String(data.cuenta.nombre || displayName)
          };
        }
      } catch (apiErr: any) {
        if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      const updatedAccounts = editingAccount
        ? allBankAccounts.map(a => (a.id === editingAccount.id ? savedAccount : a))
        : [...allBankAccounts, savedAccount];

      saveStoredBankAccounts(updatedAccounts);
      setAllBankAccounts(updatedAccounts);

      // Si es una cuenta nueva con saldo inicial > 0, registrar depósito de apertura
      // primero en servidor y luego en Contabilidad para evitar asientos huérfanos si falla el backend.
      if (!editingAccount && saldoIni > 0) {
        const numOpening = Math.round(saldoIni * 100) / 100;
        const openMovId = `bm-open-${Date.now()}`;
        const openDateIso = new Date().toISOString();
        const openConcept = `Saldo inicial de apertura — ${savedAccount.banco} ${savedAccount.numeroCuenta}`;
        const openRef = 'APERTURA';

        let confirmedOpenId = openMovId;
        let openingRejectedByServer = false;
        try {
          const openRes = await fetch('/api/bancos/movimiento', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              id: openMovId,
              cuentaBancariaId: savedAccount.id,
              codigoCuenta: savedAccount.codigo,
              nombreBanco: savedAccount.nombre,
              origenDineroTipo: 'APORTE_CAPITAL',
              tipo: 'DEPOSITO',
              monto: numOpening,
              moneda: savedAccount.moneda,
              concepto: openConcept,
              referencia: openRef,
              beneficiario: 'Saldo inicial / Aporte de Capital',
              moduloOrigen: 'BANCOS',
              metodoPago: 'Apertura',
              cuentaContrapartidaCodigo: 'CAPITAL',
              cuentaContrapartidaNombre: 'Saldo inicial / Aporte de Capital',
              fecha: openDateIso
            })
          });
          if (!openRes.ok) {
            openingRejectedByServer = true;
          } else {
            const openData = await openRes.json().catch(() => null);
            if (openData?.movimiento?.id) confirmedOpenId = String(openData.movimiento.id);
          }
        } catch {}

        if (!openingRejectedByServer) {
        const createdAsiento = accountingEngine.autoAccountBankMovement({
          id: confirmedOpenId,
          tipo: 'DEPOSITO',
          monto: numOpening,
          concepto: openConcept,
          referencia: openRef,
          codigoCuenta: savedAccount.codigo,
          bancoNombre: savedAccount.nombre,
          cuentaContrapartidaCodigo: 'CAPITAL',
          cuentaContrapartidaNombre: 'Saldo inicial / Aporte de Capital',
          fecha: openDateIso,
          creadoPor: 'TESORERIA_BANCOS',
          moneda: savedAccount.moneda
        });

        const openingMov: MovimientoBanco = {
          id: confirmedOpenId,
          cuentaBancariaId: savedAccount.id,
          codigoCuenta: savedAccount.codigo,
          nombreBanco: savedAccount.nombre,
          tipo: 'DEPOSITO',
          monto: numOpening,
          concepto: openConcept,
          referencia: openRef,
          conciliado: true,
          fecha: openDateIso,
          moduloOrigen: 'BANCOS',
          metodoPago: 'Apertura',
          moneda: savedAccount.moneda,
          asientoId: createdAsiento?.id,
          numeroAsiento: createdAsiento?.numeroAsiento,
          cuentaContrapartidaCodigo: 'CAPITAL',
          cuentaContrapartidaNombre: 'Saldo inicial / Aporte de Capital',
          origenDineroTipo: 'APORTE_CAPITAL'
        };

        setManualMovimientos(prev => {
          const next = dedupeBankMovements([openingMov, ...prev]);
          try {
            localStorage.setItem('erp_bancos_movimientos_manuales', JSON.stringify(next));
          } catch {}
          return next;
        });
        }
      }

      setShowAccountDrawer(false);
      setEditingAccount(null);
      setAccountDrawerNotice('');
      setSuccessMsg(
        editingAccount
          ? `Cuenta bancaria "${savedAccount.banco} — ${savedAccount.numeroCuenta}" actualizada.`
          : `Cuenta bancaria "${savedAccount.banco} — ${savedAccount.numeroCuenta}" creada y disponible en todo el sistema.`
      );
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err: any) {
      setAccError(err?.message || 'No se pudo guardar la cuenta bancaria.');
    } finally {
      setAccSaving(false);
    }
  };

  const handleDeleteBankAccount = async (acc: OperationalBankAccountOption) => {
    if (!canGestionarCuentas) return;
    const movCount = accountBalances[acc.codigo]?.totalMovs || 0;
    if (movCount > 0) {
      setErrorMsg(`La cuenta "${acc.banco} — ${acc.numeroCuenta}" tiene ${movCount} movimientos registrados. Edítala para marcarla como Inactiva.`);
      setTimeout(() => setErrorMsg(''), 6000);
      return;
    }

    try {
      const res = await fetch(`/api/bancos/cuentas/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'No se pudo eliminar la cuenta bancaria.');
      }
    } catch (apiErr: any) {
      if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
        setErrorMsg(apiErr.message);
        setTimeout(() => setErrorMsg(''), 6000);
        return;
      }
    }

    const updated = allBankAccounts.filter(a => a.id !== acc.id);
    saveStoredBankAccounts(updated);
    setAllBankAccounts(updated);
    if (selectedAccountFilter === acc.codigo) {
      setSelectedAccountFilter('TODAS');
    }
    setSuccessMsg(`Cuenta bancaria "${acc.banco} — ${acc.numeroCuenta}" eliminada.`);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  // Quick Action Modal Opener (Solo Traslados: Entre Bancos, Banco -> Caja, Caja -> Banco)
  const handleOpenModal = (targetTipo: 'DEPOSITO' | 'RETIRO' | 'TRANSFERENCIA') => {
    if (!canTraslados) return;
    if (bankAccounts.length === 0) {
      handleOpenCreateAccount('Primero crea una cuenta bancaria para poder realizar traslados.');
      return;
    }
    // Desde el módulo de Bancos solo se permite Entre Bancos (TRANSFERENCIA) o Banco -> Caja (RETIRO)
    const resolvedTipo: 'RETIRO' | 'TRANSFERENCIA' =
      targetTipo === 'TRANSFERENCIA' && bankAccounts.length >= 2 ? 'TRANSFERENCIA' : 'RETIRO';

    setTipo(resolvedTipo);
    setOrigenDineroTipo('CAJA_GENERAL');
    setDestinoDineroTipo('CAJA_GENERAL');
    setMetodoOperacion(resolvedTipo === 'TRANSFERENCIA' ? 'Transferencia' : 'Efectivo / Ventanilla');
    setErrorMsg('');
    setMonto('');
    setTasaCambioInput((exchangeRate > 0 ? exchangeRate : 36.6243).toFixed(4));
    setConcepto('');
    setReferencia('');
    setBeneficiario('');

    if (resolvedTipo === 'TRANSFERENCIA' && bankAccounts.length >= 2) {
      const nonUsd = bankAccounts.filter(b => b.moneda !== 'USD');
      if (nonUsd.length >= 2) {
        setCodigoCuenta(nonUsd[0].codigo);
        setCodigoCuentaDestino(nonUsd[1].codigo);
      } else {
        setCodigoCuenta(bankAccounts[0].codigo);
        setCodigoCuentaDestino(bankAccounts[1].codigo);
      }
    } else if (bankAccounts.length >= 1) {
      setCodigoCuenta(bankAccounts[0].codigo);
      if (bankAccounts.length >= 2) {
        setCodigoCuentaDestino(bankAccounts[1].codigo);
      }
    }
    setShowModal(true);
  };

  // Selected Bank Origin Balance in Form
  const selectedOriginBalance = useMemo(() => {
    return accountBalances[codigoCuenta]?.saldo || 0;
  }, [accountBalances, codigoCuenta]);

  const selectedOriginAccount = useMemo(() => {
    return resolveBankAccount(codigoCuenta, bankAccounts);
  }, [codigoCuenta, bankAccounts]);

  const selectedDestAccount = useMemo(() => {
    return resolveBankAccount(codigoCuentaDestino, bankAccounts);
  }, [codigoCuentaDestino, bankAccounts]);

  // Real-time available cash in Caja General
  const cajaDisponible = useMemo(() => {
    return Math.max(0, Number(accountingEngine.getSaldoCaja() || 0));
  }, [cajaTick, showModal, manualMovimientos, invoices, purchases, gastos]);

  // Real-time overdraft & cross-currency FX calculation
  const numMontoInput = Number(monto) || 0;
  const safeRateForForm = exchangeRate > 0 ? exchangeRate : 36.6243;
  const isOverdraftWarning = (tipo === 'RETIRO' || tipo === 'TRANSFERENCIA') && numMontoInput > selectedOriginBalance + 0.005;
  const isSameAccountError = tipo === 'TRANSFERENCIA' && codigoCuenta === codigoCuentaDestino;

  const transferOriginCurrency: 'NIO' | 'USD' =
    String(selectedOriginAccount?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
  const transferDestCurrency: 'NIO' | 'USD' =
    tipo === 'TRANSFERENCIA'
      ? (String(selectedDestAccount?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO')
      : 'NIO'; // Caja General opera en Córdobas (NIO)
  const isCrossCurrencyTransfer = !isSameAccountError && transferOriginCurrency !== transferDestCurrency;
  const parsedAppliedRate = Number(tasaCambioInput);
  const isInvalidExchangeRate = isCrossCurrencyTransfer && (!Number.isFinite(parsedAppliedRate) || parsedAppliedRate <= 0);

  const fxPreview = useMemo(() => {
    if (!isCrossCurrencyTransfer || numMontoInput <= 0 || !Number.isFinite(parsedAppliedRate) || parsedAppliedRate <= 0) {
      return null;
    }
    if (transferOriginCurrency === 'USD' && transferDestCurrency === 'NIO') {
      const expectedDestNIO = Number((numMontoInput * safeRateForForm).toFixed(2));
      const actualDestNIO = Number((numMontoInput * parsedAppliedRate).toFixed(2));
      const diffNIO = Number((actualDestNIO - expectedDestNIO).toFixed(2));
      const diffUSD = Number((diffNIO / safeRateForForm).toFixed(2));
      const tipoDif: 'GANANCIA' | 'PERDIDA' | 'NEUTRO' =
        diffNIO > 0.004 ? 'GANANCIA' : diffNIO < -0.004 ? 'PERDIDA' : 'NEUTRO';
      return {
        directionLabel: 'USD ($) → NIO (C$)',
        expectedDest: expectedDestNIO,
        actualDest: actualDestNIO,
        destCurrency: 'NIO' as const,
        diffNIO,
        diffUSD,
        tipoDif
      };
    } else {
      // NIO -> USD: comparar diferencia exacta por tasa (evita pérdidas falsas por redondeo a 2 decimales en montos pequeños)
      const exactExpectedUSD = numMontoInput / safeRateForForm;
      const exactActualUSD = numMontoInput / parsedAppliedRate;
      const expectedDestUSD = Number(exactExpectedUSD.toFixed(2));
      const actualDestUSD = Number(exactActualUSD.toFixed(2));
      const diffUSD = Number((exactActualUSD - exactExpectedUSD).toFixed(2));
      const diffNIO = Number(((exactActualUSD - exactExpectedUSD) * safeRateForForm).toFixed(2));
      const tipoDif: 'GANANCIA' | 'PERDIDA' | 'NEUTRO' =
        diffNIO > 0.004 ? 'GANANCIA' : diffNIO < -0.004 ? 'PERDIDA' : 'NEUTRO';
      return {
        directionLabel: 'NIO (C$) → USD ($)',
        expectedDest: expectedDestUSD,
        actualDest: actualDestUSD,
        destCurrency: 'USD' as const,
        diffNIO,
        diffUSD,
        tipoDif
      };
    }
  }, [isCrossCurrencyTransfer, numMontoInput, parsedAppliedRate, transferOriginCurrency, transferDestCurrency, safeRateForForm]);

  // Selected Origin / Destination Category Information (sin catálogo contable)
  const selectedContrapartida = useMemo(() => {
    if (tipo === 'RETIRO') {
      return { codigo: 'CAJA', nombre: 'Caja General' };
    }
    return { codigo: '', nombre: '' };
  }, [tipo]);

  // Register New Bank Operation (Solo Traslados salientes desde Bancos: Entre Bancos y Banco -> Caja)
  const handleRegisterBankOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    if (!canTraslados) {
      setErrorMsg('Acceso denegado: no tiene permiso para realizar traslados de tesorería.');
      return;
    }
    if (tipo === 'DEPOSITO') {
      setErrorMsg('Desde el módulo de Bancos solo se permiten traslados entre bancos o de Banco hacia Caja General.');
      return;
    }
    if (!monto || Number(monto) <= 0 || !concepto.trim()) {
      setErrorMsg('Por favor ingrese un monto válido y el concepto del traslado.');
      return;
    }

    if (tipo === 'TRANSFERENCIA' && codigoCuenta === codigoCuentaDestino) {
      setErrorMsg('La cuenta de destino debe ser diferente a la cuenta de origen.');
      return;
    }

    if (isCrossCurrencyTransfer && (!Number.isFinite(parsedAppliedRate) || parsedAppliedRate <= 0)) {
      setErrorMsg('Debe ingresar una tasa de cambio válida mayor a cero para el cambio de moneda.');
      return;
    }

    const fechaCheck = fechaMov || new Date().toISOString().slice(0, 10);
    if (!accountingEngine.isPeriodoAbierto(fechaCheck)) {
      setErrorMsg(`Operación bloqueada: El período contable de la fecha ${fechaCheck} (${fechaCheck.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    const originAccount = resolveBankAccount(codigoCuenta, bankAccounts);
    const numMonto = Number(Number(monto).toFixed(2));
    const currSym = originAccount?.moneda === 'USD' ? '$' : 'C$';

    const originBalance = accountBalances[codigoCuenta]?.saldo ?? 0;
    if (numMonto > originBalance + 0.005) {
      setErrorMsg(`Operación denegada por saldo insuficiente: La cuenta "${originAccount?.nombre || codigoCuenta}" tiene un saldo disponible de ${currSym} ${Math.max(0, originBalance).toFixed(2)}, pero el traslado requiere ${currSym} ${numMonto.toFixed(2)}.`);
      return;
    }

    try {
      submittingRef.current = true;
      setSubmitting(true);
      setErrorMsg('');

      const destAccount = tipo === 'TRANSFERENCIA' ? resolveBankAccount(codigoCuentaDestino, bankAccounts) : null;
      const newMovId = `bm-${Date.now()}`;
      const finalRef = referencia.trim() || `OP-${Date.now().toString().slice(-6)}`;

      const now = new Date();
      const todayIso = now.toISOString().split('T')[0];
      const movementTimestamp = !fechaMov || fechaMov === todayIso
        ? now.toISOString()
        : new Date(`${fechaMov}T${now.toTimeString().slice(0, 8)}`).toISOString();

      const appliedRateFinal = isCrossCurrencyTransfer ? parsedAppliedRate : safeRateForForm;
      const montoDestinoFinal = isCrossCurrencyTransfer && fxPreview ? fxPreview.actualDest : undefined;
      const monedaDestinoFinal = isCrossCurrencyTransfer && fxPreview ? fxPreview.destCurrency : undefined;
      const difCambiarioNIOFinal = isCrossCurrencyTransfer && fxPreview ? fxPreview.diffNIO : undefined;
      const difCambiarioTipoFinal = isCrossCurrencyTransfer && fxPreview ? fxPreview.tipoDif : undefined;

      const resolvedBeneficiario = beneficiario.trim() || (
        tipo === 'TRANSFERENCIA'
          ? (destAccount?.nombre || codigoCuentaDestino || 'Cuenta Destino')
          : selectedContrapartida.nombre
      );

      const isChequeOperation = String(metodoOperacion || '').toLowerCase().includes('cheque');

      const apiPayload = {
        id: newMovId,
        cuentaBancariaId: originAccount?.id,
        codigoCuenta,
        nombreBanco: originAccount?.nombre,
        codigoCuentaDestino: tipo === 'TRANSFERENCIA' ? codigoCuentaDestino : undefined,
        nombreBancoDestino: destAccount?.nombre,
        destinoDineroTipo: tipo === 'RETIRO' ? 'CAJA_GENERAL' : undefined,
        tipo,
        monto: numMonto,
        moneda: originAccount?.moneda || 'NIO',
        concepto: concepto.trim(),
        referencia: finalRef,
        beneficiario: resolvedBeneficiario,
        moduloOrigen: 'BANCOS',
        metodoPago: metodoOperacion || 'Transferencia',
        estadoCheque: isChequeOperation ? 'EMITIDO' : undefined,
        tasaCambioAplicada: appliedRateFinal,
        tasaCambioOficial: isCrossCurrencyTransfer ? safeRateForForm : undefined,
        montoDestino: montoDestinoFinal,
        monedaDestino: monedaDestinoFinal,
        diferencialCambiarioNIO: difCambiarioNIOFinal,
        diferencialCambiarioTipo: difCambiarioTipoFinal,
        cuentaContrapartidaCodigo: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.codigo : undefined,
        cuentaContrapartidaNombre: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.nombre : undefined,
        fecha: movementTimestamp
      };

      // 1. Validar y guardar en el servidor PRIMERO (nunca escribir en Contabilidad si el servidor rechaza)
      let confirmedId = newMovId;
      try {
        const postTransfer = () =>
          fetch('/api/bancos/movimiento', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(apiPayload)
          });

        let res = await postTransfer();
        // Si el servidor devolvió saldo insuficiente pero el navegador tiene depósitos locales aún sin sincronizar,
        // sincronizamos cuentas/movimientos locales hacia el servidor y reintentamos una sola vez.
        if (!res.ok && res.status === 400) {
          const firstErr = await res.clone().json().catch(() => ({}));
          if (/saldo insuficiente/i.test(String(firstErr?.error || ''))) {
            const syncRes = await syncLocalBankDataToServer();
            if (syncRes.syncedAccounts > 0 || syncRes.syncedMovs > 0) {
              res = await postTransfer();
            }
          }
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Error HTTP ${res.status} al guardar movimiento bancario`);
        }
        const savedPayload = await res.json().catch(() => null);
        if (savedPayload?.movimiento?.id) {
          confirmedId = String(savedPayload.movimiento.id);
        }
      } catch (apiErr: any) {
        if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      // 2. Registrar en Contabilidad (Libro de Movimientos + diferencial cambiario) SOLO después de confirmar en servidor
      const createdAsiento = accountingEngine.autoAccountBankMovement({
        id: confirmedId,
        tipo,
        monto: numMonto,
        concepto: concepto.trim(),
        referencia: finalRef,
        codigoCuenta,
        bancoNombre: originAccount?.nombre,
        codigoCuentaDestino: tipo === 'TRANSFERENCIA' ? codigoCuentaDestino : undefined,
        bancoDestinoNombre: tipo === 'TRANSFERENCIA' ? destAccount?.nombre : undefined,
        cuentaContrapartidaCodigo: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.codigo : undefined,
        cuentaContrapartidaNombre: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.nombre : undefined,
        destinoDineroTipo: tipo === 'RETIRO' ? 'CAJA_GENERAL' : undefined,
        fecha: movementTimestamp,
        creadoPor: 'TESORERIA_BANCOS',
        moneda: originAccount?.moneda,
        montoDestino: montoDestinoFinal,
        monedaDestino: monedaDestinoFinal,
        tasaCambioAplicada: appliedRateFinal,
        tasaCambioOficial: safeRateForForm,
        diferencialCambiarioNIO: difCambiarioNIOFinal
      });

      const newMov: MovimientoBanco = {
        id: confirmedId,
        cuentaBancariaId: originAccount?.id || codigoCuenta,
        codigoCuenta: originAccount?.codigo || codigoCuenta,
        nombreBanco: originAccount?.nombre || 'Banco',
        tipo,
        monto: numMonto,
        concepto: concepto.trim(),
        referencia: finalRef,
        beneficiario: resolvedBeneficiario,
        conciliado: !isChequeOperation,
        fecha: movementTimestamp,
        moduloOrigen: 'BANCOS',
        metodoPago: metodoOperacion || 'Transferencia',
        estadoCheque: isChequeOperation ? 'EMITIDO' : undefined,
        tasaCambioAplicada: appliedRateFinal,
        tasaCambioOficial: isCrossCurrencyTransfer ? safeRateForForm : undefined,
        montoDestino: montoDestinoFinal,
        monedaDestino: monedaDestinoFinal,
        diferencialCambiarioNIO: difCambiarioNIOFinal,
        diferencialCambiarioTipo: difCambiarioTipoFinal,
        moneda: originAccount?.moneda || 'NIO',
        asientoId: createdAsiento?.id,
        numeroAsiento: createdAsiento?.numeroAsiento,
        codigoCuentaDestino: tipo === 'TRANSFERENCIA' ? codigoCuentaDestino : undefined,
        nombreBancoDestino: destAccount?.nombre,
        cuentaContrapartidaCodigo: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.codigo : undefined,
        cuentaContrapartidaNombre: tipo !== 'TRANSFERENCIA' ? selectedContrapartida.nombre : undefined,
        destinoDineroTipo: tipo === 'RETIRO' ? 'CAJA_GENERAL' : undefined
      };

      // Guardar localmente tras confirmar servidor y contabilidad (sin duplicados)
      setManualMovimientos(prev => {
        const updatedManual = dedupeBankMovements([{ ...newMov, id: confirmedId }, ...prev]);
        try {
          localStorage.setItem('erp_bancos_movimientos_manuales', JSON.stringify(updatedManual));
        } catch {}
        return updatedManual;
      });

      const fxToastSuffix =
        isCrossCurrencyTransfer && fxPreview
          ? ` · Entraron ${fxPreview.destCurrency === 'USD' ? '$' : 'C$'} ${formatMoney(fxPreview.actualDest)} (${
              fxPreview.tipoDif === 'GANANCIA'
                ? `Ganancia cambiaria +C$ ${formatMoney(Math.abs(fxPreview.diffNIO))}`
                : fxPreview.tipoDif === 'PERDIDA'
                  ? `Pérdida cambiaria -C$ ${formatMoney(Math.abs(fxPreview.diffNIO))}`
                  : 'Sin diferencia cambiaria'
            })`
          : '';

      setShowModal(false);
      setMonto('');
      setConcepto('');
      setReferencia('');
      setBeneficiario('');
      setSuccessMsg(`Traslado registrado con éxito${fxToastSuffix}.`);
      setTimeout(() => setSuccessMsg(''), 6000);
    } catch (e: any) {
      setErrorMsg(e.message || 'No se puede registrar la operación bancaria');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Registrar Cargo o Interés Bancario tipificado (Nota de Débito / Nota de Crédito)
  const handleSubmitBankCharge = async (payload: BankChargeSubmission) => {
    if (!canAjustesBancarios || chargeSubmitting) return;
    const acc = resolveBankAccount(payload.codigoCuenta, bankAccounts);
    if (!acc) {
      setChargeError('No se encontró la cuenta bancaria seleccionada.');
      return;
    }

    const fechaCheck = payload.fecha || new Date().toISOString().slice(0, 10);
    if (!accountingEngine.isPeriodoAbierto(fechaCheck)) {
      setChargeError(`El período contable de la fecha ${fechaCheck} se encuentra cerrado.`);
      return;
    }

    const movTipo: 'DEPOSITO' | 'RETIRO' = payload.direction === 'CREDITO' ? 'DEPOSITO' : 'RETIRO';
    const metodoLabel = payload.direction === 'CREDITO' ? 'Nota de Crédito Bancaria' : 'Nota de Débito Bancaria';
    const finalRef = payload.referencia || `${payload.direction === 'CREDITO' ? 'NC' : 'ND'}-${Date.now().toString().slice(-6)}`;
    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const movementTimestamp = !payload.fecha || payload.fecha === todayIso
      ? now.toISOString()
      : new Date(`${payload.fecha}T${now.toTimeString().slice(0, 8)}`).toISOString();
    const newMovId = `bc-${Date.now()}`;

    setChargeSubmitting(true);
    setChargeError('');
    try {
      const baseChargeMov: MovimientoBanco = {
        id: newMovId,
        cuentaBancariaId: acc.id,
        codigoCuenta: acc.codigo,
        nombreBanco: acc.nombre,
        tipo: movTipo,
        monto: payload.monto,
        concepto: payload.concepto,
        referencia: finalRef,
        beneficiario: acc.banco || acc.nombre,
        conciliado: true,
        fecha: movementTimestamp,
        moduloOrigen: 'BANCOS',
        metodoPago: metodoLabel,
        subtipoBancario: payload.subtipoBancario,
        tasaCambioAplicada: exchangeRate,
        moneda: acc.moneda || 'NIO',
        cuentaContrapartidaCodigo: payload.contrapartidaCodigo,
        cuentaContrapartidaNombre: payload.contrapartidaNombre
      };

      // 1. Confirmar primero en servidor antes de registrar en Contabilidad
      let confirmedId = newMovId;
      let createdBy = 'Tesorería';
      try {
        const postCharge = () =>
          fetch('/api/bancos/movimiento', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(baseChargeMov)
          });

        let res = await postCharge();
        if (!res.ok && res.status === 400) {
          const firstErr = await res.clone().json().catch(() => ({}));
          if (/saldo insuficiente/i.test(String(firstErr?.error || ''))) {
            const syncRes = await syncLocalBankDataToServer();
            if (syncRes.syncedAccounts > 0 || syncRes.syncedMovs > 0) {
              res = await postCharge();
            }
          }
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Error HTTP ${res.status} al registrar ajuste bancario`);
        }
        const saved = await res.json().catch(() => null);
        if (saved?.movimiento?.id) confirmedId = String(saved.movimiento.id);
        if (saved?.movimiento?.creadoPor) createdBy = String(saved.movimiento.creadoPor);
      } catch (apiErr: any) {
        if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      // 2. Registrar en Contabilidad SOLO tras confirmar en servidor
      const createdAsiento = accountingEngine.autoAccountBankMovement({
        id: confirmedId,
        tipo: movTipo,
        monto: payload.monto,
        concepto: payload.concepto,
        referencia: finalRef,
        codigoCuenta: acc.codigo,
        bancoNombre: acc.nombre,
        cuentaContrapartidaCodigo: payload.contrapartidaCodigo,
        cuentaContrapartidaNombre: payload.contrapartidaNombre,
        fecha: movementTimestamp,
        creadoPor: 'TESORERIA_BANCOS',
        moneda: acc.moneda
      });

      const newMov: MovimientoBanco = {
        ...baseChargeMov,
        id: confirmedId,
        creadoPor: createdBy,
        asientoId: createdAsiento?.id,
        numeroAsiento: createdAsiento?.numeroAsiento
      };

      setManualMovimientos(prev => {
        const updated = dedupeBankMovements([newMov, ...prev]);
        try { localStorage.setItem('erp_bancos_movimientos_manuales', JSON.stringify(updated)); } catch {}
        return updated;
      });
      setShowChargeModal(false);
      setSuccessMsg(`${metodoLabel} registrada correctamente en ${acc.banco}.`);
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (e: any) {
      setChargeError(e?.message || 'No se pudo registrar el ajuste bancario.');
    } finally {
      setChargeSubmitting(false);
    }
  };

  // Cerrar Conciliación Mensual (guarda snapshot inmutable para auditoría)
  const handleCloseReconciliation = async () => {
    if (!canConciliar || closingReconciliation) return;
    const acc = reconciliationSummary.account;
    if (!acc) return;
    if (activeClosedReconciliation) {
      setErrorMsg(`El período ${reconciliationPeriod} ya se encuentra cerrado para esta cuenta.`);
      setTimeout(() => setErrorMsg(''), 5000);
      return;
    }

    setClosingReconciliation(true);
    try {
      const payload = {
        cuentaCodigo: acc.codigo,
        cuentaNombre: acc.numeroCuenta ? `${acc.banco} — ${acc.numeroCuenta} (${acc.moneda || 'NIO'})` : acc.nombre,
        moneda: (acc.moneda === 'USD' ? 'USD' : 'NIO') as 'NIO' | 'USD',
        periodo: reconciliationPeriod,
        fechaCorte: reconciliationCutoffDate,
        saldoLibros: reconciliationSummary.saldoLibros,
        saldoExtracto: reconciliationSummary.saldoExtractoNum,
        ingresosEnTransito: reconciliationSummary.ingresosEnTransito,
        egresosEnTransito: reconciliationSummary.egresosEnTransito,
        saldoAjustadoExtracto: reconciliationSummary.saldoAjustadoExtracto,
        diferencia: reconciliationSummary.diferencia,
        totalMovimientos: reconciliationSummary.totalMovsCount,
        conciliadosCount: reconciliationSummary.conciliadosCount,
        pendientesCount: reconciliationSummary.pendientesCount,
        tasaCambio: exchangeRate,
        notas: reconciliationNotes.trim(),
        movimientosIds: reconciliationSummary.movimientosIds
      };

      let savedClosure: ConciliacionBancariaCerrada = {
        ...payload,
        id: `conc-${reconciliationPeriod}-${Date.now()}`,
        estaCuadrado: Math.abs(payload.diferencia) < 0.01,
        cerradoPor: 'CONTADOR',
        cerradoEn: new Date().toISOString()
      };

      try {
        const res = await fetch('/api/bancos/conciliaciones-cerradas', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'No se pudo cerrar la conciliación bancaria.');
        }
        const data = await res.json().catch(() => null);
        if (data?.conciliacion) savedClosure = data.conciliacion;
      } catch (apiErr: any) {
        if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      setConciliacionesCerradas(prev => {
        const next = [savedClosure, ...prev.filter(c => !(c.cuentaCodigo === savedClosure.cuentaCodigo && c.periodo === savedClosure.periodo))];
        try { localStorage.setItem('erp_bancos_conciliaciones_cerradas', JSON.stringify(next)); } catch {}
        return next;
      });
      setReconciliationNotes('');
      setSuccessMsg(`Conciliación del período ${reconciliationPeriod} cerrada y archivada para ${acc.banco}.`);
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Error al cerrar el período de conciliación.');
      setTimeout(() => setErrorMsg(''), 5000);
    } finally {
      setClosingReconciliation(false);
    }
  };

  // Actualizar estado de cheque en tránsito (EMITIDO | COBRADO | ANULADO)
  const handleUpdateCheckStatus = async (movId: string, estado: EstadoChequeBancario, fechaCobro?: string) => {
    const optimistic: ChequeTrackingMeta = {
      movId,
      estado,
      fechaCobro: estado === 'COBRADO' ? (fechaCobro || new Date().toISOString().slice(0, 10)) : undefined,
      actualizadoEn: new Date().toISOString()
    };

    try {
      const res = await fetch(`/api/bancos/cheques/${encodeURIComponent(movId)}/estado`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ estado, fechaCobro })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Error actualizando estado del cheque.');
      }
      const data = await res.json().catch(() => null);
      if (data?.cheque) Object.assign(optimistic, data.cheque);
    } catch (apiErr: any) {
      if (apiErr?.message && !String(apiErr.message).includes('Failed to fetch')) {
        setErrorMsg(apiErr.message);
        setTimeout(() => setErrorMsg(''), 5000);
        return;
      }
    }

    setChequesEstado(prev => {
      const next = { ...prev, [movId]: optimistic };
      try { localStorage.setItem('erp_bancos_estados_cheques', JSON.stringify(next)); } catch {}
      return next;
    });

    // Al marcar Cobrado, reflejar automáticamente como verificado en Conciliaciones; al volver a En Tránsito, desmarcar
    if (estado === 'COBRADO' || estado === 'EMITIDO') {
      const verified = estado === 'COBRADO';
      setConciliadosMap(prev => {
        const updated = { ...prev, [movId]: verified };
        try { localStorage.setItem('erp_bancos_conciliados', JSON.stringify(updated)); } catch {}
        syncConciliadosToServer(updated);
        return updated;
      });
    }

    setSuccessMsg(
      estado === 'COBRADO'
        ? 'Cheque marcado como cobrado y conciliado.'
        : estado === 'ANULADO'
          ? 'Cheque marcado como anulado.'
          : 'Cheque devuelto a estado En Tránsito.'
    );
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  // Guardar o eliminar comprobante/voucher adjunto a un movimiento
  const handleSaveVoucher = async (movId: string, payload: { dataUrl: string; nombre: string } | null) => {
    const res = await fetch(`/api/bancos/movimientos/${encodeURIComponent(movId)}/comprobante`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload ? { dataUrl: payload.dataUrl, nombre: payload.nombre } : { dataUrl: '' })
    }).catch(() => null);

    if (res && !res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'No se pudo guardar el comprobante.');
    }
    const serverData = res ? await res.json().catch(() => null) : null;

    setComprobantesMap(prev => {
      const next = { ...prev };
      if (!payload) {
        delete next[movId];
      } else {
        next[movId] = serverData?.comprobante || {
          movId,
          nombre: payload.nombre,
          mimeType: payload.dataUrl.slice(5, payload.dataUrl.indexOf(';')),
          dataUrl: payload.dataUrl,
          subidoEn: new Date().toISOString()
        };
      }
      try { localStorage.setItem('erp_bancos_comprobantes', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  // Export CSV (Excel) con método, moneda y saldo acumulado
  const handleExportCSV = () => {
    try {
      const headers = [
        'Tipo',
        'Fecha',
        'Hora',
        'Banco y Cuenta Bancaria',
        'Moneda',
        'Método',
        'Concepto',
        'Referencia Bancaria',
        'Origen de Saldo',
        'Módulo Origen',
        'Monto',
        'Saldo Acumulado'
      ];
      const rows = filteredMovements.map(m => {
        const dt = parseBankDate(m.fecha);
        const validDt = !isNaN(dt.getTime());
        const fechaStr = validDt ? dt.toLocaleDateString('es-NI', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
        const horaStr = validDt ? dt.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';
        const matchedAcc = allBankAccounts.find(b => b.codigo === m.codigoCuenta || String(b.id) === String(m.cuentaBancariaId));
        const movCurrency = String(m.moneda || matchedAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
        const bankAndAccount = matchedAcc
          ? `${matchedAcc.banco || matchedAcc.nombre}${matchedAcc.numeroCuenta ? ` — ${matchedAcc.numeroCuenta}` : ''}`
          : `${m.nombreBanco || 'Banco'}${m.codigoCuenta ? ` — ${m.codigoCuenta}` : ''}`;
        const runInfo = runningBalancesByMovId[String(m.id)];
        const isViewingDest = selectedAccountFilter !== 'TODAS' && m.codigoCuentaDestino === selectedAccountFilter && m.codigoCuenta !== selectedAccountFilter;
        const runBal = isViewingDest && runInfo?.destBalance !== undefined ? runInfo.destBalance : (runInfo?.originBalance ?? 0);
        const signedAmt = m.tipo === 'DEPOSITO' ? Number(m.monto || 0) : -Number(m.monto || 0);

        return [
          sanitizeCsvCell(m.tipo),
          sanitizeCsvCell(fechaStr),
          sanitizeCsvCell(horaStr),
          sanitizeCsvCell(bankAndAccount, true),
          sanitizeCsvCell(movCurrency),
          sanitizeCsvCell(resolveBankMethodMeta(m).label),
          sanitizeCsvCell(m.concepto || '', true),
          sanitizeCsvCell(m.referencia || 'S/N'),
          sanitizeCsvCell(m.beneficiario || '—', true),
          sanitizeCsvCell(!m.moduloOrigen || String(m.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : m.moduloOrigen),
          signedAmt.toFixed(2),
          runBal.toFixed(2)
        ];
      });
      const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      const rangeSuffix = filterDateFrom || filterDateTo ? `_${filterDateFrom || 'inicio'}_a_${filterDateTo || 'hoy'}` : `_${new Date().toISOString().split('T')[0]}`;
      link.setAttribute('download', `libro_bancario${rangeSuffix}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {}
  };

  const handlePrintClosure = (closure: ConciliacionBancariaCerrada) => {
    setPrintingClosure(closure);
    setTimeout(() => {
      window.print();
    }, 120);
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-2.5 animate-fadeIn">
      {/* Toast Notification */}
      <AnimatePresence>
        {successMsg && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="px-3.5 py-2 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-bold flex items-center justify-between shadow-xs"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
            <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error Toast Notification (for account management warnings) */}
      <AnimatePresence>
        {errorMsg && !showModal && !showAccountDrawer && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="px-3.5 py-2 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl text-xs font-semibold flex items-center justify-between shadow-xs"
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg('')} className="text-rose-700 hover:text-rose-950 p-1 cursor-pointer">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compact Main Header + Sub-tabs + Quick Operational Actions */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 bg-white px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5">
            <Landmark className="text-blue-700 shrink-0" size={18} />
            <h1 className="text-base font-black text-slate-900 tracking-tight whitespace-nowrap">Bancos y Tesorería</h1>
          </div>

          {/* SUB-PESTAÑAS INTEGRADAS */}
          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 max-w-full">
            <button
              type="button"
              onClick={() => setActiveBankTab('movimientos')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeBankTab === 'movimientos'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Landmark size={13} />
              <span>Movimientos y Cuentas</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                activeBankTab === 'movimientos' ? 'bg-blue-800 text-blue-100' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {overallKPIs.totalMovimientos}
              </span>
            </button>

            {canConciliar && (
              <button
                type="button"
                onClick={() => setActiveBankTab('conciliacion')}
                className={`px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                  activeBankTab === 'conciliacion'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <ShieldCheck size={13} />
                <span>Conciliaciones</span>
                <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                  activeBankTab === 'conciliacion' ? 'bg-emerald-800 text-emerald-100' : 'bg-emerald-50 text-emerald-700'
                }`}>
                  {overallKPIs.conciliadosCount}/{overallKPIs.totalMovimientos}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveBankTab('cheques')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeBankTab === 'cheques'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <FileText size={13} />
              <span>Cheques en Tránsito</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                activeBankTab === 'cheques'
                  ? 'bg-amber-800 text-amber-100'
                  : checksInTransitCount > 0
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200/80 text-slate-600'
              }`}>
                {checksInTransitCount}
              </span>
            </button>
          </div>
        </div>

        {/* Action Buttons: Cargos/Intereses y Traslados */}
        {(canAjustesBancarios || canTraslados) && (
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            {canAjustesBancarios && (
              <button
                type="button"
                onClick={() => {
                  if (bankAccounts.length === 0) {
                    handleOpenCreateAccount('Primero crea una cuenta bancaria para registrar cargos o intereses bancarios.');
                    return;
                  }
                  setChargeError('');
                  setShowChargeModal(true);
                }}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1 bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 font-bold text-xs px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                title="Registrar comisiones bancarias, POS, mantenimiento o intereses ganados"
              >
                <Percent className="w-3.5 h-3.5 shrink-0" /> Cargos / Intereses
              </button>
            )}
            {canTraslados && (
              <button
                type="button"
                onClick={() => handleOpenModal('TRANSFERENCIA')}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3 py-2 sm:py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                title="Trasladar fondos entre cuentas bancarias o hacia/desde Caja"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" /> Traslado
              </button>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          SUB-PESTAÑA 1: MOVIMIENTOS Y CUENTAS BANCARIAS
          ========================================================================= */}
      {activeBankTab === 'movimientos' && (
        <div className="space-y-2.5 animate-fadeIn">
          {/* Compact KPI Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3 bg-white px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl border border-slate-200/80 shadow-xs">
            <div className="md:border-r border-slate-100 md:pr-3 flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2 min-w-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                  Saldo Bancos (NIO)
                </span>
                <span className="text-[10px] text-slate-400 hidden xl:block truncate">Moneda nacional</span>
              </div>
              <div className="sm:text-right min-w-0">
                <div className="text-sm sm:text-base font-mono font-black text-blue-900 tabular-nums truncate">
                  C$ {formatMoney(overallKPIs.totalNIO)}
                </div>
                <div className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
                  {formatEquivalentAmount(overallKPIs.totalNIO, 'NIO')} USD
                </div>
              </div>
            </div>

            <div className="md:border-r border-slate-100 md:pr-3 flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2 min-w-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                  Saldo Bancos (USD)
                </span>
                <span className="text-[10px] text-slate-400 hidden xl:block truncate">Moneda extranjera</span>
              </div>
              <div className="sm:text-right min-w-0">
                <div className="text-sm sm:text-base font-mono font-black text-emerald-900 tabular-nums truncate">
                  $ {formatMoney(overallKPIs.totalUSD)}
                </div>
                <div className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
                  {formatEquivalentAmount(overallKPIs.totalUSD, 'USD')} NIO
                </div>
              </div>
            </div>

            <div className="md:border-r border-slate-100 md:pr-3 flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2 min-w-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block truncate">
                  Ingresos (NIO)
                </span>
                <span className="text-[10px] text-slate-400 hidden xl:block truncate">Ventas y depósitos</span>
              </div>
              <div className="sm:text-right min-w-0">
                <div className="text-sm sm:text-base font-mono font-black text-emerald-700 tabular-nums truncate">
                  +C$ {formatMoney(overallKPIs.sumIngresosNIO)}
                </div>
                <div className="text-[10px] font-mono text-emerald-600/80 tabular-nums truncate">
                  {formatEquivalentAmount(overallKPIs.sumIngresosNIO, 'NIO', '+')} USD
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5 sm:gap-2 min-w-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider block truncate">
                  Egresos (NIO)
                </span>
                <span className="text-[10px] text-slate-400 hidden xl:block truncate">Compras y pagos</span>
              </div>
              <div className="sm:text-right min-w-0">
                <div className="text-sm sm:text-base font-mono font-black text-rose-700 tabular-nums truncate">
                  -C$ {formatMoney(overallKPIs.sumEgresosNIO)}
                </div>
                <div className="text-[10px] font-mono text-rose-500/80 tabular-nums truncate">
                  {formatEquivalentAmount(overallKPIs.sumEgresosNIO, 'NIO', '-')} USD
                </div>
              </div>
            </div>
          </div>

          {/* Compact Collapsible Bank Accounts Panel */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50/70 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Landmark size={15} className="text-blue-700 shrink-0" />
                  <h2 className="text-xs font-bold text-slate-900 whitespace-nowrap">
                    Cuentas Bancarias ({filteredBankAccounts.length}{accountCurrencyFilter !== 'TODAS' ? ` de ${allBankAccounts.length}` : ''})
                  </h2>
                </div>

                {allBankAccounts.length > 0 && (
                  <div className="flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200">
                    <button
                      type="button"
                      onClick={() => handleAccountCurrencyFilterChange('TODAS')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        accountCurrencyFilter === 'TODAS'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Todas ({allBankAccounts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAccountCurrencyFilterChange('NIO')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        accountCurrencyFilter === 'NIO'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-blue-700 hover:bg-blue-50'
                      }`}
                    >
                      C$ Córdobas ({accountCurrencyCounts.nio})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAccountCurrencyFilterChange('USD')}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        accountCurrencyFilter === 'USD'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      $ Dólares ({accountCurrencyCounts.usd})
                    </button>
                  </div>
                )}

                {allBankAccounts.length === 0 ? (
                  <span className="text-[11px] text-slate-500 hidden sm:inline truncate">
                    · Aún no hay cuentas registradas para gestionar depósitos, retiros y traslados.
                  </span>
                ) : isAccountsCollapsed ? (
                  <span className="text-[11px] font-mono text-slate-400">· Plegada</span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {(selectedAccountFilter !== 'TODAS' || accountCurrencyFilter !== 'TODAS') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAccountFilter('TODAS');
                      setAccountCurrencyFilter('TODAS');
                    }}
                    className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold underline cursor-pointer mr-1"
                  >
                    Ver todas
                  </button>
                )}

                {canGestionarCuentas && (
                  <button
                    type="button"
                    onClick={() => handleOpenCreateAccount()}
                    className="flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold rounded-md transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={12} />
                    <span>{allBankAccounts.length === 0 ? 'Crear primera cuenta' : 'Nueva cuenta'}</span>
                  </button>
                )}

                {allBankAccounts.length > 0 && (
                  <>
                    {/* Botón Retraer / Plegar Cuentas Bancarias */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountsCollapsed(prev => {
                          const next = !prev;
                          try { localStorage.setItem('erp_bancos_collapsed', String(next)); } catch {}
                          return next;
                        });
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold rounded-md transition cursor-pointer border border-slate-200 whitespace-nowrap"
                      title={isAccountsCollapsed ? "Expandir lista de cuentas bancarias" : "Retraer y ocultar lista de cuentas bancarias"}
                    >
                      {isAccountsCollapsed ? <ChevronDown size={13} className="text-blue-600" /> : <ChevronUp size={13} className="text-slate-600" />}
                      <span>{isAccountsCollapsed ? 'Expandir' : 'Retraer'}</span>
                    </button>

                    {/* Toggle de Vista: Lista Compacta vs Tarjetas */}
                    {!isAccountsCollapsed && (
                      <div className="flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            setBankViewMode('list');
                            try { localStorage.setItem('erp_bancos_view_mode', 'list'); } catch {}
                          }}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                            bankViewMode === 'list'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          <List size={12} />
                          <span>Lista</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBankViewMode('grid');
                            try { localStorage.setItem('erp_bancos_view_mode', 'grid'); } catch {}
                          }}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                            bankViewMode === 'grid'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          <LayoutGrid size={12} />
                          <span>Tarjetas</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* MODO LISTA O TARJETAS (SOLO SI HAY CUENTAS Y NO ESTÁ RETRAÍDA) */}
            {!isAccountsCollapsed && allBankAccounts.length > 0 && (
              filteredBankAccounts.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No hay cuentas bancarias registradas en{' '}
                  <strong>{accountCurrencyFilter === 'USD' ? 'Dólares ($ USD)' : 'Córdobas (C$ NIO)'}</strong>.
                </div>
              ) : bankViewMode === 'list' ? (
                <div className="overflow-auto max-h-[165px]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold text-[10px] uppercase whitespace-nowrap">
                      <tr>
                        <th className="py-1.5 px-3">Banco / Institución</th>
                        <th className="py-1.5 px-3">N° de Cuenta</th>
                        <th className="py-1.5 px-3">Tipo</th>
                        <th className="py-1.5 px-2 text-center">Moneda</th>
                        <th className="py-1.5 px-3 text-right">Saldo Disponible</th>
                        <th className="py-1.5 px-3 text-center">Movs</th>
                        <th className="py-1.5 px-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredBankAccounts.map((b) => {
                        const bData = accountBalances[b.codigo] || { saldo: 0, ingresos: 0, egresos: 0, totalMovs: 0 };
                        const isSelected = selectedAccountFilter === b.codigo;
                        const isInactive = String(b.estado || 'Activa').toLowerCase() === 'inactiva';
                        const isUsd = String(b.moneda || 'NIO').toUpperCase() === 'USD';
                        const currencySymbol = isUsd ? '$' : 'C$';

                        return (
                          <tr
                            key={b.id}
                            onClick={() => setSelectedAccountFilter(isSelected ? 'TODAS' : b.codigo)}
                            className={`hover:bg-blue-50/50 transition-colors cursor-pointer ${
                              isSelected ? (isUsd ? 'bg-emerald-50/70' : 'bg-blue-50/80') : ''
                            } ${isInactive ? 'opacity-60' : ''}`}
                          >
                            <td className="py-1.5 px-3 whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{b.banco}</span>
                              {b.titular && <span className="text-[10px] text-slate-400 ml-1.5">({b.titular})</span>}
                              {isInactive && <span className="text-[10px] font-medium text-slate-500 ml-1">· Inactiva</span>}
                            </td>
                            <td className="py-1.5 px-3 font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                              {b.numeroCuenta || '—'}
                            </td>
                            <td className="py-1.5 px-3 text-slate-600 whitespace-nowrap">
                              {b.tipoCuenta || 'Cuenta Corriente'}
                            </td>
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-bold text-[10px] uppercase tracking-wide ${
                                isUsd
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                  : 'bg-blue-100 text-blue-800 border-blue-200'
                              }`}>
                                {isUsd ? '$ Dólares' : 'C$ Córdobas'}
                              </span>
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className={`font-bold text-xs ${bData.saldo >= 0 ? (isUsd ? 'text-emerald-900' : 'text-slate-900') : 'text-rose-600'}`}>
                                {currencySymbol} {formatMoney(bData.saldo)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {formatEquivalentAmount(bData.saldo, b.moneda || 'NIO')} {isUsd ? 'NIO' : 'USD'}
                              </div>
                            </td>
                            <td className="py-1.5 px-3 text-center font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                              {bData.totalMovs}
                            </td>
                            <td className="py-1.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setSelectedAccountFilter(isSelected ? 'TODAS' : b.codigo)}
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition cursor-pointer ${
                                    isSelected
                                      ? 'bg-blue-100 text-blue-700'
                                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                  }`}
                                >
                                  {isSelected ? 'Filtrada' : 'Filtrar'}
                                </button>
                                {canGestionarCuentas && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditAccount(b)}
                                      className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                      title="Editar cuenta bancaria"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                    {bData.totalMovs === 0 && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteBankAccount(b)}
                                        className="p-1 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded transition cursor-pointer"
                                        title="Eliminar cuenta bancaria sin movimientos"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                /* MODO TARJETAS COMPACTO CON IDENTIDAD VISUAL CÓRDOBAS VS DÓLARES */
                <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 max-h-[185px] overflow-y-auto">
                  {filteredBankAccounts.map((b) => {
                    const bData = accountBalances[b.codigo] || { saldo: 0, ingresos: 0, egresos: 0, totalMovs: 0 };
                    const isSelected = selectedAccountFilter === b.codigo;
                    const isInactive = String(b.estado || 'Activa').toLowerCase() === 'inactiva';
                    const isUsd = String(b.moneda || 'NIO').toUpperCase() === 'USD';
                    const currencySymbol = isUsd ? '$' : 'C$';

                    return (
                      <div
                        key={b.id}
                        onClick={() => setSelectedAccountFilter(isSelected ? 'TODAS' : b.codigo)}
                        className={`px-3 py-2.5 rounded-lg border border-l-4 transition-all duration-150 cursor-pointer relative ${
                          isUsd
                            ? isSelected
                              ? 'border-l-emerald-600 bg-emerald-50/80 border-emerald-400 ring-1 ring-emerald-500/25 shadow-xs'
                              : 'border-l-emerald-500 bg-emerald-50/25 border-emerald-200/80 hover:border-emerald-300 hover:bg-emerald-50/50'
                            : isSelected
                              ? 'border-l-blue-600 bg-blue-50/80 border-blue-400 ring-1 ring-blue-500/25 shadow-xs'
                              : 'border-l-blue-500 bg-blue-50/20 border-blue-200/70 hover:border-blue-300 hover:bg-blue-50/45'
                        } ${isInactive ? 'opacity-60' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase tracking-wider border ${
                                isUsd
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-blue-600 text-white border-blue-700'
                              }`}>
                                {isUsd ? '$ USD · Dólares' : 'C$ NIO · Córdobas'}
                              </span>
                              {isInactive && (
                                <span className="text-[9.5px] font-semibold text-slate-500">Inactiva</span>
                              )}
                            </div>
                            <div className="text-xs font-bold text-slate-900 truncate leading-tight mt-1" title={b.banco}>
                              {b.banco}
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-slate-500 truncate">
                              {b.numeroCuenta || 'Sin número'}
                            </div>
                          </div>
                          {canGestionarCuentas && (
                            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleOpenEditAccount(b)}
                                className="p-1 text-slate-400 hover:text-blue-700 hover:bg-white/80 rounded transition cursor-pointer"
                                title="Editar cuenta"
                              >
                                <Pencil size={12} />
                              </button>
                              {bData.totalMovs === 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBankAccount(b)}
                                  className="p-1 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded transition cursor-pointer"
                                  title="Eliminar cuenta"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className={`mt-2 pt-1.5 border-t flex items-end justify-between gap-2 ${
                          isUsd ? 'border-emerald-200/70' : 'border-blue-200/70'
                        }`}>
                          <div>
                            <span className={`text-sm font-mono tabular-nums font-black block leading-tight ${
                              bData.saldo < 0
                                ? 'text-rose-600'
                                : isUsd
                                  ? 'text-emerald-900'
                                  : 'text-blue-950'
                            }`}>
                              {currencySymbol} {formatMoney(bData.saldo)}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-slate-500 block">
                              {formatEquivalentAmount(bData.saldo, b.moneda || 'NIO')} {isUsd ? 'NIO' : 'USD'}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                            {bData.totalMovs} mov · <strong className={`font-sans ${isUsd ? 'text-emerald-700' : 'text-blue-700'}`}>{isSelected ? 'Filtrada' : 'Filtrar'}</strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {/* Movements Table + Integrated Filter Toolbar */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
            {/* Title + Compact Search & Filters */}
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-slate-800 text-xs">Libro de Movimientos Bancarios</span>
                  <span className="text-[11px] font-mono text-slate-500">
                    · {filteredMovements.length} movimientos
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                    <span title="Tasa de cambio configurada en Parámetros Generales">
                      T.C.: C$ {exchangeRate.toFixed(4)}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      {overallKPIs.conciliadosCount}/{overallKPIs.totalMovimientos} verificados ({overallKPIs.conciliacionPercent}%)
                    </span>
                  </div>
                  {canExportar && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleExportCSV}
                        disabled={filteredMovements.length === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-slate-200 hover:border-emerald-300 rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title="Exportar movimientos filtrados a Excel (CSV)"
                      >
                        <FileSpreadsheet size={12} />
                        <span>Excel (CSV)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrintingClosure(null);
                          window.print();
                        }}
                        disabled={filteredMovements.length === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title="Imprimir o guardar en PDF los movimientos mostrados"
                      >
                        <Printer size={12} />
                        <span>PDF / Imprimir</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-2">
                <div className="relative flex-1 xl:max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    placeholder="Buscar concepto, referencia, método, cuenta..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-8 pr-3 py-1 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                {/* Rango de fechas y filtros */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-[11px]">
                    <Calendar size={12} className="text-slate-400 shrink-0" />
                    <input
                      type="date"
                      value={filterDateFrom}
                      onChange={(e) => setFilterDateFrom(e.target.value)}
                      className="text-xs font-mono text-slate-700 focus:outline-none bg-transparent w-[112px]"
                      title="Fecha desde"
                      aria-label="Fecha desde"
                    />
                    <span className="text-slate-300">—</span>
                    <input
                      type="date"
                      value={filterDateTo}
                      onChange={(e) => setFilterDateTo(e.target.value)}
                      className="text-xs font-mono text-slate-700 focus:outline-none bg-transparent w-[112px]"
                      title="Fecha hasta"
                      aria-label="Fecha hasta"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applyDatePreset('THIS_MONTH')}
                      className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
                    >
                      Este mes
                    </button>
                    <button
                      type="button"
                      onClick={() => applyDatePreset('LAST_30')}
                      className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
                    >
                      30 días
                    </button>
                    {(filterDateFrom || filterDateTo) && (
                      <button
                        type="button"
                        onClick={() => applyDatePreset('CLEAR')}
                        className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                        title="Quitar filtro de fechas"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>

                  <select
                    value={selectedAccountFilter}
                    onChange={(e) => setSelectedAccountFilter(e.target.value)}
                    className="px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 font-semibold focus:outline-none max-w-[185px]"
                    title="Filtrar por cuenta bancaria"
                  >
                    <option value="TODAS">Todas las Cuentas</option>
                    {allBankAccounts.map(b => (
                      <option key={b.id} value={b.codigo}>
                        {b.banco} — {b.numeroCuenta} ({b.moneda || 'NIO'})
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterTipo}
                    onChange={(e) => setFilterTipo(e.target.value)}
                    className="px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 focus:outline-none"
                    title="Filtrar por tipo de movimiento"
                  >
                    <option value="TODOS">Todos los Tipos</option>
                    <option value="DEPOSITO">Depósitos (+)</option>
                    <option value="RETIRO">Retiros (-)</option>
                    <option value="TRANSFERENCIA">Traslados (⇄)</option>
                  </select>

                  <select
                    value={filterModulo}
                    onChange={(e) => setFilterModulo(e.target.value)}
                    className="px-2 py-1 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 focus:outline-none font-semibold"
                    title="Filtrar por módulo de origen"
                  >
                    <option value="TODOS">Todos los Módulos</option>
                    <option value="VENTAS">Ventas / POS</option>
                    <option value="COMPRAS">Compras</option>
                    <option value="GASTOS">Gastos</option>
                    <option value="COBROS">Cobranzas (CxC)</option>
                    <option value="PAGOS">Pagos (CxP)</option>
                    <option value="BANCOS">Bancos</option>
                    <option value="AJUSTES">Cargos e Intereses</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-285px)] min-h-[260px] md:min-h-[380px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-3 py-2 whitespace-nowrap">Tipo</th>
                    <th className="px-3 py-2 whitespace-nowrap">Fecha</th>
                    <th className="px-3 py-2 whitespace-nowrap">Hora</th>
                    <th className="px-3 py-2 whitespace-nowrap">Banco y Cuenta Bancaria</th>
                    <th className="px-3 py-2 whitespace-nowrap">Método</th>
                    <th className="px-3 py-2 min-w-[180px]">Concepto</th>
                    <th className="px-3 py-2 whitespace-nowrap" title="N° de transferencia, referencia de pago con tarjeta o N° de cheque">Referencia Bancaria</th>
                    <th className="px-3 py-2 whitespace-nowrap">Origen de Saldo</th>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Módulo Origen</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">Monto</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap" title="Saldo resultante de la cuenta bancaria después de este movimiento">Saldo Acumulado</th>
                    <th className="px-2 py-2 text-center whitespace-nowrap print:hidden">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-5 py-12 text-center text-slate-400">
                        <div className="max-w-md mx-auto space-y-2">
                          <Landmark className="w-8 h-8 text-slate-300 mx-auto" />
                          <p className="font-semibold text-slate-600 text-sm">No se encontraron movimientos bancarios</p>
                          <p className="text-xs text-slate-400">
                            {searchTerm || selectedAccountFilter !== 'TODAS' || filterTipo !== 'TODOS' || filterModulo !== 'TODOS' || filterDateFrom || filterDateTo
                              ? 'Intente modificar los filtros de búsqueda o rango de fechas seleccionados.'
                              : 'Las ventas, compras, pagos y traslados bancarios se registrarán aquí automáticamente.'}
                          </p>
                          {canTraslados && (
                            <div className="flex items-center justify-center gap-2 pt-2">
                              <button
                                type="button"
                                onClick={() => handleOpenModal('TRANSFERENCIA')}
                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" /> Traslado
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map((m) => {
                      const isDeposit = m.tipo === 'DEPOSITO';
                      const isRetiro = m.tipo === 'RETIRO';
                      const movDate = parseBankDate(m.fecha);
                      const isValidDate = !isNaN(movDate.getTime());
                      const fechaDisplay = isValidDate
                        ? movDate.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' })
                        : '—';
                      const horaDisplay = isValidDate
                        ? movDate.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit', hour12: true })
                        : '—';
                      const matchedAcc = allBankAccounts.find(
                        (b) => b.codigo === m.codigoCuenta || String(b.id) === String(m.cuentaBancariaId)
                      );
                      const isViewingDest =
                        selectedAccountFilter !== 'TODAS' &&
                        m.codigoCuentaDestino === selectedAccountFilter &&
                        m.codigoCuenta !== selectedAccountFilter;
                      const destAcc = isViewingDest
                        ? allBankAccounts.find(b => b.codigo === m.codigoCuentaDestino)
                        : undefined;
                      const activeAcc = destAcc || matchedAcc;
                      const movCurrency = String(m.moneda || matchedAcc?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
                      const movCurrSymbol = movCurrency === 'USD' ? '$' : 'C$';
                      const runCurrency = String(activeAcc?.moneda || movCurrency).toUpperCase() === 'USD' ? 'USD' : 'NIO';
                      const runSymbol = runCurrency === 'USD' ? '$' : 'C$';
                      const runInfo = runningBalancesByMovId[String(m.id)];
                      const runningBal = isViewingDest && runInfo?.destBalance !== undefined
                        ? runInfo.destBalance
                        : (runInfo?.originBalance ?? 0);
                      const bankLabel = matchedAcc?.banco || m.nombreBanco || 'Banco';
                      const accountLabel = matchedAcc?.numeroCuenta || m.codigoCuenta || 'Sin cuenta';
                      const beneficiarioDisplay =
                        m.beneficiario ||
                        (m.tipo === 'TRANSFERENCIA'
                          ? m.nombreBancoDestino || m.codigoCuentaDestino || 'Cuenta Destino'
                          : m.cuentaContrapartidaNombre || '—');
                      const methodMeta = resolveBankMethodMeta(m);
                      const hasVoucher = Boolean(comprobantesMap[String(m.id)]);

                      return (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedMovementForDetail(m)}
                          className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                        >
                          <td className="px-3 py-2 whitespace-nowrap">
                            {isDeposit ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                <ArrowUpRight className="w-3 h-3 text-emerald-600" /> DEPÓSITO
                              </span>
                            ) : isRetiro ? (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                <ArrowDownLeft className="w-3 h-3 text-rose-600" /> RETIRO
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                                <ArrowLeftRight className="w-3 h-3 text-blue-600" /> TRASLADO
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 font-mono tabular-nums text-slate-600 whitespace-nowrap text-[11px]">
                            {fechaDisplay}
                          </td>

                          <td className="px-3 py-2 font-mono tabular-nums text-slate-500 whitespace-nowrap text-[11px]">
                            {horaDisplay}
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="font-semibold text-slate-800 block truncate max-w-[165px]" title={bankLabel}>
                              {bankLabel}
                            </span>
                            <span className="font-mono text-[10.5px] text-blue-800 block truncate max-w-[165px]" title={accountLabel}>
                              {accountLabel}
                            </span>
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="text-[11px] font-semibold text-slate-700 block leading-tight">
                              {methodMeta.label}
                            </span>
                            {m.estadoCheque && (
                              <span className={`text-[10px] font-bold block leading-tight mt-0.5 ${
                                m.estadoCheque === 'EMITIDO'
                                  ? 'text-amber-700'
                                  : m.estadoCheque === 'COBRADO'
                                    ? 'text-emerald-700'
                                    : 'text-rose-600'
                              }`}>
                                {m.estadoCheque === 'EMITIDO'
                                  ? 'En Tránsito'
                                  : m.estadoCheque === 'COBRADO'
                                    ? (isDeposit ? 'Liberado' : 'Cobrado')
                                    : 'Anulado'}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 font-medium text-slate-900 max-w-[240px]" title={m.concepto}>
                            <span className="block truncate">{m.concepto}</span>
                            {m.diferencialCambiarioTipo && m.diferencialCambiarioTipo !== 'NEUTRO' && typeof m.diferencialCambiarioNIO === 'number' && (
                              <span className={`block text-[10px] font-mono font-semibold mt-0.5 truncate ${
                                m.diferencialCambiarioTipo === 'GANANCIA' ? 'text-emerald-700' : 'text-rose-600'
                              }`}>
                                T.C. {Number(m.tasaCambioAplicada || 0).toFixed(4)} ·{' '}
                                {m.diferencialCambiarioTipo === 'GANANCIA'
                                  ? `Ganó +C$ ${formatMoney(Math.abs(m.diferencialCambiarioNIO))}`
                                  : `Perdió -C$ ${formatMoney(Math.abs(m.diferencialCambiarioNIO))}`}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 font-mono text-xs text-slate-600 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10.5px]">
                              {m.referencia || 'S/N'}
                            </span>
                          </td>

                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap max-w-[160px] truncate" title={beneficiarioDisplay}>
                            {beneficiarioDisplay}
                          </td>

                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              m.moduloOrigen === 'VENTAS' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                              m.moduloOrigen === 'COMPRAS' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                              m.moduloOrigen === 'GASTOS' ? 'bg-rose-50 text-rose-800 border-rose-200' :
                              m.moduloOrigen === 'COBROS_CXC' ? 'bg-cyan-50 text-cyan-800 border-cyan-200' :
                              m.moduloOrigen === 'PAGOS_CXP' ? 'bg-indigo-50 text-indigo-800 border-indigo-200' :
                              'bg-purple-50 text-purple-800 border-purple-200'
                            }`}>
                              {!m.moduloOrigen || String(m.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : m.moduloOrigen}
                            </span>
                          </td>

                          <td className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                            m.estadoCheque === 'ANULADO'
                              ? 'text-slate-400 bg-slate-50/40'
                              : isDeposit ? 'text-emerald-700 bg-emerald-50/20' : isRetiro ? 'text-rose-700 bg-rose-50/20' : 'text-blue-700 bg-blue-50/20'
                          }`}>
                            <div className={`font-bold text-xs leading-tight ${m.estadoCheque === 'ANULADO' ? 'line-through' : ''}`}>
                              {isDeposit ? '+' : isRetiro ? '-' : '⇄'} {movCurrSymbol} {formatMoney(Number(m.monto || 0))}
                            </div>
                            <div className="text-[10px] font-medium text-slate-400">
                              {formatEquivalentAmount(Number(m.monto || 0), movCurrency)} {movCurrency === 'USD' ? 'NIO' : 'USD'}
                            </div>
                          </td>

                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap bg-slate-50/40">
                            <div className={`font-bold text-xs leading-tight ${runningBal < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                              {runSymbol} {formatMoney(runningBal)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatEquivalentAmount(runningBal, runCurrency)} {runCurrency === 'USD' ? 'NIO' : 'USD'}
                            </div>
                          </td>

                          <td className="px-2 py-2 text-center whitespace-nowrap print:hidden">
                            <div className="inline-flex items-center justify-center gap-1">
                              {hasVoucher && (
                                <span className="text-emerald-600" title="Tiene comprobante / voucher adjunto">
                                  <Paperclip size={13} />
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedMovementForDetail(m);
                                }}
                                className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                title="Ver detalle, trazabilidad y comprobante"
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
      )}

      {/* =========================================================================
          SUB-PESTAÑA 2: CONCILIACIONES BANCARIAS
          ========================================================================= */}
      {activeBankTab === 'conciliacion' && (
        <div className="space-y-2.5 animate-fadeIn">
          {/* Compact Header & Account Selection Panel */}
          <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider whitespace-nowrap">
                  Conciliación Bancaria y Cuadratura Contable
                </h3>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition cursor-pointer border border-slate-200"
                title="Imprimir acta o reporte formal de conciliación bancaria"
              >
                <Printer size={13} />
                <span>Imprimir Acta</span>
              </button>
            </div>

            {/* Selector de Cuenta, Período, Fecha de Corte y Saldo de Extracto */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  1. Cuenta Bancaria a Conciliar
                </label>
                <select
                  value={reconciliationAccount}
                  onChange={(e) => setReconciliationAccount(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                >
                  {bankAccounts.map(b => (
                    <option key={b.codigo} value={b.codigo}>
                      {b.banco} — {b.numeroCuenta || 'S/N'} ({b.moneda || 'NIO'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  2. Período Mensual
                </label>
                <input
                  type="month"
                  value={reconciliationPeriod}
                  onChange={(e) => {
                    const nextPeriod = e.target.value;
                    setReconciliationPeriod(nextPeriod);
                    if (/^\d{4}-\d{2}$/.test(nextPeriod)) {
                      const [yy, mm] = nextPeriod.split('-').map(Number);
                      const lastDay = new Date(yy, mm, 0).getDate();
                      setReconciliationCutoffDate(`${nextPeriod}-${String(lastDay).padStart(2, '0')}`);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  3. Fecha de Corte
                </label>
                <input
                  type="date"
                  value={reconciliationCutoffDate}
                  onChange={(e) => setReconciliationCutoffDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  4. Saldo según Extracto
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1.5 text-xs font-mono font-bold text-slate-400">
                    {reconciliationSummary.currencySymbol}
                  </span>
                  <input
                    type="number"
                    step="any"
                    placeholder="0.00"
                    disabled={Boolean(activeClosedReconciliation)}
                    value={reconciliationExtractBalance}
                    onChange={(e) => setReconciliationExtractBalance(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>

            {/* Banner de Período Cerrado o Barra de Cierre Mensual */}
            {activeClosedReconciliation ? (
              <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <Lock size={14} className="text-slate-600 shrink-0" />
                  <span>
                    Período <strong>{activeClosedReconciliation.periodo}</strong> cerrado el{' '}
                    <span className="font-mono">{activeClosedReconciliation.fechaCorte}</span> por{' '}
                    <strong>{activeClosedReconciliation.cerradoPor}</strong>. Los movimientos de este período están protegidos contra cambios.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrintClosure(activeClosedReconciliation)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md text-[11px] font-semibold transition cursor-pointer"
                >
                  <Printer size={12} /> Ver / Imprimir Acta
                </button>
              </div>
            ) : (
              <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = reconciliationMovements.map(m => m.id);
                      handleConciliarTodos(ids, true);
                    }}
                    disabled={reconciliationMovements.length === 0}
                    className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-lg border border-emerald-200 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    ✓ Verificar Todos ({reconciliationMovements.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ids = reconciliationMovements.map(m => m.id);
                      handleConciliarTodos(ids, false);
                    }}
                    disabled={reconciliationMovements.length === 0}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg border border-slate-200 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    Desmarcar
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 flex-1 lg:max-w-xl">
                  <input
                    type="text"
                    placeholder="Observación de cierre (opcional)..."
                    value={reconciliationNotes}
                    onChange={(e) => setReconciliationNotes(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-700 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleCloseReconciliation}
                    disabled={closingReconciliation || !reconciliationSummary.account}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-lg transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    title="Archivar snapshot oficial del período y bloquear modificaciones"
                  >
                    <Lock size={13} />
                    <span>{closingReconciliation ? 'Cerrando...' : `Cerrar Conciliación (${reconciliationPeriod})`}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Tarjetas Compactas de Conciliación + Banner de Cuadratura */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            {/* Saldo Libros */}
            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">
                Saldo en Libros
              </span>
              <div className="text-sm font-mono font-black text-blue-900 mt-0.5 tabular-nums">
                {reconciliationSummary.currencySymbol} {formatMoney(reconciliationSummary.saldoLibros)}
              </div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {formatEquivalentAmount(reconciliationSummary.saldoLibros, reconciliationSummary.currency)} {reconciliationSummary.currency === 'USD' ? 'NIO' : 'USD'}
              </div>
            </div>

            {/* (+) Depósitos en Tránsito */}
            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider truncate">
                  (+) En Tránsito
                </span>
                <span className="text-[9.5px] font-mono font-bold px-1 rounded bg-emerald-50 text-emerald-700">
                  {reconciliationSummary.pendientesDepositosCount}
                </span>
              </div>
              <div className="text-sm font-mono font-black text-emerald-700 mt-0.5 tabular-nums">
                +{reconciliationSummary.currencySymbol} {formatMoney(reconciliationSummary.ingresosEnTransito)}
              </div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {formatEquivalentAmount(reconciliationSummary.ingresosEnTransito, reconciliationSummary.currency, '+')} {reconciliationSummary.currency === 'USD' ? 'NIO' : 'USD'}
              </div>
            </div>

            {/* (-) Cheques / Egresos Flotantes */}
            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-xs">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider truncate">
                  (-) Flotantes
                </span>
                <span className="text-[9.5px] font-mono font-bold px-1 rounded bg-rose-50 text-rose-700">
                  {reconciliationSummary.pendientesEgresosCount}
                </span>
              </div>
              <div className="text-sm font-mono font-black text-rose-700 mt-0.5 tabular-nums">
                -{reconciliationSummary.currencySymbol} {formatMoney(reconciliationSummary.egresosEnTransito)}
              </div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {formatEquivalentAmount(reconciliationSummary.egresosEnTransito, reconciliationSummary.currency, '-')} {reconciliationSummary.currency === 'USD' ? 'NIO' : 'USD'}
              </div>
            </div>

            {/* (=) Saldo Ajustado Extracto */}
            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-xs">
              <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider block truncate">
                (=) Extracto Ajustado
              </span>
              <div className="text-sm font-mono font-black text-purple-900 mt-0.5 tabular-nums">
                {reconciliationSummary.currencySymbol} {formatMoney(reconciliationSummary.saldoAjustadoExtracto)}
              </div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {formatEquivalentAmount(reconciliationSummary.saldoAjustadoExtracto, reconciliationSummary.currency)} {reconciliationSummary.currency === 'USD' ? 'NIO' : 'USD'}
              </div>
            </div>

            {/* Estado Cuadratura inline */}
            <div className={`col-span-2 lg:col-span-1 px-3 py-2 rounded-xl border shadow-xs flex flex-col justify-center ${
              reconciliationSummary.estaCuadrado
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}>
              <span className="text-[10px] font-extrabold uppercase tracking-wider block truncate">
                {reconciliationSummary.estaCuadrado ? '✓ Cuadrada' : '! Diferencia'}
              </span>
              <div className="text-sm font-mono font-black mt-0.5 tabular-nums">
                {reconciliationSummary.currencySymbol} {formatMoney(reconciliationSummary.diferencia)}
              </div>
              <div className="text-[10px] font-mono opacity-75 tabular-nums">
                {formatEquivalentAmount(reconciliationSummary.diferencia, reconciliationSummary.currency)} {reconciliationSummary.currency === 'USD' ? 'NIO' : 'USD'}
              </div>
            </div>
          </div>

          {/* Tabla de Movimientos para Cotejar */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                  Movimientos para Cotejo de Extracto
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-mono font-bold text-[10px]">
                  {reconciliationMovements.length} operaciones
                </span>
              </div>

              {/* Filtro de Estado de Conciliación */}
              <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setReconciliationFilterStatus('TODOS')}
                  className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                    reconciliationFilterStatus === 'TODOS'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Todos ({reconciliationSummary.totalMovsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReconciliationFilterStatus('PENDIENTES')}
                  className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                    reconciliationFilterStatus === 'PENDIENTES'
                      ? 'bg-white text-amber-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pendientes ({reconciliationSummary.pendientesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReconciliationFilterStatus('CONCILIADOS')}
                  className={`px-2.5 py-0.5 rounded-md transition cursor-pointer ${
                    reconciliationFilterStatus === 'CONCILIADOS'
                      ? 'bg-white text-emerald-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Conciliados ({reconciliationSummary.conciliadosCount})
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-[calc(100vh-305px)] min-h-[360px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Verificado</th>
                    <th className="px-3 py-2 whitespace-nowrap">Fecha</th>
                    <th className="px-3 py-2 whitespace-nowrap">Tipo</th>
                    <th className="px-3 py-2 whitespace-nowrap">Método</th>
                    <th className="px-3 py-2 min-w-[200px]">Concepto / Beneficiario</th>
                    <th className="px-3 py-2 whitespace-nowrap">N° Ref / Cheque</th>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Asiento</th>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Módulo</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">Monto</th>
                    <th className="px-3 py-2 text-center whitespace-nowrap">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {reconciliationMovements.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-12 text-center text-slate-400">
                        <div className="max-w-md mx-auto space-y-2">
                          <CheckCircle2 className="w-8 h-8 text-slate-300 mx-auto" />
                          <p className="font-semibold text-slate-600 text-sm">No hay movimientos en este filtro</p>
                          <p className="text-xs text-slate-400">
                            Cambie de cuenta bancaria o modifique el filtro de estado (Todos, Pendientes o Conciliados).
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    reconciliationMovements.map((m) => {
                      const isDeposit = m.tipo === 'DEPOSITO';
                      const isRetiro = m.tipo === 'RETIRO';
                      const currSymbol = m.moneda === 'USD' ? '$' : 'C$';
                      const associatedAsiento = getAsientoForMovement(m);
                      const methodMeta = resolveBankMethodMeta(m);
                      const movLocked = isMovementInClosedReconciliation(m);

                      return (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedMovementForDetail(m)}
                          className={`hover:bg-slate-50/70 transition-colors cursor-pointer ${
                            m.conciliado ? 'bg-emerald-50/20' : 'bg-amber-50/15'
                          }`}
                        >
                          <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={!!m.conciliado}
                              disabled={movLocked}
                              onChange={() => handleToggleConciliado(m.id)}
                              className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer accent-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed"
                              title={movLocked ? 'Período cerrado en conciliación' : 'Marcar / desmarcar como verificado con extracto bancario'}
                            />
                          </td>

                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {new Date(m.fecha).toLocaleDateString('es-NI', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 font-bold text-[10px] px-2 py-0.5 rounded-full ${
                              isDeposit ? 'bg-emerald-100 text-emerald-800' : isRetiro ? 'bg-rose-100 text-rose-800' : 'bg-blue-100 text-blue-800'
                            }`}>
                              {isDeposit ? '+' : isRetiro ? '-' : '⇄'} {m.tipo}
                            </span>
                          </td>

                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 font-bold text-[10px] px-2 py-0.5 rounded-md border ${methodMeta.badgeClass}`}>
                              {methodMeta.kind === 'TARJETA' && <CreditCard size={11} className="shrink-0" />}
                              {methodMeta.kind === 'TRANSFERENCIA' && <ArrowLeftRight size={11} className="shrink-0" />}
                              {methodMeta.kind === 'CHEQUE' && <FileText size={11} className="shrink-0" />}
                              {methodMeta.kind === 'EFECTIVO' && <DollarSign size={11} className="shrink-0" />}
                              {methodMeta.kind === 'APERTURA' && <Landmark size={11} className="shrink-0" />}
                              {methodMeta.kind === 'AJUSTE_BANCARIO' && <Percent size={11} className="shrink-0" />}
                              <span>{methodMeta.label}</span>
                            </span>
                          </td>

                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900 leading-tight">{m.concepto}</div>
                            {m.cuentaContrapartidaNombre && (
                              <div className="text-[10px] text-slate-400">
                                Contrapartida: {m.cuentaContrapartidaCodigo} - {m.cuentaContrapartidaNombre}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-2 font-mono font-bold text-slate-700 whitespace-nowrap">
                            {m.referencia || '—'}
                          </td>

                          <td className="px-3 py-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            {associatedAsiento ? (
                              <button
                                type="button"
                                onClick={() => setInspectAsiento(associatedAsiento)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-md font-mono font-bold text-[10.5px] transition cursor-pointer"
                                title="Ver asiento contable en partida doble"
                              >
                                <FileText size={11} className="text-blue-600" />
                                <span>{associatedAsiento.numeroAsiento}</span>
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-mono italic">
                                Contabilizado
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              m.moduloOrigen === 'VENTAS' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                              m.moduloOrigen === 'COMPRAS' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                              m.moduloOrigen === 'GASTOS' ? 'bg-rose-50 text-rose-800 border-rose-200' :
                              m.moduloOrigen === 'COBROS_CXC' ? 'bg-cyan-50 text-cyan-800 border-cyan-200' :
                              m.moduloOrigen === 'PAGOS_CXP' ? 'bg-indigo-50 text-indigo-800 border-indigo-200' :
                              'bg-purple-50 text-purple-800 border-purple-200'
                            }`}>
                              {!m.moduloOrigen || String(m.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : m.moduloOrigen}
                            </span>
                          </td>

                          <td className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                            isDeposit ? 'text-emerald-700 bg-emerald-50/20' : isRetiro ? 'text-rose-700 bg-rose-50/20' : 'text-blue-700 bg-blue-50/20'
                          }`}>
                            <div className="font-bold text-xs leading-tight">
                              {isDeposit ? '+' : isRetiro ? '-' : '⇄'} {currSymbol} {formatMoney(Number(m.monto || 0))}
                            </div>
                            <div className="text-[10px] font-medium text-slate-400">
                              {formatEquivalentAmount(Number(m.monto || 0), m.moneda || reconciliationSummary.currency)} {(m.moneda || reconciliationSummary.currency) === 'USD' ? 'NIO' : 'USD'}
                            </div>
                          </td>

                          <td className="px-3 py-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              disabled={movLocked}
                              onClick={() => handleToggleConciliado(m.id)}
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full transition cursor-pointer border disabled:opacity-60 disabled:cursor-not-allowed ${
                                m.conciliado
                                  ? 'text-emerald-700 bg-emerald-50 border-emerald-300 hover:bg-emerald-100'
                                  : 'text-amber-700 bg-amber-50 border-amber-300 hover:bg-amber-100'
                              }`}
                            >
                              {movLocked ? <Lock className="w-3 h-3" /> : <CheckCircle2 className={`w-3.5 h-3.5 ${m.conciliado ? 'text-emerald-600' : 'text-amber-500'}`} />}
                              <span>{m.conciliado ? 'Conciliado' : 'Pendiente'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historial de Conciliaciones Mensuales Cerradas */}
          <BankReconciliationHistory
            closures={conciliacionesCerradas}
            selectedAccountCodigo={reconciliationAccount}
            onPrintClosure={handlePrintClosure}
          />
        </div>
      )}

      {/* =========================================================================
          SUB-PESTAÑA 3: CONTROL DE CHEQUES EN TRÁNSITO
          ========================================================================= */}
      {activeBankTab === 'cheques' && (
        <BankChecksTransitPanel
          movements={allExtractedMovements}
          bankAccounts={allBankAccounts}
          chequesEstado={chequesEstado}
          exchangeRate={exchangeRate}
          canUpdateStatus={canAjustesBancarios}
          onUpdateCheckStatus={handleUpdateCheckStatus}
          onSelectMovement={(mov) => setSelectedMovementForDetail(mov)}
        />
      )}

      {/* =========================================================================
          MODAL: REGISTRAR OPERACIÓN BANCARIA (RETIROS, TRASLADOS, INGRESOS CON ORIGEN)
          ========================================================================= */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full p-4 sm:p-6 space-y-4 sm:space-y-5 my-auto max-h-[92dvh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  Traslado de Fondos
                </h3>
                <p className="text-xs text-slate-500">
                  Mueve fondos entre cuentas bancarias o desde Banco hacia Caja General con control de saldo y diferencial cambiario
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1.5 rounded-lg hover:bg-slate-100 shrink-0"
              >
                ✕
              </button>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 text-rose-800 text-xs p-3.5 rounded-xl border border-rose-200 font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleRegisterBankOperation} className="space-y-4 text-xs">
              {/* Modalidad de Traslado (Solo salientes desde Bancos: Entre Bancos y Banco -> Caja) */}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1.5">Tipo de Traslado *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={bankAccounts.length < 2}
                    onClick={() => {
                      setTipo('TRANSFERENCIA');
                      setMetodoOperacion('Transferencia');
                      if (codigoCuenta === codigoCuentaDestino && bankAccounts.length >= 2) {
                        const alt = bankAccounts.find(b => b.codigo !== codigoCuenta);
                        if (alt) setCodigoCuentaDestino(alt.codigo);
                      }
                      setErrorMsg('');
                    }}
                    className={`p-3 rounded-xl border font-bold flex items-center gap-3 text-left transition ${
                      bankAccounts.length < 2 ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      tipo === 'TRANSFERENCIA'
                        ? 'bg-blue-50 border-blue-500 text-blue-900 ring-2 ring-blue-500/20 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                    title={bankAccounts.length < 2 ? 'Necesitas al menos 2 cuentas bancarias activas' : 'Trasladar fondos entre dos cuentas bancarias'}
                  >
                    <ArrowLeftRight size={18} className="text-blue-600 shrink-0" />
                    <div>
                      <span className="block">Entre Bancos</span>
                      <span className="block text-[10px] font-normal text-blue-700">Banco → Banco (C$ / $)</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTipo('RETIRO');
                      setDestinoDineroTipo('CAJA_GENERAL');
                      setMetodoOperacion('Efectivo / Ventanilla');
                      setErrorMsg('');
                    }}
                    className={`p-3 rounded-xl border font-bold flex items-center gap-3 text-left transition cursor-pointer ${
                      tipo === 'RETIRO'
                        ? 'bg-amber-50 border-amber-500 text-amber-950 ring-2 ring-amber-500/20 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <ArrowDownLeft size={18} className="text-amber-600 shrink-0" />
                    <div>
                      <span className="block">Banco → Caja</span>
                      <span className="block text-[10px] font-normal text-amber-700">Fondear Caja General (Efectivo)</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Cuenta Bancaria de Origen (Emisor / Salida) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 uppercase">
                    Cuenta Bancaria de Origen (Emisor / Salida) *
                  </label>
                  <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md ${
                    selectedOriginBalance >= 0 ? 'bg-slate-100 text-slate-700' : 'bg-rose-100 text-rose-800'
                  }`}>
                    Disp: {selectedOriginAccount?.moneda === 'USD' ? '$' : 'C$'} {formatMoney(selectedOriginBalance)}
                  </span>
                </div>
                <select
                  value={codigoCuenta}
                  onChange={(e) => setCodigoCuenta(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                >
                  {bankAccounts.some(b => b.moneda !== 'USD') && (
                    <optgroup label="Cuentas en Córdobas (C$ NIO)">
                      {bankAccounts.filter(b => b.moneda !== 'USD').map(b => (
                        <option key={b.codigo} value={b.codigo}>
                          {b.banco} — {b.numeroCuenta || 'Sin N°'} (C$) · Saldo: C$ {formatMoney(accountBalances[b.codigo]?.saldo || 0)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {bankAccounts.some(b => b.moneda === 'USD') && (
                    <optgroup label="Cuentas en Dólares ($ USD)">
                      {bankAccounts.filter(b => b.moneda === 'USD').map(b => (
                        <option key={b.codigo} value={b.codigo}>
                          {b.banco} — {b.numeroCuenta || 'Sin N°'} ($) · Saldo: $ {formatMoney(accountBalances[b.codigo]?.saldo || 0)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* DESTINO: Caja General (solo cuando es Banco -> Caja) */}
              {tipo === 'RETIRO' && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                      Cuenta de Destino (Entrada)
                    </span>
                    <span className="text-sm font-black text-slate-900">Caja General (Efectivo C$ NIO)</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-semibold text-slate-500 block">Saldo actual en Caja</span>
                    <span className="font-mono font-extrabold text-sm text-amber-900">
                      {systemCurrency} {formatMoney(cajaDisponible)}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 block">
                      {formatEquivalentAmount(cajaDisponible, 'NIO')} USD
                    </span>
                  </div>
                </div>
              )}

              {/* DESTINO: Cuenta Bancaria (solo cuando es Entre Bancos) */}
              {tipo === 'TRANSFERENCIA' && (
                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-blue-950 uppercase flex items-center gap-1.5">
                      <Landmark size={15} className="text-blue-700" />
                      Cuenta Bancaria de Destino (Receptor / Entrada) *
                    </label>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-white border border-blue-200 text-blue-800">
                      Saldo: {selectedDestAccount?.moneda === 'USD' ? '$' : 'C$'} {formatMoney(accountBalances[codigoCuentaDestino]?.saldo || 0)}
                    </span>
                  </div>
                  <select
                    value={codigoCuentaDestino}
                    onChange={(e) => setCodigoCuentaDestino(e.target.value)}
                    className="w-full px-3 py-2 border border-blue-300 rounded-xl bg-white font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    {bankAccounts.some(b => b.moneda !== 'USD') && (
                      <optgroup label="Cuentas en Córdobas (C$ NIO)">
                        {bankAccounts.filter(b => b.moneda !== 'USD').map(b => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.banco} — {b.numeroCuenta || 'Sin N°'} (C$) · Saldo: C$ {formatMoney(accountBalances[b.codigo]?.saldo || 0)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {bankAccounts.some(b => b.moneda === 'USD') && (
                      <optgroup label="Cuentas en Dólares ($ USD)">
                        {bankAccounts.filter(b => b.moneda === 'USD').map(b => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.banco} — {b.numeroCuenta || 'Sin N°'} ($) · Saldo: $ {formatMoney(accountBalances[b.codigo]?.saldo || 0)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  {isSameAccountError && (
                    <div className="text-[11px] text-rose-700 font-bold bg-rose-50 p-2 rounded-lg border border-rose-200">
                      ⚠ La cuenta de destino no puede ser la misma cuenta de origen.
                    </div>
                  )}
                </div>
              )}

              {/* Monto y Fecha */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">
                    Monto del Traslado ({selectedOriginAccount?.moneda === 'USD' ? 'USD $' : 'C$ NIO'}) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="0.00"
                    value={monto}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (Number(val) < 0) return;
                      setMonto(val);
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {numMontoInput > 0 && !isCrossCurrencyTransfer && (
                    <div className="text-[10.5px] font-mono text-slate-500 mt-1">
                      {formatEquivalentAmount(numMontoInput, selectedOriginAccount?.moneda || 'NIO')}{' '}
                      {selectedOriginAccount?.moneda === 'USD' ? 'NIO' : 'USD'} (T.C. C$ {safeRateForForm.toFixed(4)})
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Fecha de la Operación *</label>
                  <input
                    type="date"
                    required
                    value={fechaMov}
                    onChange={(e) => setFechaMov(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              {/* Conversión de Moneda y Diferencial Cambiario (Dólar <-> Córdoba) */}
              {isCrossCurrencyTransfer && (
                <div className="p-3.5 rounded-2xl border border-indigo-200 bg-indigo-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900">
                      Cambio de Moneda: {transferOriginCurrency === 'USD' ? 'Dólar ($ USD) → Córdoba (C$ NIO)' : 'Córdoba (C$ NIO) → Dólar ($ USD)'}
                    </span>
                    <span className="text-[11px] font-mono font-semibold text-slate-600">
                      T.C. Oficial: C$ {safeRateForForm.toFixed(4)}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 uppercase text-[10.5px]">
                        ¿A qué tasa de cambio se cambió el dinero? (C$ por US$ 1) *
                      </label>
                      <button
                        type="button"
                        onClick={() => setTasaCambioInput(safeRateForForm.toFixed(4))}
                        className="text-[10.5px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                      >
                        Usar oficial
                      </button>
                    </div>
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      required
                      placeholder={safeRateForForm.toFixed(4)}
                      value={tasaCambioInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (Number(val) < 0) return;
                        setTasaCambioInput(val);
                      }}
                      className="w-full px-3 py-2 border border-indigo-300 bg-white rounded-xl font-mono font-bold text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                  </div>

                  {fxPreview && (
                    <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Valor a T.C. oficial</span>
                          <span className="font-mono font-semibold text-slate-700">
                            {fxPreview.destCurrency === 'USD' ? '$' : 'C$'} {formatMoney(fxPreview.expectedDest)} {fxPreview.destCurrency}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">Entra real al destino</span>
                          <span className="font-mono font-black text-sm text-slate-900">
                            {fxPreview.destCurrency === 'USD' ? '$' : 'C$'} {formatMoney(fxPreview.actualDest)} {fxPreview.destCurrency}
                          </span>
                        </div>
                      </div>

                      <div className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-[11.5px] ${
                        fxPreview.tipoDif === 'GANANCIA'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : fxPreview.tipoDif === 'PERDIDA'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}>
                        <span className="font-bold">
                          {fxPreview.tipoDif === 'GANANCIA'
                            ? 'Ganancia cambiaria (ganó en el cambio)'
                            : fxPreview.tipoDif === 'PERDIDA'
                              ? 'Pérdida cambiaria (perdió en el cambio)'
                              : 'Sin diferencial cambiario (paridad oficial)'}
                        </span>
                        <span className="font-mono font-black tabular-nums whitespace-nowrap">
                          {fxPreview.tipoDif === 'GANANCIA'
                            ? `+ C$ ${formatMoney(Math.abs(fxPreview.diffNIO))}`
                            : fxPreview.tipoDif === 'PERDIDA'
                              ? `- C$ ${formatMoney(Math.abs(fxPreview.diffNIO))}`
                              : 'C$ 0.00'}
                          {fxPreview.tipoDif !== 'NEUTRO' && (
                            <span className="text-[10px] font-semibold opacity-80 ml-1">
                              ({fxPreview.diffUSD >= 0 ? '+' : '-'}$ {formatMoney(Math.abs(fxPreview.diffUSD))})
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Método de la operación (Transferencia, Tarjeta, Cheque, Efectivo) */}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Método de Operación *</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { value: 'Transferencia', label: 'Transferencia' },
                    { value: 'Tarjeta', label: 'Tarjeta' },
                    { value: 'Cheque', label: 'Cheque' },
                    { value: 'Efectivo / Ventanilla', label: 'Efectivo' }
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setMetodoOperacion(opt.value)}
                      className={`px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        metodoOperacion === opt.value
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Overdraft Warning Banner */}
              {isOverdraftWarning && (
                <div className="bg-rose-50 border border-rose-300 p-3 rounded-xl text-rose-900 text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-rose-700">
                    <AlertCircle size={15} />
                    <span>ALERTA DE SALDO INSUFICIENTE (SOBREGIRO NO PERMITIDO)</span>
                  </div>
                  <p className="text-[11px]">
                    La cuenta bancaria tiene un saldo disponible actual de{' '}
                    <strong>
                      {selectedOriginAccount?.moneda === 'USD' ? '$' : 'C$'} {formatMoney(selectedOriginBalance)}
                    </strong>
                    , pero el traslado solicita{' '}
                    <strong>
                      {selectedOriginAccount?.moneda === 'USD' ? '$' : 'C$'} {formatMoney(numMontoInput)}
                    </strong>
                    .
                  </p>
                </div>
              )}

              {/* Concepto */}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Concepto *</label>
                <input
                  type="text"
                  required
                  placeholder={
                    tipo === 'TRANSFERENCIA'
                      ? 'Ej. Traslado interbancario / cambio de divisas entre cuentas...'
                      : 'Ej. Traslado de banco a Caja General para fondo de efectivo...'
                  }
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* N° Comprobante / Voucher / Referencia */}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">
                  N° Comprobante / Voucher / Referencia Bancaria (ACH/UniRed)
                </label>
                <input
                  type="text"
                  placeholder="Ej. VOUCHER-98124, TRANSF-ACH-88219, CHQ-00102"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* Form Buttons */}
              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 border border-slate-200 text-slate-600 font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || isOverdraftWarning || isSameAccountError || isInvalidExchangeRate}
                  className={`w-full sm:w-auto px-5 py-2.5 sm:py-2 font-bold rounded-xl shadow-xs transition-colors cursor-pointer text-white ${
                    submitting || isOverdraftWarning || isSameAccountError || isInvalidExchangeRate
                      ? 'bg-slate-300 cursor-not-allowed text-slate-500'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {submitting ? 'Procesando...' : 'Registrar Traslado'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          MODAL: INSPECCIÓN DE ASIENTO CONTABLE OFICIAL GENERADO
          ========================================================================= */}
      {inspectAsiento && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full p-4 sm:p-6 space-y-4 sm:space-y-5 my-auto max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold font-mono uppercase bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                  {inspectAsiento.numeroAsiento}
                </span>
                <h3 className="text-lg sm:text-xl font-black text-slate-900 mt-1">
                  Comprobante Contable de Tesorería
                </h3>
                <p className="text-xs text-slate-500">
                  {inspectAsiento.glosa}
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setInspectAsiento(null)} 
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1.5 rounded-lg hover:bg-slate-100 shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs">
              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Fecha de Asiento</span>
                <span className="font-mono font-bold text-slate-800">
                  {new Date(inspectAsiento.fecha).toLocaleDateString('es-NI', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric'
                  })}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Módulo Origen</span>
                <span className="font-bold text-blue-700">
                  {inspectAsiento.modulo} ({inspectAsiento.creadoPor || 'TESORERIA'})
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Estado Contable</span>
                <span className="font-bold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 size={13} /> {inspectAsiento.estado || 'REGISTRADO'}
                </span>
              </div>
            </div>

            {/* Lines Table */}
            <div className="border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10.5px]">
                  <tr>
                    <th className="py-2.5 px-3">Código</th>
                    <th className="py-2.5 px-3">Cuenta Contable</th>
                    <th className="py-2.5 px-3">Concepto</th>
                    <th className="py-2.5 px-3 text-right">Debe ({systemCurrency})</th>
                    <th className="py-2.5 px-3 text-right">Haber ({systemCurrency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {inspectAsiento.lineas.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-bold text-blue-800">{l.codigoCuenta}</td>
                      <td className="py-2.5 px-3 font-sans text-slate-900">{l.nombreCuenta}</td>
                      <td className="py-2.5 px-3 font-sans text-slate-500 text-[11px] truncate max-w-xs">{l.concepto}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                        {Number(l.debe) > 0 ? `${systemCurrency} ${Number(l.debe).toFixed(2)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-rose-700">
                        {Number(l.haber) > 0 ? `${systemCurrency} ${Number(l.haber).toFixed(2)}` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100/80 font-mono font-bold text-xs border-t border-slate-200">
                  <tr>
                    <td colSpan={3} className="py-2.5 px-3 text-right font-sans uppercase text-slate-800">
                      Totales Cuadrados:
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-800 font-extrabold">
                      {systemCurrency} {Number(inspectAsiento.totalDebe).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-800 font-extrabold">
                      {systemCurrency} {Number(inspectAsiento.totalHaber).toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span className="flex items-center gap-1.5 text-emerald-700 font-bold">
                <Check className="w-4 h-4 text-emerald-600" /> Partida Doble Verificada (Diferencia: {systemCurrency} 0.00)
              </span>

              <div className="flex items-center gap-2">
                {onNavigateToTab && (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectAsiento(null);
                      onNavigateToTab('contabilidad');
                    }}
                    className="flex items-center gap-1 text-blue-600 hover:text-blue-800 font-bold underline cursor-pointer"
                  >
                    <ExternalLink size={14} /> Ir a Contabilidad
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectAsiento(null)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          RIGHT-SIDE DRAWER: CREAR / EDITAR CUENTA BANCARIA
          ========================================================================= */}
      <AnimatePresence>
        {showAccountDrawer && (
          <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs">
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col border-l border-slate-200"
            >
              {/* Drawer Header */}
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                    <Landmark size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {editingAccount ? 'Editar Cuenta Bancaria' : 'Nueva Cuenta Bancaria'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Disponible inmediatamente en Ventas, Compras, Gastos, CxC, CxP y Planillas
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAccountDrawer(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer"
                  aria-label="Cerrar panel"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Drawer Form Body */}
              <form onSubmit={handleSaveBankAccount} className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
                  {accountDrawerNotice && (
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 flex items-start gap-2">
                      <AlertCircle size={15} className="text-blue-600 shrink-0 mt-0.5" />
                      <span>{accountDrawerNotice}</span>
                    </div>
                  )}

                  {accError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-start gap-2">
                      <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                      <span>{accError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Banco o institución financiera *
                    </label>
                    <input
                      type="text"
                      list="bancos-nicaragua-sugerencias"
                      value={accBanco}
                      onChange={(e) => setAccBanco(e.target.value)}
                      placeholder="Ej: BAC Credomatic, Banpro, Lafise..."
                      required
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                    />
                    <datalist id="bancos-nicaragua-sugerencias">
                      <option value="BAC Credomatic" />
                      <option value="Banpro" />
                      <option value="Lafise Bancentro" />
                      <option value="Ficohsa" />
                      <option value="Avanz" />
                      <option value="BDF" />
                      <option value="Banco Atlántida" />
                    </datalist>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Número de cuenta *
                    </label>
                    <input
                      type="text"
                      value={accNumeroCuenta}
                      onChange={(e) => setAccNumeroCuenta(e.target.value)}
                      placeholder="Ej: 360-124589-0"
                      required
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Tipo de cuenta *
                      </label>
                      <select
                        value={accTipoCuenta}
                        onChange={(e) => setAccTipoCuenta(e.target.value)}
                        className="w-full h-10 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="Cuenta Corriente">Cuenta Corriente</option>
                        <option value="Cuenta de Ahorro">Cuenta de Ahorro</option>
                        <option value="Cuenta Empresarial">Cuenta Empresarial</option>
                        <option value="Billetera / POS">Billetera / POS</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Moneda *
                      </label>
                      <select
                        value={accMoneda}
                        onChange={(e) => setAccMoneda(e.target.value as 'NIO' | 'USD')}
                        className="w-full h-10 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="NIO">Córdobas (NIO / C$)</option>
                        <option value="USD">Dólares (USD / $)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 block">
                      Titular o alias (opcional)
                    </label>
                    <input
                      type="text"
                      value={accTitular}
                      onChange={(e) => setAccTitular(e.target.value)}
                      placeholder="Ej: Cuenta Principal Operaciones"
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  {!editingAccount ? (
                    <div className="space-y-1.5 pt-1">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Saldo inicial de apertura ({accMoneda === 'USD' ? '$' : 'C$'})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={accSaldoInicial}
                        onChange={(e) => setAccSaldoInicial(e.target.value)}
                        placeholder="0.00"
                        className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                      />
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Si ingresas un monto mayor a cero, se registrará automáticamente como depósito inicial de apertura para habilitar pagos y retiros desde esta cuenta.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5 pt-1">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Estado de la cuenta
                      </label>
                      <select
                        value={accEstado}
                        onChange={(e) => setAccEstado(e.target.value as 'Activa' | 'Inactiva')}
                        className="w-full h-10 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="Activa">Activa (visible para pagos y cobros)</option>
                        <option value="Inactiva">Inactiva (oculta en nuevos movimientos)</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Drawer Footer */}
                <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAccountDrawer(false)}
                    disabled={accSaving}
                    className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={accSaving}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>{accSaving ? 'Guardando...' : editingAccount ? 'Guardar Cambios' : 'Crear Cuenta Bancaria'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal: Cargos e Intereses Bancarios (Notas de Débito / Crédito) */}
      <BankChargeModal
        open={showChargeModal}
        onClose={() => setShowChargeModal(false)}
        bankAccounts={bankAccounts}
        accountBalances={accountBalances}
        exchangeRate={exchangeRate}
        submitting={chargeSubmitting}
        externalError={chargeError}
        onSubmit={handleSubmitBankCharge}
      />

      {/* Drawer: Detalle, Trazabilidad y Comprobante por Movimiento */}
      <BankMovementDetailDrawer
        movement={selectedMovementForDetail}
        onClose={() => setSelectedMovementForDetail(null)}
        bankAccount={
          selectedMovementForDetail
            ? allBankAccounts.find(
                b =>
                  b.codigo === selectedMovementForDetail.codigoCuenta ||
                  String(b.id) === String(selectedMovementForDetail.cuentaBancariaId)
              )
            : undefined
        }
        methodLabel={selectedMovementForDetail ? resolveBankMethodMeta(selectedMovementForDetail).label : ''}
        runningBalance={
          selectedMovementForDetail
            ? runningBalancesByMovId[String(selectedMovementForDetail.id)]?.originBalance
            : undefined
        }
        exchangeRate={exchangeRate}
        voucher={selectedMovementForDetail ? comprobantesMap[String(selectedMovementForDetail.id)] : undefined}
        invoices={invoices}
        purchases={purchases}
        gastos={gastos}
        canUploadVoucher={canAjustesBancarios}
        onSaveVoucher={handleSaveVoucher}
        onNavigateToTab={onNavigateToTab}
      />

      {/* Modal Formal de Acta de Conciliación Cerrada (Imprimible) */}
      {printingClosure && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-mono text-slate-500">
                  ACTA DE CONCILIACIÓN BANCARIA · PERÍODO {printingClosure.periodo}
                </div>
                <h3 className="text-base font-black text-slate-900 mt-0.5">
                  {printingClosure.cuentaNombre}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5">
                  Corte al {printingClosure.fechaCorte} · T.C. C$ {Number(printingClosure.tasaCambio || 36.6243).toFixed(4)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrintingClosure(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer print:hidden"
                aria-label="Cerrar acta"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="font-sans text-slate-600">Saldo según Libros (ERP)</span>
                <strong className="text-slate-900">
                  {printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.saldoLibros)}
                </strong>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="font-sans text-slate-600">Saldo según Extracto Bancario</span>
                <strong className="text-slate-900">
                  {printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.saldoExtracto)}
                </strong>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="font-sans text-emerald-700">(+) Depósitos en Tránsito</span>
                <span className="text-emerald-700">
                  +{printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.ingresosEnTransito)}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="font-sans text-rose-700">(-) Cheques / Egresos Flotantes</span>
                <span className="text-rose-700">
                  -{printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.egresosEnTransito)}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200 font-bold">
                <span className="font-sans text-slate-900">(=) Saldo Ajustado según Extracto</span>
                <span className="text-slate-900">
                  {printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.saldoAjustadoExtracto)}
                </span>
              </div>
              <div className="flex justify-between py-2 font-black text-sm">
                <span className="font-sans text-slate-900">Diferencia de Cuadratura</span>
                <span className={printingClosure.estaCuadrado ? 'text-emerald-700' : 'text-amber-700'}>
                  {printingClosure.moneda === 'USD' ? '$' : 'C$'} {formatMoney(printingClosure.diferencia)}
                </span>
              </div>
            </div>

            {printingClosure.notas && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
                <strong className="block text-[10.5px] uppercase text-slate-500 mb-0.5">Observaciones</strong>
                {printingClosure.notas}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                Cerrado por <strong>{printingClosure.cerradoPor}</strong> · {printingClosure.conciliadosCount}/{printingClosure.totalMovimientos} verificados
              </span>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer"
                >
                  <Printer size={13} /> Imprimir
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingClosure(null)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg font-semibold cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
