import { Client, CreditDebitNote, Invoice, Purchase, PurchaseOrder, Supplier } from '../types';
import { getSupplierPendingDebt } from './supplierCreditValidation';
import { formatMoney } from './formatters';

export interface EntityDeletionCheckResult {
  canDelete: boolean;
  movementCount: number;
  pendingBalance: number;
  reasons: string[];
  summaryMessage: string;
}

const GENERIC_PLACEHOLDERS = new Set([
  '',
  's/n',
  'sn',
  'n/a',
  'na',
  'sin ruc',
  'cf',
  'consumidor final',
  'clientes varios',
  'varios',
  'varios / no especificado',
]);

function normalizeText(value?: string | null): string {
  return String(value ?? '').trim().toLowerCase();
}

function isRealIdentifier(value?: string | null): boolean {
  const norm = normalizeText(value);
  if (!norm || GENERIC_PLACEHOLDERS.has(norm)) return false;
  if (/^ruc-\d{6}$/i.test(norm)) return false;
  return true;
}

function matchesClientRecord(client: Client, ref?: Client | null): boolean {
  if (!ref) return false;
  if (client.id && ref.id && client.id === ref.id) return true;

  if (isRealIdentifier(client.ruc) && isRealIdentifier(ref.ruc) && normalizeText(client.ruc) === normalizeText(ref.ruc)) {
    return true;
  }

  if (isRealIdentifier(client.cedula) && isRealIdentifier(ref.cedula) && normalizeText(client.cedula) === normalizeText(ref.cedula)) {
    return true;
  }

  const clientNames = [client.name, client.nombreComercial, client.razonSocial]
    .map(normalizeText)
    .filter(n => n && !GENERIC_PLACEHOLDERS.has(n));
  const refName = normalizeText(ref.name || ref.nombreComercial);
  if (!ref.id && refName && clientNames.includes(refName)) {
    return true;
  }

  return false;
}

function matchesSupplierRecord(supplier: Supplier, ref?: Supplier | null): boolean {
  if (!ref) return false;
  if (supplier.id && ref.id && supplier.id === ref.id) return true;

  if (isRealIdentifier(supplier.ruc) && isRealIdentifier(ref.ruc) && normalizeText(supplier.ruc) === normalizeText(ref.ruc)) {
    return true;
  }

  if (isRealIdentifier(supplier.cedula) && isRealIdentifier(ref.cedula) && normalizeText(supplier.cedula) === normalizeText(ref.cedula)) {
    return true;
  }

  const supplierNames = [supplier.name, supplier.nombreComercial, supplier.razonSocial]
    .map(normalizeText)
    .filter(n => n && !GENERIC_PLACEHOLDERS.has(n));
  const refName = normalizeText(ref.name || ref.nombreComercial);
  if (!ref.id && refName && supplierNames.includes(refName)) {
    return true;
  }

  return false;
}

/**
 * Calcula el saldo pendiente en Cuentas por Cobrar (CxC) de un cliente.
 */
export function getClientPendingBalance(client: Client, invoices: Invoice[]): number {
  let pendingFromInvoices = 0;

  for (const inv of invoices) {
    if (!inv || !matchesClientRecord(client, inv.client)) continue;
    if (inv.documentType === 'proforma') continue;
    if (inv.status === 'anulada' || inv.status === 'reembolsada') continue;

    const statusLower = normalizeText(inv.paymentStatus);
    const methodLower = normalizeText(inv.paymentMethod);
    const isPaid = statusLower === 'pagado';
    const isCreditOrPending =
      statusLower === 'pendiente' ||
      statusLower === 'pendiente_y_envio' ||
      statusLower === 'parcial' ||
      inv.paymentTerm === 'Crédito' ||
      methodLower.includes('crédito') ||
      methodLower.includes('credito');

    if (isPaid || !isCreditOrPending) continue;

    const baseAmount = Number(inv.netoACobrar ?? inv.total ?? 0);
    const paidFromHistory = (inv.payments || []).reduce((acc, p) => {
      if (p.type === 'nota_debito') return acc - Number(p.amount || 0);
      return acc + Number(p.amount || 0);
    }, 0);
    const effectivePaid = paidFromHistory > 0 ? paidFromHistory : Number(inv.amountPaid || 0);
    pendingFromInvoices += Math.max(0, baseAmount - effectivePaid);
  }

  const recordedSaldo = Math.max(0, Number(client.saldoCxC || 0));
  return Number(Math.max(pendingFromInvoices, recordedSaldo).toFixed(2));
}

/**
 * Valida si un cliente puede eliminarse. Bloquea la eliminación cuando el cliente
 * tiene facturas/ventas, proformas, notas de crédito/débito o saldo pendiente en CxC.
 */
export function validateClientDeletion(
  client: Client | null | undefined,
  context: {
    invoices: Invoice[];
    creditDebitNotes?: CreditDebitNote[];
  }
): EntityDeletionCheckResult {
  if (!client) {
    return {
      canDelete: false,
      movementCount: 0,
      pendingBalance: 0,
      reasons: ['Cliente no encontrado.'],
      summaryMessage: 'No se encontró el cliente seleccionado.',
    };
  }

  const relatedInvoices = (context.invoices || []).filter(inv => matchesClientRecord(client, inv.client));
  const relatedNotes = (context.creditDebitNotes || []).filter(n => matchesClientRecord(client, n.client));
  const pendingBalance = getClientPendingBalance(client, context.invoices || []);

  const invoiceCount = relatedInvoices.length;
  const noteCount = relatedNotes.length;
  const movementCount = invoiceCount + noteCount;

  const reasons: string[] = [];
  if (invoiceCount > 0) {
    reasons.push(`${invoiceCount} factura(s)/venta(s) registrada(s)`);
  }
  if (noteCount > 0) {
    reasons.push(`${noteCount} nota(s) de crédito/débito`);
  }
  if (pendingBalance > 0.005) {
    reasons.push(`saldo pendiente CxC de C$ ${formatMoney(pendingBalance)}`);
  }

  if (reasons.length > 0) {
    const displayName = client.nombreComercial || client.name;
    return {
      canDelete: false,
      movementCount,
      pendingBalance,
      reasons,
      summaryMessage: `No se puede eliminar al cliente "${displayName}" porque presenta movimientos o saldos (${reasons.join(', ')}). Puede cambiar su estado a "Inactivo" en su ficha.`,
    };
  }

  return {
    canDelete: true,
    movementCount: 0,
    pendingBalance: 0,
    reasons: [],
    summaryMessage: '',
  };
}

function countMatchingExpensesFromStorage(supplier: Supplier): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = window.localStorage.getItem('erp_gastos');
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;

    const supplierNames = [supplier.name, supplier.nombreComercial, supplier.razonSocial]
      .map(normalizeText)
      .filter(n => n && !GENERIC_PLACEHOLDERS.has(n));
    const supplierRuc = isRealIdentifier(supplier.ruc) ? normalizeText(supplier.ruc) : '';

    return parsed.filter((g: any) => {
      if (!g) return false;
      if (g.proveedorId && supplier.id && g.proveedorId === supplier.id) return true;
      const gRuc = isRealIdentifier(g.proveedorRuc) ? normalizeText(g.proveedorRuc) : '';
      if (supplierRuc && gRuc && gRuc === supplierRuc) return true;
      const gName = normalizeText(g.proveedor);
      if (gName && supplierNames.includes(gName)) return true;
      return false;
    }).length;
  } catch {
    return 0;
  }
}

/**
 * Valida si un proveedor puede eliminarse. Bloquea la eliminación cuando el proveedor
 * tiene compras, órdenes de compra, gastos operativos o saldo pendiente en CxP.
 */
export function validateSupplierDeletion(
  supplier: Supplier | null | undefined,
  context: {
    purchases: Purchase[];
    purchaseOrders?: PurchaseOrder[];
    gastosCountOverride?: number;
  }
): EntityDeletionCheckResult {
  if (!supplier) {
    return {
      canDelete: false,
      movementCount: 0,
      pendingBalance: 0,
      reasons: ['Proveedor no encontrado.'],
      summaryMessage: 'No se encontró el proveedor seleccionado.',
    };
  }

  const relatedPurchases = (context.purchases || []).filter(p => matchesSupplierRecord(supplier, p.supplier));
  const relatedOrders = (context.purchaseOrders || []).filter(o => matchesSupplierRecord(supplier, o.supplier));
  const expenseCount =
    context.gastosCountOverride !== undefined
      ? context.gastosCountOverride
      : countMatchingExpensesFromStorage(supplier);

  const pendingFromPurchases = getSupplierPendingDebt(supplier, context.purchases || []);
  const recordedSaldo = Math.max(0, Number(supplier.saldoCxP || 0));
  const pendingBalance = Number(Math.max(pendingFromPurchases, recordedSaldo).toFixed(2));

  const purchaseCount = relatedPurchases.length;
  const orderCount = relatedOrders.length;
  const movementCount = purchaseCount + orderCount + expenseCount;

  const reasons: string[] = [];
  if (purchaseCount > 0) {
    reasons.push(`${purchaseCount} factura(s) de compra`);
  }
  if (orderCount > 0) {
    reasons.push(`${orderCount} orden(es) de compra`);
  }
  if (expenseCount > 0) {
    reasons.push(`${expenseCount} gasto(s) operativo(s)`);
  }
  if (pendingBalance > 0.005) {
    reasons.push(`saldo pendiente CxP de C$ ${formatMoney(pendingBalance)}`);
  }

  if (reasons.length > 0) {
    const displayName = supplier.nombreComercial || supplier.name;
    return {
      canDelete: false,
      movementCount,
      pendingBalance,
      reasons,
      summaryMessage: `No se puede eliminar al proveedor "${displayName}" porque presenta movimientos o saldos (${reasons.join(', ')}). Puede cambiar su estado a "Inactivo" en su ficha.`,
    };
  }

  return {
    canDelete: true,
    movementCount: 0,
    pendingBalance: 0,
    reasons: [],
    summaryMessage: '',
  };
}
