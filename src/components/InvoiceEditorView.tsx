import React, { useState, useEffect, useMemo } from 'react';
import {
  FileEdit,
  Search,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  Printer,
  FileDown,
  User,
  Package,
  CreditCard,
  Truck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Calendar,
  Receipt,
  Palette,
  Sparkles
} from 'lucide-react';
import { Client, Invoice, InvoiceItem, Product } from '../types';
import {
  getCompanyTicketInfo,
  formatTicketDateTime,
  formatTicketMoney,
  getInvoiceStatusLabel,
  printTicketDocument,
  downloadTicketPdf
} from '../utils/ticketPdf';
import {
  getOperationalBankAccounts,
  getSystemReceivers,
  isRegimenSimplificado
} from '../utils/systemOptions';
import { INVOICE_FORMAT_EVENT, clampLogoSizePx } from '../utils/invoiceFormatConfig';
import { siroApiFetch } from '../lib/siroApi';
import { hoyLocal } from '../utils/dateUtils';

interface InvoiceEditorViewProps {
  invoices: Invoice[];
  products: Product[];
  clients: Client[];
  selectedInvoiceId?: string | null;
  onSelectInvoiceId?: (id: string | null) => void;
  onSaveInvoice: (updatedInvoice: Invoice) => Promise<void> | void;
  onGoToPOS?: () => void;
  onBackToHistory?: () => void;
  onOpenFormatEditor?: () => void;
}

const round2 = (n: number): number => {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

function extractDatePart(isoOrDate?: string): string {
  if (!isoOrDate) return hoyLocal();
  const s = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return hoyLocal();
}

function extractTimePart(isoOrDate?: string): string {
  if (!isoOrDate) return '12:00';
  const s = String(isoOrDate).trim();
  const match = s.match(/T(\d{2}:\d{2})/);
  if (match) return match[1];
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return '12:00';
}

function buildIsoFromDateTime(dateStr: string, timeStr: string): string {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : hoyLocal();
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '12:00';
  const dt = new Date(`${safeDate}T${safeTime}:00`);
  if (!isNaN(dt.getTime())) {
    return dt.toISOString();
  }
  return `${safeDate}T${safeTime}:00.000Z`;
}

export default function InvoiceEditorView({
  invoices,
  products,
  clients,
  selectedInvoiceId,
  onSelectInvoiceId,
  onSaveInvoice,
  onGoToPOS,
  onBackToHistory,
  onOpenFormatEditor
}: InvoiceEditorViewProps) {
  const esCuotaFija = useMemo(() => isRegimenSimplificado(), []);
  const [formatRev, setFormatRev] = useState(0);
  useEffect(() => {
    const refresh = () => setFormatRev((r) => r + 1);
    window.addEventListener(INVOICE_FORMAT_EVENT, refresh);
    window.addEventListener('erp_settings_updated', refresh);
    return () => {
      window.removeEventListener(INVOICE_FORMAT_EVENT, refresh);
      window.removeEventListener('erp_settings_updated', refresh);
    };
  }, []);
  const company = useMemo(() => getCompanyTicketInfo(), [formatRev]);
  const fmt = company.format;
  const bankAccounts = useMemo(() => getOperationalBankAccounts(), []);
  const receivers = useMemo(() => getSystemReceivers(), []);

  // Only edit official sales invoices (proformas have their own module)
  const editableInvoicesList = useMemo(() => {
    return [...invoices]
      .filter((inv) => inv.documentType !== 'proforma')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [invoices]);

  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(() => {
    if (selectedInvoiceId) return selectedInvoiceId;
    return editableInvoicesList[0]?.id || null;
  });

  useEffect(() => {
    if (selectedInvoiceId) {
      setInternalSelectedId(selectedInvoiceId);
    }
  }, [selectedInvoiceId]);

  useEffect(() => {
    if (!internalSelectedId && editableInvoicesList.length > 0) {
      setInternalSelectedId(editableInvoicesList[0].id);
    } else if (
      internalSelectedId &&
      editableInvoicesList.length > 0 &&
      !editableInvoicesList.some((i) => i.id === internalSelectedId)
    ) {
      setInternalSelectedId(editableInvoicesList[0].id);
    }
  }, [editableInvoicesList, internalSelectedId]);

  const activeInvoice = useMemo(() => {
    return editableInvoicesList.find((i) => i.id === internalSelectedId) || null;
  }, [editableInvoicesList, internalSelectedId]);

  const handleChooseInvoice = (id: string) => {
    setInternalSelectedId(id);
    if (onSelectInvoiceId) onSelectInvoiceId(id);
  };

  // Search filter for invoice selector
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const filteredInvoiceOptions = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return editableInvoicesList;
    return editableInvoicesList.filter((inv) => {
      const num = String(inv.number || '').toLowerCase();
      const cli = String(inv.client?.name || '').toLowerCase();
      const total = String(inv.total ?? '');
      return num.includes(q) || cli.includes(q) || total.includes(q);
    });
  }, [editableInvoicesList, invoiceSearch]);

  // Editable draft state
  const [invNumber, setInvNumber] = useState('');
  const [invDate, setInvDate] = useState(hoyLocal());
  const [invTime, setInvTime] = useState('12:00');
  const [sellerName, setSellerName] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientRuc, setClientRuc] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientAddress, setClientAddress] = useState('');

  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [globalDiscountType, setGlobalDiscountType] = useState<'percent' | 'amount'>('amount');
  const [globalDiscountValue, setGlobalDiscountValue] = useState<number>(0);

  const [paymentTerm, setPaymentTerm] = useState<'Contado' | 'Crédito'>('Contado');
  const [paymentMethod, setPaymentMethod] = useState<string>('Efectivo');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [bankAccountCodigo, setBankAccountCodigo] = useState<string>('');
  const [cashAmount, setCashAmount] = useState<number>(0);
  const [bankAmount, setBankAmount] = useState<number>(0);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [creditDays, setCreditDays] = useState<number>(30);
  const [expirationDate, setExpirationDate] = useState<string>('');

  const [isDelivery, setIsDelivery] = useState<boolean>(false);
  const [deliveryPhone, setDeliveryPhone] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState<string>('');
  const [deliveryNotes, setDeliveryNotes] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [applyRetencion1, setApplyRetencion1] = useState<boolean>(false);
  const [applyRetencion2, setApplyRetencion2] = useState<boolean>(false);
  const [retencionComprobante, setRetencionComprobante] = useState<string>('');
  const [retencionFechaConstancia, setRetencionFechaConstancia] = useState<string>('');

  const [siroClubIssuedCode, setSiroClubIssuedCode] = useState<string>('');
  const [siroClubIssuedExpiresAt, setSiroClubIssuedExpiresAt] = useState<string>('');
  const [issuingClubCode, setIssuingClubCode] = useState<boolean>(false);

  // Product picker inside editor
  const [productQuery, setProductQuery] = useState('');
  const [showProductPicker, setShowProductPicker] = useState(false);

  // Feedback & saving state
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);

  const loadFromInvoice = (inv: Invoice) => {
    setInvNumber(inv.number || '');
    setInvDate(extractDatePart(inv.date));
    setInvTime(extractTimePart(inv.date));
    setSellerName(inv.sellerName || '');

    setClientId(inv.client?.id || '');
    setClientName(inv.client?.name || 'Cliente Varios');
    setClientRuc(inv.client?.ruc || '');
    setClientPhone(inv.client?.phone || '');
    setClientEmail(inv.client?.email || '');
    setClientAddress(inv.client?.address || '');

    setItems(
      Array.isArray(inv.items)
        ? inv.items.map((it) => ({
            ...it,
            quantity: Number(it.quantity || 1),
            price: Number(it.price || 0),
            discountPercent: Number(it.discountPercent || 0),
            subtotal: round2(
              Number(it.quantity || 1) *
                Number(it.price || 0) *
                (1 - Number(it.discountPercent || 0) / 100)
            )
          }))
        : []
    );

    const gType = inv.globalDiscountType === 'percent' ? 'percent' : 'amount';
    setGlobalDiscountType(gType);
    setGlobalDiscountValue(
      Number(inv.globalDiscountValue ?? inv.globalDiscountAmount ?? 0)
    );

    const isCredit =
      inv.paymentTerm === 'Crédito' ||
      inv.paymentStatus === 'pendiente' ||
      inv.paymentStatus === 'pendiente_y_envio' ||
      String(inv.paymentMethod || '').toLowerCase().includes('créd');

    setPaymentTerm(isCredit ? 'Crédito' : 'Contado');
    setPaymentMethod(inv.paymentMethod || (isCredit ? 'Crédito' : 'Efectivo'));
    setPaymentReference(inv.paymentReference || '');
    setBankAccountCodigo(inv.bankAccountCodigo || '');
    setCashAmount(Number(inv.cashAmount || 0));
    setBankAmount(Number(inv.bankAmount || 0) + Number(inv.cardAmount || 0));
    setAmountPaid(Number(inv.amountPaid ?? (isCredit ? 0 : inv.total || 0)));
    setCreditDays(Number(inv.creditDays || 30));
    setExpirationDate(inv.expirationDate || '');

    const hasDelivery =
      inv.paymentStatus === 'cancelada_y_envio' ||
      inv.paymentStatus === 'pendiente_y_envio' ||
      Boolean(inv.deliveryAddress || inv.deliveryPhone);
    setIsDelivery(hasDelivery);
    setDeliveryPhone(inv.deliveryPhone || '');
    setDeliveryAddress(inv.deliveryAddress || '');
    setDeliveryNotes(inv.deliveryNotes || '');
    setNotes(inv.notes || '');

    setApplyRetencion1(Boolean(inv.applyRetencion1 || Number(inv.retencion1Monto || 0) > 0));
    setApplyRetencion2(Boolean(inv.applyRetencion2 || Number(inv.retencion2Monto || 0) > 0));
    setRetencionComprobante(inv.retencionComprobante || '');
    setRetencionFechaConstancia(inv.retencionFechaConstancia || '');
    setSiroClubIssuedCode(inv.siroClubIssuedCode || '');
    setSiroClubIssuedExpiresAt(inv.siroClubIssuedExpiresAt || '');

    setErrorMsg('');
    setSuccessMsg('');
    setIsDirty(false);
  };

  useEffect(() => {
    if (activeInvoice) {
      loadFromInvoice(activeInvoice);
    }
  }, [activeInvoice?.id]);

  const isReadOnly = Boolean(
    activeInvoice &&
      (activeInvoice.status === 'anulada' || activeInvoice.status === 'reembolsada')
  );

  // Recalculate totals live from draft state
  const calculated = useMemo(() => {
    let subtotalBruto = 0;
    let lineDiscountSum = 0;
    let lineTaxSum = 0;
    let ventasGravadas = 0;
    let ventasExentas = 0;
    let costoTotalVenta = 0;

    const computedItems: InvoiceItem[] = items.map((it) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const price = Math.max(0, Number(it.price || 0));
      const discPct = Math.min(100, Math.max(0, Number(it.discountPercent || 0)));
      const gross = round2(qty * price);
      const discAmt = round2(gross * (discPct / 100));
      const lineNet = round2(gross - discAmt);

      const itemIsExempt =
        esCuotaFija ||
        Boolean(it.isExempt) ||
        it.taxType === 'sin_iva' ||
        it.taxType === 'exento' ||
        Number(it.taxRate) === 0;
      const rate = itemIsExempt
        ? 0
        : Number.isFinite(Number(it.taxRate))
        ? Number(it.taxRate) > 1
          ? Number(it.taxRate) / 100
          : Number(it.taxRate)
        : 0.15;
      const lineTax = round2(lineNet * rate);

      subtotalBruto = round2(subtotalBruto + gross);
      lineDiscountSum = round2(lineDiscountSum + discAmt);
      lineTaxSum = round2(lineTaxSum + lineTax);
      if (rate > 0) ventasGravadas = round2(ventasGravadas + lineNet);
      else ventasExentas = round2(ventasExentas + lineNet);

      const unitCost = Math.max(0, Number(it.costoUnitarioCongelado ?? it.cost ?? 0));
      costoTotalVenta = round2(costoTotalVenta + qty * unitCost);

      return {
        ...it,
        quantity: qty,
        price: round2(price),
        discountPercent: discPct,
        subtotal: lineNet,
        isExempt: itemIsExempt,
        taxRate: rate,
        taxType: itemIsExempt ? 'sin_iva' : it.taxType || 'iva_15'
      };
    });

    const netAfterLineDisc = Math.max(0, round2(subtotalBruto - lineDiscountSum));
    let globalDiscountAmount = 0;
    if (globalDiscountType === 'percent' && globalDiscountValue > 0) {
      const pct = Math.min(100, Math.max(0, globalDiscountValue));
      globalDiscountAmount = round2(netAfterLineDisc * (pct / 100));
    } else if (globalDiscountValue > 0) {
      globalDiscountAmount = Math.min(netAfterLineDisc, Math.max(0, round2(globalDiscountValue)));
    }

    const discountTotal = round2(lineDiscountSum + globalDiscountAmount);
    const subtotalNeto = Math.max(0, round2(subtotalBruto - discountTotal));

    const taxFactor =
      netAfterLineDisc > 0.01 && globalDiscountAmount > 0
        ? Math.max(0, 1 - globalDiscountAmount / netAfterLineDisc)
        : 1;
    const taxTotal = esCuotaFija ? 0 : round2(lineTaxSum * taxFactor);
    const total = round2(subtotalNeto + taxTotal);

    const retencion1Monto = applyRetencion1 ? round2(subtotalNeto * 0.01) : 0;
    const retencion2Monto = applyRetencion2 ? round2(subtotalNeto * 0.02) : 0;
    const totalRetenciones = round2(retencion1Monto + retencion2Monto);
    const netoACobrar = Math.max(0, round2(total - totalRetenciones));

    return {
      computedItems,
      subtotalBruto,
      discountTotal,
      globalDiscountAmount,
      taxTotal,
      total,
      ventasGravadas,
      ventasExentas,
      costoTotalVenta,
      retencion1Monto,
      retencion2Monto,
      totalRetenciones,
      netoACobrar
    };
  }, [items, globalDiscountType, globalDiscountValue, esCuotaFija, applyRetencion1, applyRetencion2]);

  // Build preview Invoice object in real time
  const draftInvoice: Invoice | null = useMemo(() => {
    if (!activeInvoice) return null;

    const selectedBank = bankAccounts.find((b) => b.codigo === bankAccountCodigo || b.id === bankAccountCodigo);
    const existingClient = clients.find((c) => c.id === clientId);

    const updatedClient: Client = {
      ...(existingClient || activeInvoice.client || {
        id: clientId || 'cli-generic',
        name: clientName || 'Cliente Varios',
        ruc: clientRuc || 'CF',
        phone: '',
        email: '',
        address: ''
      }),
      id: clientId || activeInvoice.client?.id || 'cli-generic',
      name: clientName.trim() || 'Cliente Varios',
      ruc: clientRuc.trim() || 'CF',
      phone: clientPhone.trim(),
      email: clientEmail.trim(),
      address: clientAddress.trim()
    };

    const existingPaidFromHistory = (activeInvoice.payments || []).reduce((sum, p) => {
      if (p.type === 'nota_debito' || p.paymentMethod === 'Nota de Débito') {
        return sum - Number(p.amount || 0);
      }
      return sum + Number(p.amount || 0);
    }, 0);

    const effectivePaid =
      paymentTerm === 'Crédito'
        ? round2(Math.max(0, amountPaid) + existingPaidFromHistory)
        : calculated.netoACobrar;
    const isCreditPaid = paymentTerm === 'Crédito' && effectivePaid >= calculated.netoACobrar - 0.05;

    let nextPaymentStatus = activeInvoice.paymentStatus;
    if (activeInvoice.status !== 'anulada' && activeInvoice.status !== 'reembolsada') {
      if (paymentTerm === 'Crédito') {
        nextPaymentStatus = isCreditPaid
          ? isDelivery
            ? 'cancelada_y_envio'
            : 'pagado'
          : isDelivery
          ? 'pendiente_y_envio'
          : 'pendiente';
      } else {
        nextPaymentStatus = isDelivery ? 'cancelada_y_envio' : 'cancelada';
      }
    }

    const changeAmount =
      paymentTerm === 'Contado' && paymentMethod === 'Efectivo'
        ? round2(Math.max(0, Number(amountPaid || 0) - calculated.netoACobrar))
        : 0;

    return {
      ...activeInvoice,
      number: invNumber.trim() || activeInvoice.number,
      date: buildIsoFromDateTime(invDate, invTime),
      sellerName: sellerName.trim() || activeInvoice.sellerName,
      client: updatedClient,
      items: calculated.computedItems,
      subtotal: calculated.subtotalBruto,
      discountTotal: calculated.discountTotal,
      globalDiscountType,
      globalDiscountValue,
      globalDiscountAmount: calculated.globalDiscountAmount,
      taxTotal: calculated.taxTotal,
      total: calculated.total,
      isExempt: esCuotaFija || activeInvoice.isExempt,
      ventasGravadas: calculated.ventasGravadas,
      ventasExentas: calculated.ventasExentas,
      costoTotalVenta: calculated.costoTotalVenta,
      paymentTerm,
      paymentMethod,
      paymentReference: paymentReference.trim() || undefined,
      bankAccountCodigo: selectedBank?.codigo || bankAccountCodigo || undefined,
      bankAccountName: selectedBank?.nombre || activeInvoice.bankAccountName || undefined,
      cashAmount: paymentMethod === 'Mixto' ? round2(cashAmount) : undefined,
      bankAmount: paymentMethod === 'Mixto' ? round2(bankAmount) : undefined,
      amountPaid: paymentTerm === 'Crédito' ? round2(Math.max(0, amountPaid)) : round2(Math.max(calculated.netoACobrar, amountPaid)),
      changeAmount,
      creditDays: paymentTerm === 'Crédito' ? creditDays : undefined,
      expirationDate: paymentTerm === 'Crédito' && expirationDate ? expirationDate : undefined,
      paymentStatus: nextPaymentStatus,
      deliveryPhone: isDelivery ? deliveryPhone.trim() : undefined,
      deliveryAddress: isDelivery ? deliveryAddress.trim() : undefined,
      deliveryNotes: isDelivery ? deliveryNotes.trim() : undefined,
      notes: notes.trim() || undefined,
      applyRetencion1,
      applyRetencion2,
      retencion1Monto: calculated.retencion1Monto,
      retencion2Monto: calculated.retencion2Monto,
      totalRetenciones: calculated.totalRetenciones,
      retencionComprobante: (applyRetencion1 || applyRetencion2) ? retencionComprobante.trim() || undefined : undefined,
      retencionFechaConstancia: (applyRetencion1 || applyRetencion2) ? retencionFechaConstancia.trim() || undefined : undefined,
      retencionClienteRuc: (applyRetencion1 || applyRetencion2) ? updatedClient.ruc : undefined,
      netoACobrar: calculated.netoACobrar,
      siroClubIssuedCode: siroClubIssuedCode.trim().toUpperCase() || undefined,
      siroClubIssuedExpiresAt: siroClubIssuedCode.trim() && siroClubIssuedExpiresAt ? siroClubIssuedExpiresAt : undefined
    };
  }, [
    activeInvoice,
    bankAccounts,
    bankAccountCodigo,
    clients,
    clientId,
    clientName,
    clientRuc,
    clientPhone,
    clientEmail,
    clientAddress,
    calculated,
    invNumber,
    invDate,
    invTime,
    sellerName,
    globalDiscountType,
    globalDiscountValue,
    esCuotaFija,
    paymentTerm,
    paymentMethod,
    paymentReference,
    cashAmount,
    bankAmount,
    amountPaid,
    creditDays,
    expirationDate,
    isDelivery,
    deliveryPhone,
    deliveryAddress,
    deliveryNotes,
    notes,
    applyRetencion1,
    applyRetencion2,
    retencionComprobante,
    retencionFechaConstancia,
    siroClubIssuedCode,
    siroClubIssuedExpiresAt
  ]);

  // Product picker filtering
  const matchingProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.code || '').toLowerCase().includes(q) ||
          String(p.category || '').toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [products, productQuery]);

  const handleAddProductItem = (prod: Product) => {
    if (isReadOnly) return;
    setIsDirty(true);
    setSuccessMsg('');
    setErrorMsg('');
    setItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.productId === prod.id && Number(it.price) === Number(prod.price));
      if (existingIdx >= 0) {
        const next = [...prev];
        const curr = next[existingIdx];
        const newQty = round2(Number(curr.quantity || 0) + 1);
        next[existingIdx] = {
          ...curr,
          quantity: newQty,
          subtotal: round2(newQty * Number(curr.price || 0) * (1 - Number(curr.discountPercent || 0) / 100))
        };
        return next;
      }
      const isItemExempt = esCuotaFija || prod.taxType === 'sin_iva' || prod.taxType === 'exento' || Number(prod.taxRate) === 0;
      const newItem: InvoiceItem = {
        productId: prod.id,
        code: prod.code || '',
        name: prod.name,
        unit: prod.unit || 'UND',
        quantity: 1,
        price: Number(prod.price || 0),
        discountPercent: 0,
        subtotal: Number(prod.price || 0),
        cost: Number(prod.cost || 0),
        costoUnitarioCongelado: Number(prod.cost || 0),
        taxRate: isItemExempt ? 0 : (prod.taxRate ?? 0.15),
        isExempt: isItemExempt,
        taxType: isItemExempt ? 'sin_iva' : (prod.taxType || 'iva_15')
      };
      return [...prev, newItem];
    });
    setProductQuery('');
    setShowProductPicker(false);
  };

  const handleAddCustomItem = () => {
    if (isReadOnly) return;
    setIsDirty(true);
    setSuccessMsg('');
    setErrorMsg('');
    setItems((prev) => [
      ...prev,
      {
        productId: `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        code: 'SERV',
        name: 'Concepto o servicio adicional',
        unit: 'UND',
        quantity: 1,
        price: 0,
        discountPercent: 0,
        subtotal: 0,
        cost: 0,
        isExempt: esCuotaFija,
        taxRate: esCuotaFija ? 0 : 0.15,
        taxType: esCuotaFija ? 'sin_iva' : 'iva_15'
      }
    ]);
  };

  const handleUpdateItemField = (idx: number, patch: Partial<InvoiceItem>) => {
    if (isReadOnly) return;
    setIsDirty(true);
    setSuccessMsg('');
    setErrorMsg('');
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const merged = { ...it, ...patch };
        const qty = Math.max(0, Number(merged.quantity || 0));
        const price = Math.max(0, Number(merged.price || 0));
        const disc = Math.min(100, Math.max(0, Number(merged.discountPercent || 0)));
        return {
          ...merged,
          subtotal: round2(qty * price * (1 - disc / 100))
        };
      })
    );
  };

  const handleRemoveItem = (idx: number) => {
    if (isReadOnly) return;
    setIsDirty(true);
    setSuccessMsg('');
    setErrorMsg('');
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleClientSelect = (nextClientId: string) => {
    setClientId(nextClientId);
    setIsDirty(true);
    setSuccessMsg('');
    const found = clients.find((c) => c.id === nextClientId);
    if (found) {
      setClientName(found.name || '');
      setClientRuc(found.ruc || '');
      setClientPhone(found.phone || '');
      setClientEmail(found.email || '');
      setClientAddress(found.address || '');
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draftInvoice || !activeInvoice || isReadOnly) return;

    setErrorMsg('');
    setSuccessMsg('');

    if (!draftInvoice.number.trim()) {
      setErrorMsg('El número de factura es obligatorio.');
      return;
    }

    const duplicateNumber = editableInvoicesList.some(
      (i) => i.id !== draftInvoice.id && String(i.number || '').trim().toLowerCase() === draftInvoice.number.trim().toLowerCase()
    );
    if (duplicateNumber) {
      setErrorMsg(`Ya existe otra factura registrada con el número ${draftInvoice.number}.`);
      return;
    }

    if (!draftInvoice.items || draftInvoice.items.length === 0) {
      setErrorMsg('La factura debe contener al menos una línea de producto o concepto.');
      return;
    }

    for (const it of draftInvoice.items) {
      if (!String(it.name || '').trim()) {
        setErrorMsg('Todas las líneas de la factura deben tener una descripción.');
        return;
      }
      if (Number(it.quantity || 0) <= 0) {
        setErrorMsg(`La cantidad de "${it.name}" debe ser mayor a 0.`);
        return;
      }
      if (Number(it.price || 0) < 0) {
        setErrorMsg(`El precio unitario de "${it.name}" no puede ser negativo.`);
        return;
      }
    }

    if (paymentMethod === 'Mixto') {
      const mixSum = round2(Number(cashAmount || 0) + Number(bankAmount || 0));
      if (Math.abs(mixSum - calculated.netoACobrar) > 0.05) {
        setErrorMsg(
          `En pago mixto, la suma de Efectivo + Banco/Tarjeta (C$ ${mixSum.toFixed(2)}) debe coincidir con el neto a cobrar (C$ ${calculated.netoACobrar.toFixed(2)}).`
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      await onSaveInvoice(draftInvoice);
      setIsDirty(false);
      setSuccessMsg(`Factura ${draftInvoice.number} actualizada y sincronizada correctamente.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudieron guardar los cambios de la factura.');
    } finally {
      setIsSaving(false);
    }
  };

  if (editableInvoicesList.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center flex flex-col items-center justify-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
          <FileEdit size={22} />
        </div>
        <div className="max-w-md space-y-1">
          <h2 className="text-base font-bold text-slate-900">Aún no hay facturas emitidas para editar</h2>
          <p className="text-xs text-slate-500">
            Cuando emitas una factura desde el Punto de Venta, podrás abrirla aquí para modificar cliente, líneas, precios, descuentos, condición de pago o datos de entrega.
          </p>
        </div>
        {onGoToPOS && (
          <button
            type="button"
            onClick={onGoToPOS}
            className="mt-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
          >
            Ir al Punto de Venta (POS)
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col w-full min-w-0 space-y-4">
      {/* Cabecera del Editor & Selector de Factura */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Ventas</span>
            <span aria-hidden="true">·</span>
            <span>Editor de Factura</span>
            {activeInvoice && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {activeInvoice.number}
                </span>
                <span aria-hidden="true">·</span>
                <span className={isReadOnly ? 'text-rose-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                  {isReadOnly ? 'Anulada (solo lectura)' : 'Editable'}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1">
            {onBackToHistory && (
              <button
                type="button"
                onClick={onBackToHistory}
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition cursor-pointer shrink-0"
                title="Volver al historial de ventas"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-950 truncate">
              Editor de Factura Comercial
            </h1>
            {onOpenFormatEditor && (
              <button
                type="button"
                onClick={onOpenFormatEditor}
                className="py-1.5 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Palette size={14} />
                <span>Formato y logos</span>
              </button>
            )}
          </div>
        </div>

        {/* Selector de Factura */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 lg:w-[480px] shrink-0">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
              placeholder="Filtrar factura por N°, cliente o monto..."
              className="w-full h-10 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
            />
          </div>
          <select
            value={activeInvoice?.id || ''}
            onChange={(e) => handleChooseInvoice(e.target.value)}
            aria-label="Seleccionar factura a editar"
            className="h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 sm:max-w-[230px] cursor-pointer"
          >
            {filteredInvoiceOptions.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.number} — {inv.client?.name || 'Cliente Varios'} (C$ {Number(inv.total || 0).toFixed(2)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Alertas de estado / validación */}
      {isReadOnly && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-rose-800">
          <AlertCircle size={16} className="shrink-0 text-rose-600" />
          <span>
            Esta factura se encuentra anulada o reembolsada y no puede modificarse. Puedes visualizarla, imprimirla o descargar el comprobante en PDF.
          </span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-rose-800">
          <AlertCircle size={16} className="shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {draftInvoice && (
        <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* COLUMNA IZQUIERDA: FORMULARIO DE EDICIÓN */}
          <div className="xl:col-span-7 space-y-4">
            {/* Bloque 1: Datos de Documento y Cliente */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <User size={16} className="text-slate-700" />
                  <h2 className="text-sm font-bold text-slate-900">Datos del Comprobante y Cliente</h2>
                </div>
                <span className="text-xs text-slate-400">Identificación y fecha</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° Factura *</label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={invNumber}
                    onChange={(e) => {
                      setInvNumber(e.target.value);
                      setIsDirty(true);
                    }}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha *</label>
                  <div className="relative">
                    <input
                      type="date"
                      disabled={isReadOnly}
                      value={invDate}
                      onChange={(e) => {
                        setInvDate(e.target.value);
                        setIsDirty(true);
                      }}
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Hora</label>
                  <input
                    type="time"
                    disabled={isReadOnly}
                    value={invTime}
                    onChange={(e) => {
                      setInvTime(e.target.value);
                      setIsDirty(true);
                    }}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Vendedor</label>
                  <input
                    type="text"
                    list="invoice-editor-sellers"
                    disabled={isReadOnly}
                    value={sellerName}
                    onChange={(e) => {
                      setSellerName(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Vendedor / Cajero"
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                  />
                  <datalist id="invoice-editor-sellers">
                    {receivers.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Seleccionar Cliente Registrado</label>
                    <select
                      disabled={isReadOnly}
                      value={clientId}
                      onChange={(e) => handleClientSelect(e.target.value)}
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50 cursor-pointer"
                    >
                      <option value="">-- Personalizado / Mantener actual --</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.ruc || 'CF'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Nombre / Razón Social en Factura *</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={clientName}
                      onChange={(e) => {
                        setClientName(e.target.value);
                        setIsDirty(true);
                      }}
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">RUC / Cédula</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={clientRuc}
                      onChange={(e) => {
                        setClientRuc(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="CF o RUC"
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Teléfono</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={clientPhone}
                      onChange={(e) => {
                        setClientPhone(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="+505 ..."
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Dirección</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={clientAddress}
                      onChange={(e) => {
                        setClientAddress(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="Dirección del cliente"
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Bloque 2: Líneas de Productos / Servicios */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Package size={16} className="text-slate-700" />
                  <h2 className="text-sm font-bold text-slate-900">Detalle de Productos y Precios</h2>
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={handleAddCustomItem}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-950 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={14} />
                    <span>Línea manual</span>
                  </button>
                )}
              </div>

              {/* Buscador para añadir producto del catálogo */}
              {!isReadOnly && (
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={productQuery}
                    onFocus={() => setShowProductPicker(true)}
                    onChange={(e) => {
                      setProductQuery(e.target.value);
                      setShowProductPicker(true);
                    }}
                    placeholder="Buscar producto del inventario por nombre o código para agregar a la factura..."
                    className="w-full h-10 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                  {showProductPicker && (
                    <div className="absolute z-30 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100">
                      <div className="px-3 py-1.5 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Selecciona un producto para añadir</span>
                        <button
                          type="button"
                          onClick={() => setShowProductPicker(false)}
                          className="text-slate-500 hover:text-slate-900 font-semibold cursor-pointer"
                        >
                          Cerrar
                        </button>
                      </div>
                      {matchingProducts.length === 0 ? (
                        <div className="px-3 py-4 text-center text-xs text-slate-400">
                          No se encontraron productos con "{productQuery}".
                        </div>
                      ) : (
                        matchingProducts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleAddProductItem(p)}
                            className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {p.code} · Stock: {Number(p.stock || 0)}
                              </div>
                            </div>
                            <span className="text-xs font-mono tabular-nums font-bold text-slate-900 shrink-0">
                              C$ {Number(p.price || 0).toFixed(2)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Tabla de líneas */}
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-3">Producto / Descripción</th>
                      <th className="py-2.5 px-2 text-right w-20">Cant.</th>
                      <th className="py-2.5 px-2 text-right w-28">Precio (C$)</th>
                      <th className="py-2.5 px-2 text-right w-20">Desc. %</th>
                      <th className="py-2.5 px-3 text-right w-28">Subtotal</th>
                      {!isReadOnly && <th className="py-2.5 px-2 text-center w-10"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {calculated.computedItems.map((it, idx) => (
                      <tr key={`${it.productId || 'row'}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            disabled={isReadOnly}
                            value={it.name}
                            onChange={(e) => handleUpdateItemField(idx, { name: e.target.value })}
                            className="w-full h-8 px-2 bg-transparent border border-transparent hover:border-slate-200 focus:border-slate-900 focus:bg-white rounded-lg text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <div className="flex items-center gap-2 px-2 mt-0.5 text-[11px] text-slate-400 font-mono">
                            <span>{it.code || 'S/C'}</span>
                            <span>·</span>
                            <span>{it.unit || 'UND'}</span>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            disabled={isReadOnly}
                            value={it.quantity}
                            onChange={(e) => handleUpdateItemField(idx, { quantity: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-right font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={isReadOnly}
                            value={it.price}
                            onChange={(e) => handleUpdateItemField(idx, { price: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-right font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            disabled={isReadOnly}
                            value={it.discountPercent || 0}
                            onChange={(e) => handleUpdateItemField(idx, { discountPercent: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-right font-mono tabular-nums text-slate-800 focus:outline-none focus:border-slate-900 disabled:bg-slate-50"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatTicketMoney(it.subtotal)}
                        </td>
                        {!isReadOnly && (
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              title="Eliminar línea"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {calculated.computedItems.length === 0 && (
                      <tr>
                        <td colSpan={isReadOnly ? 5 : 6} className="py-6 text-center text-xs text-slate-400">
                          No hay líneas en esta factura. Agrega un producto o línea manual arriba.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Descuento global y totales rápidos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">Descuento Global Adicional</label>
                  <div className="flex items-center gap-2">
                    <select
                      disabled={isReadOnly}
                      value={globalDiscountType}
                      onChange={(e) => {
                        setGlobalDiscountType(e.target.value === 'percent' ? 'percent' : 'amount');
                        setIsDirty(true);
                      }}
                      className="h-10 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                    >
                      <option value="amount">Monto (C$)</option>
                      <option value="percent">Porcentaje (%)</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={isReadOnly}
                      value={globalDiscountValue || ''}
                      onChange={(e) => {
                        setGlobalDiscountValue(parseFloat(e.target.value) || 0);
                        setIsDirty(true);
                      }}
                      placeholder="0.00"
                      className="flex-1 h-10 px-3 bg-white border border-slate-200 rounded-xl text-right font-mono tabular-nums text-xs font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal Bruto:</span>
                    <span>{formatTicketMoney(calculated.subtotalBruto)}</span>
                  </div>
                  <div className="flex justify-between text-rose-600">
                    <span>Descuento Total:</span>
                    <span>-{formatTicketMoney(calculated.discountTotal)}</span>
                  </div>
                  {!esCuotaFija && (
                    <div className="flex justify-between text-slate-600">
                      <span>IVA:</span>
                      <span>{formatTicketMoney(calculated.taxTotal)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-slate-950 text-sm pt-1 border-t border-slate-200">
                    <span>Total Factura:</span>
                    <span>{formatTicketMoney(calculated.total)}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Bloque 3: Pago, Entrega, Retenciones y Notas */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard size={16} className="text-slate-700" />
                  <h2 className="text-sm font-bold text-slate-900">Condición de Pago, Envío y Notas</h2>
                </div>
                <span className="text-xs text-slate-400">Liquidación comercial</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Condición de Venta</label>
                  <select
                    disabled={isReadOnly}
                    value={paymentTerm}
                    onChange={(e) => {
                      const nextTerm = e.target.value === 'Crédito' ? 'Crédito' : 'Contado';
                      setPaymentTerm(nextTerm);
                      if (nextTerm === 'Crédito' && paymentMethod !== 'Crédito') {
                        setPaymentMethod('Crédito');
                      } else if (nextTerm === 'Contado' && paymentMethod === 'Crédito') {
                        setPaymentMethod('Efectivo');
                        setAmountPaid(calculated.netoACobrar);
                      }
                      setIsDirty(true);
                    }}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                  >
                    <option value="Contado">Contado</option>
                    <option value="Crédito">Crédito</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Método de Pago</label>
                  <select
                    disabled={isReadOnly}
                    value={paymentMethod}
                    onChange={(e) => {
                      setPaymentMethod(e.target.value);
                      setIsDirty(true);
                    }}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
                  >
                    <option value="Efectivo">Efectivo</option>
                    <option value="Tarjeta de Crédito/Débito">Tarjeta de Crédito / Débito</option>
                    <option value="Transferencia Bancaria">Transferencia Bancaria</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Depósito">Depósito</option>
                    <option value="Mixto">Mixto (Efectivo + Banco)</option>
                    <option value="Crédito">Crédito</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {paymentTerm === 'Crédito' ? 'Prima Inicial (C$)' : 'Monto Recibido (C$)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={isReadOnly}
                    value={amountPaid}
                    onChange={(e) => {
                      setAmountPaid(parseFloat(e.target.value) || 0);
                      setIsDirty(true);
                    }}
                    className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-right font-mono tabular-nums text-xs font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {(paymentMethod === 'Transferencia Bancaria' ||
                paymentMethod === 'Tarjeta de Crédito/Débito' ||
                paymentMethod === 'Cheque' ||
                paymentMethod === 'Depósito' ||
                paymentMethod === 'Mixto') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Cuenta Bancaria</label>
                    <select
                      disabled={isReadOnly}
                      value={bankAccountCodigo}
                      onChange={(e) => {
                        setBankAccountCodigo(e.target.value);
                        setIsDirty(true);
                      }}
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar cuenta --</option>
                      {bankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.codigo}>
                          {acc.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Referencia / Voucher</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={paymentReference}
                      onChange={(e) => {
                        setPaymentReference(e.target.value);
                        setIsDirty(true);
                      }}
                      placeholder="N° de transferencia o bauche"
                      className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>
              )}

              {paymentMethod === 'Mixto' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Parte en Efectivo (C$)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={isReadOnly}
                      value={cashAmount}
                      onChange={(e) => {
                        setCashAmount(parseFloat(e.target.value) || 0);
                        setIsDirty(true);
                      }}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-right font-mono tabular-nums text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Parte en Banco / Tarjeta (C$)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={isReadOnly}
                      value={bankAmount}
                      onChange={(e) => {
                        setBankAmount(parseFloat(e.target.value) || 0);
                        setIsDirty(true);
                      }}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-right font-mono tabular-nums text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              {paymentTerm === 'Crédito' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-amber-50/50 border border-amber-200 rounded-xl p-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Plazo de Crédito (días)</label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      disabled={isReadOnly}
                      value={creditDays}
                      onChange={(e) => {
                        setCreditDays(parseInt(e.target.value, 10) || 30);
                        setIsDirty(true);
                      }}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg font-mono tabular-nums text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Fecha de Vencimiento</label>
                    <input
                      type="date"
                      disabled={isReadOnly}
                      value={expirationDate}
                      onChange={(e) => {
                        setExpirationDate(e.target.value);
                        setIsDirty(true);
                      }}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Envío a domicilio */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={isDelivery}
                    onChange={(e) => {
                      setIsDelivery(e.target.checked);
                      setIsDirty(true);
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-slate-900"
                  />
                  <Truck size={14} className="text-slate-600" />
                  <span>Incluye envío / entrega a domicilio</span>
                </label>

                {isDelivery && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Teléfono de Entrega</label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={deliveryPhone}
                        onChange={(e) => {
                          setDeliveryPhone(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Dirección de Entrega</label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={deliveryAddress}
                        onChange={(e) => {
                          setDeliveryAddress(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Indicaciones de Envío</label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={deliveryNotes}
                        onChange={(e) => {
                          setDeliveryNotes(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Retenciones */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isReadOnly}
                      checked={applyRetencion1}
                      onChange={(e) => {
                        setApplyRetencion1(e.target.checked);
                        setIsDirty(true);
                      }}
                      className="w-4 h-4 rounded border-slate-300"
                    />
                    <span>Retención IMI 1%</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isReadOnly}
                      checked={applyRetencion2}
                      onChange={(e) => {
                        setApplyRetencion2(e.target.checked);
                        setIsDirty(true);
                      }}
                      className="w-4 h-4 rounded border-slate-300"
                    />
                    <span>Retención IR 2%</span>
                  </label>
                </div>

                {(applyRetencion1 || applyRetencion2) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">N° Constancia de Retención</label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={retencionComprobante}
                        onChange={(e) => {
                          setRetencionComprobante(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Fecha Constancia</label>
                      <input
                        type="date"
                        disabled={isReadOnly}
                        value={retencionFechaConstancia}
                        onChange={(e) => {
                          setRetencionFechaConstancia(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Código SIRO CLUB emitido con la factura */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Sparkles size={14} className="text-emerald-600" />
                    <span>Código SIRO CLUB de la Venta</span>
                  </div>
                  {!isReadOnly && (
                    <div className="flex items-center gap-1.5">
                      {siroClubIssuedCode.trim() && (
                        <button
                          type="button"
                          disabled={issuingClubCode}
                          onClick={async () => {
                            if (!draftInvoice) return;
                            setIssuingClubCode(true);
                            setErrorMsg('');
                            setSuccessMsg('');
                            try {
                              const res = await siroApiFetch<{ code: { code: string; status: string; expiresAt?: string } }>(
                                '/api/siro/club/codes/issue-for-sale',
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    orderRef: draftInvoice.number,
                                    code: siroClubIssuedCode.trim().toUpperCase(),
                                    clientName: draftInvoice.client?.name,
                                    validityDays: 30,
                                    channel: 'EDITOR_FACTURA',
                                  }),
                                }
                              );
                              setSiroClubIssuedCode(res.code.code);
                              setSiroClubIssuedExpiresAt(res.code.expiresAt || '');
                              setSuccessMsg(`Código ${res.code.code} habilitado en ${draftInvoice.number} (no repetible).`);
                              setIsDirty(true);
                            } catch (err: any) {
                              setErrorMsg(err?.message || 'No se pudo habilitar el código SIRO CLUB indicado.');
                            } finally {
                              setIssuingClubCode(false);
                            }
                          }}
                          className="py-1.5 px-3 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {issuingClubCode ? 'Validando...' : 'Habilitar código'}
                        </button>
                      )}
                      {!siroClubIssuedCode && (
                        <button
                          type="button"
                          disabled={issuingClubCode}
                          onClick={async () => {
                            if (!draftInvoice) return;
                            setIssuingClubCode(true);
                            setErrorMsg('');
                            setSuccessMsg('');
                            try {
                              const res = await siroApiFetch<{ code: { code: string; status: string; expiresAt?: string } }>(
                                '/api/siro/club/codes/issue-for-sale',
                                {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    orderRef: draftInvoice.number,
                                    clientName: draftInvoice.client?.name,
                                    validityDays: 30,
                                    channel: 'EDITOR_FACTURA',
                                  }),
                                }
                              );
                              setSiroClubIssuedCode(res.code.code);
                              setSiroClubIssuedExpiresAt(res.code.expiresAt || '');
                              setSuccessMsg(`Código existente ${res.code.code} habilitado (no repetible).`);
                              setIsDirty(true);
                            } catch (err: any) {
                              setErrorMsg(
                                err?.message ||
                                  'No hay códigos SIRO CLUB disponibles para asignar. Genera nuevos códigos en SIRO CLUB.'
                              );
                            } finally {
                              setIssuingClubCode(false);
                            }
                          }}
                          className="py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {issuingClubCode ? 'Asignando...' : 'Asignar código disponible'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={siroClubIssuedCode}
                    onChange={(e) => {
                      setSiroClubIssuedCode(e.target.value.toUpperCase());
                      setIsDirty(true);
                    }}
                    placeholder="SIRO-XXXX-XXXX (código existente)"
                    className="flex-1 h-9 px-3 bg-white border border-slate-200 rounded-xl font-mono text-xs font-bold uppercase text-slate-900 disabled:bg-slate-50"
                  />
                  {siroClubIssuedExpiresAt && (
                    <span className="text-[11px] text-slate-500 whitespace-nowrap">
                      Válido hasta {new Date(siroClubIssuedExpiresAt).toLocaleDateString('es-NI')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Usa únicamente códigos existentes generados en SIRO CLUB. Al asignarlo pasa a estado Habilitado y no se vuelve a repetir.
                </p>
              </div>

              {/* Notas */}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones / Notas del Comprobante</label>
                <textarea
                  rows={2}
                  disabled={isReadOnly}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Notas visibles en el comprobante o observaciones internas..."
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-slate-900 resize-none disabled:bg-slate-50"
                />
              </div>
            </section>
          </div>

          {/* COLUMNA DERECHA: ACCIONES + VISTA PREVIA EN VIVO */}
          <aside className="xl:col-span-5 xl:sticky xl:top-4 space-y-3">
            {/* Barra de acciones */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Receipt size={15} className="text-slate-600" />
                  <span>Vista Previa del Comprobante</span>
                </div>
                {isDirty && !isReadOnly && (
                  <span className="text-[11px] font-semibold text-amber-700">Cambios sin guardar</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  disabled={isReadOnly || isSaving}
                  className="col-span-2 h-10 px-4 bg-slate-950 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Save size={15} />
                  <span>{isSaving ? 'Guardando cambios...' : 'Guardar Cambios de Factura'}</span>
                </button>

                <button
                  type="button"
                  disabled={!isDirty || isReadOnly}
                  onClick={() => activeInvoice && loadFromInvoice(activeInvoice)}
                  className="h-9 px-3 border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw size={13} />
                  <span>Restablecer</span>
                </button>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => printTicketDocument(draftInvoice, company, true)}
                    className="flex-1 h-9 px-2.5 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                    title="Imprimir ticket"
                  >
                    <Printer size={13} />
                    <span>Imprimir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTicketPdf(draftInvoice, company, true)}
                    className="flex-1 h-9 px-2.5 border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                    title="Descargar PDF"
                  >
                    <FileDown size={13} />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Ticket térmico en vivo */}
            <div className="bg-slate-100 rounded-2xl border border-slate-200 p-4 flex justify-center">
              <div className="bg-white text-slate-900 w-full max-w-[380px] rounded-lg shadow-sm border border-slate-200 overflow-hidden">
                <div
                  className={`${fmt.templateStyle === 'minimalista' ? 'h-1' : 'h-1.5'} w-full`}
                  style={{ backgroundColor: fmt.accentColor || '#0f172a' }}
                />
                <div className="px-5 py-4 space-y-3.5">
                  <div className={fmt.headerAlign === 'left' ? 'text-left space-y-0.5' : 'text-center space-y-0.5'}>
                    {((fmt.mostrarLogoPrincipal && company.logoUrl) ||
                      (fmt.mostrarLogoSecundario && company.logoSecundarioUrl)) && (
                      <div
                        className={`flex items-center gap-3 pb-1.5 ${
                          fmt.headerAlign === 'left' ? 'justify-start' : 'justify-center'
                        }`}
                      >
                        {fmt.mostrarLogoPrincipal && company.logoUrl && (
                          <img
                            src={company.logoUrl}
                            alt={company.nombreComercial}
                            referrerPolicy="no-referrer"
                            style={{ height: `${clampLogoSizePx(fmt.logoSizePx, fmt.logoSize)}px`, maxWidth: '240px' }}
                            className="w-auto object-contain"
                          />
                        )}
                        {fmt.mostrarLogoSecundario && company.logoSecundarioUrl && (
                          <img
                            src={company.logoSecundarioUrl}
                            alt={company.marcaSecundaria || 'Marca'}
                            referrerPolicy="no-referrer"
                            style={{ height: `${Math.max(18, Math.round(clampLogoSizePx(fmt.logoSizePx, fmt.logoSize) * 0.78))}px`, maxWidth: '180px' }}
                            className="w-auto object-contain"
                          />
                        )}
                      </div>
                    )}
                    <h3
                      className="font-extrabold text-sm tracking-tight uppercase"
                      style={{ color: fmt.accentColor || '#0f172a' }}
                    >
                      {company.nombreComercial}
                    </h3>
                    {fmt.mostrarMarcaSecundaria && company.marcaSecundaria && (
                      <p className="text-[11px] font-bold text-slate-700">{company.marcaSecundaria}</p>
                    )}
                    {company.eslogan && (
                      <p className="text-[10.5px] italic text-slate-500">{company.eslogan}</p>
                    )}
                    {fmt.mostrarRazonSocial && company.razonSocial && company.razonSocial !== company.nombreComercial && (
                      <p className="text-[10.5px] text-slate-500">{company.razonSocial}</p>
                    )}
                    {fmt.mostrarRuc && company.ruc && (
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">RUC: {company.ruc}</p>
                    )}
                    {company.sucursal && (
                      <p className="text-[11px] text-slate-500">Sucursal: {company.sucursal}</p>
                    )}
                    {fmt.mostrarDireccion && company.direccion && (
                      <p className="text-[11px] text-slate-500">{company.direccion}</p>
                    )}
                    {(company.telefono || company.whatsapp) && (
                      <p className="text-[11px] text-slate-500">
                        {[company.telefono ? `Tel: ${company.telefono}` : '', company.whatsapp ? `WA: ${company.whatsapp}` : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {((fmt.mostrarEmail && company.email) || (fmt.mostrarSitioWeb && company.sitioWeb)) && (
                      <p className="text-[10.5px] text-slate-500">
                        {[fmt.mostrarEmail ? company.email : '', fmt.mostrarSitioWeb ? company.sitioWeb : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {fmt.mostrarRedesSociales && company.redesSociales && (
                      <p className="text-[10.5px] text-slate-500">{company.redesSociales}</p>
                    )}
                  </div>

                  <div className="border-y border-dashed border-slate-300 py-2.5 space-y-1.5 text-[11px]">
                    <div className="flex justify-between items-baseline">
                      <span
                        className="font-bold uppercase tracking-wider"
                        style={{ color: fmt.accentColor || '#64748b' }}
                      >
                        {fmt.tituloFactura || 'Factura Comercial'}
                      </span>
                      <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                        {draftInvoice.number}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-y-0.5">
                      <span className="text-slate-500">Fecha</span>
                      <span className="text-right font-mono tabular-nums text-slate-800">
                        {formatTicketDateTime(draftInvoice.date)}
                      </span>
                      <span className="text-slate-500">Condición</span>
                      <span className="text-right font-semibold text-slate-900">
                        {getInvoiceStatusLabel(draftInvoice)}
                      </span>
                      <span className="text-slate-500">Atendido por</span>
                      <span className="text-right text-slate-800 truncate">
                        {draftInvoice.sellerName || 'Caja Principal'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Cliente</span>
                      <span className="font-bold text-slate-900 text-right truncate">
                        {draftInvoice.client.name}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">RUC / Cédula</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {draftInvoice.client.ruc || 'CF'}
                      </span>
                    </div>
                    {isDelivery && draftInvoice.deliveryAddress && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Entrega</span>
                        <span className="text-slate-700 text-right truncate">
                          {draftInvoice.deliveryAddress}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-dashed border-slate-300 pt-2.5 space-y-2">
                    <div className="grid grid-cols-12 text-[10px] font-bold uppercase text-slate-400">
                      <span className="col-span-6">Descripción</span>
                      <span className="col-span-2 text-right">Cant</span>
                      <span className="col-span-4 text-right">Subtotal</span>
                    </div>
                    {draftInvoice.items.map((it, i) => (
                      <div key={i} className="grid grid-cols-12 text-[11px] items-baseline gap-1">
                        <div className="col-span-6 truncate font-medium text-slate-800" title={it.name}>
                          {it.name}
                        </div>
                        <div className="col-span-2 text-right font-mono tabular-nums text-slate-600">
                          {Number(it.quantity || 0)}
                        </div>
                        <div className="col-span-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatTicketMoney(it.subtotal)}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-dashed border-slate-300 pt-2.5 space-y-1 text-[11px] font-mono tabular-nums">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span>{formatTicketMoney(draftInvoice.subtotal)}</span>
                    </div>
                    {Number(draftInvoice.discountTotal || 0) > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span>Descuento</span>
                        <span>-{formatTicketMoney(draftInvoice.discountTotal || 0)}</span>
                      </div>
                    )}
                    {!esCuotaFija && Number(draftInvoice.taxTotal || 0) > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>IVA</span>
                        <span>{formatTicketMoney(draftInvoice.taxTotal)}</span>
                      </div>
                    )}
                    {Number(draftInvoice.totalRetenciones || 0) > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Retenciones</span>
                        <span>-{formatTicketMoney(draftInvoice.totalRetenciones || 0)}</span>
                      </div>
                    )}
                    <div
                      className="flex justify-between font-extrabold text-sm pt-1 border-t border-slate-200"
                      style={{ color: fmt.accentColor || '#020617' }}
                    >
                      <span>TOTAL</span>
                      <span>{formatTicketMoney(draftInvoice.netoACobrar ?? draftInvoice.total)}</span>
                    </div>
                  </div>

                  {fmt.mostrarSiroClub && (draftInvoice.siroClubIssuedCode || draftInvoice.siroClubCode) && (
                    <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50 px-3 py-2 text-center space-y-0.5">
                      {draftInvoice.siroClubIssuedCode && (
                        <>
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-600">
                            Código SIRO CLUB de tu compra
                          </p>
                          <p
                            className="font-mono text-xs font-black tracking-widest"
                            style={{ color: fmt.accentColor || '#0f172a' }}
                          >
                            {draftInvoice.siroClubIssuedCode}
                          </p>
                        </>
                      )}
                      {draftInvoice.siroClubCode && (
                        <p className="text-[9.5px] font-mono text-slate-600">
                          Canjeado: {draftInvoice.siroClubCode}
                        </p>
                      )}
                    </div>
                  )}

                  {draftInvoice.notes && (
                    <div className="text-[11px] text-slate-500 border-t border-dashed border-slate-200 pt-2">
                      Nota: {draftInvoice.notes}
                    </div>
                  )}

                  <div className="text-center space-y-0.5 pt-1">
                    <p className="text-[10.5px] font-bold text-slate-700">
                      {fmt.mensajeGracias || '¡Gracias por su preferencia!'}
                    </p>
                    {fmt.mostrarLeyendaLegal && (
                      <p className="text-[9.5px] text-slate-400 leading-snug">{company.leyendaLegal}</p>
                    )}
                    {fmt.piePersonalizado && (
                      <p className="text-[9.5px] text-slate-400 leading-snug">{fmt.piePersonalizado}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </form>
      )}
    </div>
  );
}
