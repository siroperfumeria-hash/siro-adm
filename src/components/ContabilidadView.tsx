import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Download,
  Search,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  X,
  TrendingUp,
  Scale,
  ArrowLeftRight,
  Landmark,
  BookOpen,
  CalendarCheck2,
  Calendar,
  ChevronDown,
  Printer,
  Plus,
  Minus,
  Eye,
  Ban,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  Client,
  CreditDebitNote,
  Gasto,
  Invoice,
  MovimientoFinanciero,
  Planilla,
  Product,
  Purchase,
  SubtipoCapital,
  Supplier,
} from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { getOperationalBankAccounts, getSystemExchangeRate } from '../utils/systemOptions';
import { hoyLocal } from '../utils/dateUtils';
import { formatMoney } from '../utils/formatters';
import { hasActiveSession, authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import AccountingMovementDetailDrawer, {
  ORIGIN_MODULE_META,
  resolveTransferRoute,
  resolveUsdInfo,
} from './contabilidad/AccountingMovementDetailDrawer';
import {
  AccountingAuditModal,
  AccountingMonthlyEvolutionTab,
  AccountingPrintReportModal,
} from './contabilidad/AccountingReportsAndModals';

interface ContabilidadViewProps {
  invoices?: Invoice[];
  purchases?: Purchase[];
  creditDebitNotes?: CreditDebitNote[];
  clients?: Client[];
  suppliers?: Supplier[];
  products?: Product[];
  onViewportLockChange?: (locked: boolean) => void;
  onNavigateToTab?: (tab: string) => void;
}

type ContabilidadTab = 'libro' | 'estados' | 'cierre';
type EstadoFinancieroView = 'ganancias' | 'balance' | 'flujo';
type DatePreset = 'MES_ACTUAL' | 'MES_ANTERIOR' | 'PERIODO' | 'PERSONALIZADO';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function formatPeriodoLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const mIdx = Number(mStr) - 1;
  if (!yStr || mIdx < 0 || mIdx > 11) return ym;
  return `${MONTH_NAMES_ES[mIdx]} ${yStr}`;
}

interface CapitalActionConfig {
  subtipo: SubtipoCapital;
  titulo: string;
  subtitulo: string;
  tipoSigno: '+' | '−';
  accent: 'emerald' | 'amber' | 'sky' | 'slate' | 'violet';
  placeholderConcepto: string;
  placeholderTercero: string;
  labelTercero: string;
  requiresOriginBalance: boolean;
}

const CAPITAL_ACTIONS: CapitalActionConfig[] = [
  {
    subtipo: 'APORTE_DUENO',
    titulo: '+ Aporte del dueño',
    subtitulo: 'Dinero que pones en el negocio (aumenta Caja o Banco y Capital Aportado)',
    tipoSigno: '+',
    accent: 'emerald',
    placeholderConcepto: 'Ej. Aporte para capital de trabajo o compra de inventario',
    placeholderTercero: 'Nombre del propietario o socio',
    labelTercero: 'Propietario / Socio',
    requiresOriginBalance: false,
  },
  {
    subtipo: 'RETIRO_DUENO',
    titulo: '− Retiro de ganancias del dueño',
    subtitulo: 'Dinero que retiras para uso personal (no infla los gastos del negocio)',
    tipoSigno: '−',
    accent: 'amber',
    placeholderConcepto: 'Ej. Retiro mensual de ganancias del propietario',
    placeholderTercero: 'Nombre del propietario',
    labelTercero: 'Propietario',
    requiresOriginBalance: true,
  },
  {
    subtipo: 'PAGO_CUOTA_FIJA',
    titulo: 'Pago de Cuota Fija DGI',
    subtitulo: 'Registra el pago mensual de tu Cuota Fija con número de recibo',
    tipoSigno: '−',
    accent: 'violet',
    placeholderConcepto: 'Ej. Pago mensual Cuota Fija DGI',
    placeholderTercero: 'Dirección General de Ingresos (DGI)',
    labelTercero: 'Institución',
    requiresOriginBalance: true,
  },
];

const LEDGER_ORIGIN_OPTIONS = [
  { value: 'TODOS', label: 'Todos los módulos' },
  { value: 'VENTAS', label: 'Ventas' },
  { value: 'COMPRAS', label: 'Compras' },
  { value: 'GASTOS', label: 'Gastos' },
  { value: 'CXC', label: 'Cuentas por Cobrar (CxC)' },
  { value: 'CXP', label: 'Cuentas por Pagar (CxP)' },
  { value: 'PLANILLA', label: 'Planilla' },
  { value: 'CAJA', label: 'Caja' },
  { value: 'BANCOS', label: 'Bancos' },
  { value: 'INVENTARIO', label: 'Inventario' },
  { value: 'CAPITAL', label: 'Capital y Ajustes' },
  { value: 'TRIBUTOS', label: 'Impuestos' },
  { value: 'ACTIVOS_FIJOS', label: 'Equipos y Activos' },
  { value: 'NOTAS', label: 'Notas Crédito / Débito' },
];

function readStorageArray<T>(key: string): T[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getMonthRange(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getPreviousMonthYm(baseDate: string): string {
  const [y, m] = baseDate.slice(0, 7).split('-').map(Number);
  const dt = new Date(y, m - 2, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export default function ContabilidadView({
  invoices = [],
  purchases = [],
  creditDebitNotes = [],
  products = [],
  onViewportLockChange,
  onNavigateToTab,
}: ContabilidadViewProps) {
  const { currentUser, can } = useUserPermissions();
  const isAdmin =
    String(currentUser?.role || '').toUpperCase() === 'ADMINISTRADOR';
  const canPeriodos = can('contabilidad.periodos') || isAdmin;
  const canCapital =
    can('contabilidad.asientos_manuales') ||
    can('contabilidad.periodos') ||
    isAdmin ||
    String(currentUser?.role || '').toUpperCase() === 'CONTADOR';

  const [activeTab, setActiveTab] = useState<ContabilidadTab>('libro');
  const [estadoView, setEstadoView] = useState<EstadoFinancieroView>('ganancias');
  const [tick, setTick] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [exchangeRate] = useState<number>(() => getSystemExchangeRate());

  // Fechas para Libro general y Estados financieros (Ganancias / Flujo)
  const [datePreset, setDatePreset] = useState<DatePreset>('MES_ACTUAL');
  const [selectedPeriodoYm, setSelectedPeriodoYm] = useState<string>(() => hoyLocal().slice(0, 7));
  const [periodDropdownOpen, setPeriodDropdownOpen] = useState(false);
  const periodDropdownRef = useRef<HTMLDivElement | null>(null);
  const [startDate, setStartDate] = useState(() => `${hoyLocal().slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(() => hoyLocal());

  // Fecha de corte para Tab 2 (¿Qué tengo y qué debo?)
  const [fechaCorte, setFechaCorte] = useState(() => hoyLocal());

  // Evolución mensual inline en Tab 1
  const [showEvolution, setShowEvolution] = useState(false);
  const [evolutionMonths, setEvolutionMonths] = useState<6 | 12>(6);

  // Filtros de Tab 5 (Libro general)
  const [search, setSearch] = useState('');
  const [moduloFilter, setModuloFilter] = useState('TODOS');
  const [estadoFilter, setEstadoFilter] = useState<'ACTIVO' | 'ANULADO' | 'TODOS'>('ACTIVO');

  // Mes seleccionado en Tab 6 (Cierre de mes y reportes)
  const [selectedClosingMonth, setSelectedClosingMonth] = useState(() => hoyLocal().slice(0, 7));

  // Modales y Drawer
  const [selectedMovement, setSelectedMovement] = useState<MovimientoFinanciero | null>(null);
  const [printModalState, setPrintModalState] = useState<{
    open: boolean;
    section: 'COMPLETO' | 'GANANCIAS' | 'BALANCE' | 'FLUJO' | 'LIBRO';
  }>({ open: false, section: 'COMPLETO' });
  const [showAuditModal, setShowAuditModal] = useState(false);

  // Modal guiado de Capital y Ajustes (Tab 4)
  const [activeCapitalAction, setActiveCapitalAction] = useState<CapitalActionConfig | null>(null);
  const [capFecha, setCapFecha] = useState(() => hoyLocal());
  const [capMonto, setCapMonto] = useState('');
  const [capMedio, setCapMedio] = useState<'CAJA' | 'BANCO'>('CAJA');
  const [capBancoId, setCapBancoId] = useState('');
  const [capConcepto, setCapConcepto] = useState('');
  const [capTercero, setCapTercero] = useState('');
  const [capReferencia, setCapReferencia] = useState('');
  const [capPeriodoFiscal, setCapPeriodoFiscal] = useState(() => hoyLocal().slice(0, 7));
  const [capNotas, setCapNotas] = useState('');
  const [capSubmitting, setCapSubmitting] = useState(false);

  // Modal de anulación segura (sin borrar) para movimientos de Capital
  const [annulTarget, setAnnulTarget] = useState<MovimientoFinanciero | null>(null);
  const [annulMotivo, setAnnulMotivo] = useState('');
  const [annulSubmitting, setAnnulSubmitting] = useState(false);

  // Modales de Cierre / Reapertura de mes (Tab 6)
  const [closingPeriodoTarget, setClosingPeriodoTarget] = useState<string | null>(null);
  const [closingNotas, setClosingNotas] = useState('');
  const [closingSubmitting, setClosingSubmitting] = useState(false);

  const [reopeningPeriodoTarget, setReopeningPeriodoTarget] = useState<string | null>(null);
  const [reopeningMotivo, setReopeningMotivo] = useState('');
  const [reopeningSubmitting, setReopeningSubmitting] = useState(false);

  useEffect(() => {
    const unsub = accountingEngine.subscribe(() => setTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    if (onViewportLockChange) {
      onViewportLockChange(
        Boolean(
          activeCapitalAction ||
            annulTarget ||
            closingPeriodoTarget ||
            reopeningPeriodoTarget ||
            printModalState.open ||
            showAuditModal ||
            selectedMovement
        )
      );
    }
    return () => {
      if (onViewportLockChange) onViewportLockChange(false);
    };
  }, [
    activeCapitalAction,
    annulTarget,
    closingPeriodoTarget,
    reopeningPeriodoTarget,
    printModalState.open,
    showAuditModal,
    selectedMovement,
    onViewportLockChange,
  ]);

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  };

  const bankAccounts = useMemo(() => {
    void tick;
    return getOperationalBankAccounts();
  }, [tick]);

  useEffect(() => {
    if (!periodDropdownOpen) return;
    const onDocClick = (event: MouseEvent) => {
      if (periodDropdownRef.current && !periodDropdownRef.current.contains(event.target as Node)) {
        setPeriodDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [periodDropdownOpen]);

  const applyDatePreset = (preset: 'MES_ACTUAL' | 'MES_ANTERIOR') => {
    setDatePreset(preset);
    setPeriodDropdownOpen(false);
    const today = hoyLocal();
    if (preset === 'MES_ACTUAL') {
      const currentYm = today.slice(0, 7);
      setSelectedPeriodoYm(currentYm);
      setStartDate(`${currentYm}-01`);
      setEndDate(today);
    } else if (preset === 'MES_ANTERIOR') {
      const prevYm = getPreviousMonthYm(today);
      const { start, end } = getMonthRange(prevYm);
      setSelectedPeriodoYm(prevYm);
      setStartDate(start);
      setEndDate(end);
    }
  };

  const applySelectedPeriodo = (ym: string) => {
    const today = hoyLocal();
    const currentYm = today.slice(0, 7);
    const prevYm = getPreviousMonthYm(today);
    setSelectedPeriodoYm(ym);
    setPeriodDropdownOpen(false);
    if (ym === currentYm) {
      setDatePreset('MES_ACTUAL');
      setStartDate(`${ym}-01`);
      setEndDate(today);
    } else if (ym === prevYm) {
      const { start, end } = getMonthRange(ym);
      setDatePreset('MES_ANTERIOR');
      setStartDate(start);
      setEndDate(end);
    } else {
      const { start, end } = getMonthRange(ym);
      setDatePreset('PERIODO');
      setStartDate(start);
      setEndDate(end);
    }
  };

  // Cálculos de los submódulos
  const periodos = useMemo(() => {
    void tick;
    return accountingEngine
      .getPeriodos()
      .slice()
      .sort((a, b) => String(b.periodo).localeCompare(String(a.periodo)));
  }, [tick]);

  const periodMonthOptions = useMemo(() => {
    void tick;
    const today = hoyLocal();
    const [baseY, baseM] = today.slice(0, 7).split('-').map(Number);
    const ymSet = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const dt = new Date(baseY, baseM - 1 - i, 1);
      ymSet.add(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    }
    periodos.forEach((p) => {
      if (/^\d{4}-\d{2}$/.test(String(p.periodo || ''))) ymSet.add(p.periodo);
    });
    accountingEngine.getMovimientos({ incluirAnulados: true }).forEach((m) => {
      const ym = String(m.periodo || m.fecha?.slice(0, 7) || '');
      if (/^\d{4}-\d{2}$/.test(ym)) ymSet.add(ym);
    });
    const closedSet = new Set(periodos.filter((p) => p.estado === 'CERRADO').map((p) => p.periodo));
    return Array.from(ymSet)
      .sort((a, b) => b.localeCompare(a))
      .map((ym) => ({
        ym,
        label: formatPeriodoLabel(ym),
        cerrado: closedSet.has(ym),
      }));
  }, [tick, periodos]);

  const auditoriaLogs = useMemo(() => {
    void tick;
    return accountingEngine.getAuditoria();
  }, [tick]);

  const estadoResultados = useMemo(() => {
    void tick;
    return accountingEngine.getEstadoResultadosNegocio({
      startDate,
      endDate,
      invoices,
    });
  }, [tick, startDate, endDate, invoices]);

  const balanceNegocio = useMemo(() => {
    void tick;
    return accountingEngine.getBalanceNegocio({
      fechaCorte,
      products,
      invoices,
      purchases,
    });
  }, [tick, fechaCorte, products, invoices, purchases]);

  const flujoDinero = useMemo(() => {
    void tick;
    return accountingEngine.getFlujoDineroNegocio({
      startDate,
      endDate,
      invoices,
    });
  }, [tick, startDate, endDate, invoices]);

  const evolucionMensual = useMemo(() => {
    void tick;
    return accountingEngine.getEvolucionMensual({
      months: evolutionMonths,
      endDate,
      invoices,
    });
  }, [tick, evolutionMonths, endDate, invoices]);

  const capitalCount = useMemo(() => {
    void tick;
    return accountingEngine
      .getMovimientos({ startDate, endDate, incluirAnulados: false })
      .filter((m) => m.moduloOrigen === 'CAPITAL' || m.subtipoCapital !== undefined).length;
  }, [tick, startDate, endDate]);

  const libroMovimientos = useMemo(() => {
    void tick;
    const list = accountingEngine.getMovimientos({
      startDate,
      endDate,
      moduloOrigen: moduloFilter,
      incluirAnulados: estadoFilter !== 'ACTIVO',
      search,
    });
    if (estadoFilter === 'ANULADO') {
      return list.filter((m) => m.estado === 'ANULADO');
    }
    return list;
  }, [tick, startDate, endDate, moduloFilter, estadoFilter, search]);

  const checklistCierre = useMemo(() => {
    void tick;
    return accountingEngine.getChecklistCierreMes({
      periodo: selectedClosingMonth,
      invoices,
      purchases,
    });
  }, [tick, selectedClosingMonth, invoices, purchases]);

  const resumenCuotaFija = useMemo(() => {
    void tick;
    return accountingEngine.getResumenCuotaFija({
      periodo: selectedClosingMonth,
      invoices,
      products,
    });
  }, [tick, selectedClosingMonth, invoices, products]);

  const closingMonthStats = useMemo(() => {
    void tick;
    const { start, end } = getMonthRange(selectedClosingMonth);
    const er = accountingEngine.getEstadoResultadosNegocio({ startDate: start, endDate: end, invoices });
    const bal = accountingEngine.getBalanceNegocio({ fechaCorte: end, products, invoices, purchases });
    const movsCount = accountingEngine.getMovimientos({ periodo: selectedClosingMonth, incluirAnulados: false }).length;
    const periodObj = periodos.find((p) => p.periodo === selectedClosingMonth);
    return { er, bal, movsCount, periodObj };
  }, [tick, selectedClosingMonth, invoices, products, purchases, periodos]);

  const saldoCajaActual = useMemo(() => {
    void tick;
    return Math.max(0, accountingEngine.getSaldoCaja());
  }, [tick]);

  const saldoBancoActual = useMemo(() => {
    void tick;
    return Math.max(0, accountingEngine.getSaldoBanco());
  }, [tick]);

  // Sincronización bajo demanda con módulos operativos
  const handleSyncNow = () => {
    const gastos = readStorageArray<Gasto>('erp_gastos');
    const planillas = readStorageArray<Planilla>('erp_planillas');
    const liquidaciones = readStorageArray<any>('erp_liquidaciones');
    const aguinaldos = readStorageArray<any>('erp_aguinaldos');
    const activosFijos = readStorageArray<any>('erp_activos_fijos');
    const res = accountingEngine.syncAllModulesNow({
      invoices,
      purchases,
      gastos,
      creditDebitNotes,
      planillas,
      liquidaciones,
      aguinaldos,
      activosFijos,
    });
    showToast(
      'success',
      res.syncedCount > 0
        ? `Se actualizaron ${res.syncedCount} movimiento(s) desde tus módulos operativos.`
        : 'Tus datos ya están al día con todos los módulos.'
    );
  };

  // Abrir modal guiado de Capital y Ajustes
  const openCapitalModal = (cfg: CapitalActionConfig) => {
    setActiveCapitalAction(cfg);
    setCapFecha(hoyLocal());
    setCapMonto('');
    setCapMedio('CAJA');
    setCapBancoId(bankAccounts[0]?.codigo || bankAccounts[0]?.id || '');
    setCapConcepto('');
    setCapTercero(cfg.subtipo === 'PAGO_CUOTA_FIJA' ? 'Dirección General de Ingresos (DGI)' : '');
    setCapReferencia('');
    setCapPeriodoFiscal(hoyLocal().slice(0, 7));
    setCapNotas('');
  };

  const handleSubmitCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCapitalAction) return;

    const montoFinal = Number(capMonto || 0);

    if (!Number.isFinite(montoFinal) || montoFinal <= 0) {
      showToast('error', 'Ingresa un monto válido mayor a cero.');
      return;
    }

    const selectedBank =
      capMedio === 'BANCO'
        ? bankAccounts.find((b) => String(b.codigo || b.id) === String(capBancoId) || String(b.id) === String(capBancoId))
        : undefined;

    if (capMedio === 'BANCO' && bankAccounts.length > 0 && !selectedBank) {
      showToast('error', 'Selecciona la cuenta bancaria que corresponde al movimiento.');
      return;
    }

    setCapSubmitting(true);
    try {
      // 1. Validación local rápida + armado del movimiento balanceado
      const res = accountingEngine.registrarMovimientoCapital({
        subtipo: activeCapitalAction.subtipo,
        fecha: capFecha,
        monto: montoFinal,
        medioPago: capMedio,
        cuentaBancariaId: selectedBank ? String(selectedBank.codigo || selectedBank.id) : undefined,
        cuentaBancariaNombre: selectedBank?.nombre,
        concepto: capConcepto.trim() || undefined,
        terceroNombre: capTercero.trim() || undefined,
        referencia: capReferencia.trim() || undefined,
        periodoFiscal: activeCapitalAction.subtipo === 'PAGO_CUOTA_FIJA' ? capPeriodoFiscal : undefined,
        notas: capNotas.trim() || undefined,
        usuario: currentUser?.name || 'Administrador',
      });

      if (!res.ok || !res.movimiento) {
        showToast('error', res.message || 'No se pudo registrar el movimiento.');
        return;
      }

      // 2. Persistencia en servidor (si hay sesión activa); si el servidor rechaza, revertimos el provisional local
      if (hasActiveSession()) {
        const resp = await fetch('/api/contabilidad/movimientos', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(res.movimiento),
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          accountingEngine.discardUncommittedMovement(res.movimiento.id);
          showToast('error', errData.error || 'El servidor rechazó el registro. Verifica el saldo disponible y que el mes esté abierto.');
          return;
        }
      }

      setActiveCapitalAction(null);
      showToast('success', `${activeCapitalAction.titulo} registrado correctamente (C$ ${formatMoney(montoFinal)}).`);
    } catch (err: any) {
      showToast('error', err?.message || 'Error de conexión al guardar el movimiento.');
    } finally {
      setCapSubmitting(false);
    }
  };

  // Anulación segura de un movimiento de Capital (nunca borra)
  const handleConfirmAnnulCapital = async () => {
    if (!annulTarget) return;
    const motivo = annulMotivo.trim();
    if (!motivo) {
      showToast('error', 'Indica el motivo de la anulación para dejar constancia.');
      return;
    }
    setAnnulSubmitting(true);
    try {
      if (hasActiveSession()) {
        const resp = await fetch(`/api/contabilidad/movimientos/${encodeURIComponent(annulTarget.id)}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: 'ANULAR', motivo }),
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          showToast('error', errData.error || 'No se pudo anular el movimiento en el servidor.');
          return;
        }
      }

      const res = accountingEngine.anularMovimiento(
        annulTarget.id,
        motivo,
        currentUser?.name || 'Administrador',
        { onlyCapitalOrManual: true }
      );
      if (!res.ok) {
        showToast('error', res.message || 'No se pudo anular el movimiento.');
        return;
      }

      setAnnulTarget(null);
      setAnnulMotivo('');
      if (selectedMovement?.id === annulTarget.id) {
        setSelectedMovement(null);
      }
      showToast('success', `Movimiento ${annulTarget.numero} anulado y conservado en el historial.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Error al anular el movimiento.');
    } finally {
      setAnnulSubmitting(false);
    }
  };

  // Cerrar mes con foto de cierre (snapshot)
  const handleConfirmClosePeriod = async () => {
    if (!closingPeriodoTarget) return;
    setClosingSubmitting(true);
    try {
      const { start, end } = getMonthRange(closingPeriodoTarget);
      const er = accountingEngine.getEstadoResultadosNegocio({ startDate: start, endDate: end, invoices });
      const bal = accountingEngine.getBalanceNegocio({ fechaCorte: end, products, invoices, purchases });
      const movsCount = accountingEngine.getMovimientos({ periodo: closingPeriodoTarget, incluirAnulados: false }).length;

      const snapshotCierre = {
        fechaCalculo: new Date().toISOString(),
        ventasTotales: er.ventasTotales,
        costoMercaderiaVendida: er.costoMercaderiaVendida,
        gastosNegocio: er.totalGastosNegocio,
        gananciaNetaReal: er.gananciaNetaReal,
        dineroDisponible: Math.round((bal.dineroEnCaja + bal.dineroEnBanco) * 100) / 100,
        valorInventario: bal.valorInventario,
        cuentasPorCobrar: bal.cuentasPorCobrar,
        cuentasPorPagar: bal.cuentasPorPagar,
        valorRealNegocio: bal.valorRealNegocio,
        totalMovimientos: movsCount,
      };

      if (hasActiveSession()) {
        const resp = await fetch('/api/contabilidad/periodos/cerrar', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            periodo: closingPeriodoTarget,
            notas: closingNotas.trim(),
            snapshotCierre,
          }),
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          showToast('error', errData.error || 'No se pudo cerrar el mes en el servidor.');
          return;
        }
      }

      const res = accountingEngine.cerrarPeriodo(
        closingPeriodoTarget,
        currentUser?.name || 'Administrador',
        currentUser?.role,
        closingNotas.trim() || undefined,
        false,
        snapshotCierre
      );
      if (res.ok) {
        showToast('success', `Mes ${closingPeriodoTarget} cerrado y bloqueado con respaldo de saldos.`);
      } else {
        showToast('error', res.message || 'No se pudo cerrar el mes.');
      }
      setClosingPeriodoTarget(null);
      setClosingNotas('');
    } catch (err: any) {
      showToast('error', err?.message || 'Error de conexión al cerrar el mes.');
    } finally {
      setClosingSubmitting(false);
    }
  };

  // Reabrir mes (estrictamente Administrador con motivo registrado)
  const handleConfirmReopenPeriod = async () => {
    if (!reopeningPeriodoTarget) return;
    const motivo = reopeningMotivo.trim();
    if (!motivo) {
      showToast('error', 'Debes escribir el motivo de la reapertura para el historial.');
      return;
    }
    setReopeningSubmitting(true);
    try {
      if (hasActiveSession()) {
        const resp = await fetch('/api/contabilidad/periodos/abrir', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ periodo: reopeningPeriodoTarget, motivo }),
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          showToast('error', errData.error || 'Solo un Administrador puede reabrir meses cerrados.');
          return;
        }
      }

      const res = accountingEngine.abrirPeriodo(
        reopeningPeriodoTarget,
        currentUser?.name || 'Administrador',
        currentUser?.role,
        motivo
      );
      if (res.ok) {
        showToast('success', `Mes ${reopeningPeriodoTarget} reabierto. Motivo registrado en historial.`);
      } else {
        showToast('error', res.message || 'No se pudo reabrir el mes.');
      }
      setReopeningPeriodoTarget(null);
      setReopeningMotivo('');
    } catch (err: any) {
      showToast('error', err?.message || 'Error al reabrir el mes.');
    } finally {
      setReopeningSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    try {
      const wb = XLSX.utils.book_new();

      const erRows = [
        { Concepto: 'Ventas Totales (sin IVA)', Monto_NIO: estadoResultados.ventasTotales },
        { Concepto: '(-) Costo de Mercadería Vendida', Monto_NIO: -estadoResultados.costoMercaderiaVendida },
        { Concepto: 'Ganancia Bruta', Monto_NIO: estadoResultados.gananciaBruta },
        ...estadoResultados.desgloseGastos.map((g) => ({
          Concepto: `(-) ${g.categoria} (${g.porcentajeSobreVentas.toFixed(1)}% s/ventas)`,
          Monto_NIO: -g.monto,
        })),
        { Concepto: '(+) Otros Ingresos', Monto_NIO: estadoResultados.otrosIngresos },
        { Concepto: 'GANANCIA NETA REAL', Monto_NIO: estadoResultados.gananciaNetaReal },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(erRows), 'Cuanto_Gane');

      const balRows = [
        { Seccion: 'Lo que tengo', Rubro: 'Dinero en Caja', Monto_NIO: balanceNegocio.dineroEnCaja },
        { Seccion: 'Lo que tengo', Rubro: 'Dinero en Banco', Monto_NIO: balanceNegocio.dineroEnBanco },
        { Seccion: 'Lo que tengo', Rubro: 'Valor del Inventario', Monto_NIO: balanceNegocio.valorInventario },
        { Seccion: 'Lo que tengo', Rubro: 'Cuentas por Cobrar', Monto_NIO: balanceNegocio.cuentasPorCobrar },
        { Seccion: 'Lo que tengo', Rubro: 'Retenciones a Favor', Monto_NIO: balanceNegocio.retencionesAFavor },
        { Seccion: 'Lo que tengo', Rubro: 'Equipos y Mobiliario', Monto_NIO: balanceNegocio.equiposYActivos },
        { Seccion: 'Lo que tengo', Rubro: 'TOTAL LO QUE TENGO', Monto_NIO: balanceNegocio.totalLoQueTengo },
        { Seccion: 'Lo que debo', Rubro: 'Cuentas por Pagar', Monto_NIO: balanceNegocio.cuentasPorPagar },
        { Seccion: 'Lo que debo', Rubro: 'Gastos Pendientes de Pago', Monto_NIO: balanceNegocio.gastosPendientesPago },
        { Seccion: 'Lo que debo', Rubro: 'Planilla Pendiente', Monto_NIO: balanceNegocio.planillaPendiente },
        ...(balanceNegocio.prestamosPorPagar > 0
          ? [{ Seccion: 'Lo que debo', Rubro: 'Otras Obligaciones por Pagar', Monto_NIO: balanceNegocio.prestamosPorPagar }]
          : []),
        { Seccion: 'Lo que debo', Rubro: 'Cuota Fija Pendiente', Monto_NIO: balanceNegocio.cuotaFijaPendiente },
        { Seccion: 'Lo que debo', Rubro: 'TOTAL LO QUE DEBO', Monto_NIO: balanceNegocio.totalLoQueDebo },
        { Seccion: 'Valor del negocio', Rubro: 'Capital Aportado', Monto_NIO: balanceNegocio.capitalAportado },
        { Seccion: 'Valor del negocio', Rubro: 'Ganancia Acumulada', Monto_NIO: balanceNegocio.gananciaAcumulada },
        { Seccion: 'Valor del negocio', Rubro: '(-) Retiros del Dueño', Monto_NIO: -balanceNegocio.retirosDueno },
        { Seccion: 'Valor del negocio', Rubro: 'VALOR REAL DEL NEGOCIO', Monto_NIO: balanceNegocio.valorRealNegocio },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(balRows), 'Balance');

      const movRows = libroMovimientos.map((m) => ({
        Numero: m.numero,
        Fecha: m.fecha,
        Mes: m.periodo,
        Categoria: m.categoriaNombre,
        Descripcion: m.concepto,
        Persona_Entidad: m.terceroNombre || '',
        Modulo_Origen: ORIGIN_MODULE_META[m.moduloOrigen]?.label || m.moduloOrigen,
        Medio_Cuenta: m.cuentaBancariaNombre || m.medioPago,
        Monto_NIO: m.tipo === 'EGRESO' ? -m.monto : m.monto,
        Estado: m.estado,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(movRows), 'Libro_General');

      XLSX.writeFile(wb, `Contabilidad_Cuota_Fija_${startDate}_a_${endDate}.xlsx`);
      showToast('success', 'Reporte exportado en Excel.');
    } catch {
      showToast('error', 'No se pudo generar el archivo Excel.');
    }
  };

  const TABS: Array<{
    id: ContabilidadTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'libro',
      label: 'Libro general',
      subtitle: 'Movimientos y capital',
      icon: BookOpen,
    },
    {
      id: 'estados',
      label: 'Estados financieros y utilidades',
      subtitle: 'Ganancias, balance y flujo',
      icon: TrendingUp,
    },
    {
      id: 'cierre',
      label: 'Cierre de mes y reportes',
      subtitle: 'Cuota Fija, cierres y PDF',
      icon: CalendarCheck2,
    },
  ];

  const ESTADO_VIEWS: Array<{
    id: EstadoFinancieroView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'ganancias', label: '¿Cuánto gané?', icon: TrendingUp },
    { id: 'balance', label: '¿Qué tengo y qué debo?', icon: Scale },
    { id: 'flujo', label: 'Flujo de dinero', icon: ArrowLeftRight },
  ];

  const hasBlockingChecklist = checklistCierre.some((c) => c.bloqueante);

  return (
    <div className="min-h-full bg-slate-50/60 p-3 sm:p-5 space-y-4">
      {/* Encabezado limpio */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4">
        <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">
          Contabilidad del Negocio
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Régimen de Cuota Fija · Toda tu operación de Ventas, Compras, Gastos, Caja, Bancos y Planilla resumida en lenguaje claro.
        </p>
      </div>

      {/* Toast de feedback */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
            aria-label="Cerrar notificación"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navegación principal: 3 grandes submódulos */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{tab.label}</div>
                  <div className={`text-[11px] truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {tab.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-navegación interna dentro de Estados financieros y utilidades */}
      {activeTab === 'estados' && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {ESTADO_VIEWS.map((sub) => {
              const SubIcon = sub.icon;
              const isSubActive = estadoView === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setEstadoView(sub.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSubActive
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SubIcon className="w-3.5 h-3.5 shrink-0" />
                  {sub.label}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-slate-500 hidden md:inline">
            {estadoView === 'ganancias'
              ? 'Utilidad real descontando costo de mercadería y gastos del negocio'
              : estadoView === 'balance'
              ? 'Fotografía exacta de tus recursos, deudas y valor real del negocio'
              : 'Solo dinero real que entró y salió de Caja y Bancos'}
          </span>
        </div>
      )}

      {/* Selector de fechas compartido para Libro general y Estados financieros (Ganancias / Flujo) */}
      {(activeTab === 'libro' || (activeTab === 'estados' && estadoView !== 'balance')) && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'MES_ACTUAL' as const, label: 'Mes actual' },
              { id: 'MES_ANTERIOR' as const, label: 'Mes anterior' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyDatePreset(p.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  datePreset === p.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}

            <div className="relative" ref={periodDropdownRef}>
              <button
                type="button"
                onClick={() => setPeriodDropdownOpen((open) => !open)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  datePreset === 'PERIODO'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {datePreset === 'PERIODO' ? formatPeriodoLabel(selectedPeriodoYm) : 'Seleccionar período'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                    periodDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {periodDropdownOpen && (
                <div className="absolute left-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30 max-h-72 overflow-y-auto">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Meses disponibles
                  </div>
                  {periodMonthOptions.map((opt) => {
                    const isSelected = datePreset !== 'PERSONALIZADO' && selectedPeriodoYm === opt.ym;
                    return (
                      <button
                        key={opt.ym}
                        type="button"
                        onClick={() => applySelectedPeriodo(opt.ym)}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white font-semibold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {opt.cerrado && (
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              isSelected
                                ? 'bg-slate-700 text-slate-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            Cerrado
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">Rango:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('PERSONALIZADO');
              }}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setDatePreset('PERSONALIZADO');
              }}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          SUBMÓDULO 2A: "¿CUÁNTO GANÉ?" (ESTADO DE RESULTADOS)
          ===================================================================== */}
      {activeTab === 'estados' && estadoView === 'ganancias' && (
        <div className="space-y-4">
          {/* 5 tarjetas KPI */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Ventas Totales</div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                C$ {formatMoney(estadoResultados.ventasTotales)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Contado + crédito · sin IVA</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Costo de Mercadería Vendida</div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                C$ {formatMoney(estadoResultados.costoMercaderiaVendida)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Costo de lo vendido en el período</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Ganancia Bruta</div>
              <div className="text-xl font-black font-mono tabular-nums text-emerald-700 mt-1">
                C$ {formatMoney(estadoResultados.gananciaBruta)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                Margen bruto: {estadoResultados.margenBrutoPct.toFixed(1)}%
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Gastos del Negocio</div>
              <div className="text-xl font-black font-mono tabular-nums text-red-700 mt-1">
                C$ {formatMoney(estadoResultados.totalGastosNegocio)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Operativos + Planilla + Cuota Fija
              </div>
            </div>

            <div className="bg-slate-900 text-white border border-slate-900 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-300">Ganancia Neta Real</div>
              <div
                className={`text-xl font-black font-mono tabular-nums mt-1 ${
                  estadoResultados.gananciaNetaReal >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                C$ {formatMoney(estadoResultados.gananciaNetaReal)}
              </div>
              <div className="text-[11px] text-slate-300 font-mono tabular-nums mt-1">
                Margen neto: {estadoResultados.margenNetoPct.toFixed(1)}%
              </div>
            </div>
          </div>

          {/* Desglose de gastos por categoría simple */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">¿En qué se fue el dinero de gastos?</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Desglose de gastos del negocio agrupados por categoría y su peso sobre tus ventas. Los retiros del dueño y compras de mercadería no inflan esta lista.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEvolution((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  {showEvolution ? 'Ocultar evolución mensual' : 'Ver evolución mensual'}
                </button>
                <button
                  type="button"
                  onClick={() => setPrintModalState({ open: true, section: 'GANANCIAS' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Exportar resumen
                </button>
              </div>
            </div>

            {estadoResultados.desgloseGastos.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-500">
                No hay gastos operativos ni planilla registrados entre <span className="font-mono">{startDate}</span> y{' '}
                <span className="font-mono">{endDate}</span>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-5">Categoría de gasto</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Registros</th>
                      <th className="py-2.5 px-4 w-48">Proporción</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">% sobre Ventas</th>
                      <th className="py-2.5 px-5 text-right whitespace-nowrap">Total (C$)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {estadoResultados.desgloseGastos.map((row) => (
                      <tr key={row.categoria} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-5 font-semibold text-slate-800">{row.categoria}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {row.cantidad}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-slate-700 rounded-full"
                              style={{ width: `${Math.min(100, Math.max(2, row.porcentajeSobreGastos))}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {row.porcentajeSobreVentas.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          C$ {formatMoney(row.monto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                      <td className="py-2.5 px-5" colSpan={3}>
                        Total Gastos del Negocio
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {estadoResultados.ventasTotales > 0
                          ? ((estadoResultados.totalGastosNegocio / estadoResultados.ventasTotales) * 100).toFixed(1)
                          : '0.0'}
                        %
                      </td>
                      <td className="py-2.5 px-5 text-right font-mono tabular-nums">
                        C$ {formatMoney(estadoResultados.totalGastosNegocio)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {showEvolution && (
            <AccountingMonthlyEvolutionTab
              data={evolucionMensual}
              monthsRange={evolutionMonths}
              onChangeMonthsRange={setEvolutionMonths}
              onSelectMonth={(per) => {
                const { start, end } = getMonthRange(per);
                setStartDate(start);
                setEndDate(end);
                setDatePreset('PERSONALIZADO');
                setActiveTab('libro');
              }}
            />
          )}
        </div>
      )}

      {/* =====================================================================
          SUBMÓDULO 2B: "¿QUÉ TENGO Y QUÉ DEBO?" (BALANCE GENERAL)
          ===================================================================== */}
      {activeTab === 'estados' && estadoView === 'balance' && (
        <div className="space-y-4">
          {/* Selector de fecha de corte */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">Foto del negocio al:</span>
              <input
                type="date"
                value={fechaCorte}
                onChange={(e) => setFechaCorte(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
              />
              <button
                type="button"
                onClick={() => setFechaCorte(hoyLocal())}
                className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200/70 rounded-lg cursor-pointer"
              >
                Hoy
              </button>
              <button
                type="button"
                onClick={() => setFechaCorte(getMonthRange(getPreviousMonthYm(hoyLocal())).end)}
                className="px-2.5 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200/70 rounded-lg cursor-pointer"
              >
                Cierre mes anterior
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="w-4 h-4" />
                {balanceNegocio.cuadra ? 'Balance cuadrado' : 'Revisar cuadre'}
              </span>
              <button
                type="button"
                onClick={() => setPrintModalState({ open: true, section: 'BALANCE' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
            </div>
          </div>

          {/* Dos columnas claras: Lo que tengo vs Lo que debo */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* LO QUE TENGO */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Lo que tengo</h2>
                  <p className="text-[11px] text-slate-500">Dinero disponible, inventario y dinero por cobrar</p>
                </div>
                <span className="font-mono tabular-nums text-sm font-black text-emerald-700">
                  C$ {formatMoney(balanceNegocio.totalLoQueTengo)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs flex-1">
                {[
                  { label: 'Dinero en Caja', desc: 'Efectivo disponible en caja general', val: balanceNegocio.dineroEnCaja },
                  { label: 'Dinero en Banco', desc: 'Saldos en cuentas bancarias', val: balanceNegocio.dineroEnBanco },
                  { label: 'Valor del Inventario', desc: 'Mercadería en existencia al costo', val: balanceNegocio.valorInventario },
                  { label: 'Cuentas por Cobrar (CxC)', desc: 'Facturas de crédito pendientes de cobro', val: balanceNegocio.cuentasPorCobrar },
                  { label: 'Retenciones a Favor', desc: 'IR 2% e IMI 1% acreditables ante DGI/Alcaldía', val: balanceNegocio.retencionesAFavor },
                  ...(balanceNegocio.equiposYActivos > 0
                    ? [{ label: 'Equipos y Mobiliario', desc: 'Valor neto de activos del negocio', val: balanceNegocio.equiposYActivos }]
                    : []),
                ].map((item) => (
                  <div key={item.label} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-800">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.desc}</div>
                    </div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      C$ {formatMoney(item.val)}
                    </div>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-bold text-slate-900">
                <span>Total Lo que tengo</span>
                <span className="font-mono tabular-nums text-emerald-700">
                  C$ {formatMoney(balanceNegocio.totalLoQueTengo)}
                </span>
              </div>
            </div>

            {/* LO QUE DEBO */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Lo que debo</h2>
                  <p className="text-[11px] text-slate-500">Deudas con proveedores, gastos por pagar, planilla e impuestos</p>
                </div>
                <span className="font-mono tabular-nums text-sm font-black text-red-700">
                  C$ {formatMoney(balanceNegocio.totalLoQueDebo)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs flex-1">
                {[
                  { label: 'Cuentas por Pagar (CxP)', desc: 'Compras al crédito pendientes a proveedores', val: balanceNegocio.cuentasPorPagar },
                  { label: 'Gastos pendientes de pago', desc: 'Gastos operativos registrados que aún están por pagar', val: balanceNegocio.gastosPendientesPago },
                  { label: 'Planilla pendiente', desc: 'Salarios e INSS aprobados pendientes de pago', val: balanceNegocio.planillaPendiente },
                  ...(balanceNegocio.prestamosPorPagar > 0
                    ? [{ label: 'Otras obligaciones por pagar', desc: 'Saldo pendiente de obligaciones financieras registradas', val: balanceNegocio.prestamosPorPagar }]
                    : []),
                  { label: 'Cuota Fija pendiente', desc: 'Obligaciones de Cuota Fija acumuladas sin pagar', val: balanceNegocio.cuotaFijaPendiente },
                ].map((item) => (
                  <div key={item.label} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-800">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.desc}</div>
                    </div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      C$ {formatMoney(item.val)}
                    </div>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-bold text-slate-900">
                <span>Total Lo que debo</span>
                <span className="font-mono tabular-nums text-red-700">
                  C$ {formatMoney(balanceNegocio.totalLoQueDebo)}
                </span>
              </div>
            </div>
          </div>

          {/* Tarjeta inferior destacada: Valor real del negocio */}
          <div className="bg-slate-900 text-white rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="text-xs font-semibold text-slate-300">
                  Valor real del negocio (Lo que tengo − Lo que debo)
                </div>
                <div className="text-3xl font-black font-mono tabular-nums mt-1 text-white">
                  C$ {formatMoney(balanceNegocio.valorRealNegocio)}
                </div>
              </div>
              <div className="text-xs text-slate-300 font-mono tabular-nums">
                C$ {formatMoney(balanceNegocio.totalLoQueTengo)} − C$ {formatMoney(balanceNegocio.totalLoQueDebo)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-800/80 border border-slate-700/80 rounded-lg px-4 py-3">
                <div className="text-slate-400 font-medium">Capital Aportado</div>
                <div className="text-base font-bold font-mono tabular-nums text-white mt-0.5">
                  +C$ {formatMoney(balanceNegocio.capitalAportado)}
                </div>
              </div>
              <div className="bg-slate-800/80 border border-slate-700/80 rounded-lg px-4 py-3">
                <div className="text-slate-400 font-medium">Ganancia Acumulada</div>
                <div
                  className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                    balanceNegocio.gananciaAcumulada >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {balanceNegocio.gananciaAcumulada >= 0 ? '+' : '-'}C${' '}
                  {formatMoney(Math.abs(balanceNegocio.gananciaAcumulada))}
                </div>
              </div>
              <div className="bg-slate-800/80 border border-slate-700/80 rounded-lg px-4 py-3">
                <div className="text-slate-400 font-medium">Retiros del Dueño</div>
                <div className="text-base font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                  −C$ {formatMoney(balanceNegocio.retirosDueno)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUBMÓDULO 2C: "FLUJO DE DINERO" (FLUJO DE EFECTIVO REAL)
          ===================================================================== */}
      {activeTab === 'estados' && estadoView === 'flujo' && (
        <div className="space-y-4">
          {/* Cinta de resumen de efectivo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Saldo inicial de efectivo</div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                C$ {formatMoney(flujoDinero.saldoInicialEfectivo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Caja + Bancos al inicio del rango</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Entradas reales de dinero</div>
              <div className="text-xl font-black font-mono tabular-nums text-emerald-700 mt-1">
                +C$ {formatMoney(flujoDinero.entradas.totalEntradas)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Solo dinero que realmente entró</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500">Salidas reales de dinero</div>
              <div className="text-xl font-black font-mono tabular-nums text-red-700 mt-1">
                −C$ {formatMoney(flujoDinero.salidas.totalSalidas)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Solo dinero que realmente salió</div>
            </div>
            <div className="bg-slate-900 text-white border border-slate-900 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-300">Saldo final real de efectivo</div>
              <div className="text-xl font-black font-mono tabular-nums text-white mt-1">
                C$ {formatMoney(flujoDinero.saldoFinalEfectivo)}
              </div>
              <div className="text-[11px] text-slate-300 font-mono tabular-nums mt-1">
                Variación: {flujoDinero.variacionNeta >= 0 ? '+' : '-'}C${' '}
                {formatMoney(Math.abs(flujoDinero.variacionNeta))}
              </div>
            </div>
          </div>

          {/* Desglose Entradas vs Salidas reales */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Entradas de dinero (Caja y Banco)</h2>
                <span className="font-mono tabular-nums text-sm font-bold text-emerald-700">
                  +C$ {formatMoney(flujoDinero.entradas.totalEntradas)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {[
                  { label: 'Ventas de contado', val: flujoDinero.entradas.ventasContado },
                  { label: 'Cobros de clientes (CxC)', val: flujoDinero.entradas.cobrosCxC },
                  { label: 'Aportes del dueño', val: flujoDinero.entradas.aportesYPrestamos },
                  { label: 'Otros ingresos en efectivo', val: flujoDinero.entradas.otrosIngresosEfectivo },
                ].map((row) => (
                  <div key={row.label} className="px-5 py-3 flex items-center justify-between">
                    <span className="text-slate-700 font-medium">{row.label}</span>
                    <span className="font-mono tabular-nums font-bold text-emerald-700">
                      C$ {formatMoney(row.val)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Salidas de dinero (Caja y Banco)</h2>
                <span className="font-mono tabular-nums text-sm font-bold text-red-700">
                  −C$ {formatMoney(flujoDinero.salidas.totalSalidas)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {[
                  { label: 'Compras de mercadería al contado', val: flujoDinero.salidas.comprasContado },
                  { label: 'Pagos a proveedores (CxP)', val: flujoDinero.salidas.pagosCxP },
                  { label: 'Gastos del negocio pagados', val: flujoDinero.salidas.gastosPagados },
                  { label: 'Planilla pagada', val: flujoDinero.salidas.planillaPagada },
                  { label: 'Cuota Fija DGI e Impuesto Municipal', val: flujoDinero.salidas.impuestosPagados },
                  { label: 'Retiros del dueño', val: flujoDinero.salidas.retirosYCuotasPrestamo },
                  ...(flujoDinero.salidas.otrosEgresosEfectivo > 0
                    ? [{ label: 'Otras salidas de efectivo', val: flujoDinero.salidas.otrosEgresosEfectivo }]
                    : []),
                ].map((row) => (
                  <div key={row.label} className="px-5 py-3 flex items-center justify-between">
                    <span className="text-slate-700 font-medium">{row.label}</span>
                    <span className="font-mono tabular-nums font-bold text-red-700">
                      C$ {formatMoney(row.val)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Nota de traslados internos excluidos */}
          {flujoDinero.trasladosInternosExcluidos > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600 flex items-center justify-between gap-3">
              <span>
                Se excluyeron <strong className="text-slate-900">{flujoDinero.trasladosInternosExcluidos} traslado(s) interno(s)</strong> entre Caja y Bancos (por{' '}
                <span className="font-mono tabular-nums font-semibold">C$ {formatMoney(flujoDinero.montoTrasladosInternos)}</span>) para no inflar tus entradas ni salidas reales.
              </span>
            </div>
          )}

          {/* Comparativa: Ganancia en papel vs Dinero disponible */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Ganancia en papel vs. Dinero que realmente entró o salió
                </h2>
                <p className="text-xs text-slate-500">
                  Entiende de un vistazo por qué tu ganancia del mes puede ser distinta al dinero disponible en Caja y Banco.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintModalState({ open: true, section: 'FLUJO' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir flujo
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="border border-slate-200 rounded-lg p-3.5">
                <div className="text-slate-500 font-medium">Ganancia Neta Real (en papel)</div>
                <div
                  className={`text-lg font-black font-mono tabular-nums mt-1 ${
                    flujoDinero.gananciaEnPapel >= 0 ? 'text-slate-900' : 'text-red-700'
                  }`}
                >
                  C$ {formatMoney(flujoDinero.gananciaEnPapel)}
                </div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3.5">
                <div className="text-slate-500 font-medium">Flujo neto del período (dinero real)</div>
                <div
                  className={`text-lg font-black font-mono tabular-nums mt-1 ${
                    flujoDinero.variacionNeta >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {flujoDinero.variacionNeta >= 0 ? '+' : '-'}C${' '}
                  {formatMoney(Math.abs(flujoDinero.variacionNeta))}
                </div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50">
                <div className="text-slate-500 font-medium">Dinero disponible hoy (Caja + Banco)</div>
                <div className="text-lg font-black font-mono tabular-nums text-slate-900 mt-1">
                  C$ {formatMoney(flujoDinero.saldoFinalEfectivo)}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
              {flujoDinero.explicacionDiferencia}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUBMÓDULO 1: "LIBRO GENERAL" (ACCIONES DE CAPITAL + HISTORIAL UNIFICADO)
          ===================================================================== */}
      {activeTab === 'libro' && (
        <div className="space-y-4">
          {/* Acciones guiadas de capital y Cuota Fija integradas al Libro general */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-slate-600 shrink-0" />
                <div>
                  <h2 className="text-xs font-bold text-slate-900">
                    Movimientos de capital y Cuota Fija
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Registra aportes, retiros del dueño o pago de Cuota Fija DGI sin formularios técnicos.
                  </p>
                </div>
              </div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                Caja: <strong className="text-slate-900">C$ {formatMoney(saldoCajaActual)}</strong> · Bancos:{' '}
                <strong className="text-slate-900">C$ {formatMoney(saldoBancoActual)}</strong>
                {capitalCount > 0 && (
                  <>
                    {' '}·{' '}
                    <button
                      type="button"
                      onClick={() => setModuloFilter(moduloFilter === 'CAPITAL' ? 'TODOS' : 'CAPITAL')}
                      className="font-sans font-semibold text-slate-800 underline underline-offset-2 hover:text-slate-950 cursor-pointer"
                    >
                      {moduloFilter === 'CAPITAL' ? 'Ver todos los módulos' : `Filtrar capital (${capitalCount})`}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {CAPITAL_ACTIONS.map((cfg) => (
                <button
                  key={cfg.subtipo}
                  type="button"
                  disabled={!canCapital}
                  onClick={() => openCapitalModal(cfg)}
                  title={cfg.subtitulo}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                    cfg.tipoSigno === '+'
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 hover:bg-emerald-100/80'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {cfg.tipoSigno === '+' ? (
                    <Plus className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  ) : (
                    <Minus className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  )}
                  {cfg.titulo.replace(/^[+−]\s*/, '')}
                </button>
              ))}
            </div>
          </div>

          {/* Tabla unificada del Libro general */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Filtros */}
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por descripción, cliente, proveedor o número..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>

              <select
                value={moduloFilter}
                onChange={(e) => setModuloFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
              >
                {LEDGER_ORIGIN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg text-xs">
                {(
                  [
                    { id: 'ACTIVO', label: 'Activos' },
                    { id: 'ANULADO', label: 'Anulados' },
                    { id: 'TODOS', label: 'Todos' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setEstadoFilter(st.id)}
                    className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      estadoFilter === st.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resumen de conteo */}
            <div className="px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Mostrando <strong className="text-slate-800">{libroMovimientos.length}</strong> movimiento(s) · Haz clic en cualquier fila para ver qué subió y qué bajó
              </span>
              <button
                type="button"
                onClick={() => setPrintModalState({ open: true, section: 'LIBRO' })}
                className="inline-flex items-center gap-1 text-slate-700 font-semibold hover:text-slate-900 cursor-pointer"
              >
                <Printer className="w-3 h-3" />
                Imprimir libro
              </button>
            </div>

            {libroMovimientos.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No se encontraron movimientos para los filtros seleccionados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Fecha · N°</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Categoría</th>
                      <th className="py-2.5 px-3">Descripción y persona</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Origen · Medio</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Monto (C$)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {libroMovimientos.map((m) => {
                      const isAnulado = m.estado === 'ANULADO';
                      const isTraslado =
                        Boolean(m.esTrasladoInterno) ||
                        m.tipo === 'TRANSFERENCIA' ||
                        m.categoriaId === 'cat_trf_cuentas';
                      const originLabel = ORIGIN_MODULE_META[m.moduloOrigen]?.label || m.moduloOrigen;
                      const route = resolveTransferRoute(m, bankAccounts);
                      const usdInfo = resolveUsdInfo(m, bankAccounts, exchangeRate);
                      const openPeriod = accountingEngine.isPeriodoAbierto(m.fecha);
                      const canVoidThis = m.moduloOrigen === 'CAPITAL' && !isAnulado && openPeriod && canCapital;

                      return (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedMovement(m)}
                          className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                            isAnulado ? 'opacity-60' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{m.fecha}</div>
                            <div className="text-[11px] text-slate-400">{m.numero}</div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{m.categoriaNombre}</div>
                            <div
                              className={`text-[11px] font-medium ${
                                isAnulado
                                  ? 'text-red-600'
                                  : isTraslado
                                  ? 'text-amber-700'
                                  : m.tipo === 'INGRESO'
                                  ? 'text-emerald-700'
                                  : m.tipo === 'EGRESO'
                                  ? 'text-red-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {isAnulado
                                ? 'Anulado'
                                : isTraslado
                                ? 'Traslado interno'
                                : m.tipo === 'INGRESO'
                                ? 'Entrada'
                                : m.tipo === 'EGRESO'
                                ? 'Salida'
                                : 'Ajuste'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-md">
                            <div className={`font-medium text-slate-900 truncate ${isAnulado ? 'line-through' : ''}`}>
                              {m.concepto}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {route
                                ? `${route.originLabel} → ${route.destLabel}`
                                : m.terceroNombre || m.notas || '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                            <span className="font-semibold text-slate-800">{originLabel}</span>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            <span>
                              {m.cuentaBancariaNombre ||
                                (m.medioPago === 'CAJA'
                                  ? 'Caja'
                                  : m.medioPago === 'BANCO'
                                  ? 'Banco'
                                  : m.medioPago)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div
                              className={`font-bold ${
                                isAnulado
                                  ? 'text-slate-400 line-through'
                                  : isTraslado
                                  ? 'text-slate-700'
                                  : m.tipo === 'INGRESO'
                                  ? 'text-emerald-700'
                                  : m.tipo === 'EGRESO'
                                  ? 'text-red-700'
                                  : 'text-slate-800'
                              }`}
                            >
                              {m.tipo === 'INGRESO' && !isTraslado ? '+' : m.tipo === 'EGRESO' && !isTraslado ? '-' : ''}
                              C$ {formatMoney(usdInfo.displayNio)}
                            </div>
                            {usdInfo.isUsd && (
                              <div className="text-[10px] text-slate-400">$ {formatMoney(usdInfo.usdAmount)} USD</div>
                            )}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canVoidThis ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setAnnulTarget(m);
                                  setAnnulMotivo('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-md cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Anular
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setSelectedMovement(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                Ver
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 6: "CIERRE DE MES Y REPORTES" (CHECKLIST + CUOTA FIJA)
          ===================================================================== */}
      {activeTab === 'cierre' && (
        <div className="space-y-4">
          {/* Bloque Resumen Cuota Fija Nicaragua */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Resumen Cuota Fija — Control de topes legales (Nicaragua)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Monitoreo automático contra los topes del Régimen de Cuota Fija: C$ 100,000 en ventas mensuales y C$ 500,000 en inventario.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-500 font-medium" htmlFor="cierre-mes-select">
                  Mes a revisar:
                </label>
                <input
                  id="cierre-mes-select"
                  type="month"
                  value={selectedClosingMonth}
                  onChange={(e) => setSelectedClosingMonth(e.target.value || hoyLocal().slice(0, 7))}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Tope Ventas C$ 100,000 */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">Ventas del mes ({resumenCuotaFija.periodo})</span>
                  <span
                    className={`font-semibold ${
                      resumenCuotaFija.estadoVentas === 'EXCEDIDO'
                        ? 'text-red-700'
                        : resumenCuotaFija.estadoVentas === 'ALERTA'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {resumenCuotaFija.porcentajeLimiteVentas.toFixed(1)}% del tope
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span className="text-lg font-black text-slate-900">
                    C$ {formatMoney(resumenCuotaFija.ventasMes)}
                  </span>
                  <span className="text-xs text-slate-500">
                    Límite: C$ {formatMoney(resumenCuotaFija.limiteVentasMensuales)}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      resumenCuotaFija.estadoVentas === 'EXCEDIDO'
                        ? 'bg-red-600'
                        : resumenCuotaFija.estadoVentas === 'ALERTA'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, resumenCuotaFija.porcentajeLimiteVentas))}%` }}
                  />
                </div>
              </div>

              {/* Tope Inventario C$ 500,000 */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">Valor actual del inventario</span>
                  <span
                    className={`font-semibold ${
                      resumenCuotaFija.estadoInventario === 'EXCEDIDO'
                        ? 'text-red-700'
                        : resumenCuotaFija.estadoInventario === 'ALERTA'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {resumenCuotaFija.porcentajeLimiteInventario.toFixed(1)}% del tope
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span className="text-lg font-black text-slate-900">
                    C$ {formatMoney(resumenCuotaFija.valorInventarioActual)}
                  </span>
                  <span className="text-xs text-slate-500">
                    Límite: C$ {formatMoney(resumenCuotaFija.limiteInventario)}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      resumenCuotaFija.estadoInventario === 'EXCEDIDO'
                        ? 'bg-red-600'
                        : resumenCuotaFija.estadoInventario === 'ALERTA'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, resumenCuotaFija.porcentajeLimiteInventario))}%` }}
                  />
                </div>
              </div>
            </div>

            <div
              className={`p-3.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                resumenCuotaFija.estadoVentas === 'EXCEDIDO' || resumenCuotaFija.estadoInventario === 'EXCEDIDO'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : resumenCuotaFija.estadoVentas === 'ALERTA' || resumenCuotaFija.estadoInventario === 'ALERTA'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <span className="font-medium">{resumenCuotaFija.recomendacion}</span>
              <span className="font-mono tabular-nums text-[11px] whitespace-nowrap">
                Cuota Fija pagada: <strong>C$ {formatMoney(resumenCuotaFija.cuotaFijaPagadaMes)}</strong> · Retenciones:{' '}
                <strong>C$ {formatMoney(resumenCuotaFija.retencionesMes)}</strong>
              </span>
            </div>
          </div>

          {/* Checklist de cierre + Listado de meses */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            {/* Checklist previo al cierre */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Revisión previa al cierre ({selectedClosingMonth})
                  </h3>
                  <span className="text-xs font-semibold text-slate-500">
                    {closingMonthStats.periodObj?.estado === 'CERRADO' ? 'Cerrado' : 'Abierto'}
                  </span>
                </div>

                <div className="divide-y divide-slate-100 text-xs">
                  {checklistCierre.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-start gap-2.5">
                      {item.estado === 'OK' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : item.estado === 'ADVERTENCIA' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-800">{item.titulo}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {item.descripcion}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">Ventas del mes</div>
                    <div className="font-bold text-slate-900">C$ {formatMoney(closingMonthStats.er.ventasTotales)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Ganancia neta</div>
                    <div className="font-bold text-emerald-700">
                      C$ {formatMoney(closingMonthStats.er.gananciaNetaReal)}
                    </div>
                  </div>
                </div>

                {closingMonthStats.periodObj?.estado === 'CERRADO' ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      Este mes ya está cerrado y protegido.
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setReopeningPeriodoTarget(selectedClosingMonth);
                          setReopeningMotivo('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        Reabrir mes
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!canPeriodos || hasBlockingChecklist}
                    onClick={() => {
                      setClosingPeriodoTarget(selectedClosingMonth);
                      setClosingNotas('');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Cerrar mes {selectedClosingMonth} y guardar foto de saldos
                  </button>
                )}
              </div>
            </div>

            {/* Lista de períodos mensuales */}
            <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Meses registrados (Abiertos y Cerrados)</h3>
                  <p className="text-xs text-slate-500">
                    Cerrar un mes bloquea cambios y guarda una foto permanente de tus ventas, ganancia y saldos.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Mes</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Estado</th>
                      <th className="py-2.5 px-3">Resumen / Detalle de cierre</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periodos.map((per) => {
                      const isClosed = per.estado === 'CERRADO';
                      const snap = per.snapshotCierre;
                      return (
                        <tr
                          key={per.periodo}
                          onClick={() => setSelectedClosingMonth(per.periodo)}
                          className={`hover:bg-slate-50 cursor-pointer ${
                            selectedClosingMonth === per.periodo ? 'bg-slate-50/90' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                            {per.periodo}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isClosed ? 'text-slate-700' : 'text-emerald-700'
                              }`}
                            >
                              {isClosed ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                              {isClosed ? 'Cerrado' : 'Abierto'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {isClosed && snap ? (
                              <div className="font-mono tabular-nums text-[11px]">
                                Ventas C$ {formatMoney(snap.ventasTotales)} · Ganancia C${' '}
                                {formatMoney(snap.gananciaNetaReal)} · Efectivo C${' '}
                                {formatMoney(snap.dineroDisponible)}
                              </div>
                            ) : isClosed ? (
                              <div className="text-[11px]">
                                Cerrado por {per.cerradoPor || 'Admin'}
                                {per.notas ? ` · ${per.notas}` : ''}
                              </div>
                            ) : per.motivoReapertura ? (
                              <div className="text-[11px] text-amber-700">
                                Reabierto: {per.motivoReapertura}
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400">Listo para operar y cerrar al fin de mes</div>
                            )}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isClosed ? (
                              isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReopeningPeriodoTarget(per.periodo);
                                    setReopeningMotivo('');
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50 border border-amber-200 rounded-md cursor-pointer"
                                >
                                  Reabrir
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">Solo admin</span>
                              )
                            ) : (
                              canPeriodos && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedClosingMonth(per.periodo);
                                    setClosingPeriodoTarget(per.periodo);
                                    setClosingNotas('');
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                                >
                                  Cerrar mes
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Centro de reportes rápidos (PDF / Excel) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Reportes listos para imprimir o compartir</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Genera tu resumen financiero en PDF o descarga todas las hojas en Excel para tu control o asesor fiscal.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar Excel completo
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {(
                [
                  { id: 'COMPLETO', title: 'Paquete completo', desc: 'Ganancias, balance, flujo y Cuota Fija' },
                  { id: 'GANANCIAS', title: '¿Cuánto gané?', desc: 'Ventas, costo, gastos y utilidad neta' },
                  { id: 'BALANCE', title: '¿Qué tengo y debo?', desc: 'Recursos, deudas y valor del negocio' },
                  { id: 'FLUJO', title: 'Flujo de dinero', desc: 'Entradas y salidas reales de efectivo' },
                  { id: 'LIBRO', title: 'Libro general', desc: 'Detalle cronológico del período' },
                ] as const
              ).map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setPrintModalState({ open: true, section: rep.id })}
                  className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50/70 transition-colors flex flex-col justify-between gap-2 cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{rep.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{rep.desc}</div>
                  </div>
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                    <Printer className="w-3 h-3" />
                    Abrir vista previa
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL GUIADO: REGISTRAR MOVIMIENTO DE CAPITAL / CUOTA FIJA
          ===================================================================== */}
      {activeCapitalAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 print:hidden"
          onClick={() => !capSubmitting && setActiveCapitalAction(null)}
        >
          <form
            onSubmit={handleSubmitCapital}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{activeCapitalAction.titulo}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{activeCapitalAction.subtitulo}</p>
              </div>
              <button
                type="button"
                onClick={() => !capSubmitting && setActiveCapitalAction(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Cerrar formulario"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fecha</label>
                  <input
                    type="date"
                    required
                    value={capFecha}
                    onChange={(e) => setCapFecha(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-slate-800"
                  />
                </div>
                {activeCapitalAction.subtipo === 'PAGO_CUOTA_FIJA' ? (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Mes que estás pagando</label>
                    <input
                      type="month"
                      required
                      value={capPeriodoFiscal}
                      onChange={(e) => setCapPeriodoFiscal(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-slate-800"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {activeCapitalAction.labelTercero}
                    </label>
                    <input
                      type="text"
                      value={capTercero}
                      onChange={(e) => setCapTercero(e.target.value)}
                      placeholder={activeCapitalAction.placeholderTercero}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Monto (C$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={capMonto}
                  onChange={(e) => setCapMonto(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono tabular-nums text-base font-bold text-slate-900"
                />
              </div>

              {/* Origen / Destino de dinero: Caja o Banco */}
              <div className="space-y-2">
                <label className="block font-semibold text-slate-700">
                  {activeCapitalAction.tipoSigno === '+'
                    ? '¿Dónde entra este dinero?'
                    : '¿De dónde sale este dinero?'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['CAJA', 'BANCO'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCapMedio(m)}
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        capMedio === m
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {m === 'CAJA'
                        ? `Caja General (C$ ${formatMoney(saldoCajaActual)})`
                        : `Cuenta Bancaria (C$ ${formatMoney(saldoBancoActual)})`}
                    </button>
                  ))}
                </div>
                {capMedio === 'BANCO' && bankAccounts.length > 0 && (
                  <select
                    value={capBancoId}
                    onChange={(e) => setCapBancoId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.codigo || b.id}>
                        {b.nombre} ({b.moneda || 'NIO'})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Descripción (opcional)</label>
                <input
                  type="text"
                  value={capConcepto}
                  onChange={(e) => setCapConcepto(e.target.value)}
                  placeholder={activeCapitalAction.placeholderConcepto}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">N° Recibo / Referencia</label>
                  <input
                    type="text"
                    value={capReferencia}
                    onChange={(e) => setCapReferencia(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Notas adicionales</label>
                  <input
                    type="text"
                    value={capNotas}
                    onChange={(e) => setCapNotas(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={capSubmitting}
                onClick={() => setActiveCapitalAction(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={capSubmitting}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {capSubmitting ? 'Guardando...' : 'Guardar movimiento'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL: ANULAR MOVIMIENTO DE CAPITAL (SIN BORRAR)
          ===================================================================== */}
      {annulTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !annulSubmitting && setAnnulTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Anular movimiento {annulTarget.numero}</h3>
              <button
                type="button"
                onClick={() => !annulSubmitting && setAnnulTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 leading-relaxed">
                El movimiento <strong>{annulTarget.concepto}</strong> por{' '}
                <strong className="font-mono">C$ {formatMoney(annulTarget.monto)}</strong> se marcará como{' '}
                <strong>Anulado</strong> (nunca se borra del historial) y dejará de sumar en tus saldos y reportes.
              </p>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Motivo de la anulación</label>
                <input
                  type="text"
                  value={annulMotivo}
                  onChange={(e) => setAnnulMotivo(e.target.value)}
                  placeholder="Ej. Monto digitado por error o registro duplicado"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={annulSubmitting}
                onClick={() => setAnnulTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={annulSubmitting}
                onClick={handleConfirmAnnulCapital}
                className="px-4 py-2 text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {annulSubmitting ? 'Anulando...' : 'Confirmar anulación'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: CONFIRMAR CIERRE DE MES
          ===================================================================== */}
      {closingPeriodoTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !closingSubmitting && setClosingPeriodoTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Cerrar mes {closingPeriodoTarget}</h3>
              <button
                type="button"
                onClick={() => !closingSubmitting && setClosingPeriodoTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Al cerrar <strong>{closingPeriodoTarget}</strong>, se guardará la foto oficial de resultados y saldos y
                quedará bloqueado para evitar cambios accidentales. Solo un Administrador podrá reabrirlo dejando un motivo.
              </p>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notas de cierre (opcional)</label>
                <input
                  type="text"
                  value={closingNotas}
                  onChange={(e) => setClosingNotas(e.target.value)}
                  placeholder="Ej. Mes conciliado con bancos y Cuota Fija pagada"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={closingSubmitting}
                onClick={() => setClosingPeriodoTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={closingSubmitting}
                onClick={handleConfirmClosePeriod}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {closingSubmitting ? 'Cerrando...' : 'Confirmar cierre de mes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: REABRIR MES (SOLO ADMINISTRADOR)
          ===================================================================== */}
      {reopeningPeriodoTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !reopeningSubmitting && setReopeningPeriodoTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Reabrir mes {reopeningPeriodoTarget}</h3>
              <button
                type="button"
                onClick={() => !reopeningSubmitting && setReopeningPeriodoTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Esta acción requiere permisos de <strong>Administrador</strong> y quedará registrada en el historial de
                auditoría. Indica claramente el motivo por el cual necesitas reabrir este mes.
              </p>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Motivo de reapertura (obligatorio)</label>
                <input
                  type="text"
                  value={reopeningMotivo}
                  onChange={(e) => setReopeningMotivo(e.target.value)}
                  placeholder="Ej. Registrar factura de gasto tardía del mes"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={reopeningSubmitting}
                onClick={() => setReopeningPeriodoTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={reopeningSubmitting}
                onClick={handleConfirmReopenPeriod}
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 rounded-lg hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                {reopeningSubmitting ? 'Reabriendo...' : 'Confirmar reapertura'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer de detalle con "Qué subió / Qué bajó" */}
      <AccountingMovementDetailDrawer
        movement={selectedMovement}
        bankAccounts={bankAccounts}
        exchangeRate={exchangeRate}
        isPeriodoAbierto={selectedMovement ? accountingEngine.isPeriodoAbierto(selectedMovement.fecha) : true}
        canAnularCapital={canCapital}
        onAnularCapital={(mov) => {
          setAnnulTarget(mov);
          setAnnulMotivo('');
        }}
        onClose={() => setSelectedMovement(null)}
        onNavigateToTab={onNavigateToTab}
      />

      {/* Modal de impresión / PDF */}
      <AccountingPrintReportModal
        open={printModalState.open}
        initialSection={printModalState.section}
        startDate={startDate}
        endDate={endDate}
        estadoResultados={estadoResultados}
        balance={balanceNegocio}
        flujoDinero={flujoDinero}
        resumenCuotaFija={resumenCuotaFija}
        movimientos={libroMovimientos}
        usuarioNombre={currentUser?.name || 'Administrador'}
        onClose={() => setPrintModalState((p) => ({ ...p, open: false }))}
      />

      {/* Modal de historial de cambios */}
      <AccountingAuditModal
        open={showAuditModal}
        logs={auditoriaLogs}
        onClose={() => setShowAuditModal(false)}
      />
    </div>
  );
}
