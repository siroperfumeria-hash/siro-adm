import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { 
  TrendingUp, 
  Search, 
  Calendar, 
  Check, 
  DollarSign, 
  Clock, 
  X, 
  CheckCircle, 
  Plus, 
  History, 
  Users,
  AlertTriangle,
  Receipt,
  CreditCard,
  Eye,
  ShoppingBag,
  FileText,
  UserCheck,
  Send,
  Printer,
  MessageSquare,
  MinusCircle,
  PlusCircle,
  Filter,
  ArrowRight,
  Download,
  FileSpreadsheet,
  Landmark,
  ShieldCheck,
  SlidersHorizontal,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ArrowUpDown
} from 'lucide-react';
import { accountingEngine } from '../services/accountingEngine';
import { Invoice, PaymentHistoryItem, Client } from '../types';
import { hoyLocal } from '../utils/dateUtils';
import { sanitizeCsvCell, escapeHtml } from '../utils/sanitizeExport';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { isRegimenSimplificado, getOperationalBankAccounts } from '../utils/systemOptions';

interface ReceivablesViewProps {
  invoices: Invoice[];
  clients?: Client[];
  onUpdateInvoice: (updatedInvoice: Invoice) => Promise<void> | void;
  onNavigateToPOS?: () => void;
}

export default function ReceivablesView({
  invoices,
  clients = [],
  onUpdateInvoice,
  onNavigateToPOS
}: ReceivablesViewProps) {
  const { can, canAny } = useUserPermissions();
  const canCobrar = can('cuentas_por_cobrar.cobrar');
  const canNotas = canAny(['cuentas_por_cobrar.cobrar', 'ventas.notas']);
  const canCrearVenta = can('ventas.crear');
  const canExportar = canAny(['reportes.exportar', 'cuentas_por_cobrar.cobrar']);
  
  // Three main tabs: 'resumen' | 'clientes' | 'estado_cuenta'
  const [activeTab, setActiveTab] = useState<'resumen' | 'clientes' | 'estado_cuenta'>('resumen');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? null : prev)), 4500);
  };

  // Search & Client filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClientRuc, setSelectedClientRuc] = useState<string>('Todos');

  // Modal states
  // 1. Abono / Payment Right-Side Drawer (supports multi-invoice allocation)
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(null);
  const [abonoSelectedInvoiceIds, setAbonoSelectedInvoiceIds] = useState<string[]>([]);
  const [abonoExtraCandidateId, setAbonoExtraCandidateId] = useState<string>('');
  const [abonoInvoiceSearch, setAbonoInvoiceSearch] = useState<string>('');
  const [abonoInvoiceDropdownOpen, setAbonoInvoiceDropdownOpen] = useState<boolean>(false);
  const [abonoSubmitting, setAbonoSubmitting] = useState(false);
  const [showAbonoModal, setShowAbonoModal] = useState(false);
  const [abonoAmount, setAbonoAmount] = useState('');
  const [abonoMethod, setAbonoMethod] = useState<'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Cheque' | 'Abono'>('Efectivo');
  const [abonoReceiptNumber, setAbonoReceiptNumber] = useState('');
  const [abonoBankReference, setAbonoBankReference] = useState('');
  const [abonoNotes, setAbonoNotes] = useState('');
  const [abonoBankCode, setAbonoBankCode] = useState<string>('');
  const [abonoError, setAbonoError] = useState('');
  const [abonoApplyRetencion1, setAbonoApplyRetencion1] = useState(false);
  const [abonoApplyRetencion2, setAbonoApplyRetencion2] = useState(false);
  const [abonoRetencionComprobante, setAbonoRetencionComprobante] = useState('');
  const [abonoRetencionFecha, setAbonoRetencionFecha] = useState(() => hoyLocal());
  const [abonoRetencionRuc, setAbonoRetencionRuc] = useState('');
  const esCuotaFija = isRegimenSimplificado();
  const [availableBankAccounts, setAvailableBankAccounts] = useState(() => getOperationalBankAccounts());

  useEffect(() => {
    const refreshBanks = () => setAvailableBankAccounts(getOperationalBankAccounts());
    window.addEventListener('storage', refreshBanks);
    window.addEventListener('erp_settings_updated', refreshBanks);
    const unsub = accountingEngine.subscribe(refreshBanks);
    return () => {
      window.removeEventListener('storage', refreshBanks);
      window.removeEventListener('erp_settings_updated', refreshBanks);
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!abonoBankCode || (availableBankAccounts.length > 0 && !availableBankAccounts.some(b => b.codigo === abonoBankCode))) {
      setAbonoBankCode(availableBankAccounts[0]?.codigo || '');
    }
  }, [availableBankAccounts]);

  // 2. Note of Credit / Debit Modal
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteType, setNoteType] = useState<'nota_credito' | 'nota_debito'>('nota_credito');
  const [noteTargetInvoice, setNoteTargetInvoice] = useState<Invoice | null>(null);
  const [noteAmount, setNoteAmount] = useState('');
  const [noteConcept, setNoteConcept] = useState('Devolución de mercadería / Ajuste');
  const [noteReference, setNoteReference] = useState('');
  const [noteError, setNoteError] = useState('');

  // 3. Reminder / Notification Modal
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [reminderInvoice, setReminderInvoice] = useState<Invoice | null>(null);

  // 4. Payment History Modal
  const [historyInvoice, setHistoryInvoice] = useState<Invoice | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // 5. Sale Details Modal
  const [detailInvoice, setDetailInvoice] = useState<Invoice | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Alert Filter for 'resumen' tab
  const [alertFilter, setAlertFilter] = useState<'todas' | 'vencidas' | 'por_vencer_7' | 'por_vencer_15'>('todas');

  // Statement of Account state for 'estado_cuenta' tab
  const [statementClientRuc, setStatementClientRuc] = useState<string>('');
  const [statementType, setStatementType] = useState<'pendientes' | 'todos'>('pendientes');
  const [statementPeriodPreset, setStatementPeriodPreset] = useState<'mes_actual' | 'mes_anterior' | '30_dias' | 'ano_actual' | 'personalizado'>('ano_actual');
  const [statementDateFrom, setStatementDateFrom] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 6);
    return d.toISOString().split('T')[0];
  });
  const [statementDateTo, setStatementDateTo] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [appliedStatementParams, setAppliedStatementParams] = useState<{
    clientRuc: string;
    statementType: 'pendientes' | 'todos';
    periodPreset: 'mes_actual' | 'mes_anterior' | '30_dias' | 'ano_actual' | 'personalizado';
    dateFrom: string;
    dateTo: string;
  } | null>(null);

  const handleGenerateStatement = () => {
    const rucToUse = statementClientRuc || (creditClientsList[0]?.ruc || creditClientsList[0]?.name || '');
    if (!rucToUse) {
      showToast('Por favor seleccione un cliente de crédito.');
      return;
    }
    setAppliedStatementParams({
      clientRuc: rucToUse,
      statementType,
      periodPreset: statementPeriodPreset,
      dateFrom: statementDateFrom,
      dateTo: statementDateTo
    });
  };

  // Client filter for 'clientes' tab
  const [clientStatusFilter, setClientStatusFilter] = useState<'todos' | 'con_deuda' | 'al_dia' | 'excedidos'>('todos');
  const [activeClientDetailRuc, setActiveClientDetailRuc] = useState<string | null>(null);

  // Modern Filter States (require selecting a client and clicking "Cargar" to load documents)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const [filterClientRuc, setFilterClientRuc] = useState<string>('');
  const [filterIssueDateFrom, setFilterIssueDateFrom] = useState<string>('');
  const [filterIssueDateTo, setFilterIssueDateTo] = useState<string>('');
  const [filterDueDateFrom, setFilterDueDateFrom] = useState<string>('');
  const [filterDueDateTo, setFilterDueDateTo] = useState<string>('');
  const [filterConceptMode, setFilterConceptMode] = useState<'todos' | 'concepto' | 'descripcion'>('todos');
  const [filterConceptText, setFilterConceptText] = useState<string>('');
  const [filterDocType, setFilterDocType] = useState<string>('TODOS');
  const [filterDocStatus, setFilterDocStatus] = useState<string>('PENDIENTE');
  const [filterRegisterStatus, setFilterRegisterStatus] = useState<string>('TODOS');
  const [filterDocNumberText, setFilterDocNumberText] = useState<string>('');
  const [clientLoadWarning, setClientLoadWarning] = useState<string>('');

  type LoadedDocumentsQuery = {
    clientRuc: string;
    issueDateFrom: string;
    issueDateTo: string;
    dueDateFrom: string;
    dueDateTo: string;
    conceptMode: 'todos' | 'concepto' | 'descripcion';
    conceptText: string;
    docType: string;
    docStatus: string;
    registerStatus: string;
    docNumberText: string;
  };

  // Null until the user selects a client and clicks "Cargar (F5)"
  const [loadedFilters, setLoadedFilters] = useState<LoadedDocumentsQuery | null>(null);

  // Payment History (Sub-tab "Historial de pagos") refinement states
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'todos' | 'abono' | 'nota_credito' | 'nota_debito'>('todos');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<string>('todos');
  const [historySort, setHistorySort] = useState<'recientes' | 'antiguos' | 'mayor_monto'>('recientes');
  const [historySearch, setHistorySearch] = useState<string>('');

  const handleLoadDocuments = useCallback((overrides?: Partial<LoadedDocumentsQuery>) => {
    const targetClient = overrides?.clientRuc !== undefined ? overrides.clientRuc : filterClientRuc;
    if (!targetClient) {
      setClientLoadWarning('Seleccione primero un cliente para cargar sus documentos.');
      return;
    }
    setClientLoadWarning('');
    const nextQuery: LoadedDocumentsQuery = {
      clientRuc: targetClient,
      issueDateFrom: overrides?.issueDateFrom !== undefined ? overrides.issueDateFrom : filterIssueDateFrom,
      issueDateTo: overrides?.issueDateTo !== undefined ? overrides.issueDateTo : filterIssueDateTo,
      dueDateFrom: overrides?.dueDateFrom !== undefined ? overrides.dueDateFrom : filterDueDateFrom,
      dueDateTo: overrides?.dueDateTo !== undefined ? overrides.dueDateTo : filterDueDateTo,
      conceptMode: overrides?.conceptMode !== undefined ? overrides.conceptMode : filterConceptMode,
      conceptText: overrides?.conceptText !== undefined ? overrides.conceptText : filterConceptText,
      docType: overrides?.docType !== undefined ? overrides.docType : filterDocType,
      docStatus: overrides?.docStatus !== undefined ? overrides.docStatus : filterDocStatus,
      registerStatus: overrides?.registerStatus !== undefined ? overrides.registerStatus : filterRegisterStatus,
      docNumberText: overrides?.docNumberText !== undefined ? overrides.docNumberText : filterDocNumberText,
    };
    setLoadedFilters(nextQuery);
    setActiveClientDetailRuc(targetClient === 'todos' ? null : targetClient);
  }, [
    filterClientRuc,
    filterIssueDateFrom,
    filterIssueDateTo,
    filterDueDateFrom,
    filterDueDateTo,
    filterConceptMode,
    filterConceptText,
    filterDocType,
    filterDocStatus,
    filterRegisterStatus,
    filterDocNumberText,
  ]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5' && activeTab === 'clientes') {
        e.preventDefault();
        handleLoadDocuments();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, handleLoadDocuments]);

  const handleResetDocumentFilters = useCallback(() => {
    setFilterClientRuc('');
    setActiveClientDetailRuc(null);
    setFilterIssueDateFrom('');
    setFilterIssueDateTo('');
    setFilterDueDateFrom('');
    setFilterDueDateTo('');
    setFilterConceptMode('todos');
    setFilterConceptText('');
    setFilterDocType('TODOS');
    setFilterDocStatus('PENDIENTE');
    setFilterRegisterStatus('TODOS');
    setFilterDocNumberText('');
    setHistoryTypeFilter('todos');
    setHistoryMethodFilter('todos');
    setHistorySearch('');
    setClientLoadWarning('');
    setLoadedFilters(null);
  }, []);

  const hasPendingFilterChanges = useMemo(() => {
    if (!loadedFilters) return false;
    return (
      loadedFilters.clientRuc !== filterClientRuc ||
      loadedFilters.issueDateFrom !== filterIssueDateFrom ||
      loadedFilters.issueDateTo !== filterIssueDateTo ||
      loadedFilters.dueDateFrom !== filterDueDateFrom ||
      loadedFilters.dueDateTo !== filterDueDateTo ||
      loadedFilters.conceptMode !== filterConceptMode ||
      loadedFilters.conceptText !== filterConceptText ||
      loadedFilters.docType !== filterDocType ||
      loadedFilters.docStatus !== filterDocStatus ||
      loadedFilters.registerStatus !== filterRegisterStatus ||
      loadedFilters.docNumberText !== filterDocNumberText
    );
  }, [
    loadedFilters,
    filterClientRuc,
    filterIssueDateFrom,
    filterIssueDateTo,
    filterDueDateFrom,
    filterDueDateTo,
    filterConceptMode,
    filterConceptText,
    filterDocType,
    filterDocStatus,
    filterRegisterStatus,
    filterDocNumberText,
  ]);

  const applyIssueDatePreset = useCallback((preset: 'hoy' | '30d' | 'mes' | 'anio' | 'limpiar') => {
    const today = new Date();
    const toISO = (d: Date) => d.toISOString().split('T')[0];
    if (preset === 'limpiar') {
      setFilterIssueDateFrom('');
      setFilterIssueDateTo('');
      return;
    }
    if (preset === 'hoy') {
      const t = toISO(today);
      setFilterIssueDateFrom(t);
      setFilterIssueDateTo(t);
      return;
    }
    if (preset === '30d') {
      const from = new Date(today);
      from.setDate(from.getDate() - 30);
      setFilterIssueDateFrom(toISO(from));
      setFilterIssueDateTo(toISO(today));
      return;
    }
    if (preset === 'mes') {
      const from = new Date(today.getFullYear(), today.getMonth(), 1);
      setFilterIssueDateFrom(toISO(from));
      setFilterIssueDateTo(toISO(today));
      return;
    }
    if (preset === 'anio') {
      const from = new Date(today.getFullYear(), 0, 1);
      setFilterIssueDateFrom(toISO(from));
      setFilterIssueDateTo(toISO(today));
    }
  }, []);

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (filterIssueDateFrom || filterIssueDateTo) count++;
    if (filterDueDateFrom || filterDueDateTo) count++;
    if (filterDocType !== 'TODOS') count++;
    if (filterRegisterStatus !== 'TODOS') count++;
    if (filterDocNumberText.trim()) count++;
    return count;
  }, [
    filterIssueDateFrom,
    filterIssueDateTo,
    filterDueDateFrom,
    filterDueDateTo,
    filterDocType,
    filterRegisterStatus,
    filterDocNumberText,
  ]);

  const hasAnyActiveFilter = useMemo(() => {
    return (
      Boolean(filterClientRuc) ||
      loadedFilters !== null ||
      filterDocStatus !== 'PENDIENTE' ||
      filterConceptText.trim().length > 0 ||
      activeAdvancedFilterCount > 0
    );
  }, [filterClientRuc, loadedFilters, filterDocStatus, filterConceptText, activeAdvancedFilterCount]);

  const [documentsSubTab, setDocumentsSubTab] = useState<'documentos' | 'cuotas'>('documentos');

  const getInvoiceNetPaid = (inv: Invoice): number => {
    const prima = Number(inv.amountPaid || 0);
    const paymentsNet = (inv.payments || []).reduce((sum, p) => {
      if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') {
        return sum - Number(p.amount || 0);
      }
      return sum + Number(p.amount || 0);
    }, 0);
    return prima + paymentsNet;
  };

  // Filter for active credit receivables
  const receivables = useMemo(() => {
    return invoices.filter(inv => {
      if (inv.status !== 'completada') return false;
      
      const totalPayments = getInvoiceNetPaid(inv);
      const balance = inv.total - totalPayments;
      
      const isCredit = inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio';
      return isCredit && balance > 0.05;
    });
  }, [invoices]);

  // Comprehensive credit & invoiced clients list (ensures clients with paid history are also selectable)
  const creditClientsList = useMemo(() => {
    const map = new Map<string, { id?: string; ruc: string; name: string; clientObj?: Client }>();
    
    clients.forEach(c => {
      const key = c.id || c.ruc || c.name;
      if (key && (c.tipoCuenta === 'Crédito' || (c.limiteCredito && c.limiteCredito > 0))) {
        map.set(key, { id: c.id, ruc: c.ruc || '', name: c.nombreComercial || c.name, clientObj: c });
      }
    });

    invoices.forEach(inv => {
      if (inv.status === 'temporal') return;
      const key = inv.client?.id || inv.client?.ruc || inv.client?.name;
      if (key && !map.has(key)) {
        map.set(key, { id: inv.client?.id, ruc: inv.client?.ruc || '', name: inv.client?.name || 'Cliente', clientObj: inv.client });
      }
    });

    // If still empty, include registered clients so user can pick from directory
    if (map.size === 0) {
      clients.forEach(c => {
        const key = c.id || c.ruc || c.name;
        if (key && !map.has(key)) {
          map.set(key, { id: c.id, ruc: c.ruc || '', name: c.nombreComercial || c.name, clientObj: c });
        }
      });
    }

    return Array.from(map.values());
  }, [clients, invoices]);

  // Aggregate stats per client portfolio
  const clientSummaries = useMemo(() => {
    const summaryMap = new Map<string, {
      id?: string;
      clientName: string;
      ruc: string;
      phone: string;
      limiteCredito: number;
      totalDebt: number;
      invoicesCount: number;
      oldestDate: string;
      clientObj?: Client;
    }>();

    // Initialize with all credit clients
    clients.forEach(c => {
      if (c.tipoCuenta === 'Crédito' || (c.limiteCredito && c.limiteCredito > 0)) {
        const key = c.id || c.ruc || c.name;
        summaryMap.set(key, {
          id: c.id,
          clientName: c.nombreComercial || c.name,
          ruc: c.ruc || '',
          phone: c.phone || 'Sin teléfono',
          limiteCredito: c.limiteCredito || 0,
          totalDebt: 0,
          invoicesCount: 0,
          oldestDate: '',
          clientObj: c
        });
      }
    });

    // Populate debt from receivables
    receivables.forEach(r => {
      let matchedKey = '';
      // Find match in summaryMap
      for (const [k, v] of summaryMap.entries()) {
        if (
          (r.client?.id && v.id === r.client.id) ||
          (r.client?.ruc && v.ruc && v.ruc === r.client.ruc) ||
          (r.client?.name && v.clientName.toLowerCase() === r.client.name.toLowerCase())
        ) {
          matchedKey = k;
          break;
        }
      }

      const totalPaid = getInvoiceNetPaid(r);
      const balance = r.total - totalPaid;

      if (!matchedKey) {
        const fallbackKey = r.client?.id || r.client?.ruc || r.client?.name || `CLIENT_${Math.random()}`;
        summaryMap.set(fallbackKey, {
          id: r.client?.id,
          clientName: r.client?.name || 'Cliente',
          ruc: r.client?.ruc || '',
          phone: r.client?.phone || '',
          limiteCredito: r.client?.limiteCredito || 0,
          totalDebt: balance,
          invoicesCount: 1,
          oldestDate: r.date,
          clientObj: r.client
        });
      } else {
        const item = summaryMap.get(matchedKey)!;
        item.totalDebt += balance;
        item.invoicesCount += 1;
        if (!item.oldestDate || new Date(r.date) < new Date(item.oldestDate)) {
          item.oldestDate = r.date;
        }
      }
    });

    return Array.from(summaryMap.values());
  }, [clients, receivables]);

  // Global Portfolio metrics
  const portfolioMetrics = useMemo(() => {
    let totalPortfolio = 0;
    let totalCollectedSoFar = 0;
    let totalCreditSalesValue = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    let upcoming7DaysCount = 0;
    let upcoming7DaysAmount = 0;
    let upcoming15DaysCount = 0;
    let upcoming15DaysAmount = 0;

    const now = new Date();

    invoices.forEach(inv => {
      if (inv.status !== 'completada') return;
      const isCredit = inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio';
      if (!isCredit) return;

      const collected = getInvoiceNetPaid(inv);
      const balance = inv.total - collected;

      totalCollectedSoFar += collected;
      totalCreditSalesValue += inv.total;

      if (balance > 0.05) {
        totalPortfolio += balance;

        const createdDate = new Date(inv.date);
        const expiration = inv.expirationDate ? new Date(inv.expirationDate) : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
        const diffMs = expiration.getTime() - now.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays < 0) {
          overdueCount++;
          overdueAmount += balance;
        } else if (diffDays <= 7) {
          upcoming7DaysCount++;
          upcoming7DaysAmount += balance;
        } else if (diffDays <= 15) {
          upcoming15DaysCount++;
          upcoming15DaysAmount += balance;
        }
      }
    });

    return {
      portfolio: totalPortfolio,
      collected: totalCollectedSoFar,
      totalCreditSalesValue,
      overdueCount,
      overdueAmount,
      upcoming7DaysCount,
      upcoming7DaysAmount,
      upcoming15DaysCount,
      upcoming15DaysAmount
    };
  }, [invoices]);

  // Facturas para Alertas de Vencimiento
  const alertInvoices = useMemo(() => {
    const now = new Date();

    return receivables.map(inv => {
      const totalPaid = getInvoiceNetPaid(inv);
      const balance = inv.total - totalPaid;

      const createdDate = new Date(inv.date);
      const expiration = inv.expirationDate ? new Date(inv.expirationDate) : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      const diffMs = expiration.getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      let alertStatus: 'vencida' | 'urgente_7' | 'alerta_15' | 'al_dia' = 'al_dia';
      if (diffDays < 0) {
        alertStatus = 'vencida';
      } else if (diffDays <= 7) {
        alertStatus = 'urgente_7';
      } else if (diffDays <= 15) {
        alertStatus = 'alerta_15';
      }

      return {
        invoice: inv,
        balance,
        expiration,
        diffDays,
        alertStatus
      };
    }).filter(item => {
      if (alertFilter === 'vencidas') return item.alertStatus === 'vencida';
      if (alertFilter === 'por_vencer_7') return item.alertStatus === 'urgente_7' || item.alertStatus === 'vencida';
      if (alertFilter === 'por_vencer_15') return item.alertStatus !== 'al_dia';
      return true; // 'todas'
    }).sort((a, b) => a.diffDays - b.diffDays); // Most urgent first
  }, [receivables, alertFilter]);

  // Clients list for 'clientes' tab
  const filteredClientsForTab = useMemo(() => {
    return clientSummaries.filter(cs => {
      // Filter by search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = cs.clientName.toLowerCase().includes(q);
        const matchesRuc = cs.ruc.toLowerCase().includes(q);
        const matchesPhone = cs.phone.toLowerCase().includes(q);
        if (!matchesName && !matchesRuc && !matchesPhone) return false;
      }

      // Filter by debt status
      if (clientStatusFilter === 'con_deuda') return cs.totalDebt > 0;
      if (clientStatusFilter === 'al_dia') return cs.totalDebt <= 0;
      if (clientStatusFilter === 'excedidos') return cs.limiteCredito > 0 && cs.totalDebt > cs.limiteCredito;

      return true;
    });
  }, [clientSummaries, searchQuery, clientStatusFilter]);

  // Selected client detail for 'clientes' tab
  const activeClientDetail = useMemo(() => {
    if (!activeClientDetailRuc) return null;
    return clientSummaries.find(c => 
      (c.id && c.id === activeClientDetailRuc) ||
      (c.ruc && c.ruc === activeClientDetailRuc) ||
      c.clientName === activeClientDetailRuc
    ) || null;
  }, [activeClientDetailRuc, clientSummaries]);

  // Invoices for active client detail in 'clientes' tab
  const activeClientInvoices = useMemo(() => {
    if (!activeClientDetail) return [];
    return invoices.filter(inv => {
      const matches = 
        (activeClientDetail.id && inv.client?.id === activeClientDetail.id) ||
        (activeClientDetail.ruc && inv.client?.ruc === activeClientDetail.ruc) ||
        (inv.client?.name === activeClientDetail.clientName);
      return matches && 
        inv.status === 'completada' &&
        (inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio');
    });
  }, [invoices, activeClientDetail]);

  // Filtered Invoices loaded ONLY after selecting a client and clicking "Cargar (F5)"
  const filteredAdvancedInvoices = useMemo(() => {
    if (!loadedFilters) return [];

    return invoices.filter(inv => {
      if (inv.status === 'temporal') return false;

      // 1. Client filter
      if (loadedFilters.clientRuc !== 'todos') {
        const isMatch =
          (inv.client?.ruc && inv.client.ruc === loadedFilters.clientRuc) ||
          (inv.client?.id && inv.client.id === loadedFilters.clientRuc) ||
          (inv.client?.name && inv.client.name === loadedFilters.clientRuc);
        if (!isMatch) return false;
      }

      // 2. Issue Date filter
      if (loadedFilters.issueDateFrom || loadedFilters.issueDateTo) {
        const invDateStr = (inv.date || '').split('T')[0];
        if (loadedFilters.issueDateFrom && invDateStr < loadedFilters.issueDateFrom) return false;
        if (loadedFilters.issueDateTo && invDateStr > loadedFilters.issueDateTo) return false;
      }

      // 3. Due Date filter
      if (loadedFilters.dueDateFrom || loadedFilters.dueDateTo) {
        const createdDate = new Date(inv.date);
        const expDate = inv.expirationDate
          ? inv.expirationDate.split('T')[0]
          : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        if (loadedFilters.dueDateFrom && expDate < loadedFilters.dueDateFrom) return false;
        if (loadedFilters.dueDateTo && expDate > loadedFilters.dueDateTo) return false;
      }

      // 4. Unified Search / Concept / Description filter
      if (loadedFilters.conceptText.trim()) {
        const q = loadedFilters.conceptText.trim().toLowerCase();
        const matchNum = (inv.number || '').toLowerCase().includes(q);
        const matchClient = (inv.client?.name || '').toLowerCase().includes(q) || (inv.client?.ruc || '').toLowerCase().includes(q);
        const matchNotes = (inv.notes || '').toLowerCase().includes(q);
        const matchPaymentNotes = inv.payments?.some(
          p =>
            (p.notes || '').toLowerCase().includes(q) ||
            (p.reference || '').toLowerCase().includes(q) ||
            (p.receiptNumber || '').toLowerCase().includes(q) ||
            (p.bankReference || '').toLowerCase().includes(q)
        );
        const matchItem = inv.items?.some(i => (i.name || '').toLowerCase().includes(q));

        if (loadedFilters.conceptMode === 'concepto') {
          if (!matchNum && !matchNotes && !matchPaymentNotes) return false;
        } else if (loadedFilters.conceptMode === 'descripcion') {
          if (!matchItem) return false;
        } else {
          if (!matchNum && !matchClient && !matchNotes && !matchPaymentNotes && !matchItem) return false;
        }
      }

      // 5. Doc Type filter
      if (loadedFilters.docType !== 'TODOS') {
        const docType = (inv.documentType || 'factura').toLowerCase();
        if (loadedFilters.docType === 'FACTURA' && docType !== 'factura') return false;
        if (loadedFilters.docType === 'PROFORMA' && docType !== 'proforma') return false;
      }

      // 6. Doc Status filter
      const totalPaid = getInvoiceNetPaid(inv);
      const balance = (inv.total || 0) - totalPaid;
      const createdDate = new Date(inv.date);
      const expiration = inv.expirationDate
        ? new Date(inv.expirationDate)
        : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      const isOverdue = expiration < new Date();
      const isAnulada =
        (inv.status as string) === 'anulada' || inv.status === 'reembolsada';

      if (loadedFilters.docStatus !== 'TODOS') {
        if (loadedFilters.docStatus === 'PENDIENTE') {
          if (balance <= 0.05 || isAnulada) return false;
        } else if (loadedFilters.docStatus === 'PAGADO') {
          if (balance > 0.05 || isAnulada) return false;
        } else if (loadedFilters.docStatus === 'VENCIDO') {
          if (balance <= 0.05 || !isOverdue || isAnulada) return false;
        } else if (loadedFilters.docStatus === 'ANULADO') {
          if (!isAnulada) return false;
        }
      }

      // 7. Register status filter
      if (loadedFilters.registerStatus !== 'TODOS') {
        if (loadedFilters.registerStatus === 'ARCHIVADO' && inv.status !== 'anulada') return false;
        if (loadedFilters.registerStatus === 'ACTIVO' && isAnulada) return false;
      }

      // 8. Exact Doc Number filter
      if (loadedFilters.docNumberText.trim()) {
        if (!(inv.number || '').toLowerCase().includes(loadedFilters.docNumberText.trim().toLowerCase())) return false;
      }

      return true;
    });
  }, [invoices, loadedFilters]);

  // Flat normalized payment history derived from filtered documents
  const filteredPaymentRows = useMemo(() => {
    const rows = filteredAdvancedInvoices.flatMap(inv =>
      (inv.payments || []).map(p => ({
        ...p,
        normalizedType: (p.type || 'abono') as 'abono' | 'nota_credito' | 'nota_debito',
        invNumber: inv.number,
        clientName: inv.client?.name || 'Cliente Varios',
        clientRuc: inv.client?.ruc || '',
        invoiceRef: inv,
      }))
    );

    const refined = rows.filter(row => {
      if (historyTypeFilter !== 'todos' && row.normalizedType !== historyTypeFilter) return false;
      if (historyMethodFilter !== 'todos') {
        const pm = (row.paymentMethod || '').toLowerCase();
        if (!pm.includes(historyMethodFilter.toLowerCase())) return false;
      }
      if (historySearch.trim()) {
        const q = historySearch.trim().toLowerCase();
        const hit =
          (row.invNumber || '').toLowerCase().includes(q) ||
          (row.clientName || '').toLowerCase().includes(q) ||
          (row.reference || '').toLowerCase().includes(q) ||
          (row.receiptNumber || '').toLowerCase().includes(q) ||
          (row.bankReference || '').toLowerCase().includes(q) ||
          (row.notes || '').toLowerCase().includes(q) ||
          (row.paymentMethod || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return refined.sort((a, b) => {
      if (historySort === 'mayor_monto') return (b.amount || 0) - (a.amount || 0);
      const timeA = new Date(a.date || 0).getTime();
      const timeB = new Date(b.date || 0).getTime();
      return historySort === 'antiguos' ? timeA - timeB : timeB - timeA;
    });
  }, [filteredAdvancedInvoices, historyTypeFilter, historyMethodFilter, historySearch, historySort]);

  const totalSystemPaymentsCount = useMemo(() => {
    return invoices.reduce((sum, inv) => sum + (inv.payments?.length || 0), 0);
  }, [invoices]);

  const paymentHistoryMetrics = useMemo(() => {
    let abonosTotal = 0;
    let abonosCount = 0;
    let ncTotal = 0;
    let ncCount = 0;
    let ndTotal = 0;
    let ndCount = 0;
    let latestDate = '';

    filteredPaymentRows.forEach(p => {
      if (p.normalizedType === 'nota_credito') {
        ncTotal += Number(p.amount || 0);
        ncCount++;
      } else if (p.normalizedType === 'nota_debito') {
        ndTotal += Number(p.amount || 0);
        ndCount++;
      } else {
        abonosTotal += Number(p.amount || 0);
        abonosCount++;
      }
      if (p.date && (!latestDate || p.date > latestDate)) {
        latestDate = p.date;
      }
    });

    return { abonosTotal, abonosCount, ncTotal, ncCount, ndTotal, ndCount, latestDate };
  }, [filteredPaymentRows]);

  const handleExportToExcel = () => {
    if (!canExportar) {
      showToast('No tiene permiso para exportar reportes de cartera.');
      return;
    }
    const headers = ['Número Documento', 'Cliente', 'RUC/ID', 'Fecha Emisión', 'Fecha Vencimiento', 'Monto Total (C$)', 'Abonado (C$)', 'Saldo Pendiente (C$)', 'Estado Documento'];
    const rows = filteredAdvancedInvoices.map(inv => {
      const paid = (inv.amountPaid || 0) + (inv.payments?.reduce((s, p) => s + (p.type === 'nota_debito' ? -p.amount : p.amount), 0) || 0);
      const balance = (inv.total || 0) - paid;
      const statusStr = inv.status === 'anulada' ? 'Anulado' : balance <= 0.05 ? 'Pagado' : 'Pendiente';
      return [
        sanitizeCsvCell(inv.number),
        sanitizeCsvCell(inv.client?.name || 'Cliente', true),
        sanitizeCsvCell(inv.client?.ruc || 'N/A', true),
        sanitizeCsvCell(inv.date ? inv.date.split('T')[0] : 'N/A'),
        sanitizeCsvCell(inv.expirationDate ? inv.expirationDate.split('T')[0] : 'N/A'),
        (inv.total || 0).toFixed(2),
        (paid || 0).toFixed(2),
        (balance || 0).toFixed(2),
        sanitizeCsvCell(statusStr)
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `cuentas_por_cobrar_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Statement of Account Movements computation
  const statementData = useMemo(() => {
    if (!appliedStatementParams || !appliedStatementParams.clientRuc) return null;

    const { clientRuc, statementType: type, periodPreset, dateFrom: paramDateFrom, dateTo: paramDateTo } = appliedStatementParams;

    const clientObj = clients.find(c => (c.id && c.id === clientRuc) || (c.ruc && c.ruc === clientRuc) || c.name === clientRuc) || 
                      receivables.find(r => (r.client?.id && r.client.id === clientRuc) || (r.client?.ruc && r.client.ruc === clientRuc) || r.client?.name === clientRuc)?.client || {
                        name: 'Cliente Seleccionado',
                        ruc: clientRuc,
                        phone: 'N/A',
                        email: 'N/A',
                        address: 'N/A',
                        limiteCredito: 0
                      };

    // Calculate dates based on preset
    let dateFrom = paramDateFrom;
    let dateTo = paramDateTo;

    const now = new Date();
    if (periodPreset === 'mes_actual') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    } else if (periodPreset === 'mes_anterior') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = end.toISOString().split('T')[0];
    } else if (periodPreset === '30_dias') {
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    } else if (periodPreset === 'ano_actual') {
      const start = new Date(now.getFullYear(), 0, 1);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    }

    // Filter invoices for client
    const clientInvoices = invoices.filter(inv => {
      const isMatch = 
        (clientObj.id && inv.client?.id === clientObj.id) ||
        (clientObj.ruc && inv.client?.ruc === clientObj.ruc) ||
        (inv.client?.name === clientObj.name);
      return isMatch && inv.status === 'completada';
    });

    // -------------------------------------------------------------
    // TIPO 1: SOLO FACTURAS PENDIENTES CON SALDOS POR COBRAR
    // -------------------------------------------------------------
    if (type === 'pendientes') {
      interface PendingInvoicePaymentDetail {
        id: string;
        date: string;
        type: 'abono' | 'nota_credito' | 'nota_debito';
        label: string;
        method: string;
        reference: string;
        notes?: string;
        amount: number;
        balanceAfter: number;
      }

      interface PendingInvoiceStatementItem {
        id: string;
        documentTypeLabel: string;
        number: string;
        date: string;
        expirationDate: string;
        overdueDays: number;
        isOverdue: boolean;
        sellerName?: string;
        itemsCount: number;
        total: number;
        paid: number;
        balance: number;
        statusText: string;
        paymentDetails: PendingInvoicePaymentDetail[];
      }

      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const parseLocalDate = (dateStr: string) => {
        const ymd = dateStr.split('T')[0];
        const parts = ymd.split('-').map(Number);
        if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
          return new Date(parts[0], parts[1] - 1, parts[2]);
        }
        const parsed = new Date(dateStr);
        return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      };

      const pendingInvoices: PendingInvoiceStatementItem[] = [];

      clientInvoices.forEach(inv => {
        const invDateStr = inv.date.split('T')[0];
        const isCredit = inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio';
        
        // Filter invoices created up to dateTo
        if (!isCredit || invDateStr > dateTo) return;

        // Build detailed per-invoice payment / abono breakdown with running balance
        let runningBalance = Number(inv.total || 0);
        const paymentDetails: PendingInvoicePaymentDetail[] = [];

        if (Number(inv.amountPaid || 0) > 0) {
          const initialPay = Number(inv.amountPaid || 0);
          runningBalance = Math.max(0, runningBalance - initialPay);
          paymentDetails.push({
            id: `prima-${inv.id}`,
            date: inv.date,
            type: 'abono',
            label: 'Abono inicial',
            method: inv.paymentMethod || 'Efectivo',
            reference: inv.number,
            amount: initialPay,
            balanceAfter: runningBalance
          });
        }

        const sortedPayments = [...(inv.payments || [])].sort(
          (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
        );

        sortedPayments.forEach(p => {
          const amt = Number(p.amount || 0);
          let pType: 'abono' | 'nota_credito' | 'nota_debito' = 'abono';
          let label = 'Abono';

          if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') {
            pType = 'nota_debito';
            label = 'Nota de débito';
            runningBalance += amt;
          } else if (p.type === 'nota_credito' || p.paymentMethod === 'Nota de Crédito') {
            pType = 'nota_credito';
            label = 'Nota de crédito';
            runningBalance = Math.max(0, runningBalance - amt);
          } else {
            runningBalance = Math.max(0, runningBalance - amt);
          }

          const refParts = [
            p.receiptNumber ? `Recibo ${p.receiptNumber}` : '',
            p.bankReference ? `Ref. Bancaria ${p.bankReference}` : '',
          ].filter(Boolean);
          const formattedRef =
            refParts.length > 0
              ? refParts.join(' · ')
              : p.reference
                ? `Ref. ${p.reference}`
                : '';

          paymentDetails.push({
            id: p.id,
            date: p.date,
            type: pType,
            label,
            method: p.paymentMethod || 'Efectivo',
            reference: formattedRef,
            notes: p.notes,
            amount: amt,
            balanceAfter: runningBalance
          });
        });

        // Net applied payments/credits up to now
        const totalPayments = (inv.amountPaid || 0) + (inv.payments?.reduce((sum, p) => {
          if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') return sum - p.amount;
          return sum + p.amount;
        }, 0) || 0);

        const balance = Math.max(0, inv.total - totalPayments);

        if (balance > 0.05) {
          const createdLocal = parseLocalDate(inv.date);
          const expLocal = inv.expirationDate
            ? parseLocalDate(inv.expirationDate)
            : new Date(createdLocal.getFullYear(), createdLocal.getMonth(), createdLocal.getDate() + 30);

          const overdueDays = Math.round((todayStart.getTime() - expLocal.getTime()) / (1000 * 60 * 60 * 24));
          const isOverdue = overdueDays > 0;
          const expYmd = `${expLocal.getFullYear()}-${String(expLocal.getMonth() + 1).padStart(2, '0')}-${String(expLocal.getDate()).padStart(2, '0')}`;

          const statusText = isOverdue
            ? `Vencida (${overdueDays} ${overdueDays === 1 ? 'día' : 'días'})`
            : overdueDays === 0
              ? 'Vigente (vence hoy)'
              : 'Vigente';

          pendingInvoices.push({
            id: inv.id,
            documentTypeLabel: inv.documentType === 'proforma' ? 'Proforma' : 'Factura',
            number: inv.number,
            date: inv.date,
            expirationDate: expYmd,
            overdueDays,
            isOverdue,
            sellerName: inv.sellerName,
            itemsCount: inv.items?.length || 0,
            total: inv.total,
            paid: totalPayments,
            balance,
            statusText,
            paymentDetails
          });
        }
      });

      // Sort pending invoices chronologically
      pendingInvoices.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      const totalOriginalAmount = pendingInvoices.reduce((sum, item) => sum + item.total, 0);
      const totalPaidAmount = pendingInvoices.reduce((sum, item) => sum + item.paid, 0);
      const totalOverdueBalance = pendingInvoices
        .filter(item => item.isOverdue)
        .reduce((sum, item) => sum + item.balance, 0);
      const totalCurrentBalance = pendingInvoices
        .filter(item => !item.isOverdue)
        .reduce((sum, item) => sum + item.balance, 0);
      const overdueInvoicesCount = pendingInvoices.filter(item => item.isOverdue).length;
      const currentInvoicesCount = pendingInvoices.length - overdueInvoicesCount;
      const totalPendingBalance = totalOverdueBalance + totalCurrentBalance;

      return {
        statementType: 'pendientes' as const,
        clientObj,
        dateFrom,
        dateTo,
        pendingInvoices,
        totalOriginalAmount,
        totalPaidAmount,
        totalOverdueBalance,
        totalCurrentBalance,
        overdueInvoicesCount,
        currentInvoicesCount,
        totalPendingBalance,
        initialBalance: 0,
        periodTotalDebits: totalOriginalAmount,
        periodTotalCredits: totalPaidAmount,
        finalBalance: totalPendingBalance,
        periodMovements: []
      };
    }

    // -------------------------------------------------------------
    // TIPO 2: TODOS LOS MOVIMIENTOS Y HISTÓRICO DE LA CUENTA
    // -------------------------------------------------------------
    interface StatementMovement {
      id: string;
      date: string;
      type: 'FACTURA' | 'ABONO' | 'NOTA_CREDITO' | 'NOTA_DEBITO';
      reference: string;
      concept: string;
      debit: number;  // Increases balance (Charge)
      credit: number; // Decreases balance (Payment/Discount)
    }

    const movements: StatementMovement[] = [];

    clientInvoices.forEach(inv => {
      // 1. Initial Credit Sale / Invoice
      const isCredit = inv.paymentTerm === 'Crédito' || inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio';
      if (isCredit) {
        movements.push({
          id: `inv-${inv.id}`,
          date: inv.date,
          type: 'FACTURA',
          reference: inv.number,
          concept: `Venta a Crédito (${inv.items?.length || 0} ítems)`,
          debit: inv.total,
          credit: inv.amountPaid > 0 ? inv.amountPaid : 0
        });
      }

      // 2. Payments & Adjustments recorded in invoice.payments
      if (inv.payments && inv.payments.length > 0) {
        inv.payments.forEach(p => {
          let movType: 'ABONO' | 'NOTA_CREDITO' | 'NOTA_DEBITO' = 'ABONO';
          let deb = 0;
          let cred = p.amount;

          if (p.type === 'nota_credito' || p.paymentMethod === 'Nota de Crédito') {
            movType = 'NOTA_CREDITO';
            cred = p.amount;
          } else if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') {
            movType = 'NOTA_DEBITO';
            deb = p.amount;
            cred = 0;
          }

          const movRefParts = [
            p.receiptNumber ? `Recibo ${p.receiptNumber}` : '',
            p.bankReference ? `Ref. Bancaria ${p.bankReference}` : '',
          ].filter(Boolean);
          movements.push({
            id: p.id,
            date: p.date,
            type: movType,
            reference: movRefParts.length > 0 ? movRefParts.join(' · ') : (p.reference || inv.number),
            concept: p.notes || (movType === 'NOTA_CREDITO' ? 'Nota de Crédito aplicada' : movType === 'NOTA_DEBITO' ? 'Nota de Débito / Recargo' : `Abono (${p.paymentMethod})`),
            debit: deb,
            credit: cred
          });
        });
      }
    });

    // Sort movements by date
    movements.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // Calculate initial balance before dateFrom, and list within period
    let initialBalance = 0;
    let periodTotalDebits = 0;
    let periodTotalCredits = 0;

    const periodMovements: (StatementMovement & { runningBalance: number })[] = [];

    let currentRunning = 0;

    movements.forEach(m => {
      const mDateStr = m.date.split('T')[0];
      const net = m.debit - m.credit;

      if (mDateStr < dateFrom) {
        initialBalance += net;
        currentRunning += net;
      } else if (mDateStr <= dateTo) {
        if (periodMovements.length === 0) {
          currentRunning = initialBalance + net;
        } else {
          currentRunning += net;
        }
        periodTotalDebits += m.debit;
        periodTotalCredits += m.credit;

        periodMovements.push({
          ...m,
          runningBalance: currentRunning
        });
      }
    });

    const finalBalance = initialBalance + periodTotalDebits - periodTotalCredits;

    return {
      statementType: 'todos' as const,
      clientObj,
      dateFrom,
      dateTo,
      initialBalance,
      periodTotalDebits,
      periodTotalCredits,
      finalBalance,
      periodMovements,
      pendingInvoices: [],
      totalOriginalAmount: 0,
      totalPaidAmount: 0,
      totalOverdueBalance: 0,
      totalCurrentBalance: 0,
      overdueInvoicesCount: 0,
      currentInvoicesCount: 0,
      totalPendingBalance: finalBalance
    };
  }, [appliedStatementParams, invoices, clients, receivables]);

  // Export handlers for Statement of Account (Estado de Cuenta)
  const handleExportExcel = () => {
    if (!canExportar) {
      showToast('No tiene permiso para exportar estados de cuenta.');
      return;
    }
    if (!statementData) return;
    const {
      statementType: type,
      clientObj,
      dateFrom,
      dateTo,
      initialBalance,
      periodTotalDebits,
      periodTotalCredits,
      finalBalance,
      periodMovements,
      pendingInvoices,
      totalOriginalAmount,
      totalPaidAmount,
      totalOverdueBalance,
      totalCurrentBalance,
      overdueInvoicesCount,
      currentInvoicesCount,
      totalPendingBalance
    } = statementData;
    
    const rows: string[][] = [];

    if (type === 'pendientes') {
      rows.push(['ESTADO DE CUENTA - FACTURAS PENDIENTES CON SALDOS Y ABONOS']);
      rows.push(['Cliente:', sanitizeCsvCell(clientObj.name, true)]);
      rows.push(['RUC / NIT:', sanitizeCsvCell(clientObj.ruc || 'N/A', true)]);
      rows.push(['Teléfono:', sanitizeCsvCell(clientObj.phone || 'N/A', true)]);
      rows.push(['Dirección:', sanitizeCsvCell(clientObj.address || 'N/A', true)]);
      rows.push(['Fecha de Corte / Rango:', `${formatStatementDate(dateFrom)} al ${formatStatementDate(dateTo)}`]);
      rows.push([]);
      rows.push(['DETALLE DE FACTURAS PENDIENTES, ABONOS Y SALDOS']);
      rows.push(['Tipo de documento', 'Emisión', 'N° Factura', 'Vencimiento', 'Estado', 'Monto de factura', 'Abonado', 'Saldo']);

      pendingInvoices.forEach(inv => {
        rows.push([
          sanitizeCsvCell(inv.documentTypeLabel),
          formatStatementDate(inv.date),
          sanitizeCsvCell(inv.number),
          formatStatementDate(inv.expirationDate),
          sanitizeCsvCell(inv.statusText),
          inv.total.toFixed(2),
          inv.paid.toFixed(2),
          inv.balance.toFixed(2)
        ]);

        inv.paymentDetails.forEach(pd => {
          const signedAmount = pd.type === 'nota_debito' ? `-${pd.amount.toFixed(2)}` : pd.amount.toFixed(2);
          rows.push([
            sanitizeCsvCell(`  -> ${pd.label}`, true),
            formatStatementDate(pd.date),
            sanitizeCsvCell(pd.reference || inv.number, true),
            '',
            sanitizeCsvCell(pd.notes ? `${pd.method} - ${pd.notes}` : pd.method, true),
            '',
            signedAmount,
            pd.balanceAfter.toFixed(2)
          ]);
        });
      });

      rows.push([]);
      rows.push(['TOTALES CONSOLIDADOS', '', '', '', '', totalOriginalAmount.toFixed(2), totalPaidAmount.toFixed(2), totalPendingBalance.toFixed(2)]);
      rows.push([]);
      rows.push(['RESUMEN DE SALDO A PAGAR']);
      rows.push([`Total Vencido (${overdueInvoicesCount} facturas):`, '', '', '', '', '', '', totalOverdueBalance.toFixed(2)]);
      rows.push([`Total Vigente (${currentInvoicesCount} facturas):`, '', '', '', '', '', '', totalCurrentBalance.toFixed(2)]);
      rows.push([`TOTAL A PAGAR (${pendingInvoices.length} facturas):`, '', '', '', '', '', '', totalPendingBalance.toFixed(2)]);
    } else {
      rows.push(['ESTADO DE CUENTA COMERCIAL - HISTÓRICO DE MOVIMIENTOS']);
      rows.push(['Cliente:', sanitizeCsvCell(clientObj.name, true)]);
      rows.push(['RUC / NIT:', sanitizeCsvCell(clientObj.ruc || 'N/A', true)]);
      rows.push(['Teléfono:', sanitizeCsvCell(clientObj.phone || 'N/A', true)]);
      rows.push(['Dirección:', sanitizeCsvCell(clientObj.address || 'N/A', true)]);
      rows.push(['Periodo Evaluado:', `${new Date(dateFrom).toLocaleDateString('es-ES')} al ${new Date(dateTo).toLocaleDateString('es-ES')}`]);
      rows.push([]);
      rows.push(['RESUMEN FINANCIERO']);
      rows.push(['Saldo Inicial:', initialBalance.toFixed(2)]);
      rows.push(['(+) Total Cargos:', periodTotalDebits.toFixed(2)]);
      rows.push(['(-) Total Abonos / Notas:', periodTotalCredits.toFixed(2)]);
      rows.push(['(=) Saldo Final a Cobrar:', finalBalance.toFixed(2)]);
      rows.push([]);
      rows.push(['DESGLOSE CRONOLÓGICO DE MOVIMIENTOS']);
      rows.push(['Fecha', 'Tipo', 'Referencia', 'Concepto / Descripción', 'Débito (Cargo)', 'Crédito (Abono)', 'Saldo Acumulado']);
      
      rows.push([
        new Date(dateFrom).toLocaleDateString('es-ES'),
        'SALDO INICIAL',
        '-',
        'Saldo inicial al inicio del periodo',
        '-',
        '-',
        initialBalance.toFixed(2)
      ]);

      periodMovements.forEach(m => {
        rows.push([
          new Date(m.date).toLocaleDateString('es-ES'),
          sanitizeCsvCell(m.type),
          sanitizeCsvCell(m.reference || m.id),
          sanitizeCsvCell(m.concept || '', true),
          m.debit > 0 ? m.debit.toFixed(2) : '0.00',
          m.credit > 0 ? m.credit.toFixed(2) : '0.00',
          m.runningBalance.toFixed(2)
        ]);
      });
    }

    const csvContent = '\uFEFF' + rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const safeClientName = clientObj.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const prefix = type === 'pendientes' ? 'Facturas_Pendientes' : 'Estado_Cuenta';
    link.setAttribute('download', `${prefix}_${safeClientName}_${dateTo}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const formatStatementDate = (rawDate: string) => {
    if (!rawDate) return '—';
    const trimmed = String(rawDate).trim();
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const d = ymdMatch
      ? new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]))
      : new Date(trimmed);
    if (Number.isNaN(d.getTime())) return trimmed;
    return d.toLocaleDateString('es-NI', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const statementCompanyInfo = useMemo(() => {
    try {
      const raw = localStorage.getItem('erp_parametros_generales');
      if (raw) {
        const parsed = JSON.parse(raw);
        const name = String(parsed?.nombreComercial || parsed?.razonSocial || '').trim();
        const ruc = String(parsed?.ruc || '').trim();
        const phone = String(parsed?.telefono || '').trim();
        const address = String(parsed?.direccion || '').trim();
        if (name) {
          return { name, ruc, phone, address };
        }
      }
    } catch {}
    return { name: 'Sigma ERP', ruc: '', phone: '', address: '' };
  }, [activeTab]);

  const triggerLetterStatementPrint = (mode: 'print' | 'pdf') => {
    if (mode === 'pdf' && !canExportar) {
      showToast('No tiene permiso para exportar estados de cuenta en PDF.');
      return;
    }
    if (!statementData) return;

    const {
      statementType: type,
      clientObj,
      dateFrom,
      dateTo,
      initialBalance,
      periodTotalDebits,
      periodTotalCredits,
      finalBalance,
      periodMovements,
      pendingInvoices,
      totalOriginalAmount,
      totalPaidAmount,
      totalOverdueBalance,
      totalCurrentBalance,
      overdueInvoicesCount,
      currentInvoicesCount,
      totalPendingBalance
    } = statementData;

    const fmtMoney = (n: number) =>
      n.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const subtitleText =
      type === 'pendientes'
        ? 'Facturas pendientes de pago'
        : 'Historial cronológico de movimientos';
    const issuedAtText = new Date().toLocaleDateString('es-NI', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });

    const companyMetaParts = [
      statementCompanyInfo.ruc ? `RUC ${statementCompanyInfo.ruc}` : '',
      statementCompanyInfo.phone ? `Tel. ${statementCompanyInfo.phone}` : '',
      statementCompanyInfo.address || ''
    ].filter(Boolean);

    const metricsHtml =
      type === 'pendientes'
        ? `
      <div class="summary-strip">
        <div class="summary-cell">
          <div class="summary-label">Facturas pendientes</div>
          <div class="summary-value">${pendingInvoices.length} ${pendingInvoices.length === 1 ? 'documento' : 'documentos'}</div>
          <div class="summary-sub">${overdueInvoicesCount} ${overdueInvoicesCount === 1 ? 'vencida' : 'vencidas'} &middot; ${currentInvoicesCount} ${currentInvoicesCount === 1 ? 'vigente' : 'vigentes'}</div>
        </div>
        <div class="summary-cell">
          <div class="summary-label">Total facturado</div>
          <div class="summary-value">C$ ${fmtMoney(totalOriginalAmount)}</div>
          <div class="summary-sub">Monto original</div>
        </div>
        <div class="summary-cell">
          <div class="summary-label">Total abonado</div>
          <div class="summary-value val-emerald">C$ ${fmtMoney(totalPaidAmount)}</div>
          <div class="summary-sub">Abonos y notas</div>
        </div>
        <div class="summary-cell summary-cell-emphasis">
          <div class="summary-label label-dark">Total a pagar</div>
          <div class="summary-value val-total">C$ ${fmtMoney(totalPendingBalance)}</div>
          <div class="summary-sub">Saldo exigible</div>
        </div>
      </div>
    `
        : `
      <div class="summary-strip">
        <div class="summary-cell">
          <div class="summary-label">Saldo inicial</div>
          <div class="summary-value">C$ ${fmtMoney(initialBalance)}</div>
          <div class="summary-sub">Previo al periodo</div>
        </div>
        <div class="summary-cell">
          <div class="summary-label">Total cargos</div>
          <div class="summary-value val-rose">C$ ${fmtMoney(periodTotalDebits)}</div>
          <div class="summary-sub">Facturas y débitos</div>
        </div>
        <div class="summary-cell">
          <div class="summary-label">Total abonos</div>
          <div class="summary-value val-emerald">C$ ${fmtMoney(periodTotalCredits)}</div>
          <div class="summary-sub">Pagos y créditos</div>
        </div>
        <div class="summary-cell summary-cell-emphasis">
          <div class="summary-label label-dark">Saldo final</div>
          <div class="summary-value val-total">C$ ${fmtMoney(finalBalance)}</div>
          <div class="summary-sub">Balance al corte</div>
        </div>
      </div>
    `;

    const movementTypeLabel = (movType: string) => {
      if (movType === 'FACTURA') return 'Factura';
      if (movType === 'ABONO') return 'Abono';
      if (movType === 'NOTA_CREDITO') return 'Nota crédito';
      if (movType === 'NOTA_DEBITO') return 'Nota débito';
      return movType;
    };

    const tableHtml =
      type === 'pendientes'
        ? `
      <div class="section-heading">Detalle de facturas pendientes, abonos y saldos</div>
      <table class="statement-table">
        <colgroup>
          <col style="width: 14%;" />
          <col style="width: 10.5%;" />
          <col style="width: 13.5%;" />
          <col style="width: 10.5%;" />
          <col style="width: 11.5%;" />
          <col style="width: 14%;" />
          <col style="width: 13%;" />
          <col style="width: 13%;" />
        </colgroup>
        <thead>
          <tr>
            <th>Tipo de documento</th>
            <th>Emisión</th>
            <th>N° Factura</th>
            <th>Vencimiento</th>
            <th>Estado</th>
            <th class="num">Monto de factura</th>
            <th class="num">Abonado</th>
            <th class="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          ${
            pendingInvoices.length === 0
              ? `<tr><td colspan="8" class="empty-cell">No existen facturas pendientes con saldo abierto para este cliente.</td></tr>`
              : pendingInvoices
                  .map(
                    (inv) => `
            <tr class="invoice-row">
              <td class="doc-type">${escapeHtml(inv.documentTypeLabel)}</td>
              <td class="muted">${escapeHtml(formatStatementDate(inv.date))}</td>
              <td class="doc-num">${escapeHtml(inv.number)}</td>
              <td class="muted">${escapeHtml(formatStatementDate(inv.expirationDate))}</td>
              <td class="${inv.isOverdue ? 'status-overdue' : inv.overdueDays === 0 ? 'status-due' : 'status-current'}">
                ${escapeHtml(inv.statusText)}
              </td>
              <td class="num strong">C$ ${fmtMoney(inv.total)}</td>
              <td class="num ${inv.paid > 0 ? 'val-emerald strong' : 'muted'}">C$ ${fmtMoney(inv.paid)}</td>
              <td class="num strong ${inv.isOverdue ? 'val-rose' : 'val-dark'}">C$ ${fmtMoney(inv.balance)}</td>
            </tr>
            ${inv.paymentDetails
              .map(
                (pd) => `
              <tr class="sub-row">
                <td class="sub-type"><span class="sub-arrow">&#8627;</span><strong>${escapeHtml(pd.label)}</strong></td>
                <td class="muted">${escapeHtml(formatStatementDate(pd.date))}</td>
                <td colspan="3" class="sub-desc">
                  ${escapeHtml(pd.method)}${pd.reference ? ` &middot; ${escapeHtml(pd.reference)}` : ''}${
                  pd.notes ? ` &middot; ${escapeHtml(pd.notes)}` : ''
                }
                </td>
                <td class="num muted-light">&mdash;</td>
                <td class="num ${pd.type === 'nota_debito' ? 'val-blue' : 'val-emerald'}">
                  ${pd.type === 'nota_debito' ? '+ ' : '&minus; '}C$ ${fmtMoney(pd.amount)}
                </td>
                <td class="num muted">C$ ${fmtMoney(pd.balanceAfter)}</td>
              </tr>
            `
              )
              .join('')}
          `
                  )
                  .join('')
          }
          ${
            pendingInvoices.length > 0
              ? `
            <tr class="totals-row">
              <td colspan="5">Totales consolidados</td>
              <td class="num">C$ ${fmtMoney(totalOriginalAmount)}</td>
              <td class="num val-emerald">C$ ${fmtMoney(totalPaidAmount)}</td>
              <td class="num val-dark">C$ ${fmtMoney(totalPendingBalance)}</td>
            </tr>
          `
              : ''
          }
        </tbody>
      </table>

      ${
        pendingInvoices.length > 0
          ? `
        <div class="totals-card-wrap">
          <div class="totals-card">
            <div class="totals-card-row">
              <span class="totals-card-lbl">Total vencido <span class="totals-count">(${overdueInvoicesCount})</span></span>
              <span class="totals-card-val ${totalOverdueBalance > 0 ? 'val-rose' : 'muted'}">C$ ${fmtMoney(totalOverdueBalance)}</span>
            </div>
            <div class="totals-card-row">
              <span class="totals-card-lbl">Total vigente <span class="totals-count">(${currentInvoicesCount})</span></span>
              <span class="totals-card-val val-emerald">C$ ${fmtMoney(totalCurrentBalance)}</span>
            </div>
            <div class="totals-card-final">
              <span class="totals-card-final-lbl">Total a pagar</span>
              <span class="totals-card-final-val">C$ ${fmtMoney(totalPendingBalance)}</span>
            </div>
          </div>
        </div>
      `
          : ''
      }
    `
        : `
      <div class="section-heading">Desglose cronológico de movimientos</div>
      <table class="statement-table">
        <colgroup>
          <col style="width: 11%;" />
          <col style="width: 13%;" />
          <col style="width: 13%;" />
          <col style="width: 24%;" />
          <col style="width: 13%;" />
          <col style="width: 13%;" />
          <col style="width: 13%;" />
        </colgroup>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Tipo</th>
            <th>Referencia</th>
            <th>Concepto</th>
            <th class="num">Débito</th>
            <th class="num">Crédito</th>
            <th class="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          <tr class="initial-row">
            <td class="muted">${escapeHtml(formatStatementDate(dateFrom))}</td>
            <td colspan="3">Saldo inicial al inicio del periodo</td>
            <td class="num muted-light">&mdash;</td>
            <td class="num muted-light">&mdash;</td>
            <td class="num strong val-dark">C$ ${fmtMoney(initialBalance)}</td>
          </tr>
          ${
            periodMovements.length === 0
              ? `<tr><td colspan="7" class="empty-cell">No se registraron movimientos en el periodo seleccionado.</td></tr>`
              : periodMovements
                  .map(
                    (m) => `
            <tr class="invoice-row">
              <td class="muted">${escapeHtml(formatStatementDate(m.date))}</td>
              <td class="${
                m.type === 'ABONO' || m.type === 'NOTA_CREDITO'
                  ? 'status-current'
                  : m.type === 'NOTA_DEBITO'
                    ? 'status-due'
                    : 'val-dark strong'
              }">${escapeHtml(movementTypeLabel(m.type))}</td>
              <td class="doc-num">${escapeHtml(m.reference || m.id)}</td>
              <td class="concept-cell">${escapeHtml(m.concept)}</td>
              <td class="num ${m.debit > 0 ? 'val-rose strong' : 'muted-light'}">${m.debit > 0 ? 'C$ ' + fmtMoney(m.debit) : '&mdash;'}</td>
              <td class="num ${m.credit > 0 ? 'val-emerald strong' : 'muted-light'}">${m.credit > 0 ? 'C$ ' + fmtMoney(m.credit) : '&mdash;'}</td>
              <td class="num strong val-dark">C$ ${fmtMoney(m.runningBalance)}</td>
            </tr>
          `
                  )
                  .join('')
          }
          <tr class="totals-row">
            <td colspan="4">Totales del periodo</td>
            <td class="num val-rose">C$ ${fmtMoney(periodTotalDebits)}</td>
            <td class="num val-emerald">C$ ${fmtMoney(periodTotalCredits)}</td>
            <td class="num val-dark">C$ ${fmtMoney(finalBalance)}</td>
          </tr>
        </tbody>
      </table>
    `;

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8" />
        <title></title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
        <style>
          @page {
            size: letter portrait;
            margin: 0;
          }
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
          }
          html, body {
            background: #ffffff;
            color: #0f172a;
            font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            font-size: 10.2px;
            line-height: 1.45;
            font-variant-numeric: tabular-nums lining-nums;
            -webkit-font-smoothing: antialiased;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .page-frame {
            width: 100%;
            border-collapse: collapse;
          }
          .page-frame thead {
            display: table-header-group;
          }
          .page-frame tfoot {
            display: table-footer-group;
          }
          .page-pad-top {
            height: 13mm;
          }
          .page-pad-bottom {
            height: 13mm;
          }
          .page-body {
            padding: 0 13mm;
          }
          .letter-sheet {
            width: 100%;
            max-width: 7.45in;
            margin: 0 auto;
          }
          .doc-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 20px;
            padding-bottom: 14px;
            border-bottom: 1.5px solid #0f172a;
            margin-bottom: 16px;
          }
          .header-left {
            flex: 1;
            min-width: 0;
          }
          .company-eyebrow {
            font-size: 9.5px;
            font-weight: 700;
            letter-spacing: 0.08em;
            text-transform: uppercase;
            color: #475569;
            margin-bottom: 3px;
          }
          .company-meta {
            font-size: 9px;
            color: #64748b;
            margin-bottom: 8px;
          }
          .doc-title {
            font-size: 20px;
            font-weight: 800;
            letter-spacing: -0.025em;
            color: #0f172a;
            line-height: 1.15;
          }
          .doc-subtitle {
            font-size: 11px;
            font-weight: 500;
            color: #475569;
            margin-top: 2px;
          }
          .doc-period {
            margin-top: 8px;
            font-size: 9.5px;
            color: #64748b;
          }
          .doc-period strong {
            color: #0f172a;
            font-weight: 600;
          }
          .client-box {
            width: 245px;
            flex-shrink: 0;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 10px 12px;
          }
          .client-box-eyebrow {
            font-size: 8.5px;
            font-weight: 700;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            color: #64748b;
            margin-bottom: 3px;
          }
          .client-name {
            font-size: 12.5px;
            font-weight: 700;
            color: #0f172a;
            margin-bottom: 5px;
            line-height: 1.25;
          }
          .client-row {
            font-size: 9.5px;
            color: #475569;
            line-height: 1.45;
          }
          .client-row span {
            color: #64748b;
          }
          .client-row strong {
            color: #0f172a;
            font-weight: 600;
          }
          .summary-strip {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            border: 1px solid #e2e8f0;
            border-radius: 7px;
            overflow: hidden;
            margin-bottom: 18px;
            background: #ffffff;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .summary-cell {
            padding: 10px 12px;
            border-right: 1px solid #e2e8f0;
          }
          .summary-cell:last-child {
            border-right: none;
          }
          .summary-cell-emphasis {
            background: #f8fafc;
          }
          .summary-label {
            font-size: 9px;
            font-weight: 600;
            color: #64748b;
            margin-bottom: 3px;
          }
          .label-dark {
            color: #0f172a;
          }
          .summary-value {
            font-size: 13.5px;
            font-weight: 700;
            color: #0f172a;
            letter-spacing: -0.015em;
            line-height: 1.2;
          }
          .val-total {
            font-size: 14.5px;
            font-weight: 800;
            color: #0f172a;
          }
          .summary-sub {
            font-size: 8.5px;
            color: #64748b;
            margin-top: 2px;
          }
          .section-heading {
            font-size: 11px;
            font-weight: 700;
            color: #0f172a;
            margin-bottom: 8px;
          }
          .statement-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            font-size: 9.8px;
          }
          .statement-table thead {
            display: table-header-group;
          }
          .statement-table th {
            background: #f8fafc;
            color: #475569;
            font-size: 9px;
            font-weight: 700;
            text-align: left;
            padding: 7px 8px;
            border-top: 1px solid #cbd5e1;
            border-bottom: 1px solid #cbd5e1;
            white-space: nowrap;
          }
          .statement-table td {
            padding: 7.5px 8px;
            border-bottom: 1px solid #f1f5f9;
            vertical-align: top;
            word-wrap: break-word;
          }
          .statement-table tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .statement-table th.num,
          .statement-table td.num {
            text-align: right;
            white-space: nowrap;
          }
          .doc-type {
            font-weight: 600;
            color: #334155;
            white-space: nowrap;
          }
          .doc-num {
            font-weight: 700;
            color: #0f172a;
            white-space: nowrap;
          }
          .concept-cell {
            color: #334155;
            line-height: 1.35;
          }
          .strong { font-weight: 600; }
          .val-dark { color: #0f172a; }
          .val-emerald { color: #047857; }
          .val-rose { color: #be123c; }
          .val-blue { color: #1d4ed8; }
          .muted { color: #475569; }
          .muted-light { color: #94a3b8; }
          .status-current { color: #047857; font-weight: 600; }
          .status-due { color: #b45309; font-weight: 600; }
          .status-overdue { color: #be123c; font-weight: 600; }
          .sub-row td {
            background: #fafbfc;
            padding-top: 5px;
            padding-bottom: 5px;
            font-size: 8.8px;
            color: #475569;
            border-bottom: 1px solid #f1f5f9;
          }
          .sub-type {
            padding-left: 12px !important;
            color: #334155;
            white-space: nowrap;
          }
          .sub-arrow {
            color: #94a3b8;
            margin-right: 4px;
          }
          .sub-desc strong {
            color: #334155;
            font-weight: 600;
          }
          .initial-row td {
            background: #f8fafc;
            font-weight: 600;
            color: #475569;
          }
          .totals-row td {
            background: #f8fafc;
            font-weight: 700;
            color: #0f172a;
            border-top: 1.5px solid #0f172a;
            border-bottom: 1.5px solid #cbd5e1;
            padding-top: 8.5px;
            padding-bottom: 8.5px;
          }
          .empty-cell {
            text-align: center;
            padding: 24px 12px !important;
            color: #64748b;
          }
          .totals-card-wrap {
            margin-top: 16px;
            display: flex;
            justify-content: flex-end;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .totals-card {
            width: 265px;
            border: 1px solid #e2e8f0;
            border-radius: 7px;
            overflow: hidden;
            background: #ffffff;
          }
          .totals-card-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 7.5px 12px;
            border-bottom: 1px solid #f1f5f9;
            font-size: 10px;
          }
          .totals-card-lbl {
            color: #475569;
            font-weight: 500;
          }
          .totals-count {
            color: #94a3b8;
            font-weight: 500;
          }
          .totals-card-val {
            font-weight: 700;
          }
          .totals-card-final {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 10px 12px;
            background: #f8fafc;
            border-top: 1.5px solid #0f172a;
          }
          .totals-card-final-lbl {
            font-size: 10.5px;
            font-weight: 800;
            color: #0f172a;
          }
          .totals-card-final-val {
            font-size: 13.5px;
            font-weight: 800;
            color: #0f172a;
          }
          .footer-signatures {
            margin-top: 44px;
            display: flex;
            justify-content: space-between;
            gap: 40px;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .signature-block {
            width: 205px;
            text-align: center;
          }
          .signature-line {
            border-top: 1px solid #94a3b8;
            padding-top: 6px;
            font-size: 9.5px;
            font-weight: 600;
            color: #334155;
          }
          .signature-sub {
            font-size: 8.5px;
            color: #64748b;
            margin-top: 1px;
          }
        </style>
      </head>
      <body>
        <table class="page-frame">
          <thead>
            <tr><td><div class="page-pad-top"></div></td></tr>
          </thead>
          <tbody>
            <tr>
              <td class="page-body">
                <div class="letter-sheet">
                  <div class="doc-header">
                    <div class="header-left">
                      <div class="company-eyebrow">${escapeHtml(statementCompanyInfo.name)}</div>
                      ${companyMetaParts.length > 0 ? `<div class="company-meta">${escapeHtml(companyMetaParts.join(' · '))}</div>` : ''}
                      <div class="doc-title">Estado de Cuenta</div>
                      <div class="doc-subtitle">${escapeHtml(subtitleText)}</div>
                      <div class="doc-period">
                        Periodo: <strong>${escapeHtml(formatStatementDate(dateFrom))}</strong> al <strong>${escapeHtml(formatStatementDate(dateTo))}</strong>
                        &nbsp;&middot;&nbsp; Emitido: <strong>${escapeHtml(issuedAtText)}</strong>
                      </div>
                    </div>
                    <div class="client-box">
                      <div class="client-box-eyebrow">Cliente</div>
                      <div class="client-name">${escapeHtml(clientObj.name)}</div>
                      <div class="client-row"><span>RUC / NIT:</span> <strong>${escapeHtml(clientObj.ruc || 'N/A')}</strong></div>
                      <div class="client-row"><span>Teléfono:</span> ${escapeHtml(clientObj.phone || 'N/A')}</div>
                      <div class="client-row"><span>Dirección:</span> ${escapeHtml(clientObj.address || 'N/A')}</div>
                    </div>
                  </div>

                  ${metricsHtml}
                  ${tableHtml}

                  <div class="footer-signatures">
                    <div class="signature-block">
                      <div class="signature-line">Elaborado por</div>
                      <div class="signature-sub">Firma y sello autorizado</div>
                    </div>
                    <div class="signature-block">
                      <div class="signature-line">Conforme cliente</div>
                      <div class="signature-sub">Nombre, firma y fecha</div>
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr><td><div class="page-pad-bottom"></div></td></tr>
          </tfoot>
        </table>
      </body>
      </html>
    `;

    const existingFrame = document.getElementById('sigma-letter-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'sigma-letter-print-frame';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      iframe.remove();
      window.print();
      return;
    }

    frameDoc.open();
    frameDoc.write(htmlContent);
    frameDoc.close();

    let printed = false;
    const runPrint = () => {
      if (printed) return;
      printed = true;
      try {
        frameWin.focus();
        frameWin.print();
      } catch {
        window.print();
      }
      setTimeout(() => {
        iframe.remove();
      }, 1500);
    };

    const fontsReady = (frameDoc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
    if (fontsReady) {
      Promise.race([fontsReady, new Promise((resolve) => setTimeout(resolve, 600))]).then(() => {
        setTimeout(runPrint, 80);
      });
    } else {
      setTimeout(runPrint, 220);
    }
  };

  const handlePrintStatement = () => triggerLetterStatementPrint('print');
  const handleExportPDF = () => triggerLetterStatementPrint('pdf');

  const getInvoicePendingBalance = useCallback((inv: Invoice): number => {
    const netPayments = (inv.payments || []).reduce(
      (sum, p) => sum + (p.type === 'nota_debito' ? -Number(p.amount || 0) : Number(p.amount || 0)),
      0
    );
    const collected = Number(inv.amountPaid || 0) + netPayments;
    return Math.max(0, Math.round((Number(inv.total || 0) - collected) * 100) / 100);
  }, []);

  const sortInvoicesOldestFirst = useCallback((list: Invoice[]): Invoice[] => {
    return [...list].sort((a, b) => {
      const dateA = String(a.date || '').slice(0, 10);
      const dateB = String(b.date || '').slice(0, 10);
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return String(a.number || '').localeCompare(String(b.number || ''));
    });
  }, []);

  const isSameInvoiceClient = useCallback((a: Invoice, b: Invoice): boolean => {
    if (a.client?.id && b.client?.id && a.client.id === b.client.id) return true;
    const rucA = String(a.client?.ruc || '').trim().toUpperCase();
    const rucB = String(b.client?.ruc || '').trim().toUpperCase();
    if (rucA && rucB && rucA !== 'C/F' && rucA === rucB) return true;
    const nameA = String(a.client?.name || '').trim().toUpperCase();
    const nameB = String(b.client?.name || '').trim().toUpperCase();
    return Boolean(nameA && nameB && nameA === nameB);
  }, []);

  // All pending credit invoices sorted oldest first
  const allPendingReceivablesOldestFirst = useMemo(() => {
    return sortInvoicesOldestFirst(
      receivables.filter((inv) => getInvoicePendingBalance(inv) > 0.01)
    );
  }, [receivables, sortInvoicesOldestFirst, getInvoicePendingBalance]);

  // Pending invoices belonging to the active invoice's client (sorted oldest first)
  const activeClientPendingInvoices = useMemo(() => {
    if (!activeInvoice) return [];
    const sameClient = allPendingReceivablesOldestFirst.filter((inv) =>
      isSameInvoiceClient(inv, activeInvoice)
    );
    if (sameClient.length > 0) return sameClient;
    return [activeInvoice];
  }, [activeInvoice, allPendingReceivablesOldestFirst, isSameInvoiceClient]);

  // Searchable pending invoices list (filters across all pending invoices by client name, RUC, or invoice number)
  const searchableAbonoInvoices = useMemo(() => {
    const baseList =
      allPendingReceivablesOldestFirst.length > 0
        ? allPendingReceivablesOldestFirst
        : activeInvoice
          ? [activeInvoice]
          : [];

    const normalizeText = (val: string) =>
      String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const query = normalizeText(abonoInvoiceSearch);

    const ordered = activeInvoice
      ? [
          ...baseList.filter((inv) => isSameInvoiceClient(inv, activeInvoice)),
          ...baseList.filter((inv) => !isSameInvoiceClient(inv, activeInvoice)),
        ]
      : baseList;

    if (!query) return ordered;

    const tokens = query.split(/\s+/).filter(Boolean);
    return ordered.filter((inv) => {
      const haystack = normalizeText(
        `${inv.number || ''} ${inv.client?.name || ''} ${inv.client?.ruc || ''}`
      );
      return tokens.every((token) => haystack.includes(token));
    });
  }, [allPendingReceivablesOldestFirst, activeInvoice, abonoInvoiceSearch, isSameInvoiceClient]);

  // Ordered list of currently selected invoices for this payment receipt
  const selectedAbonoInvoices = useMemo(() => {
    if (!activeInvoice) return [];
    const ids = abonoSelectedInvoiceIds.length > 0 ? abonoSelectedInvoiceIds : [activeInvoice.id];
    const resolved: Invoice[] = [];
    for (const id of ids) {
      const found =
        allPendingReceivablesOldestFirst.find((i) => i.id === id) ||
        invoices.find((i) => i.id === id);
      if (found && !resolved.some((r) => r.id === found.id)) {
        resolved.push(found);
      }
    }
    return resolved.length > 0 ? resolved : [activeInvoice];
  }, [activeInvoice, abonoSelectedInvoiceIds, allPendingReceivablesOldestFirst, invoices]);

  // Remaining unpaid invoices of the same client not yet added to this payment
  const remainingClientPendingInvoices = useMemo(() => {
    const selectedSet = new Set(selectedAbonoInvoices.map((i) => i.id));
    return activeClientPendingInvoices.filter((i) => !selectedSet.has(i.id));
  }, [activeClientPendingInvoices, selectedAbonoInvoices]);

  // Keep candidate dropdown synced to the next oldest remaining invoice
  useEffect(() => {
    if (remainingClientPendingInvoices.length === 0) {
      if (abonoExtraCandidateId) setAbonoExtraCandidateId('');
      return;
    }
    if (!remainingClientPendingInvoices.some((i) => i.id === abonoExtraCandidateId)) {
      setAbonoExtraCandidateId(remainingClientPendingInvoices[0].id);
    }
  }, [remainingClientPendingInvoices, abonoExtraCandidateId]);

  // Live sequential allocation across selected invoices
  const abonoAllocation = useMemo(() => {
    const parsedAmount = Math.max(0, Number(abonoAmount) || 0);
    let remaining = Math.round(parsedAmount * 100) / 100;
    let totalSaldoSeleccionado = 0;

    const rows = selectedAbonoInvoices.map((inv) => {
      const saldoActual = getInvoicePendingBalance(inv);
      totalSaldoSeleccionado = Math.round((totalSaldoSeleccionado + saldoActual) * 100) / 100;
      const aplicado = Math.min(remaining, saldoActual);
      const aplicadoRounded = Math.round(aplicado * 100) / 100;
      const saldoRestante = Math.max(0, Math.round((saldoActual - aplicadoRounded) * 100) / 100);
      remaining = Math.max(0, Math.round((remaining - aplicadoRounded) * 100) / 100);
      return {
        invoice: inv,
        saldoActual,
        aplicado: aplicadoRounded,
        saldoRestante,
      };
    });

    const excedente = Math.max(0, Math.round((parsedAmount - totalSaldoSeleccionado) * 100) / 100);
    return {
      parsedAmount,
      rows,
      totalSaldoSeleccionado,
      excedente,
    };
  }, [abonoAmount, selectedAbonoInvoices, getInvoicePendingBalance]);

  // Handlers
  const handleOpenAbono = (inv: Invoice) => {
    if (!canCobrar) {
      showToast('No tiene permiso para registrar abonos o cobros.');
      return;
    }
    const balance = getInvoicePendingBalance(inv);

    setActiveInvoice(inv);
    setAbonoSelectedInvoiceIds([inv.id]);
    setAbonoInvoiceSearch('');
    setAbonoInvoiceDropdownOpen(false);
    setAbonoAmount(balance > 0 ? balance.toFixed(2) : '0.00');
    setAbonoMethod('Efectivo');
    setAbonoReceiptNumber('');
    setAbonoBankReference('');
    setAbonoNotes('');
    setAbonoError('');
    setAbonoApplyRetencion1(false);
    setAbonoApplyRetencion2(false);
    setAbonoRetencionComprobante('');
    setAbonoRetencionFecha(hoyLocal());
    setAbonoRetencionRuc(inv.client?.ruc || '');
    setShowAbonoModal(true);
  };

  const handleChangePrimaryAbonoInvoice = (invoiceId: string) => {
    const chosen =
      allPendingReceivablesOldestFirst.find((i) => i.id === invoiceId) ||
      invoices.find((i) => i.id === invoiceId);
    if (!chosen) return;
    const balance = getInvoicePendingBalance(chosen);
    setActiveInvoice(chosen);
    setAbonoSelectedInvoiceIds([chosen.id]);
    setAbonoInvoiceSearch('');
    setAbonoInvoiceDropdownOpen(false);
    setAbonoAmount(balance.toFixed(2));
    setAbonoRetencionRuc(chosen.client?.ruc || '');
    setAbonoError('');
  };

  const handleAddExtraAbonoInvoice = (invoiceIdToAdd?: string) => {
    const targetId = invoiceIdToAdd || abonoExtraCandidateId || remainingClientPendingInvoices[0]?.id;
    if (!targetId) return;
    if (abonoSelectedInvoiceIds.includes(targetId)) return;

    const prevTotalSaldo = abonoAllocation.totalSaldoSeleccionado;
    const prevAmount = Number(abonoAmount) || 0;
    const nextIds = [...(abonoSelectedInvoiceIds.length > 0 ? abonoSelectedInvoiceIds : activeInvoice ? [activeInvoice.id] : []), targetId];
    setAbonoSelectedInvoiceIds(nextIds);
    setAbonoError('');

    // If user proactively added another invoice without excess, auto-sum its balance too
    if (prevAmount <= prevTotalSaldo + 0.01) {
      const addedInv = remainingClientPendingInvoices.find((i) => i.id === targetId);
      if (addedInv) {
        const addedBalance = getInvoicePendingBalance(addedInv);
        setAbonoAmount((prevTotalSaldo + addedBalance).toFixed(2));
      }
    }
  };

  const handleRemoveExtraAbonoInvoice = (invoiceIdToRemove: string) => {
    if (selectedAbonoInvoices.length <= 1) return;
    const nextIds = selectedAbonoInvoices
      .map((i) => i.id)
      .filter((id) => id !== invoiceIdToRemove);
    if (nextIds.length === 0) return;
    const nextPrimary = selectedAbonoInvoices.find((i) => i.id === nextIds[0]) || activeInvoice;
    if (nextPrimary) setActiveInvoice(nextPrimary);
    setAbonoSelectedInvoiceIds(nextIds);
    setAbonoError('');
  };

  const handleSubmitAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    setAbonoError('');
    if (abonoSubmitting) return;
    if (!canCobrar) {
      setAbonoError('No tiene permiso para registrar abonos o cobros.');
      return;
    }
    if (!activeInvoice || selectedAbonoInvoices.length === 0) return;

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setAbonoError(`No se puede registrar el abono: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    const amount = parseFloat(abonoAmount);
    if (isNaN(amount) || amount <= 0) {
      setAbonoError('Por favor ingrese un monto válido de abono mayor a cero.');
      return;
    }

    if (abonoAllocation.excedente > 0.01) {
      if (remainingClientPendingInvoices.length > 0) {
        setAbonoError(
          `El monto ingresado tiene un excedente de C$ ${abonoAllocation.excedente.toFixed(2)}. Agregue otra factura pendiente para aplicar ese saldo o ajuste el monto.`
        );
      } else {
        setAbonoError(
          `El monto del abono (C$ ${amount.toFixed(2)}) supera el saldo pendiente total de las facturas seleccionadas (C$ ${abonoAllocation.totalSaldoSeleccionado.toFixed(2)}).`
        );
      }
      return;
    }

    if (esCuotaFija && (abonoApplyRetencion1 || abonoApplyRetencion2)) {
      if (!abonoRetencionComprobante.trim()) {
        setAbonoError('Debe ingresar el N° de Constancia de Retención entregado por el cliente.');
        return;
      }
      if (!abonoRetencionFecha.trim()) {
        setAbonoError('Debe ingresar la Fecha de Constancia de Retención.');
        return;
      }
      if (!abonoRetencionRuc.trim() || abonoRetencionRuc.trim().toUpperCase() === 'C/F') {
        setAbonoError('Debe ingresar el RUC válido del cliente agente retenedor.');
        return;
      }
    }

    const rowsToApply = abonoAllocation.rows.filter((r) => r.aplicado > 0.005);
    if (rowsToApply.length === 0) {
      setAbonoError('No hay monto aplicable a las facturas seleccionadas.');
      return;
    }

    setAbonoSubmitting(true);
    const baseTimestamp = Date.now();
    const paidNumbers: string[] = [];
    const bankName =
      abonoMethod !== 'Efectivo'
        ? availableBankAccounts.find((b) => b.codigo === abonoBankCode)?.nombre || 'Banco'
        : undefined;
    const isMultiInvoice = rowsToApply.length > 1;
    const multiSummary = isMultiInvoice
      ? ` (Cobro distribuido en ${rowsToApply.length} facturas: ${rowsToApply.map((r) => r.invoice.number).join(', ')})`
      : '';

    try {
      for (let idx = 0; idx < rowsToApply.length; idx++) {
        const { invoice: targetInv, aplicado } = rowsToApply[idx];
        const ret1Monto =
          esCuotaFija && abonoApplyRetencion1 ? Number((aplicado * 0.01).toFixed(2)) : 0;
        const ret2Monto =
          esCuotaFija && abonoApplyRetencion2 ? Number((aplicado * 0.02).toFixed(2)) : 0;

        const cleanReceipt = abonoReceiptNumber.trim();
        const cleanBankRef = abonoBankReference.trim();
        const combinedRef = [
          cleanReceipt ? `Recibo ${cleanReceipt}` : '',
          cleanBankRef ? `Ref. Bancaria ${cleanBankRef}` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        const newPayment: PaymentHistoryItem = {
          id: `pay-${baseTimestamp}-${idx + 1}`,
          date: new Date().toISOString(),
          amount: aplicado,
          type: 'abono',
          paymentMethod: abonoMethod,
          reference: combinedRef,
          ...(cleanReceipt ? { receiptNumber: cleanReceipt } : {}),
          ...(cleanBankRef ? { bankReference: cleanBankRef } : {}),
          notes: `${abonoNotes || 'Abono a factura'}${multiSummary}`,
          bankAccountCodigo: abonoMethod !== 'Efectivo' ? abonoBankCode : undefined,
          bankAccountName: bankName,
          ...(ret1Monto > 0 ? { retencion1Monto: ret1Monto } : {}),
          ...(ret2Monto > 0 ? { retencion2Monto: ret2Monto } : {}),
          ...(ret1Monto > 0 || ret2Monto > 0
            ? {
                retencionComprobante: abonoRetencionComprobante.trim(),
                retencionFechaConstancia: abonoRetencionFecha.trim(),
                retencionClienteRuc: abonoRetencionRuc.trim(),
              }
            : {}),
        };

        const currentPayments = targetInv.payments || [];
        const updatedPayments = [...currentPayments, newPayment];
        const newTotalPayments =
          targetInv.amountPaid +
          updatedPayments.reduce(
            (sum, p) => sum + (p.type === 'nota_debito' ? -p.amount : p.amount),
            0
          );
        const newBalance = targetInv.total - newTotalPayments;

        let newPaymentStatus = targetInv.paymentStatus;
        if (newBalance <= 0.05) {
          newPaymentStatus =
            targetInv.paymentStatus === 'pendiente_y_envio' ? 'cancelada_y_envio' : 'pagado';
        }

        const prevRet1 = Number(targetInv.retencion1Monto || 0);
        const prevRet2 = Number(targetInv.retencion2Monto || 0);
        const accRet1 = Number((prevRet1 + ret1Monto).toFixed(2));
        const accRet2 = Number((prevRet2 + ret2Monto).toFixed(2));

        const updatedInvoice: Invoice = {
          ...targetInv,
          paymentStatus: newPaymentStatus,
          payments: updatedPayments,
          ...(ret1Monto > 0 || ret2Monto > 0
            ? {
                applyRetencion1: Boolean(targetInv.applyRetencion1 || ret1Monto > 0),
                applyRetencion2: Boolean(targetInv.applyRetencion2 || ret2Monto > 0),
                retencion1Monto: accRet1,
                retencion2Monto: accRet2,
                totalRetenciones: Number((accRet1 + accRet2).toFixed(2)),
                retencionComprobante: abonoRetencionComprobante.trim(),
                retencionFechaConstancia: abonoRetencionFecha.trim(),
                retencionClienteRuc: abonoRetencionRuc.trim(),
              }
            : {}),
        };

        await onUpdateInvoice(updatedInvoice);
        paidNumbers.push(targetInv.number);
      }

      setShowAbonoModal(false);
      setActiveInvoice(null);
      setAbonoSelectedInvoiceIds([]);
      if (paidNumbers.length > 1) {
        showToast(
          `Abono total de C$ ${amount.toFixed(2)} aplicado a ${paidNumbers.length} facturas (${paidNumbers.join(', ')}).`
        );
      } else {
        showToast(`Abono de C$ ${amount.toFixed(2)} registrado en ${paidNumbers[0]}.`);
      }
    } catch (err: any) {
      setAbonoError(err?.message || 'No se puede registrar el abono en la factura.');
    } finally {
      setAbonoSubmitting(false);
    }
  };

  // Emit Credit Note / Debit Note
  const handleOpenNoteModal = (type: 'nota_credito' | 'nota_debito', inv?: Invoice) => {
    if (!canNotas) {
      showToast('No tiene permiso para emitir notas de crédito o débito.');
      return;
    }
    setNoteType(type);
    setNoteTargetInvoice(inv || null);
    setNoteAmount('');
    setNoteConcept(type === 'nota_credito' ? 'Devolución de mercadería / Descuento especial' : 'Interés por mora / Recargo adicional');
    setNoteReference(type === 'nota_credito' ? `NC-${Date.now().toString().slice(-4)}` : `ND-${Date.now().toString().slice(-4)}`);
    setNoteError('');
    setShowNoteModal(true);
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteError('');
    if (!canNotas) {
      setNoteError('No tiene permiso para emitir notas de crédito o débito.');
      return;
    }
    if (!noteTargetInvoice) {
      setNoteError('Debe seleccionar una factura para aplicar la nota.');
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setNoteError(`No se puede registrar la nota: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    const amount = parseFloat(noteAmount);
    if (isNaN(amount) || amount <= 0) {
      setNoteError('Por favor ingrese un monto válido.');
      return;
    }

    const newAdjustment: PaymentHistoryItem = {
      id: `adj-${Date.now()}`,
      date: new Date().toISOString(),
      amount,
      type: noteType,
      paymentMethod: noteType === 'nota_credito' ? 'Nota de Crédito' : 'Nota de Débito',
      reference: noteReference,
      notes: noteConcept
    };

    const currentPayments = noteTargetInvoice.payments || [];
    const updatedPayments = [...currentPayments, newAdjustment];

    const netPaid = noteTargetInvoice.amountPaid + updatedPayments.reduce((sum, p) => {
      if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') return sum - p.amount;
      return sum + p.amount;
    }, 0);

    const newBalance = noteTargetInvoice.total - netPaid;
    let newStatus = noteTargetInvoice.paymentStatus;
    if (newBalance <= 0.05) {
      newStatus = 'pagado';
    } else if (newStatus === 'pagado' && newBalance > 0.05) {
      newStatus = 'pendiente';
    }

    const updatedInvoice: Invoice = {
      ...noteTargetInvoice,
      paymentStatus: newStatus,
      payments: updatedPayments
    };

    try {
      await onUpdateInvoice(updatedInvoice);
      setShowNoteModal(false);
      setNoteTargetInvoice(null);
    } catch (err: any) {
      setNoteError(err?.message || 'No se puede registrar la nota en la factura.');
    }
  };

  return (
    <div className="space-y-2.5 flex-1 flex flex-col">
      {toastMsg && (
        <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-rose-700 text-xs font-bold shadow-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0 text-rose-500" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer"><X size={14} /></button>
        </div>
      )}
      
      {/* 1. PRINCIPAL SUBTABS NAVIGATION */}
      <div className="bg-slate-200/85 border border-slate-300/90 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 select-none rounded-xl shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          
          {/* TAB 1: RESUMEN & ALERTAS */}
          <button
            type="button"
            onClick={() => setActiveTab('resumen')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'resumen'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <TrendingUp size={14} className={activeTab === 'resumen' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Resumen & Alertas</span>
            {portfolioMetrics.overdueCount > 0 && (
              <span className="px-1.5 rounded-full text-[10px] bg-rose-500 text-white font-mono font-bold">
                {portfolioMetrics.overdueCount}
              </span>
            )}
          </button>

          {/* TAB 2: CLIENTES & MOVIMIENTOS */}
          <button
            type="button"
            onClick={() => setActiveTab('clientes')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'clientes'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <Users size={14} className={activeTab === 'clientes' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Clientes & Pagos</span>
            <span className="font-mono tabular-nums text-[11px] text-blue-700 font-bold">
              ({clientSummaries.length})
            </span>
          </button>

          {/* TAB 3: ESTADO DE CUENTA */}
          <button
            type="button"
            onClick={() => setActiveTab('estado_cuenta')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
              activeTab === 'estado_cuenta'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <FileText size={14} className={activeTab === 'estado_cuenta' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Estado de Cuenta Oficial</span>
          </button>

        </div>
      </div>

      {/* =========================================================================
          TAB 1: RESUMEN & ALERTAS DE FACTURAS POR VENCER
          ========================================================================= */}
      {activeTab === 'resumen' && (
        <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
          
          {/* Compact Top Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            
            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 block truncate">Cartera pendiente · Crédito</span>
                <span className="text-base font-extrabold text-blue-600 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {portfolioMetrics.portfolio.toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Receipt size={16} />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 block truncate">Abonos recaudados</span>
                <span className="text-base font-extrabold text-emerald-600 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {portfolioMetrics.collected.toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle size={16} />
              </div>
            </div>

            <div className="bg-white border border-rose-200/80 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2 bg-gradient-to-br from-white to-rose-50/30">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-rose-600 block truncate">
                  Vencidas (Mora) · {portfolioMetrics.overdueCount}
                </span>
                <span className="text-base font-extrabold text-rose-600 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {portfolioMetrics.overdueAmount.toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={16} />
              </div>
            </div>

            <div className="bg-white border border-amber-200/80 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2 bg-gradient-to-br from-white to-amber-50/30">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-amber-700 block truncate">
                  Por vencer (&le;15d) · {portfolioMetrics.upcoming7DaysCount + portfolioMetrics.upcoming15DaysCount}
                </span>
                <span className="text-base font-extrabold text-amber-700 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {(portfolioMetrics.upcoming7DaysAmount + portfolioMetrics.upcoming15DaysAmount).toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Clock size={16} />
              </div>
            </div>

          </div>

          {/* ALERT SYSTEM PANEL */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs flex-1 flex flex-col overflow-hidden">
            <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                <h3 className="font-bold text-slate-800 text-xs sm:text-sm truncate">Alertas de Facturas por Vencer y Vencidas</h3>
                <span className="hidden md:inline text-xs text-slate-400">·</span>
                <span className="hidden md:inline text-xs text-slate-500 truncate">Monitoreo de cartera de crédito</span>
              </div>

              {/* Alert Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setAlertFilter('todas')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                    alertFilter === 'todas' ? 'bg-white text-slate-900 shadow-3xs' : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  Todas ({alertInvoices.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertFilter('vencidas')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                    alertFilter === 'vencidas' ? 'bg-rose-600 text-white shadow-3xs' : 'text-rose-700 hover:bg-rose-50'
                  }`}
                >
                  Vencidas ({portfolioMetrics.overdueCount})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertFilter('por_vencer_7')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                    alertFilter === 'por_vencer_7' ? 'bg-amber-600 text-white shadow-3xs' : 'text-amber-700 hover:bg-amber-50'
                  }`}
                >
                  En &le; 7 días ({portfolioMetrics.upcoming7DaysCount})
                </button>
              </div>
            </div>

            {/* ALERT TABLE */}
            <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[260px] md:min-h-[420px] flex-1">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-bold tracking-wider">
                  <tr>
                    <th className="py-2 px-3">Estado Alerta</th>
                    <th className="py-2 px-3">Factura #</th>
                    <th className="py-2 px-3">Cliente</th>
                    <th className="py-2 px-3">Fecha Emisión</th>
                    <th className="py-2 px-3">Vencimiento</th>
                    <th className="py-2 px-3 text-right">Saldo Pendiente</th>
                    <th className="py-2 px-3 text-right">Acciones Rápidas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {alertInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400 font-medium">
                        No hay alertas registradas para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    alertInvoices.map(({ invoice, balance, expiration, diffDays, alertStatus }) => {
                      return (
                        <tr key={invoice.id} className="hover:bg-slate-50/80 transition">
                          <td className="py-2 px-3 whitespace-nowrap">
                            {alertStatus === 'vencida' && (
                              <span className="text-[11px] font-bold text-rose-700 inline-flex items-center gap-1">
                                <AlertTriangle size={12} />
                                <span>Vencida ({Math.abs(diffDays)}d)</span>
                              </span>
                            )}
                            {alertStatus === 'urgente_7' && (
                              <span className="text-[11px] font-bold text-amber-700 inline-flex items-center gap-1">
                                <Clock size={12} />
                                <span>Vence en {diffDays}d</span>
                              </span>
                            )}
                            {alertStatus === 'alerta_15' && (
                              <span className="text-[11px] font-semibold text-amber-600 inline-flex items-center gap-1">
                                <Clock size={12} />
                                <span>Vence en {diffDays}d</span>
                              </span>
                            )}
                            {alertStatus === 'al_dia' && (
                              <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                                <CheckCircle size={12} />
                                <span>Al día ({diffDays}d)</span>
                              </span>
                            )}
                          </td>

                          <td className="py-2 px-3 font-mono font-bold text-blue-600 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => { setDetailInvoice(invoice); setShowDetailModal(true); }}
                              className="hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <span>{invoice.number}</span>
                              <Eye size={12} className="text-slate-400" />
                            </button>
                          </td>

                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{invoice.client.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">RUC: {invoice.client.ruc} {invoice.client.phone ? `· Tel: ${invoice.client.phone}` : ''}</div>
                          </td>

                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {new Date(invoice.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </td>

                          <td className="py-2 px-3 font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                            {expiration.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </td>

                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-rose-600 whitespace-nowrap">
                            C$ {balance.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>

                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => { setReminderInvoice(invoice); setShowReminderModal(true); }}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-semibold text-[11px] transition cursor-pointer flex items-center gap-1"
                                title="Enviar recordatorio de cobro por WhatsApp"
                              >
                                <MessageSquare size={12} />
                                <span>Recordatorio</span>
                              </button>

                              {canCobrar && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAbono(invoice)}
                                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-[11px] transition cursor-pointer flex items-center gap-1"
                                >
                                  <Plus size={12} strokeWidth={2.5} />
                                  <span>Abonar</span>
                                </button>
                              )}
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
          TAB 2: CLIENTES, PAGOS & NOTAS DE DÉBITO / CRÉDITO (IMAGE 2 DESIGN)
          ========================================================================= */}
      {activeTab === 'clientes' && (
        <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
          
          {/* TOP QUICK ACTION BUTTONS BAR */}
          {(canCobrar || canNotas || (onNavigateToPOS && canCrearVenta)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-3xs">
              <div className="flex items-center gap-2 flex-wrap">
                {canCobrar && (
                  <button
                    type="button"
                    onClick={() => {
                      const scopedClientKey = (loadedFilters?.clientRuc && loadedFilters.clientRuc !== 'todos')
                        ? loadedFilters.clientRuc
                        : (filterClientRuc && filterClientRuc !== 'todos' ? filterClientRuc : '');

                      const scopedPending = scopedClientKey
                        ? allPendingReceivablesOldestFirst.filter((inv) => {
                            const keyId = inv.client?.id || '';
                            const keyRuc = inv.client?.ruc || '';
                            const keyName = inv.client?.name || '';
                            return (
                              keyId === scopedClientKey ||
                              keyRuc === scopedClientKey ||
                              keyName === scopedClientKey
                            );
                          })
                        : allPendingReceivablesOldestFirst;

                      const oldestPending =
                        scopedPending[0] ||
                        sortInvoicesOldestFirst(
                          activeClientInvoices.filter((i) => getInvoicePendingBalance(i) > 0.01)
                        )[0] ||
                        sortInvoicesOldestFirst(
                          filteredAdvancedInvoices.filter((i) => getInvoicePendingBalance(i) > 0.01)
                        )[0] ||
                        allPendingReceivablesOldestFirst[0];

                      if (oldestPending) {
                        handleOpenAbono(oldestPending);
                      } else {
                        showToast('No hay facturas pendientes con saldo disponibles para abonar.');
                      }
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <DollarSign size={15} />
                    <span>Nuevo Pago</span>
                  </button>
                )}

                {canNotas && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenNoteModal('nota_credito', activeClientInvoices[0] || filteredAdvancedInvoices[0] || receivables[0])}
                      className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                      <MinusCircle size={15} />
                      <span>Nueva Nota de Crédito</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenNoteModal('nota_debito', activeClientInvoices[0] || filteredAdvancedInvoices[0] || receivables[0])}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                      <PlusCircle size={15} />
                      <span>Nueva Nota de Débito</span>
                    </button>
                  </>
                )}
              </div>

              {onNavigateToPOS && canCrearVenta && (
                <button
                  type="button"
                  onClick={onNavigateToPOS}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                >
                  <ShoppingBag size={14} />
                  <span>+ Venta a Crédito</span>
                </button>
              )}
            </div>
          )}

          {/* MODERN CLIENT-FIRST FILTER BAR (SELECT CLIENT -> CLICK CARGAR) */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {/* Primary Filter Toolbar */}
            <div className="px-3 py-2 flex flex-col xl:flex-row xl:items-center gap-2">
              {/* Step 1: Client selector (First & Required) */}
              <div className="w-full xl:w-64 shrink-0">
                <select
                  aria-label="Seleccionar cliente"
                  value={filterClientRuc}
                  onChange={(e) => {
                    setFilterClientRuc(e.target.value);
                    setClientLoadWarning('');
                  }}
                  className={`w-full h-8.5 px-2.5 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 cursor-pointer transition border ${
                    clientLoadWarning && !filterClientRuc
                      ? 'bg-rose-50/70 border-rose-400 text-rose-900 focus:ring-rose-500/20'
                      : !filterClientRuc
                      ? 'bg-slate-50 border-slate-300 text-slate-600 focus:bg-white focus:border-blue-500 focus:ring-blue-500/20'
                      : 'bg-white border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-blue-500/20'
                  }`}
                >
                  <option value="">Seleccione un cliente...</option>
                  <option value="todos">Todos los clientes</option>
                  {creditClientsList.map(c => (
                    <option key={c.id || c.ruc || c.name} value={c.ruc || c.id || c.name}>
                      {c.name}{c.ruc ? ` · ${c.ruc}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Primary Action — Cargar (F5) */}
              <button
                type="button"
                onClick={() => handleLoadDocuments()}
                disabled={!filterClientRuc}
                className={`h-8.5 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                  !filterClientRuc
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    : hasPendingFilterChanges
                    ? 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer ring-2 ring-blue-500/30'
                    : 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer'
                }`}
              >
                <Search size={13} />
                <span>Cargar (F5)</span>
              </button>

              {/* Search input */}
              <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[180px]">
                <Search
                  size={14}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={filterConceptText}
                  onChange={(e) => setFilterConceptText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filterClientRuc) handleLoadDocuments();
                  }}
                  placeholder="Buscar documento, referencia o producto..."
                  className="w-full h-8.5 pl-8 pr-7 bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                />
                {filterConceptText && (
                  <button
                    type="button"
                    onClick={() => setFilterConceptText('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Segmented Status Control */}
              <div
                role="group"
                aria-label="Estado del documento"
                className="flex flex-wrap items-center gap-0.5 p-1 bg-slate-100 rounded-lg"
              >
                {[
                  { id: 'PENDIENTE', label: 'Pendientes' },
                  { id: 'VENCIDO', label: 'Vencidos' },
                  { id: 'PAGADO', label: 'Cobrados' },
                  { id: 'TODOS', label: 'Todos' },
                  { id: 'ANULADO', label: 'Anulados' },
                ].map(st => {
                  const active = filterDocStatus === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setFilterDocStatus(st.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>

              {/* Advanced Filters Toggle & Reset */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAdvancedFilters(prev => !prev)}
                  className={`h-8.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                    showAdvancedFilters || activeAdvancedFilterCount > 0
                      ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal size={13} />
                  <span>
                    Filtros{activeAdvancedFilterCount > 0 ? ` (${activeAdvancedFilterCount})` : ''}
                  </span>
                  {showAdvancedFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>

                {hasAnyActiveFilter && (
                  <button
                    type="button"
                    onClick={handleResetDocumentFilters}
                    className="h-8.5 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer"
                    title="Limpiar selección y filtros"
                  >
                    <RotateCcw size={13} />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>
            </div>

            {/* Collapsible Secondary Advanced Filter Row */}
            {showAdvancedFilters && (
              <div className="px-4 pb-4 pt-3.5 border-t border-slate-100 bg-slate-50/50 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Filtros avanzados por fecha y documento
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500 mr-1">Emisión rápida:</span>
                    {[
                      { id: 'hoy', label: 'Hoy' },
                      { id: '30d', label: 'Últimos 30 días' },
                      { id: 'mes', label: 'Este mes' },
                      { id: 'anio', label: 'Este año' },
                      { id: 'limpiar', label: 'Sin límite' },
                    ].map(preset => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyIssueDatePreset(preset.id as any)}
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300 font-medium transition cursor-pointer whitespace-nowrap"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                  {/* Fecha Emisión */}
                  <div className="space-y-1.5">
                    <label className="block font-medium text-slate-600">Fecha de emisión</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        aria-label="Fecha emisión desde"
                        value={filterIssueDateFrom}
                        onChange={(e) => setFilterIssueDateFrom(e.target.value)}
                        className="h-9 px-2 bg-white border border-slate-200 rounded-lg text-slate-800 font-mono tabular-nums text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <input
                        type="date"
                        aria-label="Fecha emisión hasta"
                        value={filterIssueDateTo}
                        onChange={(e) => setFilterIssueDateTo(e.target.value)}
                        className="h-9 px-2 bg-white border border-slate-200 rounded-lg text-slate-800 font-mono tabular-nums text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                  </div>

                  {/* Fecha Vencimiento */}
                  <div className="space-y-1.5">
                    <label className="block font-medium text-slate-600">Fecha de vencimiento</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        aria-label="Fecha vencimiento desde"
                        value={filterDueDateFrom}
                        onChange={(e) => setFilterDueDateFrom(e.target.value)}
                        className="h-9 px-2 bg-white border border-slate-200 rounded-lg text-slate-800 font-mono tabular-nums text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      <input
                        type="date"
                        aria-label="Fecha vencimiento hasta"
                        value={filterDueDateTo}
                        onChange={(e) => setFilterDueDateTo(e.target.value)}
                        className="h-9 px-2 bg-white border border-slate-200 rounded-lg text-slate-800 font-mono tabular-nums text-[11px] focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                  </div>

                  {/* Tipo de Documento & Estado Registro */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <label className="block font-medium text-slate-600">Tipo documento</label>
                      <select
                        value={filterDocType}
                        onChange={(e) => setFilterDocType(e.target.value)}
                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                      >
                        <option value="TODOS">Todos</option>
                        <option value="FACTURA">Factura</option>
                        <option value="NOTA DE CREDITO">Nota de crédito</option>
                        <option value="NOTA DE DEBITO">Nota de débito</option>
                        <option value="PROFORMA">Proforma</option>
                        <option value="RECIBO">Recibo</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block font-medium text-slate-600">Registro</label>
                      <select
                        value={filterRegisterStatus}
                        onChange={(e) => setFilterRegisterStatus(e.target.value)}
                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                      >
                        <option value="TODOS">Todos</option>
                        <option value="REGISTRADO">Registrado</option>
                        <option value="ACTIVO">Activo</option>
                        <option value="ARCHIVADO">Archivado</option>
                      </select>
                    </div>
                  </div>

                  {/* N° de documento & Alcance de búsqueda */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <label className="block font-medium text-slate-600">N° de documento</label>
                      <input
                        type="text"
                        placeholder="Ej. FAC-00001"
                        value={filterDocNumberText}
                        onChange={(e) => setFilterDocNumberText(e.target.value)}
                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block font-medium text-slate-600">Buscar en</label>
                      <select
                        value={filterConceptMode}
                        onChange={(e) => setFilterConceptMode(e.target.value as 'todos' | 'concepto' | 'descripcion')}
                        className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer"
                      >
                        <option value="todos">Todos los campos</option>
                        <option value="concepto">Concepto / notas</option>
                        <option value="descripcion">Productos</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Quiet Active Filter Summary Strip (clean unboxed text metadata with · separators) */}
            <div className="px-4 py-2 bg-slate-50/70 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              {clientLoadWarning ? (
                <span className="text-rose-700 font-medium">{clientLoadWarning}</span>
              ) : !loadedFilters ? (
                <span>
                  Seleccione un cliente en el selector superior y presione <strong className="font-semibold text-slate-700">Cargar (F5)</strong> para listar sus documentos.
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-slate-700 tabular-nums">
                    {filteredAdvancedInvoices.length} {filteredAdvancedInvoices.length === 1 ? 'documento' : 'documentos'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {filteredPaymentRows.length} {filteredPaymentRows.length === 1 ? 'movimiento de pago' : 'movimientos de pago'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Cliente:{' '}
                    <strong className="font-semibold text-slate-700">
                      {loadedFilters.clientRuc === 'todos'
                        ? 'Todos los clientes'
                        : creditClientsList.find(c => (c.ruc || c.id || c.name) === loadedFilters.clientRuc)?.name || loadedFilters.clientRuc}
                    </strong>
                  </span>
                  {loadedFilters.docStatus !== 'TODOS' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Estado:{' '}
                        <strong className="font-semibold text-slate-700">
                          {loadedFilters.docStatus === 'PENDIENTE'
                            ? 'Pendientes'
                            : loadedFilters.docStatus === 'PAGADO'
                            ? 'Cobrados'
                            : loadedFilters.docStatus === 'VENCIDO'
                            ? 'Vencidos'
                            : 'Anulados'}
                        </strong>
                      </span>
                    </>
                  )}
                  {(loadedFilters.issueDateFrom || loadedFilters.issueDateTo) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[11px]">
                        Emisión: {loadedFilters.issueDateFrom || 'Inicio'} → {loadedFilters.issueDateTo || 'Hoy'}
                      </span>
                    </>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3">
                {hasPendingFilterChanges && filterClientRuc && (
                  <button
                    type="button"
                    onClick={() => handleLoadDocuments()}
                    className="text-blue-600 hover:text-blue-800 font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    Filtros modificados · Aplicar con Cargar →
                  </button>
                )}
                {loadedFilters && loadedFilters.docStatus === 'PENDIENTE' && filteredAdvancedInvoices.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterDocStatus('TODOS');
                      handleLoadDocuments({ docStatus: 'TODOS' });
                    }}
                    className="text-blue-600 hover:text-blue-800 font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    Ver todos los estados →
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* UNIFIED WORKSPACE CONTAINER: INTEGRATED UNDERLINE TABS + CONTENT */}
          <div className="w-full bg-white rounded-xl border border-slate-200 flex-1 flex flex-col overflow-hidden">
            {/* Integrated Tab Bar + Contextual Actions */}
            <div className="px-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <button
                  type="button"
                  onClick={() => setDocumentsSubTab('documentos')}
                  className={`py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    documentsSubTab === 'documentos'
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
                  }`}
                >
                  <span>Documentos por cobrar</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400">
                    {filteredAdvancedInvoices.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setDocumentsSubTab('cuotas')}
                  className={`py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    documentsSubTab === 'cuotas'
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
                  }`}
                >
                  <span>Historial y detalle de pagos</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400">
                    {filteredPaymentRows.length}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 py-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 rounded-lg font-medium text-xs transition cursor-pointer inline-flex items-center gap-1 border border-slate-200 whitespace-nowrap"
                >
                  <Printer size={13} />
                  <span>Imprimir</span>
                </button>
                {canExportar && (
                  <button
                    type="button"
                    onClick={handleExportToExcel}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium text-xs transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Download size={13} />
                    <span>Exportar Excel</span>
                  </button>
                )}
              </div>
            </div>

            {/* SUBTAB 1: DOCUMENTOS POR COBRAR TABLE */}
            {documentsSubTab === 'documentos' && (
              <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-305px)] min-h-[260px] md:min-h-[380px] flex-1">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-semibold text-[11px] border-b border-slate-200 whitespace-nowrap">
                    <tr>
                      <th className="py-2 px-3">Documento</th>
                      <th className="py-2 px-3">Cliente</th>
                      <th className="py-2 px-3">Emisión / Vence</th>
                      <th className="py-2 px-3 text-right">Total</th>
                      <th className="py-2 px-3 text-right">ND / NC</th>
                      <th className="py-2 px-3 text-right">Abonado</th>
                      <th className="py-2 px-3 text-right">Saldo</th>
                      <th className="py-2 px-3">Forma de pago</th>
                      <th className="py-2 px-3">Estado</th>
                      <th className="py-2 px-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!loadedFilters ? (
                      <tr>
                        <td colSpan={10} className="py-16 px-6 text-center">
                          <div className="max-w-md mx-auto space-y-3.5">
                            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                              <UserCheck size={20} />
                            </div>
                            <div className="space-y-1">
                              <p className="text-sm font-semibold text-slate-900">
                                Seleccione un cliente para cargar documentos
                              </p>
                              <p className="text-xs text-slate-500 leading-relaxed">
                                Elija un cliente en el selector superior y presione <strong>Cargar (F5)</strong> para consultar sus documentos por cobrar, historial de pagos y resumen financiero.
                              </p>
                            </div>
                            {filterClientRuc && (
                              <button
                                type="button"
                                onClick={() => handleLoadDocuments()}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                              >
                                <Search size={13} />
                                <span>Cargar documentos ahora</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : filteredAdvancedInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-16 px-6 text-center">
                          <div className="max-w-sm mx-auto space-y-3">
                            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                              <FileText size={18} />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-slate-800">
                                No hay documentos para los filtros cargados
                              </p>
                              <p className="text-xs text-slate-500 mt-1">
                                Pruebe cambiando el estado o el rango de fechas y vuelva a presionar Cargar.
                              </p>
                            </div>
                            {loadedFilters.docStatus !== 'TODOS' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFilterDocStatus('TODOS');
                                  handleLoadDocuments({ docStatus: 'TODOS' });
                                }}
                                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                              >
                                <RotateCcw size={13} />
                                <span>Cargar todos los estados de este cliente</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredAdvancedInvoices.map(inv => {
                        const totalND = inv.payments?.filter(p => p.type === 'nota_debito').reduce((s, p) => s + p.amount, 0) || 0;
                        const totalNC = inv.payments?.filter(p => p.type === 'nota_credito').reduce((s, p) => s + p.amount, 0) || 0;
                        const totalAbono =
                          (inv.amountPaid || 0) +
                          (inv.payments?.filter(p => !p.type || p.type === 'abono').reduce((s, p) => s + p.amount, 0) || 0);
                        const balance = inv.total + totalND - (totalAbono + totalNC);

                        const createdDate = new Date(inv.date);
                        const expDate = inv.expirationDate
                          ? new Date(inv.expirationDate)
                          : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
                        const isOverdue = balance > 0.05 && expDate < new Date();
                        const isAnulada = inv.status === 'anulada';
                        const descriptionText = inv.items?.map(i => i.name).join(', ') || inv.notes || 'Factura de venta';

                        return (
                          <tr
                            key={inv.id}
                            className={`transition hover:bg-slate-50/80 ${isAnulada ? 'opacity-60 line-through' : ''}`}
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-900">{inv.number}</div>
                              <div className="text-[11px] text-slate-400 truncate max-w-[160px]" title={descriptionText}>
                                {inv.sellerName || 'Sistema'} · {descriptionText}
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="font-semibold text-slate-800 truncate max-w-[160px]">
                                {inv.client?.name || 'Cliente Varios'}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                {inv.client?.ruc || inv.client?.code || 'Sin RUC'}
                              </div>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-[11px]">
                              <div className="text-slate-700">
                                {createdDate.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </div>
                              <div className={isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                                Vence {expDate.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                              C$ {(inv.total || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums text-[11px] whitespace-nowrap">
                              {totalND === 0 && totalNC === 0 ? (
                                <span className="text-slate-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {totalND > 0 && <div className="text-blue-700">+ND C$ {totalND.toFixed(2)}</div>}
                                  {totalNC > 0 && <div className="text-amber-700">−NC C$ {totalNC.toFixed(2)}</div>}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                              C$ {totalAbono.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                              <span className={balance > 0.05 ? 'text-rose-700' : 'text-slate-500'}>
                                C$ {Math.max(0, balance).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                              {inv.paymentMethod || inv.paymentTerm || 'Contado'}
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap font-semibold">
                              {isAnulada ? (
                                <span className="text-slate-500">Anulado</span>
                              ) : balance <= 0.05 ? (
                                <span className="text-emerald-700">Cobrado</span>
                              ) : isOverdue ? (
                                <span className="text-rose-700">Vencido</span>
                              ) : (
                                <span className="text-amber-700">Pendiente</span>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {balance > 0.05 && !isAnulada && canCobrar && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAbono(inv)}
                                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold text-[11px] transition cursor-pointer inline-flex items-center gap-1"
                                    title="Registrar abono"
                                  >
                                    <Plus size={12} strokeWidth={2.5} />
                                    <span>Abonar</span>
                                  </button>
                                )}
                                {canNotas && !isAnulada && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenNoteModal('nota_credito', inv)}
                                      className="px-2 py-1 bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-800 rounded-md font-semibold text-[11px] transition cursor-pointer"
                                      title="Nota de Crédito"
                                    >
                                      NC
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenNoteModal('nota_debito', inv)}
                                      className="px-2 py-1 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-800 rounded-md font-semibold text-[11px] transition cursor-pointer"
                                      title="Nota de Débito"
                                    >
                                      ND
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailInvoice(inv);
                                    setShowDetailModal(true);
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition cursor-pointer"
                                  title="Ver detalle de factura"
                                >
                                  <Eye size={14} />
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
            )}

            {/* SUBTAB 2: HISTORIAL Y DETALLE DE PAGOS (COMPACT) */}
            {documentsSubTab === 'cuotas' && (
              <div className="flex-1 flex flex-col">
                {/* Compact 4-Column Flat KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
                  <div className="px-3.5 py-2">
                    <div className="text-[11px] font-medium text-slate-500">Abonos recaudados · {paymentHistoryMetrics.abonosCount}</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                      C$ {paymentHistoryMetrics.abonosTotal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>

                  <div className="px-3.5 py-2">
                    <div className="text-[11px] font-medium text-slate-500">Notas de crédito · {paymentHistoryMetrics.ncCount}</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                      C$ {paymentHistoryMetrics.ncTotal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>

                  <div className="px-3.5 py-2">
                    <div className="text-[11px] font-medium text-slate-500">Notas de débito · {paymentHistoryMetrics.ndCount}</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                      C$ {paymentHistoryMetrics.ndTotal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>

                  <div className="px-3.5 py-2">
                    <div className="text-[11px] font-medium text-slate-500">Movimientos en vista</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {filteredPaymentRows.length}
                      {paymentHistoryMetrics.latestDate && (
                        <span className="text-[11px] font-normal text-slate-400 ml-1.5">
                          · Últ. {new Date(paymentHistoryMetrics.latestDate).toLocaleDateString('es-NI', { day: '2-digit', month: 'short' })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* History Toolbar (Movement Type, Method, Sort, Search) */}
                <div className="px-3.5 py-2 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Tipo de movimiento"
                    className="flex flex-wrap items-center gap-0.5 p-1 bg-slate-100 rounded-lg"
                  >
                    {[
                      { id: 'todos', label: 'Todos' },
                      { id: 'abono', label: 'Abonos' },
                      { id: 'nota_credito', label: 'Notas de crédito' },
                      { id: 'nota_debito', label: 'Notas de débito' },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHistoryTypeFilter(opt.id as any)}
                        className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                          historyTypeFilter === opt.id
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:flex-none sm:w-52">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={historySearch}
                        onChange={(e) => setHistorySearch(e.target.value)}
                        placeholder="Filtrar referencia o nota..."
                        className="w-full h-9 pl-8 pr-7 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-500"
                      />
                      {historySearch && (
                        <button
                          type="button"
                          onClick={() => setHistorySearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>

                    <select
                      aria-label="Filtrar por método de pago"
                      value={historyMethodFilter}
                      onChange={(e) => setHistoryMethodFilter(e.target.value)}
                      className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="todos">Todos los métodos</option>
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Tarjeta">Tarjeta</option>
                      <option value="Cheque">Cheque</option>
                    </select>

                    <div className="relative inline-flex items-center">
                      <ArrowUpDown size={13} className="absolute left-2.5 text-slate-400 pointer-events-none" />
                      <select
                        aria-label="Ordenar historial"
                        value={historySort}
                        onChange={(e) => setHistorySort(e.target.value as any)}
                        className="h-9 pl-7 pr-3 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="recientes">Más recientes</option>
                        <option value="antiguos">Más antiguos</option>
                        <option value="mayor_monto">Mayor monto</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* High-Density Payment History Ledger Table */}
                {!loadedFilters ? (
                  <div className="py-16 px-6 text-center">
                    <div className="max-w-md mx-auto space-y-3.5">
                      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                        <UserCheck size={20} />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-slate-900">
                          Seleccione un cliente para cargar el historial de pagos
                        </h4>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          Primero elija un cliente en el selector superior y presione <strong>Cargar (F5)</strong> para ver sus abonos, notas de crédito y notas de débito.
                        </p>
                      </div>
                      {filterClientRuc && (
                        <button
                          type="button"
                          onClick={() => handleLoadDocuments()}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Search size={13} />
                          <span>Cargar historial ahora</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : filteredPaymentRows.length === 0 ? (
                  <div className="py-16 px-6 text-center">
                    <div className="max-w-md mx-auto space-y-3.5">
                      <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                        <History size={20} />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-slate-900">
                          No hay pagos registrados para los filtros cargados
                        </h4>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          {totalSystemPaymentsCount > 0
                            ? `Existen ${totalSystemPaymentsCount} movimientos de pago en el sistema. Puede incluir todos los estados de este cliente o ampliar las fechas y volver a cargar.`
                            : 'Cuando registres abonos, cuotas o notas de ajuste sobre facturas a crédito, aparecerán aquí en orden cronológico.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        {loadedFilters.docStatus !== 'TODOS' && (
                          <button
                            type="button"
                            onClick={() => {
                              setFilterDocStatus('TODOS');
                              handleLoadDocuments({ docStatus: 'TODOS' });
                            }}
                            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                          >
                            <RotateCcw size={13} />
                            <span>Cargar todos los estados</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDocumentsSubTab('documentos')}
                          className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <FileText size={13} />
                          <span>Ir a documentos por cobrar</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-375px)] min-h-[240px] md:min-h-[340px] flex-1">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-semibold text-[11px] border-b border-slate-200 whitespace-nowrap">
                        <tr>
                          <th className="py-2 px-3.5">Fecha y hora</th>
                          <th className="py-2 px-3">Documento</th>
                          <th className="py-2 px-3">Cliente</th>
                          <th className="py-2 px-3">Movimiento</th>
                          <th className="py-2 px-3">Método y referencia</th>
                          <th className="py-2 px-3">Observación</th>
                          <th className="py-2 px-3 text-right">Monto</th>
                          <th className="py-2 px-3 text-right">Detalle</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPaymentRows.map(pay => {
                          const isNC = pay.normalizedType === 'nota_credito';
                          const isND = pay.normalizedType === 'nota_debito';
                          const typeLabel = isNC ? 'Nota de crédito' : isND ? 'Nota de débito' : 'Abono / Cuota';
                          const amountTone = isNC
                            ? 'text-amber-700'
                            : isND
                            ? 'text-blue-700'
                            : 'text-emerald-700';
                          const amountPrefix = isND ? '+ ' : isNC ? '− ' : '+ ';
                          const d = new Date(pay.date);

                          return (
                            <tr key={pay.id} className="hover:bg-slate-50/80 transition">
                              <td className="py-3 px-5 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-600">
                                <div>{d.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                                <div className="text-[10px] text-slate-400">
                                  {d.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' })}
                                </div>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap font-mono font-semibold text-blue-700">
                                {pay.invNumber}
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="font-semibold text-slate-800 truncate max-w-[170px]">
                                  {pay.clientName}
                                </div>
                                {pay.clientRuc && (
                                  <div className="text-[10.5px] font-mono tabular-nums text-slate-400">
                                    {pay.clientRuc}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    isNC ? 'text-amber-700' : isND ? 'text-blue-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {typeLabel}
                                </span>
                              </td>

                              <td className="py-3 px-3 whitespace-nowrap">
                                <div className="text-slate-700 font-medium">
                                  {pay.paymentMethod || 'Efectivo'}
                                  {pay.bankAccountName ? ` · ${pay.bankAccountName}` : ''}
                                </div>
                                {(pay.receiptNumber || pay.bankReference) ? (
                                  <div className="text-[10.5px] font-mono text-slate-400 space-y-0.5">
                                    {pay.receiptNumber && <div>Recibo: {pay.receiptNumber}</div>}
                                    {pay.bankReference && <div>Ref. Bancaria: {pay.bankReference}</div>}
                                  </div>
                                ) : pay.reference ? (
                                  <div className="text-[10.5px] font-mono text-slate-400">
                                    Ref. {pay.reference}
                                  </div>
                                ) : null}
                              </td>

                              <td
                                className="py-3 px-3 text-slate-500 max-w-[200px] truncate"
                                title={pay.notes || 'Sin observaciones'}
                              >
                                {pay.notes || <span className="text-slate-300">—</span>}
                              </td>

                              <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${amountTone}`}>
                                {amountPrefix}C$ {(pay.amount || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>

                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailInvoice(pay.invoiceRef);
                                    setShowDetailModal(true);
                                  }}
                                  className="px-2.5 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md font-medium text-[11px] transition cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Eye size={13} />
                                  <span>Ver factura</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      )}

      {/* =========================================================================
          TAB 3: ESTADO DE CUENTA OFICIAL Y GENERACIÓN
          ========================================================================= */}
      {activeTab === 'estado_cuenta' && (
        <div className="space-y-5 animate-in fade-in duration-150">
          
          {/* FILTER FORM FOR STATEMENT GENERATION */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4 print:hidden">
            <div className="flex items-center gap-2 border-b border-slate-150 pb-3">
              <FileText className="text-blue-600" size={20} />
              <div>
                <h3 className="font-extrabold text-slate-850 text-sm">Generador de Estado de Cuenta por Cliente y Periodo</h3>
                <p className="text-xs text-slate-500">Consolidado cronológico oficial de compras a crédito, abonos y notas ajustadas</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              
              {/* Statement Type Selection */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Tipo de Estado de Cuenta:</label>
                <select
                  value={statementType}
                  onChange={(e) => setStatementType(e.target.value as 'pendientes' | 'todos')}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="pendientes">1. Solo Facturas Pendientes (Saldos)</option>
                  <option value="todos">2. Todos los Movimientos (Histórico)</option>
                </select>
              </div>

              {/* Client Selection */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Cliente de Crédito:</label>
                <select
                  value={statementClientRuc}
                  onChange={(e) => setStatementClientRuc(e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="" disabled>-- Seleccionar Cliente --</option>
                  {creditClientsList.map(c => (
                    <option key={c.ruc || c.name} value={c.ruc || c.name}>
                      {c.name} {c.ruc ? `(${c.ruc})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Period Preset */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Periodo / Rango:</label>
                <select
                  value={statementPeriodPreset}
                  onChange={(e) => setStatementPeriodPreset(e.target.value as any)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="mes_actual">Este Mes</option>
                  <option value="mes_anterior">Mes Anterior</option>
                  <option value="30_dias">Últimos 30 días</option>
                  <option value="ano_actual">Año Actual (2026)</option>
                  <option value="personalizado">Rango Personalizado</option>
                </select>
              </div>

              {/* Custom Date From */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Fecha Desde:</label>
                <input
                  type="date"
                  value={statementDateFrom}
                  disabled={statementPeriodPreset !== 'personalizado'}
                  onChange={(e) => setStatementDateFrom(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
                />
              </div>

              {/* Custom Date To */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Fecha Hasta:</label>
                <input
                  type="date"
                  value={statementDateTo}
                  disabled={statementPeriodPreset !== 'personalizado'}
                  onChange={(e) => setStatementDateTo(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
                />
              </div>

              {/* Action Button: Generar Estado de Cuenta */}
              <div>
                <button
                  type="button"
                  onClick={handleGenerateStatement}
                  className="w-full py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm h-[38px] active:scale-[0.98]"
                >
                  <FileText size={16} />
                  <span>Generar</span>
                </button>
              </div>

            </div>
          </div>

          {/* OFFICIAL STATEMENT DISPLAY CANVAS */}
          {!statementData ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 space-y-3 shadow-2xs">
              <div className="w-16 h-16 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <FileText size={32} />
              </div>
              <h4 className="font-extrabold text-slate-850 text-base">Generador de Estado de Cuenta</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Seleccione el cliente de crédito y el rango de fechas en el panel superior, luego haga clic en el botón <strong className="text-blue-700 font-bold">"Generar Estado de Cuenta"</strong> para procesar el reporte oficial.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleGenerateStatement}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition cursor-pointer active:scale-[0.98]"
                >
                  <FileText size={16} />
                  <span>Generar Estado de Cuenta</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-slate-100/80 rounded-2xl border border-slate-200/90 p-4 sm:p-6 md:p-8 space-y-4 print:bg-white print:p-0 print:border-none">
              
              {/* ACTION TOOLBAR ALIGNED TO LETTER SHEET WIDTH */}
              <div className="w-full max-w-[816px] mx-auto flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="text-xs text-slate-600 flex items-center gap-2">
                  <span className="font-semibold text-slate-900">Vista previa</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span>Hoja tamaño Carta (8.5 × 11 pulg.)</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintStatement}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0 active:scale-[0.98]"
                    title="Imprimir en hoja tamaño Carta"
                  >
                    <Printer size={14} />
                    <span>Imprimir (Carta)</span>
                  </button>

                  {canExportar && (
                    <>
                      <button
                        type="button"
                        onClick={handleExportPDF}
                        className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0 active:scale-[0.98]"
                        title="Guardar como PDF tamaño Carta"
                      >
                        <FileText size={14} className="text-rose-600" />
                        <span>Guardar PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportExcel}
                        className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0 active:scale-[0.98]"
                        title="Exportar a Excel / CSV"
                      >
                        <FileSpreadsheet size={14} className="text-emerald-600" />
                        <span>Excel</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* US LETTER SHEET PREVIEW (8.5" x 11" -> 816px @ 96dpi) */}
              <article className="w-full max-w-[816px] mx-auto bg-white border border-slate-200/90 shadow-sm rounded-xl px-6 py-7 sm:px-10 sm:py-10 space-y-6 font-sans text-slate-900 tabular-nums print:max-w-none print:shadow-none print:border-none print:rounded-none print:p-0">
                
                {/* LETTERHEAD & CLIENT BLOCK */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 border-b-2 border-slate-900 pb-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold tracking-[0.08em] uppercase text-slate-500">
                      {statementCompanyInfo.name}
                    </p>
                    {(statementCompanyInfo.ruc || statementCompanyInfo.phone || statementCompanyInfo.address) && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {[
                          statementCompanyInfo.ruc ? `RUC ${statementCompanyInfo.ruc}` : '',
                          statementCompanyInfo.phone ? `Tel. ${statementCompanyInfo.phone}` : '',
                          statementCompanyInfo.address
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <h2 className="text-2xl font-extrabold text-slate-950 tracking-tight mt-2 leading-tight">
                      Estado de Cuenta
                    </h2>
                    <p className="text-[13px] font-medium text-slate-600 mt-0.5">
                      {statementData.statementType === 'pendientes'
                        ? 'Facturas pendientes de pago'
                        : 'Historial cronológico de movimientos'}
                    </p>
                    <p className="text-xs text-slate-500 mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        Periodo:{' '}
                        <strong className="font-semibold text-slate-800">
                          {formatStatementDate(statementData.dateFrom)}
                        </strong>{' '}
                        al{' '}
                        <strong className="font-semibold text-slate-800">
                          {formatStatementDate(statementData.dateTo)}
                        </strong>
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span>
                        Emitido:{' '}
                        <strong className="font-semibold text-slate-800">
                          {new Date().toLocaleDateString('es-NI', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </strong>
                      </span>
                    </p>
                  </div>

                  <div className="bg-slate-50 px-4 py-3.5 rounded-lg border border-slate-200/90 text-xs sm:w-[270px] shrink-0 space-y-1">
                    <span className="text-[10px] font-bold tracking-[0.06em] uppercase text-slate-400 block">
                      Cliente
                    </span>
                    <div className="font-bold text-slate-950 text-sm leading-snug">
                      {statementData.clientObj.name}
                    </div>
                    <div className="text-slate-600 pt-0.5">
                      <span className="text-slate-400">RUC / NIT:</span>{' '}
                      <strong className="font-semibold text-slate-800">
                        {statementData.clientObj.ruc || 'N/A'}
                      </strong>
                    </div>
                    <div className="text-slate-600">
                      <span className="text-slate-400">Teléfono:</span>{' '}
                      {statementData.clientObj.phone || 'N/A'}
                    </div>
                    <div className="text-slate-600">
                      <span className="text-slate-400">Dirección:</span>{' '}
                      {statementData.clientObj.address || 'N/A'}
                    </div>
                  </div>
                </div>

                {/* SUMMARY STRIP */}
                {statementData.statementType === 'pendientes' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-lg overflow-hidden bg-white">
                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Facturas pendientes</span>
                      <span className="font-bold text-slate-950 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        {statementData.pendingInvoices.length}{' '}
                        {statementData.pendingInvoices.length === 1 ? 'documento' : 'documentos'}
                      </span>
                      <span className="text-[11px] text-slate-500 block mt-0.5 tabular-nums">
                        {statementData.overdueInvoicesCount}{' '}
                        {statementData.overdueInvoicesCount === 1 ? 'vencida' : 'vencidas'} ·{' '}
                        {statementData.currentInvoicesCount}{' '}
                        {statementData.currentInvoicesCount === 1 ? 'vigente' : 'vigentes'}
                      </span>
                    </div>

                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Total facturado</span>
                      <span className="font-bold text-slate-950 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.totalOriginalAmount.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">Monto original</span>
                    </div>

                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Total abonado</span>
                      <span className="font-bold text-emerald-700 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.totalPaidAmount.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">Abonos y notas</span>
                    </div>

                    <div className="px-4 py-3 bg-slate-50">
                      <span className="text-[11px] font-semibold text-slate-700 block">Total a pagar</span>
                      <span className="font-extrabold text-slate-950 text-base tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.totalPendingBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">Saldo exigible</span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-lg overflow-hidden bg-white">
                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Saldo inicial</span>
                      <span className="font-bold text-slate-900 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.initialBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">Previo al periodo</span>
                    </div>

                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Total cargos</span>
                      <span className="font-bold text-rose-700 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.periodTotalDebits.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">Facturas y débitos</span>
                    </div>

                    <div className="px-4 py-3">
                      <span className="text-[11px] font-medium text-slate-500 block">Total abonos</span>
                      <span className="font-bold text-emerald-700 text-[15px] tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.periodTotalCredits.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">Pagos y créditos</span>
                    </div>

                    <div className="px-4 py-3 bg-slate-50">
                      <span className="text-[11px] font-semibold text-slate-700 block">Saldo final</span>
                      <span className="font-extrabold text-slate-950 text-base tracking-tight tabular-nums block mt-0.5">
                        C$ {statementData.finalBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">Balance al corte</span>
                    </div>
                  </div>
                )}

                {/* MOVEMENTS OR PENDING INVOICES TABLE */}
                {statementData.statementType === 'pendientes' ? (
                  <div className="space-y-5">
                    <div>
                      <h4 className="font-bold text-[13px] text-slate-900 mb-2.5">
                        Detalle de facturas pendientes, abonos y saldos
                      </h4>
                      <div className="border border-slate-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold whitespace-nowrap">
                              <th className="py-2.5 px-2.5">Tipo de documento</th>
                              <th className="py-2.5 px-2.5">Emisión</th>
                              <th className="py-2.5 px-2.5">N° Factura</th>
                              <th className="py-2.5 px-2.5">Vencimiento</th>
                              <th className="py-2.5 px-2.5">Estado</th>
                              <th className="py-2.5 px-2.5 text-right">Monto de factura</th>
                              <th className="py-2.5 px-2.5 text-right">Abonado</th>
                              <th className="py-2.5 px-2.5 text-right">Saldo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {statementData.pendingInvoices.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="py-10 text-center text-slate-500">
                                  El cliente no posee facturas con saldos pendientes por cobrar en este rango.
                                </td>
                              </tr>
                            ) : (
                              statementData.pendingInvoices.map((inv) => (
                                <React.Fragment key={inv.id}>
                                  <tr className="hover:bg-slate-50/70 transition bg-white">
                                    <td className="py-2.5 px-2.5 font-semibold text-slate-700 whitespace-nowrap">
                                      {inv.documentTypeLabel}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                                      {formatStatementDate(inv.date)}
                                    </td>
                                    <td className="py-2.5 px-2.5 font-bold text-slate-950 whitespace-nowrap">
                                      {inv.number}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                                      {formatStatementDate(inv.expirationDate)}
                                    </td>
                                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                                      <span
                                        className={`font-semibold ${
                                          inv.isOverdue
                                            ? 'text-rose-700'
                                            : inv.overdueDays === 0
                                              ? 'text-amber-700'
                                              : 'text-emerald-700'
                                        }`}
                                      >
                                        {inv.statusText}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-800 font-semibold whitespace-nowrap">
                                      C$ {inv.total.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className={`py-2.5 px-2.5 text-right tabular-nums font-semibold whitespace-nowrap ${inv.paid > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                                      C$ {inv.paid.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className={`py-2.5 px-2.5 text-right tabular-nums font-bold whitespace-nowrap ${inv.isOverdue ? 'text-rose-700' : 'text-slate-950'}`}>
                                      C$ {inv.balance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                  </tr>

                                  {inv.paymentDetails.map((pd) => (
                                    <tr key={pd.id} className="bg-slate-50/60 text-[11px] text-slate-600">
                                      <td className="py-2 pl-4 pr-2.5 whitespace-nowrap">
                                        <span className="text-slate-400 mr-1" aria-hidden="true">↳</span>
                                        <span className="font-semibold text-slate-700">{pd.label}</span>
                                      </td>
                                      <td className="py-2 px-2.5 tabular-nums text-slate-500 whitespace-nowrap">
                                        {formatStatementDate(pd.date)}
                                      </td>
                                      <td colSpan={3} className="py-2 px-2.5">
                                        <span>{pd.method}</span>
                                        {pd.reference && (
                                          <>
                                            <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                                            <span className="text-slate-500">{pd.reference}</span>
                                          </>
                                        )}
                                        {pd.notes && (
                                          <>
                                            <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                                            <span className="text-slate-500">{pd.notes}</span>
                                          </>
                                        )}
                                      </td>
                                      <td className="py-2 px-2.5 text-right text-slate-300">—</td>
                                      <td
                                        className={`py-2 px-2.5 text-right tabular-nums font-semibold whitespace-nowrap ${
                                          pd.type === 'nota_debito' ? 'text-blue-700' : 'text-emerald-700'
                                        }`}
                                      >
                                        {pd.type === 'nota_debito' ? '+ ' : '− '}C$ {pd.amount.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </td>
                                      <td className="py-2 px-2.5 text-right tabular-nums text-slate-600 whitespace-nowrap">
                                        C$ {pd.balanceAfter.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </td>
                                    </tr>
                                  ))}
                                </React.Fragment>
                              ))
                            )}
                            {statementData.pendingInvoices.length > 0 && (
                              <tr className="bg-slate-50 font-bold text-slate-950 border-t-2 border-slate-900">
                                <td colSpan={5} className="py-3 px-2.5 text-xs">
                                  Totales consolidados
                                </td>
                                <td className="py-3 px-2.5 text-right tabular-nums text-slate-950 whitespace-nowrap">
                                  C$ {statementData.totalOriginalAmount.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-2.5 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                                  C$ {statementData.totalPaidAmount.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="py-3 px-2.5 text-right tabular-nums text-slate-950 whitespace-nowrap">
                                  C$ {statementData.totalPendingBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* BOTTOM TOTALS BREAKDOWN */}
                    {statementData.pendingInvoices.length > 0 && (
                      <div className="flex justify-end">
                        <div className="w-full sm:w-[290px] border border-slate-200 rounded-lg overflow-hidden bg-white divide-y divide-slate-100">
                          <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                            <span className="font-medium text-slate-600">
                              Total vencido{' '}
                              <span className="text-slate-400 tabular-nums">({statementData.overdueInvoicesCount})</span>
                            </span>
                            <span className={`tabular-nums font-bold ${statementData.totalOverdueBalance > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                              C$ {statementData.totalOverdueBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>

                          <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                            <span className="font-medium text-slate-600">
                              Total vigente{' '}
                              <span className="text-slate-400 tabular-nums">({statementData.currentInvoicesCount})</span>
                            </span>
                            <span className="tabular-nums font-bold text-emerald-700">
                              C$ {statementData.totalCurrentBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>

                          <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-t-2 border-slate-900">
                            <span className="text-xs font-extrabold text-slate-950">Total a pagar</span>
                            <span className="tabular-nums font-extrabold text-base text-slate-950">
                              C$ {statementData.totalPendingBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <h4 className="font-bold text-[13px] text-slate-900 mb-2.5">
                      Desglose cronológico de movimientos
                    </h4>
                    <div className="border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px] font-semibold whitespace-nowrap">
                            <th className="py-2.5 px-3">Fecha</th>
                            <th className="py-2.5 px-3">Tipo</th>
                            <th className="py-2.5 px-3">Referencia</th>
                            <th className="py-2.5 px-3">Concepto</th>
                            <th className="py-2.5 px-3 text-right">Débito</th>
                            <th className="py-2.5 px-3 text-right">Crédito</th>
                            <th className="py-2.5 px-3 text-right">Saldo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          <tr className="bg-slate-50/70 font-semibold text-slate-600">
                            <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                              {formatStatementDate(statementData.dateFrom)}
                            </td>
                            <td className="py-2.5 px-3" colSpan={3}>
                              Saldo inicial al inicio del periodo
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-300">—</td>
                            <td className="py-2.5 px-3 text-right text-slate-300">—</td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                              C$ {statementData.initialBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>

                          {statementData.periodMovements.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-8 text-center text-slate-500">
                                No se registraron movimientos en este periodo de tiempo.
                              </td>
                            </tr>
                          ) : (
                            statementData.periodMovements.map((mov) => (
                              <tr key={mov.id} className="hover:bg-slate-50/70 transition bg-white">
                                <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                                  {formatStatementDate(mov.date)}
                                </td>

                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`font-semibold ${
                                      mov.type === 'FACTURA'
                                        ? 'text-slate-900'
                                        : mov.type === 'ABONO'
                                          ? 'text-emerald-700'
                                          : mov.type === 'NOTA_CREDITO'
                                            ? 'text-blue-700'
                                            : 'text-amber-700'
                                    }`}
                                  >
                                    {mov.type === 'FACTURA'
                                      ? 'Factura'
                                      : mov.type === 'ABONO'
                                        ? 'Abono'
                                        : mov.type === 'NOTA_CREDITO'
                                          ? 'Nota crédito'
                                          : 'Nota débito'}
                                  </span>
                                </td>

                                <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                                  {mov.reference}
                                </td>

                                <td className="py-2.5 px-3 text-slate-700">
                                  {mov.concept}
                                </td>

                                <td className={`py-2.5 px-3 text-right tabular-nums whitespace-nowrap ${mov.debit > 0 ? 'text-rose-700 font-semibold' : 'text-slate-300'}`}>
                                  {mov.debit > 0
                                    ? `C$ ${mov.debit.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                    : '—'}
                                </td>

                                <td className={`py-2.5 px-3 text-right tabular-nums whitespace-nowrap ${mov.credit > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-300'}`}>
                                  {mov.credit > 0
                                    ? `C$ ${mov.credit.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                    : '—'}
                                </td>

                                <td className="py-2.5 px-3 text-right tabular-nums font-bold text-slate-950 whitespace-nowrap">
                                  C$ {mov.runningBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))
                          )}

                          <tr className="bg-slate-50 font-bold text-slate-950 border-t-2 border-slate-900">
                            <td colSpan={4} className="py-3 px-3 text-xs">
                              Totales del periodo
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-rose-700 whitespace-nowrap">
                              C$ {statementData.periodTotalDebits.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                              C$ {statementData.periodTotalCredits.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums text-slate-950 whitespace-nowrap">
                              C$ {statementData.finalBalance.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* SIGNATURES */}
                <div className="pt-10 grid grid-cols-2 gap-10">
                  <div className="max-w-[220px]">
                    <div className="border-t border-slate-300 pt-2 text-center">
                      <p className="text-xs font-semibold text-slate-700">Elaborado por</p>
                      <p className="text-[11px] text-slate-400">Firma y sello autorizado</p>
                    </div>
                  </div>
                  <div className="max-w-[220px] ml-auto w-full">
                    <div className="border-t border-slate-300 pt-2 text-center">
                      <p className="text-xs font-semibold text-slate-700">Conforme cliente</p>
                      <p className="text-[11px] text-slate-400">Nombre, firma y fecha</p>
                    </div>
                  </div>
                </div>

              </article>
            </div>
          )}

        </div>
      )}

      {/* =========================================================================
          DRAWER LATERAL DERECHO: REGISTRAR ABONO / PAGO (MULTI-FACTURA)
          ========================================================================= */}
      {showAbonoModal && activeInvoice && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[1px] animate-in fade-in duration-150"
          onClick={() => {
            if (!abonoSubmitting) setShowAbonoModal(false);
          }}
        >
          <div
            className="bg-white w-full max-w-2xl h-full border-l border-slate-200 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header fijo */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/90 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <DollarSign size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-slate-900 text-sm truncate">
                    Registrar Abono — {selectedAbonoInvoices.length > 1 ? `${selectedAbonoInvoices.length} facturas` : activeInvoice.number}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Cliente: <strong className="text-slate-700">{activeInvoice.client.name}</strong>
                    {activeInvoice.client.ruc ? ` · ${activeInvoice.client.ruc}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={abonoSubmitting}
                onClick={() => setShowAbonoModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/80 rounded-lg transition cursor-pointer"
                aria-label="Cerrar panel de pago"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitAbono} className="flex-1 flex flex-col min-h-0">
              {/* Cuerpo desplazable */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {abonoError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                      <span className="font-semibold">{abonoError}</span>
                    </div>
                    <button type="button" onClick={() => setAbonoError('')} className="text-rose-600 font-bold cursor-pointer">✕</button>
                  </div>
                )}

                {/* Selector con búsqueda de Factura a Abonar (por nombre de cliente o N° de factura) */}
                <div className="space-y-1.5 relative">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700">
                      Factura a Abonar (buscar por cliente o N° factura):
                    </label>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      {allPendingReceivablesOldestFirst.length} con saldo
                    </span>
                  </div>

                  <div className="relative">
                    <Search
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={abonoInvoiceSearch}
                      onFocus={() => setAbonoInvoiceDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setAbonoInvoiceDropdownOpen(false), 150)}
                      onChange={(e) => {
                        setAbonoInvoiceSearch(e.target.value);
                        setAbonoInvoiceDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setAbonoInvoiceDropdownOpen(false);
                        } else if (e.key === 'Enter' && abonoInvoiceDropdownOpen) {
                          e.preventDefault();
                          if (searchableAbonoInvoices.length > 0) {
                            handleChangePrimaryAbonoInvoice(searchableAbonoInvoices[0].id);
                          }
                        }
                      }}
                      placeholder={`${activeInvoice.number} · ${activeInvoice.client.name} — Buscar otro cliente o N° factura...`}
                      className="w-full pl-9 pr-16 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                      {abonoInvoiceSearch && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setAbonoInvoiceSearch('');
                            setAbonoInvoiceDropdownOpen(true);
                          }}
                          className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                          title="Limpiar búsqueda"
                        >
                          <X size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setAbonoInvoiceDropdownOpen((prev) => !prev)}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                        title="Mostrar facturas pendientes"
                        aria-label="Mostrar lista de facturas pendientes"
                      >
                        {abonoInvoiceDropdownOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                  </div>

                  {abonoInvoiceDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                      {searchableAbonoInvoices.length === 0 ? (
                        <div className="px-3.5 py-5 text-center text-xs text-slate-500">
                          No se encontraron facturas pendientes para "{abonoInvoiceSearch}".
                        </div>
                      ) : (
                        searchableAbonoInvoices.map((inv) => {
                          const bal = getInvoicePendingBalance(inv);
                          const fFecha = String(inv.date || '').slice(0, 10);
                          const isSelected = inv.id === activeInvoice.id;
                          const isOldestForClient =
                            activeClientPendingInvoices[0]?.id === inv.id;

                          return (
                            <button
                              key={inv.id}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleChangePrimaryAbonoInvoice(inv.id)}
                              className={`w-full px-3.5 py-2.5 text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                                isSelected
                                  ? 'bg-emerald-50/80'
                                  : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 text-xs">
                                  <span className="font-bold text-slate-900 whitespace-nowrap">
                                    {inv.number}
                                  </span>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span className="font-semibold text-slate-700 truncate">
                                    {inv.client?.name || 'Cliente sin nombre'}
                                  </span>
                                  {isOldestForClient && (
                                    <span className="text-[10px] font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                                      · Más antigua
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 mt-0.5 tabular-nums">
                                  <span>{fFecha}</span>
                                  {inv.client?.ruc && (
                                    <>
                                      <span className="text-slate-300" aria-hidden="true">·</span>
                                      <span>{inv.client.ruc}</span>
                                    </>
                                  )}
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span>Total C$ {inv.total.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                </div>
                              </div>

                              <div className="text-right shrink-0 flex items-center gap-2">
                                <div className="tabular-nums">
                                  <span className="text-[10px] text-slate-400 block leading-none">Saldo</span>
                                  <span className="text-xs font-bold text-slate-900">
                                    C$ {bal.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </div>
                                {isSelected && <Check size={15} className="text-emerald-600 shrink-0" />}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Resumen de factura(s) seleccionada(s) y distribución */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/90 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Factura principal ({activeInvoice.number}):</span>
                    <strong className="font-mono text-slate-800">Total C$ {activeInvoice.total.toFixed(2)}</strong>
                  </div>

                  {/* Lista detallada de facturas incluidas en el pago */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                    {abonoAllocation.rows.map((row, idx) => (
                      <div
                        key={row.invoice.id}
                        className="bg-white border border-slate-200 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-800">{row.invoice.number}</span>
                            <span className="text-[10px] text-slate-500">
                              {String(row.invoice.date || '').slice(0, 10)}
                            </span>
                            {idx === 0 && (
                              <span className="text-[10px] font-semibold text-emerald-700">· Principal</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 tabular-nums">
                            <span>Saldo: C$ {row.saldoActual.toFixed(2)}</span>
                            <span>→</span>
                            <span className={row.saldoRestante <= 0.01 ? 'text-emerald-700 font-semibold' : 'text-slate-700'}>
                              Queda: C$ {row.saldoRestante.toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right tabular-nums">
                            <div className="text-[10px] text-slate-500">Abono</div>
                            <div className="font-mono font-extrabold text-emerald-700">
                              C$ {row.aplicado.toFixed(2)}
                            </div>
                          </div>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveExtraAbonoInvoice(row.invoice.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                              title="Quitar factura del abono"
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-between text-rose-600 font-bold border-t border-slate-200 pt-2">
                    <span>
                      {selectedAbonoInvoices.length > 1
                        ? `Saldo Pendiente Total (${selectedAbonoInvoices.length} facturas):`
                        : 'Saldo Pendiente Actual:'}
                    </span>
                    <strong className="font-mono text-sm tabular-nums">
                      C$ {abonoAllocation.totalSaldoSeleccionado.toFixed(2)}
                    </strong>
                  </div>
                </div>

                {/* Monto a Abonar */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">Monto a Abonar (C$):</label>
                    <button
                      type="button"
                      onClick={() => setAbonoAmount(abonoAllocation.totalSaldoSeleccionado.toFixed(2))}
                      className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
                    >
                      Cargar saldo total (C$ {abonoAllocation.totalSaldoSeleccionado.toFixed(2)})
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={abonoAmount}
                    onChange={(e) => {
                      setAbonoAmount(e.target.value);
                      if (abonoError) setAbonoError('');
                    }}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* Bloque dinámico cuando el monto supera el saldo -> permite agregar otra factura */}
                {abonoAllocation.excedente > 0.01 && (
                  <div className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${
                    remainingClientPendingInvoices.length > 0
                      ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold flex items-center gap-1.5">
                          <PlusCircle size={14} className={remainingClientPendingInvoices.length > 0 ? 'text-emerald-600' : 'text-amber-600'} />
                          <span>
                            Excedente sin asignar: <strong className="font-mono">C$ {abonoAllocation.excedente.toFixed(2)}</strong>
                          </span>
                        </p>
                        <p className="text-[11px] opacity-85 mt-0.5">
                          {remainingClientPendingInvoices.length > 0
                            ? 'El monto supera el saldo de las facturas seleccionadas. Agregue otra factura para aplicar el excedente.'
                            : 'Este cliente no tiene más facturas pendientes con saldo. Ajuste el monto al máximo pendiente.'}
                        </p>
                      </div>
                    </div>

                    {remainingClientPendingInvoices.length > 0 ? (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <select
                          value={abonoExtraCandidateId}
                          onChange={(e) => setAbonoExtraCandidateId(e.target.value)}
                          className="flex-1 px-2.5 py-2 bg-white border border-emerald-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                        >
                          {remainingClientPendingInvoices.map((inv) => {
                            const bal = getInvoicePendingBalance(inv);
                            return (
                              <option key={inv.id} value={inv.id}>
                                {inv.number} · {String(inv.date || '').slice(0, 10)} · Saldo C$ {bal.toFixed(2)}
                              </option>
                            );
                          })}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAddExtraAbonoInvoice(abonoExtraCandidateId)}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Plus size={14} />
                          <span>Agregar factura</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAbonoAmount(abonoAllocation.totalSaldoSeleccionado.toFixed(2))}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition cursor-pointer"
                      >
                        Ajustar a C$ {abonoAllocation.totalSaldoSeleccionado.toFixed(2)}
                      </button>
                    )}
                  </div>
                )}

                {/* Opción proactiva para sumar otra factura del mismo cliente */}
                {abonoAllocation.excedente <= 0.01 && remainingClientPendingInvoices.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-xs">
                    <span className="text-slate-600">
                      El cliente tiene {remainingClientPendingInvoices.length} factura(s) adicional(es) con saldo.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddExtraAbonoInvoice(remainingClientPendingInvoices[0].id)}
                      className="text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Agregar {remainingClientPendingInvoices[0].number}</span>
                    </button>
                  </div>
                )}

                {/* Método de Pago */}
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Método de Pago:</label>
                  <select
                    value={abonoMethod}
                    onChange={(e) => setAbonoMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                  >
                    <option value="Efectivo">Efectivo</option>
                    <option value="Transferencia">Transferencia Bancaria</option>
                    <option value="Tarjeta">Tarjeta de Débito/Crédito</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                {abonoMethod !== 'Efectivo' && (
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center justify-between">
                      <span>Cuenta Bancaria Destino</span>
                    </label>
                    <select
                      value={abonoBankCode}
                      onChange={(e) => setAbonoBankCode(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                    >
                      <optgroup label="Cuentas Bancarias en Moneda Nacional (NIO)">
                        {availableBankAccounts.filter(b => b.moneda !== 'USD').map((b) => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.nombre} ({b.moneda || 'NIO'})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Cuentas Bancarias en Moneda Extranjera (USD)">
                        {availableBankAccounts.filter(b => b.moneda === 'USD').map((b) => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.nombre} (USD)
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">N° de Recibo Interno:</label>
                    <input
                      type="text"
                      placeholder="Ej: REC-00123"
                      value={abonoReceiptNumber}
                      onChange={(e) => setAbonoReceiptNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">N° de Referencia Bancaria:</label>
                    <input
                      type="text"
                      placeholder="Ej: Transf #9928 / Cheque #450"
                      value={abonoBankReference}
                      onChange={(e) => setAbonoBankReference(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Notas / Observaciones:</label>
                  <input
                    type="text"
                    placeholder="Comentario sobre el abono..."
                    value={abonoNotes}
                    onChange={(e) => setAbonoNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {esCuotaFija && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <ShieldCheck size={14} className="text-emerald-600" />
                      <span>Retenciones Recibidas en el Cobro (Cuota Fija)</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${abonoApplyRetencion2 ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold' : 'bg-white border-slate-200 text-slate-700'}`}>
                        <input
                          type="checkbox"
                          checked={abonoApplyRetencion2}
                          onChange={(e) => setAbonoApplyRetencion2(e.target.checked)}
                          className="rounded text-emerald-600"
                        />
                        <span>2% IR DGI</span>
                      </label>
                      <label className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${abonoApplyRetencion1 ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold' : 'bg-white border-slate-200 text-slate-700'}`}>
                        <input
                          type="checkbox"
                          checked={abonoApplyRetencion1}
                          onChange={(e) => setAbonoApplyRetencion1(e.target.checked)}
                          className="rounded text-emerald-600"
                        />
                        <span>1% IMI Alcaldía</span>
                      </label>
                    </div>
                    {(abonoApplyRetencion1 || abonoApplyRetencion2) && (
                      <div className="space-y-2 pt-1 border-t border-slate-200">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">N° Constancia *</label>
                            <input
                              type="text"
                              placeholder="CR-001-00458"
                              value={abonoRetencionComprobante}
                              onChange={(e) => setAbonoRetencionComprobante(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">Fecha Constancia *</label>
                            <input
                              type="date"
                              value={abonoRetencionFecha}
                              onChange={(e) => setAbonoRetencionFecha(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">RUC Cliente Retenedor *</label>
                          <input
                            type="text"
                            placeholder="J0310000000001"
                            value={abonoRetencionRuc}
                            onChange={(e) => setAbonoRetencionRuc(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                          />
                        </div>
                        <div className="flex justify-between text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 tabular-nums">
                          <span>Neto en Caja / Banco:</span>
                          <span className="font-mono">
                            C$ {Math.max(0, (parseFloat(abonoAmount) || 0) - (abonoApplyRetencion1 ? (parseFloat(abonoAmount) || 0) * 0.01 : 0) - (abonoApplyRetencion2 ? (parseFloat(abonoAmount) || 0) * 0.02 : 0)).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer fijo */}
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-between gap-3 shrink-0">
                <div className="text-xs tabular-nums">
                  <div className="text-slate-500">Total a aplicar</div>
                  <div className="font-mono font-extrabold text-slate-900 text-sm">
                    C$ {Math.min(abonoAllocation.parsedAmount, abonoAllocation.totalSaldoSeleccionado).toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={abonoSubmitting}
                    onClick={() => setShowAbonoModal(false)}
                    className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={abonoSubmitting || abonoAllocation.excedente > 0.01 || abonoAllocation.parsedAmount <= 0}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <Check size={14} />
                    <span>{abonoSubmitting ? 'Aplicando...' : 'Confirmar Abono'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: NOTA DE DÉBITO Y NOTA DE CRÉDITO
          ========================================================================= */}
      {showNoteModal && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/80 rounded-t-2xl">
              <div className="flex items-center gap-2">
                {noteType === 'nota_credito' ? (
                  <MinusCircle className="text-emerald-600" size={18} />
                ) : (
                  <PlusCircle className="text-amber-600" size={18} />
                )}
                <h3 className="font-extrabold text-slate-800 text-sm">
                  {noteType === 'nota_credito' ? 'Emitir Nota de Crédito' : 'Emitir Nota de Débito'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNoteModal(false)}
                className="p-1 text-slate-400 hover:bg-slate-200 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitNote} className="p-5 space-y-4 text-xs">
              {noteError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{noteError}</span>
                  </div>
                  <button type="button" onClick={() => setNoteError('')} className="text-rose-600 font-bold cursor-pointer">✕</button>
                </div>
              )}
              
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Seleccionar Factura Afectada:</label>
                <select
                  value={noteTargetInvoice?.id || ''}
                  onChange={(e) => {
                    const found = invoices.find(i => i.id === e.target.value);
                    setNoteTargetInvoice(found || null);
                  }}
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="">-- Seleccione una factura del cliente --</option>
                  {invoices.filter(i => i.status === 'completada').map(i => (
                    <option key={i.id} value={i.id}>
                      {i.number} - {i.client.name} (Total: C$ {i.total.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">N° Documento / Referencia:</label>
                <input
                  type="text"
                  required
                  value={noteReference}
                  onChange={(e) => setNoteReference(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  {noteType === 'nota_credito' ? 'Monto a Favor (Reduce Deuda) C$:' : 'Monto Recargo (Aumenta Deuda) C$:'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={noteAmount}
                  onChange={(e) => setNoteAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Concepto / Motivo:</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Devolución de mercadería / Descuento por volumen"
                  value={noteConcept}
                  onChange={(e) => setNoteConcept(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-150">
                <button
                  type="button"
                  onClick={() => setShowNoteModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs ${
                    noteType === 'nota_credito' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <Check size={14} />
                  <span>Aplicar {noteType === 'nota_credito' ? 'Nota de Crédito' : 'Nota de Débito'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 3: REMINDER / RECORDATORIO WHATSAPP MODAL
          ========================================================================= */}
      {showReminderModal && reminderInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/80 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <MessageSquare className="text-emerald-600" size={18} />
                <h3 className="font-extrabold text-slate-800 text-sm">Enviar Recordatorio de Cobro</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="p-1 text-slate-400 hover:bg-slate-200 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-emerald-900 space-y-1">
                <span className="font-bold block">Cliente: {reminderInvoice.client.name}</span>
                <span className="block font-mono">Teléfono: {reminderInvoice.client.phone || 'No provisto'}</span>
                <span className="block font-mono">Factura: {reminderInvoice.number}</span>
                <span className="block font-mono font-bold text-rose-600">
                  Saldo: C$ {Math.max(0, reminderInvoice.total - getInvoiceNetPaid(reminderInvoice)).toFixed(2)}
                </span>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mensaje Preformateado:</label>
                <textarea
                  readOnly
                  rows={5}
                  value={`Estimado(a) ${reminderInvoice.client.name},\n\nLe saludamos cordialmente. Le recordamos que la Factura N° ${reminderInvoice.number} mantiene un saldo pendiente de C$ ${Math.max(0, reminderInvoice.total - getInvoiceNetPaid(reminderInvoice)).toFixed(2)}.\n\nAgradecemos su atención para efectuar el pago correspondiente.\n\nSaludos cordiales.`}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-sans text-slate-800 focus:outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-150">
                <button
                  type="button"
                  onClick={() => setShowReminderModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  Cerrar
                </button>
                <a
                  href={`https://wa.me/${(reminderInvoice.client.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Estimado(a) ${reminderInvoice.client.name}, le recordamos que la Factura N° ${reminderInvoice.number} tiene un saldo pendiente de C$ ${Math.max(0, reminderInvoice.total - getInvoiceNetPaid(reminderInvoice)).toFixed(2)}.`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <Send size={14} />
                  <span>Enviar por WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 4: VIEW SALE DETAILS MODAL
          ========================================================================= */}
      {showDetailModal && detailInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/80 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <Receipt className="text-blue-600" size={18} />
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm">Detalle de la Venta: {detailInvoice.number}</h3>
                  <span className="text-[10px] text-slate-400 font-mono">Emisión: {new Date(detailInvoice.date).toLocaleString()}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setShowDetailModal(false); setDetailInvoice(null); }}
                className="p-1 text-slate-400 hover:bg-slate-200 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                <div>
                  <span className="text-[9.5px] text-slate-400 font-bold uppercase block font-mono">Cliente:</span>
                  <span className="font-bold text-slate-800 block">{detailInvoice.client.name}</span>
                  <span className="text-[10px] text-slate-500 font-mono">RUC/ID: {detailInvoice.client.ruc}</span>
                </div>
                <div>
                  <span className="text-[9.5px] text-slate-400 font-bold uppercase block font-mono">Condición:</span>
                  <span className="font-bold text-blue-600 block">{detailInvoice.paymentTerm || 'Crédito'}</span>
                  <span className="text-[10px] text-slate-500 font-mono">Vendedor: {detailInvoice.sellerName || 'Caja Principal'}</span>
                </div>
              </div>

              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Productos Vendidos</span>
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                  {detailInvoice.items.map((item, idx) => {
                    const itemSubtotal = item.subtotal ?? ((item.quantity || 1) * (item.unitPrice || item.price || 0));
                    return (
                      <div key={idx} className="p-2.5 flex items-center justify-between text-xs hover:bg-slate-50">
                        <div>
                          <span className="font-bold text-slate-800 block">{item.productName || item.product?.name || item.name || 'Producto'}</span>
                          <span className="text-[10px] text-slate-400 font-mono">{item.quantity || 1} x C$ {(item.unitPrice || item.price || 0).toFixed(2)}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-800">C$ {(itemSubtotal || 0).toFixed(2)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-blue-50/50 p-3 rounded-xl border border-blue-150 space-y-1.5">
                <div className="flex justify-between font-semibold text-slate-700">
                  <span>Monto Total de la Venta:</span>
                  <span className="font-mono font-bold">C$ {(detailInvoice.total || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Abonos & Pagos Registrados:</span>
                  <span className="font-mono font-bold">
                    C$ {((detailInvoice.amountPaid || 0) + (detailInvoice.payments?.reduce((s, p) => s + (p.type === 'nota_debito' ? -p.amount : p.amount), 0) || 0)).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-blue-700 font-extrabold text-sm border-t border-blue-200/80 pt-1.5 mt-1">
                  <span>Saldo Actual Pendiente:</span>
                  <span className="font-mono">
                    C$ {((detailInvoice.total || 0) - (detailInvoice.amountPaid || 0) - (detailInvoice.payments?.reduce((s, p) => s + (p.type === 'nota_debito' ? -p.amount : p.amount), 0) || 0)).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between rounded-b-2xl">
              {canCobrar ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowDetailModal(false);
                    handleOpenAbono(detailInvoice);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                >
                  <Plus size={14} />
                  <span>Registrar Abono</span>
                </button>
              ) : <div />}

              <button
                type="button"
                onClick={() => { setShowDetailModal(false); setDetailInvoice(null); }}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
