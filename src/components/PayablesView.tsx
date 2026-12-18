import React, { useState, useMemo, useEffect } from 'react';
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
  Truck,
  Building2,
  PackageCheck,
  Landmark
} from 'lucide-react';
import { accountingEngine } from '../services/accountingEngine';
import { Purchase, PaymentHistoryItem, Supplier } from '../types';
import { formatMoney } from '../utils/formatters';
import { hoyLocal } from '../utils/dateUtils';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { getOperationalBankAccounts } from '../utils/systemOptions';
import { isCreditPurchase, isContadoPorPagar } from '../utils/supplierCreditValidation';

interface PayablesViewProps {
  purchases: Purchase[];
  suppliers?: Supplier[];
  onUpdatePurchase: (updatedPurchase: Purchase) => Promise<void> | void;
  onNavigateToPurchases?: () => void;
}

export default function PayablesView({
  purchases,
  suppliers = [],
  onUpdatePurchase,
  onNavigateToPurchases
}: PayablesViewProps) {
  const { can, canAny } = useUserPermissions();
  const canPagar = can('cuentas_por_pagar.pagar');
  const canCrearCompra = can('compras.crear');
  const canExportar = canAny(['reportes.exportar', 'cuentas_por_pagar.pagar']);
  
  // Three main tabs: 'resumen' | 'proveedores' | 'estado_cuenta'
  const [activeTab, setActiveTab] = useState<'resumen' | 'proveedores' | 'estado_cuenta'>('resumen');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? null : prev)), 4500);
  };

  // Search & Supplier filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplierRuc, setSelectedSupplierRuc] = useState<string>('Todos');

  // Modal states
  // 1. Abono / Payment Modal
  const [activePurchase, setActivePurchase] = useState<Purchase | null>(null);
  const [showAbonoModal, setShowAbonoModal] = useState(false);
  const [abonoAmount, setAbonoAmount] = useState('');
  const [abonoMethod, setAbonoMethod] = useState<'Efectivo' | 'Tarjeta' | 'Transferencia' | 'Cheque' | 'Abono'>('Transferencia');
  const [abonoReference, setAbonoReference] = useState('');
  const [abonoNotes, setAbonoNotes] = useState('');
  const [abonoBankCode, setAbonoBankCode] = useState<string>('');
  const [abonoError, setAbonoError] = useState<string>('');
  const [noteError, setNoteError] = useState<string>('');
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
  const [noteTargetPurchase, setNoteTargetPurchase] = useState<Purchase | null>(null);
  const [noteAmount, setNoteAmount] = useState('');
  const [noteConcept, setNoteConcept] = useState('Devolución a proveedor / Descuento acordado');
  const [noteReference, setNoteReference] = useState('');

  // 3. Reminder / Contact Modal with Supplier
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactPurchase, setContactPurchase] = useState<Purchase | null>(null);

  // 4. Payment History Modal
  const [historyPurchase, setHistoryPurchase] = useState<Purchase | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // 5. Purchase Items Detail Modal
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Alert Filter for 'resumen' tab
  const [alertFilter, setAlertFilter] = useState<'todas' | 'vencidas' | 'por_vencer_7' | 'por_vencer_15'>('todas');

  // Statement of Account state for 'estado_cuenta' tab
  const [statementSupplierRuc, setStatementSupplierRuc] = useState<string>(suppliers[0]?.ruc || '');
  const [statementPeriodPreset, setStatementPeriodPreset] = useState<'mes_actual' | 'mes_anterior' | '30_dias' | 'ano_actual' | 'personalizado'>('ano_actual');
  const [statementDateFrom, setStatementDateFrom] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 6);
    return d.toISOString().split('T')[0];
  });
  const [statementDateTo, setStatementDateTo] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });

  // Supplier filter & sub-modules for 'proveedores' tab
  const [supplierStatusFilter, setSupplierStatusFilter] = useState<'todos' | 'con_deuda' | 'al_dia'>('todos');
  const [activeSupplierDetailRuc, setActiveSupplierDetailRuc] = useState<string | null>(null);
  const [proveedoresSubTab, setProveedoresSubTab] = useState<'facturas_pendientes' | 'detalle_pagos'>('facturas_pendientes');
  const [pendingInvoiceFilter, setPendingInvoiceFilter] = useState<'todas' | 'vencidas' | 'por_vencer_7' | 'vigentes'>('todas');
  const [pendingInvoiceSearch, setPendingInvoiceSearch] = useState('');
  const [paymentDetailSearch, setPaymentDetailSearch] = useState('');
  const [paymentDetailTypeFilter, setPaymentDetailTypeFilter] = useState<'todos' | 'abono' | 'nota_credito' | 'nota_debito'>('todos');
  const [paymentDetailMethodFilter, setPaymentDetailMethodFilter] = useState<string>('todos');
  const [paymentDetailSort, setPaymentDetailSort] = useState<'recientes' | 'antiguos' | 'mayor_monto'>('recientes');

  // Filter for active credit accounts payable
  const payables = useMemo(() => {
    return purchases.filter(p => {
      if (p.status === 'anulada') return false;
      const totalPaid = p.payments?.reduce((sum, pay) => {
        if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
        return sum + pay.amount;
      }, 0) || 0;
      const balance = p.total - totalPaid;
      
      const isCredit = isCreditPurchase(p);
      return isCredit && balance > 0.05;
    });
  }, [purchases]);

  // Comprehensive credit suppliers list
  const suppliersList = useMemo(() => {
    const map = new Map<string, { ruc: string; name: string; supplierObj?: Supplier }>();
    
    suppliers.forEach(s => {
      map.set(s.ruc, { ruc: s.ruc, name: s.name, supplierObj: s });
    });

    purchases.forEach(p => {
      if (!isCreditPurchase(p)) return;
      const ruc = String(p?.supplier?.ruc || '');
      if (ruc && !map.has(ruc)) {
        map.set(ruc, { ruc, name: String(p?.supplier?.name || 'Proveedor'), supplierObj: p.supplier });
      }
    });

    return Array.from(map.values());
  }, [suppliers, purchases]);

  // Aggregate stats per supplier portfolio
  const supplierSummaries = useMemo(() => {
    const summaryMap = new Map<string, {
      supplierName: string;
      ruc: string;
      phone: string;
      email: string;
      totalDebt: number;
      purchasesCount: number;
      oldestDate: string;
      supplierObj?: Supplier;
    }>();

    // Initialize with all suppliers
    suppliers.forEach(s => {
      summaryMap.set(s.ruc, {
        supplierName: s.name,
        ruc: s.ruc,
        phone: s.phone || 'Sin teléfono',
        email: s.email || 'Sin correo',
        totalDebt: 0,
        purchasesCount: 0,
        oldestDate: '',
        supplierObj: s
      });
    });

    // Populate debt from purchases
    purchases.forEach(p => {
      if (p.status === 'anulada') return;
      const isCredit = isCreditPurchase(p);
      if (!isCredit) return;

      const totalPaid = p.payments?.reduce((sum, pay) => {
        if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
        return sum + pay.amount;
      }, 0) || 0;
      const balance = p.total - totalPaid;

      if (balance <= 0.05) return;

      const key = p.supplier.ruc;

      if (!summaryMap.has(key)) {
        summaryMap.set(key, {
          supplierName: p.supplier.name,
          ruc: p.supplier.ruc,
          phone: p.supplier.phone || '',
          email: p.supplier.email || '',
          totalDebt: balance,
          purchasesCount: 1,
          oldestDate: p.date,
          supplierObj: p.supplier
        });
      } else {
        const item = summaryMap.get(key)!;
        item.totalDebt += balance;
        item.purchasesCount += 1;
        if (!item.oldestDate || new Date(p.date) < new Date(item.oldestDate)) {
          item.oldestDate = p.date;
        }
      }
    });

    return Array.from(summaryMap.values());
  }, [suppliers, purchases]);

  // Global Portfolio metrics for Payables
  const portfolioMetrics = useMemo(() => {
    let totalPortfolio = 0;
    let totalPaidSoFar = 0;
    let totalCreditPurchasesValue = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    let upcoming7DaysCount = 0;
    let upcoming7DaysAmount = 0;
    let upcoming15DaysCount = 0;
    let upcoming15DaysAmount = 0;

    const now = new Date();

    purchases.forEach(p => {
      if (p.status === 'anulada') return;
      const isCredit = isCreditPurchase(p);
      if (!isCredit) return;

      const paid = p.payments?.reduce((sum, pay) => {
        if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
        return sum + pay.amount;
      }, 0) || 0;
      const balance = p.total - paid;

      totalPaidSoFar += paid;
      totalCreditPurchasesValue += p.total;

      if (balance > 0.05) {
        totalPortfolio += balance;

        const createdDate = new Date(p.date);
        const expiration = p.expirationDate ? new Date(p.expirationDate) : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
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
      paid: totalPaidSoFar,
      totalCreditPurchasesValue,
      overdueCount,
      overdueAmount,
      upcoming7DaysCount,
      upcoming7DaysAmount,
      upcoming15DaysCount,
      upcoming15DaysAmount
    };
  }, [purchases]);

  // Purchases for Expiration Alerts
  const alertPurchases = useMemo(() => {
    const now = new Date();

    return payables.map(p => {
      const totalPaid = p.payments?.reduce((sum, pay) => {
        if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
        return sum + pay.amount;
      }, 0) || 0;
      const balance = p.total - totalPaid;

      const createdDate = new Date(p.date);
      const expiration = p.expirationDate ? new Date(p.expirationDate) : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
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
        purchase: p,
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
  }, [payables, alertFilter]);

  // Suppliers list for 'proveedores' tab
  const filteredSuppliersForTab = useMemo(() => {
    return supplierSummaries.filter(ss => {
      // Filter by search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = ss.supplierName.toLowerCase().includes(q);
        const matchesRuc = ss.ruc.toLowerCase().includes(q);
        const matchesPhone = ss.phone.toLowerCase().includes(q);
        if (!matchesName && !matchesRuc && !matchesPhone) return false;
      }

      // Filter by debt status
      if (supplierStatusFilter === 'con_deuda') return ss.totalDebt > 0;
      if (supplierStatusFilter === 'al_dia') return ss.totalDebt <= 0;

      return true;
    });
  }, [supplierSummaries, searchQuery, supplierStatusFilter]);

  // Selected supplier detail for 'proveedores' tab
  const activeSupplierDetail = useMemo(() => {
    if (!activeSupplierDetailRuc) return null;
    return supplierSummaries.find(s => s.ruc === activeSupplierDetailRuc) || null;
  }, [activeSupplierDetailRuc, supplierSummaries]);

  // Purchases for active supplier detail in 'proveedores' tab
  const activeSupplierPurchases = useMemo(() => {
    if (!activeSupplierDetailRuc) return [];
    return purchases.filter(p => 
      p.status !== 'anulada' &&
      p.supplier.ruc === activeSupplierDetailRuc && 
      isCreditPurchase(p)
    );
  }, [purchases, activeSupplierDetailRuc]);

  // Sub-module 1: Facturas Pendientes (scoped to selected supplier or all suppliers)
  const scopedPendingInvoices = useMemo(() => {
    const now = new Date();
    return purchases
      .filter(p => {
        if (p.status === 'anulada') return false;
        if (activeSupplierDetailRuc && p.supplier.ruc !== activeSupplierDetailRuc) return false;
        const isCredit = isCreditPurchase(p);
        if (!isCredit) return false;
        const paid = p.payments?.reduce((sum, pay) => {
          if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
          return sum + pay.amount;
        }, 0) || 0;
        return (p.total - paid) > 0.05;
      })
      .map(p => {
        const totalPaid = p.payments?.reduce((sum, pay) => {
          if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
          return sum + pay.amount;
        }, 0) || 0;
        const balance = Math.max(0, p.total - totalPaid);
        const createdDate = new Date(p.date);
        const expiration = p.expirationDate
          ? new Date(p.expirationDate)
          : new Date(createdDate.getTime() + 30 * 24 * 60 * 60 * 1000);
        const diffDays = Math.ceil((expiration.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        const status: 'vencida' | 'por_vencer_7' | 'vigente' =
          diffDays < 0 ? 'vencida' : diffDays <= 7 ? 'por_vencer_7' : 'vigente';

        return {
          purchase: p,
          totalPaid,
          balance,
          expiration,
          diffDays,
          status,
          paymentsCount: p.payments?.length || 0
        };
      })
      .sort((a, b) => a.diffDays - b.diffDays);
  }, [purchases, activeSupplierDetailRuc]);

  const filteredPendingInvoices = useMemo(() => {
    return scopedPendingInvoices.filter(item => {
      if (pendingInvoiceFilter === 'vencidas' && item.status !== 'vencida') return false;
      if (pendingInvoiceFilter === 'por_vencer_7' && item.status !== 'por_vencer_7') return false;
      if (pendingInvoiceFilter === 'vigentes' && item.status === 'vencida') return false;

      if (pendingInvoiceSearch.trim()) {
        const q = pendingInvoiceSearch.toLowerCase();
        const matchesNumber = String(item.purchase?.number ?? (item.purchase as any)?.invoiceNumber ?? '').toLowerCase().includes(q);
        const matchesSupplier = String(item.purchase?.supplier?.name || '').toLowerCase().includes(q);
        const matchesRuc = String(item.purchase?.supplier?.ruc || '').toLowerCase().includes(q);
        if (!matchesNumber && !matchesSupplier && !matchesRuc) return false;
      }
      return true;
    });
  }, [scopedPendingInvoices, pendingInvoiceFilter, pendingInvoiceSearch]);

  const pendingInvoicesSummary = useMemo(() => {
    let totalVencido = 0;
    let totalVigente = 0;
    let totalAbonado = 0;
    let totalPendiente = 0;
    let countVencidas = 0;

    scopedPendingInvoices.forEach(item => {
      totalAbonado += item.totalPaid;
      totalPendiente += item.balance;
      if (item.status === 'vencida') {
        totalVencido += item.balance;
        countVencidas++;
      } else {
        totalVigente += item.balance;
      }
    });

    return {
      count: scopedPendingInvoices.length,
      countVencidas,
      totalVencido,
      totalVigente,
      totalAbonado,
      totalPendiente
    };
  }, [scopedPendingInvoices]);

  // Sub-module 2: Detalle de Pagos (all payments & credit/debit notes in scope, including fully paid purchases)
  const scopedPaymentDetails = useMemo(() => {
    interface FlattenedPaymentDetail {
      id: string;
      date: string;
      purchase: Purchase;
      purchaseNumber: string;
      supplierName: string;
      supplierRuc: string;
      movementType: 'abono' | 'nota_credito' | 'nota_debito';
      paymentMethod: string;
      origenFondos?: 'CAJA' | 'BANCO';
      bankAccountName?: string;
      reference: string;
      notes: string;
      amount: number;
    }

    const items: FlattenedPaymentDetail[] = [];

    purchases.forEach(p => {
      if (p.status === 'anulada') return;
      if (!isCreditPurchase(p)) return;
      if (activeSupplierDetailRuc && p.supplier.ruc !== activeSupplierDetailRuc) return;
      const payments = p.payments || [];
      payments.forEach((pay: any, idx: number) => {
        const isND = pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito';
        const isNC = pay.type === 'nota_credito' || pay.paymentMethod === 'Nota de Crédito';
        const movementType: 'abono' | 'nota_credito' | 'nota_debito' = isND
          ? 'nota_debito'
          : isNC
          ? 'nota_credito'
          : 'abono';

        items.push({
          id: pay.id || `${p.id}-pay-${idx}`,
          date: pay.date || p.date,
          purchase: p,
          purchaseNumber: p.number,
          supplierName: p.supplier.name,
          supplierRuc: p.supplier.ruc,
          movementType,
          paymentMethod: pay.paymentMethod || (movementType === 'nota_credito' ? 'Nota de Crédito' : movementType === 'nota_debito' ? 'Nota de Débito' : 'Pago'),
          origenFondos: pay.origenFondos,
          bankAccountName: pay.bankAccountName,
          reference: pay.reference || '',
          notes: pay.notes || '',
          amount: Number(pay.amount) || 0
        });
      });
    });

    return items;
  }, [purchases, activeSupplierDetailRuc]);

  const filteredPaymentDetails = useMemo(() => {
    const filtered = scopedPaymentDetails.filter(item => {
      if (paymentDetailTypeFilter !== 'todos' && item.movementType !== paymentDetailTypeFilter) {
        return false;
      }

      if (paymentDetailMethodFilter !== 'todos') {
        if (paymentDetailMethodFilter === 'CAJA') {
          const isCash = item.origenFondos === 'CAJA' || item.paymentMethod === 'Efectivo';
          if (!isCash) return false;
        } else if (paymentDetailMethodFilter === 'BANCO') {
          const isBank = item.origenFondos === 'BANCO' || ['Transferencia', 'Tarjeta', 'Cheque'].includes(item.paymentMethod);
          if (!isBank) return false;
        } else if (item.paymentMethod !== paymentDetailMethodFilter) {
          return false;
        }
      }

      if (paymentDetailSearch.trim()) {
        const q = paymentDetailSearch.toLowerCase();
        const matchesNumber = item.purchaseNumber.toLowerCase().includes(q);
        const matchesSupplier = item.supplierName.toLowerCase().includes(q);
        const matchesRuc = item.supplierRuc.toLowerCase().includes(q);
        const matchesRef = item.reference.toLowerCase().includes(q);
        const matchesNotes = item.notes.toLowerCase().includes(q);
        if (!matchesNumber && !matchesSupplier && !matchesRuc && !matchesRef && !matchesNotes) {
          return false;
        }
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (paymentDetailSort === 'mayor_monto') return b.amount - a.amount;
      const tA = new Date(a.date).getTime();
      const tB = new Date(b.date).getTime();
      return paymentDetailSort === 'antiguos' ? tA - tB : tB - tA;
    });
  }, [scopedPaymentDetails, paymentDetailTypeFilter, paymentDetailMethodFilter, paymentDetailSearch, paymentDetailSort]);

  const paymentDetailsSummary = useMemo(() => {
    let totalAbonos = 0;
    let totalNotasCredito = 0;
    let totalNotasDebito = 0;

    scopedPaymentDetails.forEach(item => {
      if (item.movementType === 'nota_credito') totalNotasCredito += item.amount;
      else if (item.movementType === 'nota_debito') totalNotasDebito += item.amount;
      else totalAbonos += item.amount;
    });

    return {
      totalAbonos,
      totalNotasCredito,
      totalNotasDebito,
      count: scopedPaymentDetails.length
    };
  }, [scopedPaymentDetails]);

  // Statement of Account Movements computation for Suppliers
  const statementData = useMemo(() => {
    if (!statementSupplierRuc) return null;

    const supplierObj = suppliers.find(s => s.ruc === statementSupplierRuc) || 
                        purchases.find(p => p.supplier.ruc === statementSupplierRuc)?.supplier || {
                          name: 'Proveedor Seleccionado',
                          ruc: statementSupplierRuc,
                          phone: 'N/A',
                          email: 'N/A',
                          address: 'N/A'
                        };

    // Calculate dates based on preset
    let dateFrom = statementDateFrom;
    let dateTo = statementDateTo;

    const now = new Date();
    if (statementPeriodPreset === 'mes_actual') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    } else if (statementPeriodPreset === 'mes_anterior') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = end.toISOString().split('T')[0];
    } else if (statementPeriodPreset === '30_dias') {
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    } else if (statementPeriodPreset === 'ano_actual') {
      const start = new Date(now.getFullYear(), 0, 1);
      dateFrom = start.toISOString().split('T')[0];
      dateTo = now.toISOString().split('T')[0];
    }

    // Filter purchases for supplier (exclude voided)
    const supplierPurchases = purchases.filter(p => p.status !== 'anulada' && p.supplier.ruc === statementSupplierRuc);

    // Build chronological items list
    interface StatementMovement {
      id: string;
      date: string;
      type: 'COMPRA' | 'PAGO' | 'NOTA_CREDITO' | 'NOTA_DEBITO';
      reference: string;
      concept: string;
      debit: number;  // Increases debt to supplier (Purchase / Debit Note)
      credit: number; // Decreases debt to supplier (Payment / Credit Note)
    }

    const movements: StatementMovement[] = [];

    supplierPurchases.forEach(p => {
      // Compras de contado pendientes ("por_pagar") se gestionan en Historial de Compras, no en Proveedores/CxP
      if (isContadoPorPagar(p)) return;
      // 1. Initial Credit Purchase
      const isCredit = isCreditPurchase(p);
      if (isCredit) {
        movements.push({
          id: `pur-${p.id}`,
          date: p.date,
          type: 'COMPRA',
          reference: p.number,
          concept: `Compra a Crédito (${p.items?.length || 0} ítems)`,
          debit: p.total,
          credit: 0
        });
      } else {
        // Cash purchase
        movements.push({
          id: `pur-${p.id}`,
          date: p.date,
          type: 'COMPRA',
          reference: p.number,
          concept: `Compra al Contado (${p.items?.length || 0} ítems)`,
          debit: p.total,
          credit: p.total
        });
      }

      // 2. Payments & Adjustments recorded in purchase.payments
      if (p.payments && p.payments.length > 0) {
        p.payments.forEach(pay => {
          let movType: 'PAGO' | 'NOTA_CREDITO' | 'NOTA_DEBITO' = 'PAGO';
          let deb = 0;
          let cred = pay.amount;

          if (pay.type === 'nota_credito' || pay.paymentMethod === 'Nota de Crédito') {
            movType = 'NOTA_CREDITO';
            cred = pay.amount;
          } else if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') {
            movType = 'NOTA_DEBITO';
            deb = pay.amount;
            cred = 0;
          }

          movements.push({
            id: pay.id,
            date: pay.date,
            type: movType,
            reference: pay.reference || p.number,
            concept: pay.notes || (movType === 'NOTA_CREDITO' ? 'Nota de Crédito otorgada por proveedor' : movType === 'NOTA_DEBITO' ? 'Nota de Débito / Recargo por flete o mora' : `Desembolso / Pago (${pay.paymentMethod})`),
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
      supplierObj,
      dateFrom,
      dateTo,
      initialBalance,
      periodTotalDebits,
      periodTotalCredits,
      finalBalance,
      periodMovements
    };
  }, [statementSupplierRuc, statementPeriodPreset, statementDateFrom, statementDateTo, purchases, suppliers]);

  // Handlers
  const handleOpenAbono = (p: Purchase) => {
    if (!canPagar) {
      showToast('No tiene permiso para registrar pagos o abonos a proveedores.');
      return;
    }
    const paid = p.payments?.reduce((sum, pay) => {
      if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
      return sum + pay.amount;
    }, 0) || 0;
    const balance = p.total - paid;

    setActivePurchase(p);
    setAbonoAmount(balance > 0 ? balance.toFixed(2) : '0.00');
    setAbonoMethod('Transferencia');
    setAbonoReference('');
    setAbonoNotes('');
    setAbonoError('');
    setShowAbonoModal(true);
  };

  const handleSubmitAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPagar) {
      setAbonoError('No tiene permiso para registrar pagos o abonos a proveedores.');
      return;
    }
    if (!activePurchase) return;
    setAbonoError('');

    const fechaPago = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaPago)) {
      setAbonoError(`Operación bloqueada: El período contable actual (${fechaPago.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    const amount = parseFloat(abonoAmount);
    if (isNaN(amount) || amount <= 0) {
      setAbonoError('Por favor ingrese un monto válido de desembolso.');
      return;
    }

    const paid = activePurchase.payments?.reduce((sum, pay) => {
      if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
      return sum + pay.amount;
    }, 0) || 0;
    const balance = activePurchase.total - paid;

    if (amount > balance + 0.01) {
      setAbonoError(`El monto del pago (C$ ${formatMoney(amount)}) supera el saldo pendiente (C$ ${formatMoney(balance)}).`);
      return;
    }

    const isCashAbono = abonoMethod === 'Efectivo';
    const origenFondosAbono: 'CAJA' | 'BANCO' = isCashAbono ? 'CAJA' : 'BANCO';
    const bankCodeAbono = !isCashAbono ? (abonoBankCode || availableBankAccounts[0]?.codigo || undefined) : undefined;
    const balCheck = accountingEngine.verificarSaldoDisponible(origenFondosAbono, amount, bankCodeAbono);
    if (!balCheck.disponible) {
      setAbonoError(balCheck.error || `Saldo insuficiente en ${origenFondosAbono === 'CAJA' ? 'Caja' : 'Banco'} para efectuar este desembolso.`);
      return;
    }

    const newPayment: PaymentHistoryItem = {
      id: `pay-pur-${Date.now()}`,
      date: new Date().toISOString(),
      amount,
      type: 'abono',
      paymentMethod: abonoMethod,
      origenFondos: origenFondosAbono,
      reference: abonoReference,
      notes: abonoNotes || 'Pago a proveedor por compra',
      bankAccountCodigo: !isCashAbono ? bankCodeAbono : undefined,
      bankAccountName: !isCashAbono ? (availableBankAccounts.find(b => b.codigo === bankCodeAbono)?.nombre || 'Banco') : undefined
    } as any;

    const currentPayments = activePurchase.payments || [];
    const updatedPayments = [...currentPayments, newPayment];
    const newTotalPaid = updatedPayments.reduce((sum, pay) => {
      if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
      return sum + pay.amount;
    }, 0);
    const newBalance = activePurchase.total - newTotalPaid;

    let newPaymentStatus = activePurchase.paymentStatus;
    if (newBalance <= 0.05) {
      newPaymentStatus = 'pagado';
    }

    const updatedPurchase: Purchase = {
      ...activePurchase,
      paymentStatus: newPaymentStatus,
      payments: updatedPayments
    };

    try {
      await onUpdatePurchase(updatedPurchase);
      setShowAbonoModal(false);
      setActivePurchase(null);
    } catch (err: any) {
      setAbonoError(err?.message || 'No se puede registrar el pago al proveedor.');
    }
  };

  // Emit Credit Note / Debit Note for Supplier
  const handleOpenNoteModal = (type: 'nota_credito' | 'nota_debito', pur?: Purchase) => {
    if (!canPagar) {
      showToast('No tiene permiso para emitir notas de crédito o débito a proveedores.');
      return;
    }
    setNoteType(type);
    setNoteTargetPurchase(pur || null);
    setNoteAmount('');
    setNoteConcept(type === 'nota_credito' ? 'Devolución de productos a proveedor / Descuento otorgado' : 'Recargo por flete / Ajuste de precio o morosidad');
    setNoteReference(type === 'nota_credito' ? `NC-PROV-${Date.now().toString().slice(-4)}` : `ND-PROV-${Date.now().toString().slice(-4)}`);
    setNoteError('');
    setShowNoteModal(true);
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPagar) {
      setNoteError('No tiene permiso para emitir notas de ajuste a proveedores.');
      return;
    }
    setNoteError('');
    if (!noteTargetPurchase) {
      setNoteError('Debe seleccionar una orden de compra para aplicar la nota.');
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setNoteError(`Operación bloqueada: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    const amount = parseFloat(noteAmount);
    if (isNaN(amount) || amount <= 0) {
      setNoteError('Por favor ingrese un monto válido.');
      return;
    }

    const newAdjustment: PaymentHistoryItem = {
      id: `adj-pur-${Date.now()}`,
      date: new Date().toISOString(),
      amount,
      type: noteType,
      paymentMethod: noteType === 'nota_credito' ? 'Nota de Crédito' : 'Nota de Débito',
      reference: noteReference,
      notes: noteConcept
    };

    const currentPayments = noteTargetPurchase.payments || [];
    const updatedPayments = [...currentPayments, newAdjustment];

    const netPaid = updatedPayments.reduce((sum, pay) => {
      if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - pay.amount;
      return sum + pay.amount;
    }, 0);

    const newBalance = noteTargetPurchase.total - netPaid;
    let newStatus = noteTargetPurchase.paymentStatus;
    if (newBalance <= 0.05) {
      newStatus = 'pagado';
    } else if (newStatus === 'pagado' && newBalance > 0.05) {
      newStatus = 'pendiente';
    }

    const updatedPurchase: Purchase = {
      ...noteTargetPurchase,
      paymentStatus: newStatus,
      payments: updatedPayments
    };

    try {
      await onUpdatePurchase(updatedPurchase);
      setShowNoteModal(false);
      setNoteTargetPurchase(null);
    } catch (err: any) {
      setNoteError(err?.message || 'No se puede registrar la nota en la compra.');
    }
  };

  return (
    <div className="space-y-2.5 flex-1 flex flex-col">
      {/* 1. PRINCIPAL SUBTABS NAVIGATION */}
      <div className="bg-slate-200/85 border border-slate-300/90 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 select-none rounded-xl shadow-2xs print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          
          {/* TAB 1: RESUMEN & ALERTAS */}
          <button
            type="button"
            onClick={() => setActiveTab('resumen')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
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

          {/* TAB 2: PROVEEDORES & PAGOS */}
          <button
            type="button"
            onClick={() => setActiveTab('proveedores')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
              activeTab === 'proveedores'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <Truck size={14} className={activeTab === 'proveedores' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Proveedores & Pagos</span>
            <span className="font-mono tabular-nums text-[11px] text-blue-700 font-bold">
              ({supplierSummaries.length})
            </span>
          </button>

          {/* TAB 3: ESTADO DE CUENTA OFICIAL */}
          <button
            type="button"
            onClick={() => setActiveTab('estado_cuenta')}
            className={`py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
              activeTab === 'estado_cuenta'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <FileText size={14} className={activeTab === 'estado_cuenta' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Estado de Cuenta Oficial</span>
          </button>

        </div>

        {onNavigateToPurchases && canCrearCompra && (
          <button
            type="button"
            onClick={onNavigateToPurchases}
            className="py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
            title="Ir al módulo de compras para registrar nueva compra"
          >
            <PackageCheck size={13} />
            <span>+ Registrar Compra</span>
          </button>
        )}
      </div>

      {toastMsg && (
        <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-rose-700 text-xs font-bold shadow-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0 text-rose-500" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {/* =========================================================================
          TAB 1: RESUMEN & ALERTAS DE COMPRAS POR PAGAR (VENCIMIENTOS)
          ========================================================================= */}
      {activeTab === 'resumen' && (
        <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
          
          {/* Compact Top Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            
            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 block truncate">Pendiente por pagar</span>
                <span className="text-base font-extrabold text-rose-600 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {portfolioMetrics.portfolio.toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Clock size={16} />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 block truncate">Pagos realizados</span>
                <span className="text-base font-extrabold text-emerald-600 font-mono tabular-nums leading-tight block mt-0.5 truncate">
                  C$ {portfolioMetrics.paid.toLocaleString('es-ES', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle size={16} />
              </div>
            </div>

            <div className="bg-white border border-rose-200/80 rounded-xl px-3 py-2 shadow-3xs flex items-center justify-between gap-2 bg-gradient-to-br from-white to-rose-50/30">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-rose-600 block truncate">
                  Compras vencidas · {portfolioMetrics.overdueCount}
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
                <h3 className="font-bold text-slate-800 text-xs sm:text-sm truncate">Alertas de Cuentas por Pagar a Proveedores</h3>
                <span className="hidden md:inline text-xs text-slate-400">·</span>
                <span className="hidden md:inline text-xs text-slate-500 truncate">Monitoreo de vencimientos</span>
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
                  Todas ({alertPurchases.length})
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
                    <th className="py-2 px-3">Orden Compra #</th>
                    <th className="py-2 px-3">Proveedor</th>
                    <th className="py-2 px-3">Fecha Compra</th>
                    <th className="py-2 px-3">Vencimiento</th>
                    <th className="py-2 px-3 text-right">Saldo Pendiente</th>
                    <th className="py-2 px-3 text-right">Acciones Rápidas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {alertPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400 font-medium">
                        No hay alertas de pagos pendientes registradas para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    alertPurchases.map(({ purchase, balance, expiration, diffDays, alertStatus }) => {
                      return (
                        <tr key={purchase.id} className="hover:bg-slate-50/80 transition">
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
                              onClick={() => { setDetailPurchase(purchase); setShowDetailModal(true); }}
                              className="hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <span>{purchase.number}</span>
                              <Eye size={12} className="text-slate-400" />
                            </button>
                          </td>

                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{purchase.supplier.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">RUC: {purchase.supplier.ruc} {purchase.supplier.phone ? `· Tel: ${purchase.supplier.phone}` : ''}</div>
                          </td>

                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {new Date(purchase.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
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
                                onClick={() => { setContactPurchase(purchase); setShowContactModal(true); }}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-semibold text-[11px] transition cursor-pointer flex items-center gap-1"
                                title="Contactar a proveedor por WhatsApp / Correo"
                              >
                                <MessageSquare size={12} />
                                <span>Contactar</span>
                              </button>

                              {canPagar && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAbono(purchase)}
                                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-[11px] transition cursor-pointer flex items-center gap-1"
                                >
                                  <Plus size={12} strokeWidth={2.5} />
                                  <span>Pagar</span>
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
          TAB 2: PROVEEDORES, PAGOS & NOTAS DE DÉBITO / CRÉDITO
          ========================================================================= */}
      {activeTab === 'proveedores' && (
        <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
          
          {/* TOP SUPPLIER SELECTOR & FILTERS BAR */}
          <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 shadow-2xs flex flex-col lg:flex-row items-stretch lg:items-center gap-2 justify-between">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
              <div className="flex items-center gap-1.5 flex-1 max-w-md">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                  Proveedor:
                </span>
                <select
                  value={activeSupplierDetailRuc || ''}
                  onChange={(e) => setActiveSupplierDetailRuc(e.target.value || null)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="">Todos los proveedores ({filteredSuppliersForTab.length})</option>
                  {filteredSuppliersForTab.map(ss => (
                    <option key={ss.ruc} value={ss.ruc}>
                      {ss.supplierName} {ss.ruc ? `(RUC: ${ss.ruc})` : ''} — Deuda: C$ {formatMoney(ss.totalDebt)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-2.5 top-2 text-slate-400" size={13} />
                <input
                  type="text"
                  placeholder="Filtrar proveedor, RUC o teléfono..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium text-slate-800"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                Estado:
              </span>
              <select
                value={supplierStatusFilter}
                onChange={(e) => setSupplierStatusFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
              >
                <option value="todos">Todos</option>
                <option value="con_deuda">Con saldo pendiente</option>
                <option value="al_dia">Al día (pagados)</option>
              </select>
            </div>
          </div>

          {/* FULL-WIDTH PROVEEDORES & PAGOS WORKSPACE */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5 flex-1 flex flex-col">
            
            {/* COMPACT SUB-MODULE & CONTEXT BAR */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setProveedoresSubTab('facturas_pendientes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                    proveedoresSubTab === 'facturas_pendientes'
                      ? 'bg-slate-800 hover:bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  <Receipt size={13} />
                  <span>Facturas Pendientes</span>
                  <span className={`font-mono tabular-nums text-[11px] ${proveedoresSubTab === 'facturas_pendientes' ? 'text-slate-300' : 'text-slate-500'}`}>
                    ({pendingInvoicesSummary.count})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setProveedoresSubTab('detalle_pagos')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                    proveedoresSubTab === 'detalle_pagos'
                      ? 'bg-slate-800 hover:bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  <History size={13} />
                  <span>Detalle de Pagos</span>
                  <span className={`font-mono tabular-nums text-[11px] ${proveedoresSubTab === 'detalle_pagos' ? 'text-slate-300' : 'text-slate-500'}`}>
                    ({paymentDetailsSummary.count})
                  </span>
                </button>

                {/* Inline active supplier / scope summary */}
                <span className="hidden xl:inline text-xs text-slate-300 mx-1">|</span>
                {activeSupplierDetail ? (
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="font-bold text-slate-900">{activeSupplierDetail.supplierName}</span>
                    <span className="font-mono text-[11px] text-slate-400">RUC: {activeSupplierDetail.ruc || 'N/A'}</span>
                    <button
                      type="button"
                      onClick={() => setActiveSupplierDetailRuc(null)}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer inline-flex items-center gap-0.5"
                    >
                      <span>Ver todos</span>
                      <X size={11} />
                    </button>
                  </div>
                ) : (
                  <span className="hidden lg:inline text-xs text-slate-500">
                    Todos ({supplierSummaries.length} prov. · {supplierSummaries.filter(s => s.totalDebt > 0).length} con saldo)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeSupplierDetail && (
                  <>
                    {canPagar && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenNoteModal('nota_credito', scopedPendingInvoices[0]?.purchase || activeSupplierPurchases[0])}
                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                          title="Emitir Nota de Crédito de Proveedor"
                        >
                          <MinusCircle size={13} />
                          <span>Nota Crédito</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenNoteModal('nota_debito', scopedPendingInvoices[0]?.purchase || activeSupplierPurchases[0])}
                          className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                          title="Emitir Nota de Débito de Proveedor"
                        >
                          <PlusCircle size={13} />
                          <span>Nota Débito</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setStatementSupplierRuc(activeSupplierDetail.ruc);
                        setActiveTab('estado_cuenta');
                      }}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1"
                    >
                      <FileText size={13} />
                      <span>Estado de Cuenta</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* =============================================================
                SUB-MODULE 1: FACTURAS PENDIENTES
                ============================================================= */}
            {proveedoresSubTab === 'facturas_pendientes' && (
              <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
                {/* COMPACT KPI SUMMARY STRIP */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/60 text-xs overflow-hidden">
                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-slate-500 block">Pendientes · {pendingInvoicesSummary.countVencidas} venc.</span>
                    <span className="font-bold text-slate-900 text-sm font-mono tabular-nums block mt-0.5">
                      {pendingInvoicesSummary.count} {pendingInvoicesSummary.count === 1 ? 'doc.' : 'docs.'}
                    </span>
                  </div>

                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-rose-600 block">Total Vencido</span>
                    <span className="font-bold text-rose-600 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(pendingInvoicesSummary.totalVencido)}
                    </span>
                  </div>

                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-blue-600 block">Total Vigente</span>
                    <span className="font-bold text-blue-700 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(pendingInvoicesSummary.totalVigente)}
                    </span>
                  </div>

                  <div className="px-3 py-2 bg-white">
                    <span className="text-[11px] font-medium text-slate-600 block">Saldo a Pagar · Abon. C$ {formatMoney(pendingInvoicesSummary.totalAbonado)}</span>
                    <span className="font-extrabold text-slate-950 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(pendingInvoicesSummary.totalPendiente)}
                    </span>
                  </div>
                </div>

                {/* SUB-MODULE TOOLBAR */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-2.5 top-2 text-slate-400" size={13} />
                    <input
                      type="text"
                      placeholder="Buscar factura #, proveedor o RUC..."
                      value={pendingInvoiceSearch}
                      onChange={(e) => setPendingInvoiceSearch(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                    />
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    {[
                      { id: 'todas', label: 'Todas' },
                      { id: 'vencidas', label: 'Vencidas' },
                      { id: 'por_vencer_7', label: 'Por vencer (≤7d)' },
                      { id: 'vigentes', label: 'Vigentes' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPendingInvoiceFilter(opt.id as any)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer border ${
                          pendingInvoiceFilter === opt.id
                            ? 'bg-slate-800 text-white border-slate-800'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* PENDING INVOICES TABLE */}
                <div className="border border-slate-200 rounded-xl overflow-hidden flex-1 flex flex-col">
                  <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-320px)] min-h-[260px] md:min-h-[360px] flex-1">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-bold tracking-wider">
                        <tr>
                          <th className="py-2 px-3">Factura / Orden</th>
                          {!activeSupplierDetail && <th className="py-2 px-3">Proveedor</th>}
                          <th className="py-2 px-3">Vencimiento</th>
                          <th className="py-2 px-3 text-right">Total</th>
                          <th className="py-2 px-3 text-right">Abonado</th>
                          <th className="py-2 px-3 text-right">Saldo Pendiente</th>
                          <th className="py-2 px-3 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredPendingInvoices.length === 0 ? (
                          <tr>
                            <td colSpan={activeSupplierDetail ? 6 : 7} className="py-14 text-center text-slate-400">
                              <Receipt size={30} className="mx-auto text-slate-300 mb-2" />
                              <p className="font-bold text-slate-600 text-xs font-mono uppercase tracking-wide">
                                No hay facturas pendientes de pago
                              </p>
                              <p className="text-[11px] text-slate-400 mt-1 font-mono">
                                Ajuste los filtros o registre una nueva compra a crédito.
                              </p>
                              {canCrearCompra && onNavigateToPurchases && (
                                <button
                                  type="button"
                                  onClick={onNavigateToPurchases}
                                  className="mt-4 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
                                >
                                  <Plus size={14} />
                                  <span>Registrar Compra</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ) : (
                          filteredPendingInvoices.map(({ purchase: p, totalPaid, balance, expiration, diffDays, status, paymentsCount }) => (
                            <tr key={p.id} className="hover:bg-slate-50/80 transition">
                              <td className="py-3 px-3.5 whitespace-nowrap">
                                <div className="font-mono font-extrabold text-blue-600">{p.number}</div>
                                <div className="text-[10.5px] text-slate-400 font-mono">
                                  Emisión: {new Date(p.date).toLocaleDateString('es-ES')}
                                </div>
                              </td>

                              {!activeSupplierDetail && (
                                <td className="py-3 px-3.5">
                                  <div className="font-extrabold text-slate-850 truncate max-w-[210px]">{p.supplier.name}</div>
                                  <div className="text-[10.5px] text-slate-500 font-mono">RUC: {p.supplier.ruc || 'N/A'}</div>
                                </td>
                              )}

                              <td className="py-3 px-3.5 whitespace-nowrap">
                                <div className="font-mono text-[11px] font-semibold text-slate-700">
                                  {expiration.toLocaleDateString('es-ES')}
                                </div>
                                {status === 'vencida' ? (
                                  <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-100 text-rose-700">
                                    Vencida ({Math.abs(diffDays)}d)
                                  </span>
                                ) : status === 'por_vencer_7' ? (
                                  <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-800">
                                    {diffDays === 0 ? 'Vence hoy' : `Vence en ${diffDays}d`}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700">
                                    Vigente ({diffDays}d)
                                  </span>
                                )}
                              </td>

                              <td className="py-3 px-3.5 text-right font-mono font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                                C$ {formatMoney(p.total)}
                              </td>

                              <td className="py-3 px-3.5 text-right font-mono whitespace-nowrap tabular-nums">
                                <div className="font-bold text-emerald-700">C$ {formatMoney(totalPaid)}</div>
                                {paymentsCount > 0 && (
                                  <div className="text-[10px] text-slate-400">
                                    {paymentsCount} mov.
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3.5 text-right font-mono font-black text-rose-600 whitespace-nowrap tabular-nums">
                                C$ {formatMoney(balance)}
                              </td>

                              <td className="py-3 px-3.5 whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => { setDetailPurchase(p); setShowDetailModal(true); }}
                                    className="p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg transition cursor-pointer"
                                    title="Ver detalle de productos"
                                  >
                                    <Eye size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => { setHistoryPurchase(p); setShowHistoryModal(true); }}
                                    className="p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg transition cursor-pointer"
                                    title="Ver historial de pagos de esta factura"
                                  >
                                    <History size={14} />
                                  </button>
                                  {canPagar && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenNoteModal('nota_credito', p)}
                                        className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                                        title="Aplicar Nota de Crédito"
                                      >
                                        <MinusCircle size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenNoteModal('nota_debito', p)}
                                        className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                        title="Aplicar Nota de Débito"
                                      >
                                        <PlusCircle size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenAbono(p)}
                                        className="ml-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-[11px] transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                      >
                                        <Plus size={11} strokeWidth={2.5} />
                                        <span>Pagar</span>
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* =============================================================
                SUB-MODULE 2: DETALLE DE PAGOS
                ============================================================= */}
            {proveedoresSubTab === 'detalle_pagos' && (
              <div className="space-y-2.5 flex-1 flex flex-col animate-in fade-in duration-150">
                {/* COMPACT KPI SUMMARY STRIP */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/60 text-xs overflow-hidden">
                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-emerald-700 block">Total Pagado (Abonos)</span>
                    <span className="font-bold text-emerald-700 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(paymentDetailsSummary.totalAbonos)}
                    </span>
                  </div>

                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-purple-700 block">Notas de Crédito</span>
                    <span className="font-bold text-purple-700 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(paymentDetailsSummary.totalNotasCredito)}
                    </span>
                  </div>

                  <div className="px-3 py-2">
                    <span className="text-[11px] font-medium text-amber-700 block">Notas de Débito</span>
                    <span className="font-bold text-amber-700 text-sm font-mono tabular-nums block mt-0.5">
                      C$ {formatMoney(paymentDetailsSummary.totalNotasDebito)}
                    </span>
                  </div>

                  <div className="px-3 py-2 bg-white">
                    <span className="text-[11px] font-medium text-slate-600 block">Movimientos ({filteredPaymentDetails.length} en vista)</span>
                    <span className="font-extrabold text-slate-950 text-sm font-mono tabular-nums block mt-0.5">
                      {paymentDetailsSummary.count} {paymentDetailsSummary.count === 1 ? 'reg.' : 'regs.'}
                    </span>
                  </div>
                </div>

                {/* FILTERS BAR */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                  <div className="relative md:col-span-4">
                    <Search className="absolute left-2.5 top-2 text-slate-400" size={13} />
                    <input
                      type="text"
                      placeholder="Buscar factura, proveedor, ref. o nota..."
                      value={paymentDetailSearch}
                      onChange={(e) => setPaymentDetailSearch(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <select
                      value={paymentDetailTypeFilter}
                      onChange={(e) => setPaymentDetailTypeFilter(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="todos">Tipo: Todos</option>
                      <option value="abono">Solo Abonos / Pagos</option>
                      <option value="nota_credito">Solo Notas de Crédito</option>
                      <option value="nota_debito">Solo Notas de Débito</option>
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <select
                      value={paymentDetailMethodFilter}
                      onChange={(e) => setPaymentDetailMethodFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="todos">Origen / Método: Todos</option>
                      <option value="CAJA">Caja (Efectivo)</option>
                      <option value="BANCO">Banco (Transf / Tarjeta / Cheque)</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Tarjeta">Tarjeta</option>
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <select
                      value={paymentDetailSort}
                      onChange={(e) => setPaymentDetailSort(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="recientes">Más recientes</option>
                      <option value="antiguos">Más antiguos</option>
                      <option value="mayor_monto">Mayor monto</option>
                    </select>
                  </div>
                </div>

                {/* PAYMENT DETAILS TABLE */}
                <div className="border border-slate-200 rounded-xl overflow-hidden flex-1 flex flex-col">
                  <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-320px)] min-h-[260px] md:min-h-[360px] flex-1">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-bold tracking-wider">
                        <tr>
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Factura #</th>
                          {!activeSupplierDetail && <th className="py-2 px-3">Proveedor</th>}
                          <th className="py-2 px-3">Tipo</th>
                          <th className="py-2 px-3">Método / Origen</th>
                          <th className="py-2 px-3">Referencia / Notas</th>
                          <th className="py-2 px-3 text-right">Monto</th>
                          <th className="py-2 px-3 text-right">Ver</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredPaymentDetails.length === 0 ? (
                          <tr>
                            <td colSpan={activeSupplierDetail ? 7 : 8} className="py-14 text-center text-slate-400">
                              <History size={30} className="mx-auto text-slate-300 mb-2" />
                              <p className="font-bold text-slate-600 text-xs font-mono uppercase tracking-wide">
                                No se encontraron pagos ni ajustes registrados
                              </p>
                              <p className="text-[11px] text-slate-400 mt-1 font-mono">
                                Los desembolsos y notas aplicadas a facturas aparecerán detallados aquí.
                              </p>
                            </td>
                          </tr>
                        ) : (
                          filteredPaymentDetails.map(item => {
                            const parsedDate = new Date(item.date);
                            const isValidDate = !isNaN(parsedDate.getTime());

                            return (
                              <tr key={item.id} className="hover:bg-slate-50/80 transition">
                                <td className="py-3 px-3.5 whitespace-nowrap font-mono text-[11px] text-slate-600">
                                  <div>{isValidDate ? parsedDate.toLocaleDateString('es-ES') : item.date}</div>
                                  {isValidDate && (
                                    <div className="text-[10px] text-slate-400">
                                      {parsedDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                  )}
                                </td>

                                <td className="py-3 px-3.5 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => { setDetailPurchase(item.purchase); setShowDetailModal(true); }}
                                    className="font-mono font-extrabold text-blue-600 hover:underline cursor-pointer"
                                  >
                                    {item.purchaseNumber}
                                  </button>
                                </td>

                                {!activeSupplierDetail && (
                                  <td className="py-3 px-3.5">
                                    <div className="font-extrabold text-slate-850 truncate max-w-[190px]">{item.supplierName}</div>
                                    <div className="text-[10px] text-slate-500 font-mono">RUC: {item.supplierRuc || 'N/A'}</div>
                                  </td>
                                )}

                                <td className="py-3 px-3.5 whitespace-nowrap font-mono">
                                  {item.movementType === 'abono' && (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                      ABONO / PAGO
                                    </span>
                                  )}
                                  {item.movementType === 'nota_credito' && (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800">
                                      NOTA CRÉDITO
                                    </span>
                                  )}
                                  {item.movementType === 'nota_debito' && (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                      NOTA DÉBITO
                                    </span>
                                  )}
                                </td>

                                <td className="py-3 px-3.5 whitespace-nowrap">
                                  <div className="font-bold text-slate-700 text-[11px]">{item.paymentMethod}</div>
                                  {item.movementType === 'abono' && (
                                    <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                                      {item.origenFondos === 'CAJA' || item.paymentMethod === 'Efectivo' ? (
                                        <span className="text-emerald-700 font-semibold">Caja</span>
                                      ) : (
                                        <span className="text-blue-700 font-semibold flex items-center gap-0.5">
                                          <Landmark size={10} />
                                          {item.bankAccountName || 'Banco'}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </td>

                                <td className="py-3 px-3.5 max-w-[240px]">
                                  {item.reference ? (
                                    <div className="font-mono text-[11px] font-bold text-slate-700 truncate">
                                      Ref: {item.reference}
                                    </div>
                                  ) : (
                                    <div className="text-[10.5px] text-slate-400 font-mono">Sin referencia</div>
                                  )}
                                  {item.notes && (
                                    <div className="text-[11px] text-slate-500 truncate" title={item.notes}>
                                      {item.notes}
                                    </div>
                                  )}
                                </td>

                                <td className="py-3 px-3.5 text-right font-mono font-black whitespace-nowrap tabular-nums">
                                  {item.movementType === 'nota_debito' ? (
                                    <span className="text-amber-700">+ C$ {formatMoney(item.amount)}</span>
                                  ) : item.movementType === 'nota_credito' ? (
                                    <span className="text-purple-700">- C$ {formatMoney(item.amount)}</span>
                                  ) : (
                                    <span className="text-emerald-700">C$ {formatMoney(item.amount)}</span>
                                  )}
                                </td>

                                <td className="py-3 px-3.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => { setHistoryPurchase(item.purchase); setShowHistoryModal(true); }}
                                    className="p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg transition cursor-pointer"
                                    title="Ver historial completo de la factura"
                                  >
                                    <Eye size={14} />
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
              </div>
            )}

          </div>

        </div>
      )}

      {/* =========================================================================
          TAB 3: ESTADO DE CUENTA OFICIAL DE PROVEEDOR
          ========================================================================= */}
      {activeTab === 'estado_cuenta' && (
        <div className="space-y-3 animate-in fade-in duration-150">
          
          {/* STATEMENT CONTROL HEADER BAR */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs print:hidden">
            <div className="grid grid-cols-1 md:grid-cols-12 items-end gap-3">
              
              {/* SELECT SUPPLIER */}
              <div className="md:col-span-5 space-y-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">Seleccionar Proveedor *</label>
                <select
                  value={statementSupplierRuc}
                  onChange={(e) => setStatementSupplierRuc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="">-- Seleccione Proveedor --</option>
                  {suppliersList.map(s => (
                    <option key={s.ruc} value={s.ruc}>
                      {s.name} (RUC: {s.ruc})
                    </option>
                  ))}
                </select>
              </div>

              {/* PERIOD PRESET */}
              <div className={`${statementPeriodPreset === 'personalizado' ? 'md:col-span-3' : 'md:col-span-4'} space-y-1`}>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">Período de Consulta</label>
                <select
                  value={statementPeriodPreset}
                  onChange={(e) => setStatementPeriodPreset(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="ano_actual">Año Actual (2026)</option>
                  <option value="mes_actual">Mes Actual</option>
                  <option value="mes_anterior">Mes Anterior</option>
                  <option value="30_dias">Últimos 30 Días</option>
                  <option value="personalizado">Rango Personalizado...</option>
                </select>
              </div>

              {/* CUSTOM DATE RANGE OR ACTIONS */}
              {statementPeriodPreset === 'personalizado' ? (
                <div className="md:col-span-4 grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase font-mono">Desde</label>
                    <input
                      type="date"
                      value={statementDateFrom}
                      onChange={(e) => setStatementDateFrom(e.target.value)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase font-mono">Hasta</label>
                    <input
                      type="date"
                      value={statementDateTo}
                      onChange={(e) => setStatementDateTo(e.target.value)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                    />
                  </div>
                </div>
              ) : (
                <div className="md:col-span-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <Printer size={14} />
                    <span>Imprimir</span>
                  </button>
                  {canExportar && (
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                      <Download size={14} />
                      <span>Exportar PDF</span>
                    </button>
                  )}
                </div>
              )}

            </div>
          </div>

          {/* OFFICIAL STATEMENT OF ACCOUNT REPORT SHEET */}
          {!statementData ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 text-xs font-mono">
              Por favor seleccione un proveedor para visualizar el estado de cuenta.
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4 print:p-0 print:border-none print:shadow-none">
              
              {/* COMPANY & REPORT HEADER */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="text-blue-600 shrink-0" size={20} />
                    <h2 className="text-lg sm:text-xl font-black text-slate-900 uppercase tracking-tight">
                      ESTADO DE CUENTA DE PROVEEDOR
                    </h2>
                  </div>
                  <p className="text-xs font-bold text-blue-600 mt-0.5">
                    SIGMA ERP • CONTROL OFICIAL DE COMPRAS, PAGOS Y SALDOS
                  </p>
                  <p className="text-xs text-slate-500 font-mono mt-1">
                    Rango: <strong>{statementData.dateFrom}</strong> al <strong>{statementData.dateTo}</strong> • Generado: <strong>{new Date().toLocaleDateString('es-ES')}</strong>
                  </p>
                </div>

                {/* SUPPLIER DETAILS CARD */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 text-xs space-y-0.5">
                  <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-mono">
                    Datos del Proveedor:
                  </div>
                  <div className="font-extrabold text-slate-900 text-sm uppercase">{statementData.supplierObj.name}</div>
                  <div className="text-slate-600 font-mono">RUC / NIT: <strong>{statementData.supplierObj.ruc || 'N/A'}</strong> • Tel: {statementData.supplierObj.phone || 'N/A'}</div>
                  <div className="text-slate-600 font-mono">Correo: {statementData.supplierObj.email || 'N/A'} • Dir: {statementData.supplierObj.address || 'No provista'}</div>
                </div>
              </div>

              {/* PERIOD SUMMARY STRIP */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-xl bg-slate-50/60 text-xs overflow-hidden">
                <div className="px-3.5 py-2.5">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block font-mono">Saldo Inicial</span>
                  <span className="font-bold text-slate-900 text-base font-mono tabular-nums block mt-0.5">
                    C$ {formatMoney(statementData.initialBalance)}
                  </span>
                </div>

                <div className="px-3.5 py-2.5">
                  <span className="text-[10px] uppercase font-bold text-rose-500 block font-mono">(+) Compras / Débitos</span>
                  <span className="font-bold text-rose-600 text-base font-mono tabular-nums block mt-0.5">
                    C$ {formatMoney(statementData.periodTotalDebits)}
                  </span>
                </div>

                <div className="px-3.5 py-2.5">
                  <span className="text-[10px] uppercase font-bold text-emerald-600 block font-mono">(-) Pagos / Créditos</span>
                  <span className="font-bold text-emerald-700 text-base font-mono tabular-nums block mt-0.5">
                    C$ {formatMoney(statementData.periodTotalCredits)}
                  </span>
                </div>

                <div className="px-3.5 py-2.5 bg-white">
                  <span className="text-[10px] uppercase font-bold text-blue-700 block font-mono">(=) Saldo Final Pendiente</span>
                  <span className="font-black text-blue-800 text-base font-mono tabular-nums block mt-0.5">
                    C$ {formatMoney(statementData.finalBalance)}
                  </span>
                </div>
              </div>

              {/* CHRONOLOGICAL MOVEMENTS TABLE */}
              <div className="space-y-2">
                <h3 className="font-extrabold text-[11px] text-slate-700 uppercase tracking-wider font-mono">
                  Detalle de Movimientos del Período ({statementData.periodMovements.length})
                </h3>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-extrabold tracking-wider">
                          <th className="py-2.5 px-3">Fecha</th>
                          <th className="py-2.5 px-3">Tipo Movimiento</th>
                          <th className="py-2.5 px-3">Ref / Orden #</th>
                          <th className="py-2.5 px-3">Concepto</th>
                          <th className="py-2.5 px-3 text-right">Compras (Débito)</th>
                          <th className="py-2.5 px-3 text-right">Pagos (Crédito)</th>
                          <th className="py-2.5 px-3 text-right">Saldo Acumulado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs font-mono">
                        {statementData.periodMovements.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                              No existen registros o movimientos dentro del rango de fechas seleccionado.
                            </td>
                          </tr>
                        ) : (
                          statementData.periodMovements.map(m => (
                            <tr key={m.id} className="hover:bg-slate-50 transition">
                              <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{m.date.split('T')[0]}</td>
                              
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {m.type === 'COMPRA' && (
                                  <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-blue-100 text-blue-800">
                                    COMPRA A CRÉDITO
                                  </span>
                                )}
                                {m.type === 'PAGO' && (
                                  <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-emerald-100 text-emerald-800">
                                    DESEMBOLSO / PAGO
                                  </span>
                                )}
                                {m.type === 'NOTA_CREDITO' && (
                                  <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-purple-100 text-purple-800">
                                    NOTA DE CRÉDITO
                                  </span>
                                )}
                                {m.type === 'NOTA_DEBITO' && (
                                  <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-amber-100 text-amber-800">
                                    NOTA DE DÉBITO
                                  </span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">{m.reference}</td>
                              
                              <td className="py-2.5 px-3 text-slate-700 font-sans">{m.concept}</td>

                              <td className="py-2.5 px-3 text-right text-rose-600 font-bold whitespace-nowrap tabular-nums">
                                {m.debit > 0 ? `C$ ${formatMoney(m.debit)}` : '-'}
                              </td>

                              <td className="py-2.5 px-3 text-right text-emerald-600 font-bold whitespace-nowrap tabular-nums">
                                {m.credit > 0 ? `C$ ${formatMoney(m.credit)}` : '-'}
                              </td>

                              <td className="py-2.5 px-3 text-right font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
                                C$ {formatMoney(m.runningBalance)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* FOOTER SIGNATURES */}
              <div className="pt-8 border-t border-slate-200 grid grid-cols-2 gap-8 text-center text-xs font-mono text-slate-500">
                <div>
                  <div className="border-b border-slate-300 w-44 mx-auto mb-1.5"></div>
                  <span>Firma Autorizada Tesorería</span>
                </div>
                <div>
                  <div className="border-b border-slate-300 w-44 mx-auto mb-1.5"></div>
                  <span>Conformidad Proveedor</span>
                </div>
              </div>

            </div>
          )}

        </div>
      )}

      {/* =========================================================================
          MODAL 1: REGISTRO DE PAGO / DESEMBOLSO A PROVEEDOR
          ========================================================================= */}
      {showAbonoModal && activePurchase && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-1.5">
                <DollarSign size={16} className="text-blue-500" />
                Registrar Desembolso / Pago a Proveedor
              </h3>
              <button
                type="button"
                onClick={() => { setShowAbonoModal(false); setActivePurchase(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitAbono} className="p-5 space-y-4">
              {abonoError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{abonoError}</span>
                  </div>
                  <button type="button" onClick={() => setAbonoError('')} className="text-rose-600 font-bold cursor-pointer">✕</button>
                </div>
              )}

              <div className="bg-slate-50 rounded-xl p-3 border border-slate-150 text-[11px] text-slate-650 space-y-1.5 font-medium">
                <div><strong className="text-slate-800">Orden de Compra:</strong> {activePurchase.number}</div>
                <div><strong className="text-slate-800">Proveedor:</strong> {activePurchase.supplier.name} ({activePurchase.supplier.ruc})</div>
                <div className="flex justify-between items-center border-t border-slate-200 pt-1.5 mt-1">
                  <span>Monto Total Compra: <strong>C$ {formatMoney(activePurchase.total)}</strong></span>
                  <span className="text-rose-600 font-bold">Saldo Pendiente: <strong>C$ {formatMoney(activePurchase.total - (activePurchase.payments?.reduce((s, pay) => {
                    if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return s - pay.amount;
                    return s + pay.amount;
                  }, 0) || 0))}</strong></span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Monto a Cancelar / Abonar *</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 font-bold font-mono text-slate-400 text-xs">C$</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={abonoAmount}
                    onChange={(e) => { setAbonoAmount(e.target.value); setAbonoError(''); }}
                    className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850 font-extrabold font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Origen del Dinero (Obligatorio) *</label>
                <div className="grid grid-cols-2 gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => { setAbonoMethod('Efectivo'); setAbonoError(''); }}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      abonoMethod === 'Efectivo'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Caja (C$ {formatMoney(accountingEngine.getSaldoCaja())})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (abonoMethod === 'Efectivo') setAbonoMethod('Transferencia');
                      setAbonoError('');
                    }}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      abonoMethod !== 'Efectivo'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Banco (C$ {formatMoney(accountingEngine.getSaldoBanco())})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Forma de Pago</label>
                  <select
                    value={abonoMethod}
                    onChange={(e) => { setAbonoMethod(e.target.value as any); setAbonoError(''); }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850 font-semibold cursor-pointer"
                  >
                    <option value="Efectivo">Caja — Efectivo</option>
                    <option value="Transferencia">Banco — Transferencia Bancaria</option>
                    <option value="Cheque">Banco — Cheque</option>
                    <option value="Tarjeta">Banco — Tarjeta Corporativa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Nº Comprobante / CK</label>
                  <input
                    type="text"
                    placeholder="Ej: CK-9941 / TX-102"
                    value={abonoReference}
                    onChange={(e) => setAbonoReference(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-slate-800"
                  />
                </div>
              </div>

              {abonoMethod !== 'Efectivo' && (
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Cuenta Bancaria Origen</span>
                  </label>
                  <select
                    value={abonoBankCode}
                    onChange={(e) => { setAbonoBankCode(e.target.value); setAbonoError(''); }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                  >
                    {availableBankAccounts.length === 0 ? (
                      <option value="">Banco General</option>
                    ) : (
                      <>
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
                      </>
                    )}
                  </select>
                </div>
              )}

              {(() => {
                const isCash = abonoMethod === 'Efectivo';
                const bankId = !isCash ? (abonoBankCode || availableBankAccounts[0]?.codigo || undefined) : undefined;
                const disp = isCash ? accountingEngine.getSaldoCaja() : accountingEngine.getSaldoBanco(bankId);
                const label = isCash
                  ? 'Caja General'
                  : (availableBankAccounts.find(b => b.codigo === bankId)?.nombre || 'Banco General');
                const reqAmt = parseFloat(abonoAmount) || 0;
                const insufficient = reqAmt > disp + 0.005;
                return (
                  <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                    insufficient ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}>
                    <span className="font-bold">Saldo disponible ({label}):</span>
                    <span className="font-black font-mono">C$ {formatMoney(disp)}</span>
                  </div>
                );
              })()}

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Comentarios / Observaciones</label>
                <textarea
                  placeholder="Observaciones sobre el pago..."
                  value={abonoNotes}
                  onChange={(e) => setAbonoNotes(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 resize-none"
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setShowAbonoModal(false); setActivePurchase(null); }}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4.5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition cursor-pointer flex items-center gap-1 shadow-xs"
                >
                  <Check size={14} />
                  <span>Aplicar Pago</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: NOTA DE CRÉDITO / NOTA DE DÉBITO A PROVEEDOR
          ========================================================================= */}
      {showNoteModal && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-1.5">
                {noteType === 'nota_credito' ? (
                  <MinusCircle size={18} className="text-emerald-500" />
                ) : (
                  <PlusCircle size={18} className="text-amber-500" />
                )}
                <span>Emitir {noteType === 'nota_credito' ? 'Nota de Crédito a Proveedor' : 'Nota de Débito de Proveedor'}</span>
              </h3>
              <button
                type="button"
                onClick={() => { setShowNoteModal(false); setNoteTargetPurchase(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitNote} className="p-5 space-y-4">
              {noteError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{noteError}</span>
                  </div>
                  <button type="button" onClick={() => setNoteError('')} className="text-rose-600 font-bold cursor-pointer">✕</button>
                </div>
              )}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-600 space-y-1">
                <p>
                  {noteType === 'nota_credito' 
                    ? 'La Nota de Crédito DISMINUYE el saldo adeudado al proveedor (por devoluciones o descuentos concedidos).'
                    : 'La Nota de Débito AUMENTA la deuda con el proveedor (por recargos, intereses o fletes extra).'
                  }
                </p>
              </div>

              {/* Purchase Selection */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Orden de Compra Afectada *</label>
                <select
                  required
                  value={noteTargetPurchase?.id || ''}
                  onChange={(e) => {
                    const found = purchases.find(p => p.id === e.target.value);
                    setNoteTargetPurchase(found || null);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="">-- Seleccionar Compra --</option>
                  {purchases.filter(p => p.status !== 'anulada').map(p => (
                    <option key={p.id} value={p.id}>
                      {p.number} - {p.supplier.name} (Total: C$ {p.total.toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Amount */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Monto de la Nota *</label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 font-bold font-mono text-slate-400 text-xs">C$</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={noteAmount}
                    onChange={(e) => setNoteAmount(e.target.value)}
                    className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-850 font-extrabold font-mono"
                  />
                </div>
              </div>

              {/* Reference */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Número de Documento / Referencia</label>
                <input
                  type="text"
                  required
                  value={noteReference}
                  onChange={(e) => setNoteReference(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                />
              </div>

              {/* Concept */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Concepto / Motivo de Ajuste</label>
                <textarea
                  rows={2}
                  value={noteConcept}
                  onChange={(e) => setNoteConcept(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 resize-none"
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setShowNoteModal(false); setNoteTargetPurchase(null); }}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 text-xs font-bold text-white rounded-xl transition cursor-pointer flex items-center gap-1 shadow-xs ${
                    noteType === 'nota_credito' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <Check size={14} />
                  <span>Aplicar Nota</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 3: CONTACTAR A PROVEEDOR
          ========================================================================= */}
      {showContactModal && contactPurchase && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-1.5">
                <MessageSquare size={16} className="text-emerald-500" />
                Contactar a Proveedor
              </h3>
              <button
                type="button"
                onClick={() => { setShowContactModal(false); setContactPurchase(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div><strong>Proveedor:</strong> {contactPurchase.supplier.name}</div>
                <div><strong>RUC:</strong> {contactPurchase.supplier.ruc}</div>
                <div><strong>Teléfono:</strong> {contactPurchase.supplier.phone}</div>
                <div><strong>Orden Compra #:</strong> {contactPurchase.number}</div>
                <div><strong>Saldo Pendiente por Pagar:</strong> C$ {(contactPurchase.total - (contactPurchase.payments?.reduce((s, p) => s + p.amount, 0) || 0)).toFixed(2)}</div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Mensaje para Enviar</label>
                <div className="bg-slate-100 p-3 rounded-xl border border-slate-200 text-slate-700 font-mono text-[11px]">
                  Estimados {contactPurchase.supplier.name}, le informamos que sobre la Orden de Compra {contactPurchase.number} por un saldo pendiente de C$ {(contactPurchase.total - (contactPurchase.payments?.reduce((s, p) => s + p.amount, 0) || 0)).toFixed(2)}, la transferencia se encuentra en procesamiento por Tesorería. Saludos cordiales.
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <a
                  href={`https://wa.me/${contactPurchase.supplier.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Estimados ${contactPurchase.supplier.name}, le informamos sobre la Orden de Compra ${contactPurchase.number} por un saldo pendiente de C$ ${(contactPurchase.total - (contactPurchase.payments?.reduce((s, p) => s + p.amount, 0) || 0)).toFixed(2)}, se coordinará el pago en breve.`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-center flex items-center justify-center gap-1.5 transition"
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
          MODAL 4: HISTORIAL DE PAGOS A PROVEEDOR
          ========================================================================= */}
      {showHistoryModal && historyPurchase && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-1.5">
                <History size={16} className="text-blue-500" />
                Historial de Desembolsos: {historyPurchase.number}
              </h3>
              <button
                type="button"
                onClick={() => { setShowHistoryModal(false); setHistoryPurchase(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="text-xs space-y-1 bg-slate-50 border border-slate-150 p-3 rounded-xl text-slate-650">
                <div><strong className="text-slate-800">Proveedor:</strong> {historyPurchase.supplier.name}</div>
                <div><strong className="text-slate-800">Total Compra:</strong> C$ {historyPurchase.total.toFixed(2)}</div>
              </div>

              <div className="space-y-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Historial de Desembolsos y Pagos Realizados</div>
                
                {(!historyPurchase.payments || historyPurchase.payments.length === 0) ? (
                  <div className="py-8 text-center text-slate-400 text-xs italic font-semibold">
                    No se registran abonos o pagos a esta compra todavía.
                  </div>
                ) : (
                  <div className="border border-slate-150 rounded-xl divide-y divide-slate-100 overflow-hidden text-xs max-h-56 overflow-y-auto">
                    {historyPurchase.payments.map((p, idx) => (
                      <div key={p.id} className="p-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/50">
                        <div>
                          <div className="font-bold text-slate-850">C$ {p.amount.toFixed(2)}</div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {new Date(p.date).toLocaleString()} • {p.paymentMethod} {p.reference ? `(${p.reference})` : ''}
                          </div>
                          {p.notes && <p className="text-[10px] text-slate-500 italic mt-0.5">"{p.notes}"</p>}
                        </div>
                        <span className="text-[10px] font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded font-mono">
                          Pago #{idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-slate-150 bg-slate-50 flex justify-end rounded-b-2xl">
              <button
                type="button"
                onClick={() => { setShowHistoryModal(false); setHistoryPurchase(null); }}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Cerrar Historial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 5: DETALLE DE PRODUCTOS/ÍTEMS DE LA COMPRA
          ========================================================================= */}
      {showDetailModal && detailPurchase && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 overflow-y-auto backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-150 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-150 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm font-sans flex items-center gap-1.5">
                <Receipt size={16} className="text-blue-500" />
                Detalle de Compra: {detailPurchase.number}
              </h3>
              <button
                type="button"
                onClick={() => { setShowDetailModal(false); setDetailPurchase(null); }}
                className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs font-mono space-y-1">
                <div>Proveedor: <strong>{detailPurchase.supplier.name}</strong></div>
                <div>RUC: <strong>{detailPurchase.supplier.ruc}</strong></div>
                <div>Fecha Registro: <strong>{detailPurchase.date}</strong></div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 font-mono text-[9.5px] uppercase font-bold">
                      <th className="py-2 px-3">Producto</th>
                      <th className="py-2 px-3 text-center">Cant.</th>
                      <th className="py-2 px-3 text-right">Costo U.</th>
                      <th className="py-2 px-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailPurchase.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-bold text-slate-800">{item.name}</td>
                        <td className="py-2 px-3 text-center font-mono">{item.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono">C$ {item.cost.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">C$ {item.subtotal.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-right font-mono text-xs space-y-1">
                <div>Subtotal: C$ {detailPurchase.subtotal.toFixed(2)}</div>
                <div>Impuesto: C$ {detailPurchase.taxTotal.toFixed(2)}</div>
                <div className="text-sm font-extrabold text-slate-900 border-t border-slate-200 pt-1">
                  Total: C$ {detailPurchase.total.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-150 bg-slate-50 flex justify-end rounded-b-2xl">
              <button
                type="button"
                onClick={() => { setShowDetailModal(false); setDetailPurchase(null); }}
                className="px-4 py-2 bg-slate-800 text-white text-xs font-bold rounded-xl hover:bg-slate-900 transition cursor-pointer"
              >
                Cerrar Detalle
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
