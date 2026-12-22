import { encryptField, decryptField } from './crypto';
import { sanitizePlainText } from '../utils/sanitizeExport';

const round2 = (n: number): number => {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeInputValueDeep(val: any, depth = 0): any {
  if (depth > 8 || val === null || val === undefined) return val;
  if (typeof val === 'string') return sanitizePlainText(val, 8000);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map((item) => sanitizeInputValueDeep(item, depth + 1));
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (BLOCKED_KEYS.has(k) || typeof v === 'function') continue;
      out[k] = sanitizeInputValueDeep(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function pickAllowedFields<T extends Record<string, any>>(
  raw: unknown,
  allowedKeys: readonly string[]
): Partial<T> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, any>;
  const out: Record<string, any> = {};
  for (const key of allowedKeys) {
    if (BLOCKED_KEYS.has(key)) continue;
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined && typeof source[key] !== 'function') {
      out[key] = sanitizeInputValueDeep(source[key]);
    }
  }
  return out as Partial<T>;
}

const SALE_ALLOWED_KEYS = [
  'number', 'documentType', 'date', 'fecha', 'dueDate', 'expirationDate',
  'client', 'items', 'paymentMethod', 'metodoPago', 'paymentReference', 'paymentTerm', 'paymentStatus',
  'cashAmount', 'bankAmount', 'cardAmount', 'globalDiscountType', 'globalDiscountValue',
  'amountPaid', 'changeAmount', 'paidUSD', 'paidNIO', 'exchangeRate', 'exchangeRateUsed',
  'sellerName', 'notes', 'status', 'isExempt', 'deliveryPhone', 'deliveryAddress', 'deliveryNotes',
  'payments', 'applyRetencion1', 'applyRetencion2', 'retencionComprobante',
  'bankAccountCodigo', 'bankAccountName', 'creditDays', 'bodegaId', 'bodegaNombre',
  'metodoCosteo', 'autorizacionStockNegativo',
  'siroClubCode', 'siroClubDiscountAmount', 'siroClubPrizeName',
  'siroClubIssuedCode', 'siroClubIssuedExpiresAt', 'siroClubIssuedChannel'
] as const;

export function sanitizeAndRecalculateSale(raw: any, actorEmail: string, forcedId?: string): Record<string, any> {
  const clean = pickAllowedFields<Record<string, any>>(raw, SALE_ALLOWED_KEYS);
  const nowIso = new Date().toISOString();
  const docId = forcedId || (typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : `sale_${Date.now()}`);

  const rawItems = Array.isArray(clean.items) ? clean.items : [];
  let subtotalBruto = 0;
  let lineDiscountSum = 0;
  let lineTaxSum = 0;
  let ventasGravadas = 0;
  let ventasExentas = 0;
  let costoTotalVenta = 0;

  const normalizedItems = rawItems.map((it: any) => {
    const qty = Math.max(0, Number(it?.quantity ?? 0));
    const price = Math.max(0, Number(it?.price ?? 0));
    const discountPct = Math.min(100, Math.max(0, Number(it?.discountPercent ?? 0)));
    const gross = round2(qty * price);
    const lineDiscount = round2(gross * (discountPct / 100));
    const lineNet = round2(gross - lineDiscount);

    const isItemExempt = Boolean(clean.isExempt) || Boolean(it?.isExempt) || it?.taxType === 'sin_iva' || it?.taxType === 'exento' || Number(it?.taxRate) === 0;
    const rate = isItemExempt ? 0 : (Number.isFinite(Number(it?.taxRate)) ? Math.max(0, Math.min(1, Number(it.taxRate) > 1 ? Number(it.taxRate) / 100 : Number(it.taxRate))) : 0.15);
    const lineTax = round2(lineNet * rate);

    subtotalBruto = round2(subtotalBruto + gross);
    lineDiscountSum = round2(lineDiscountSum + lineDiscount);
    lineTaxSum = round2(lineTaxSum + lineTax);
    if (rate > 0) ventasGravadas = round2(ventasGravadas + lineNet);
    else ventasExentas = round2(ventasExentas + lineNet);

    const unitCost = Math.max(0, Number(it?.costoUnitarioCongelado ?? it?.cost ?? 0));
    costoTotalVenta = round2(costoTotalVenta + qty * unitCost);

    return {
      productId: String(it?.productId || ''),
      code: String(it?.code || ''),
      name: String(it?.name || ''),
      unit: it?.unit ? String(it.unit) : undefined,
      quantity: qty,
      price: round2(price),
      taxRate: rate,
      discountPercent: discountPct,
      subtotal: lineNet,
      isExempt: isItemExempt,
      taxType: it?.taxType,
      bodegaId: it?.bodegaId ? String(it.bodegaId) : undefined,
      bodegaNombre: it?.bodegaNombre ? String(it.bodegaNombre) : undefined,
      cost: round2(unitCost),
    };
  });

  // Fallback only when sync/legacy document carries scalar amounts without itemized breakdown
  if (normalizedItems.length === 0) {
    subtotalBruto = Math.max(0, round2(Number(raw?.subtotal || 0)));
  }

  let globalDiscountAmount = 0;
  if (clean.globalDiscountType === 'percent' && Number(clean.globalDiscountValue || 0) > 0) {
    const pct = Math.min(100, Math.max(0, Number(clean.globalDiscountValue)));
    globalDiscountAmount = round2((subtotalBruto - lineDiscountSum) * (pct / 100));
  } else if (Number(clean.globalDiscountValue || 0) > 0) {
    globalDiscountAmount = Math.min(subtotalBruto - lineDiscountSum, Math.max(0, round2(Number(clean.globalDiscountValue))));
  }

  const discountTotal = round2(lineDiscountSum + globalDiscountAmount);
  const subtotalNeto = Math.max(0, round2(subtotalBruto - discountTotal));

  let taxTotal = 0;
  if (normalizedItems.length > 0) {
    const afterLine = Math.max(0.01, subtotalBruto - lineDiscountSum);
    const globalFactor = globalDiscountAmount > 0 ? Math.max(0, 1 - globalDiscountAmount / afterLine) : 1;
    taxTotal = clean.isExempt ? 0 : round2(lineTaxSum * globalFactor);
  } else {
    taxTotal = clean.isExempt ? 0 : Math.max(0, round2(Number(raw?.taxTotal ?? raw?.iva ?? 0)));
  }

  const total = round2(subtotalNeto + taxTotal);
  const applyR1 = Boolean(clean.applyRetencion1);
  const applyR2 = Boolean(clean.applyRetencion2);
  const retencion1Monto = applyR1 ? round2(subtotalNeto * 0.01) : 0;
  const retencion2Monto = applyR2 ? round2(subtotalNeto * 0.02) : 0;
  const totalRetenciones = round2(retencion1Monto + retencion2Monto);
  const netoACobrar = Math.max(0, round2(total - totalRetenciones));

  const docDate = String(clean.date || clean.fecha || nowIso).slice(0, 10);

  return {
    ...clean,
    id: docId,
    date: clean.date || docDate,
    fecha: clean.fecha || nowIso,
    items: normalizedItems.length > 0 ? normalizedItems : clean.items || [],
    subtotal: subtotalBruto,
    discountTotal,
    globalDiscountAmount,
    ventasGravadas,
    ventasExentas,
    taxTotal,
    total,
    retencion1Monto,
    retencion2Monto,
    totalRetenciones,
    netoACobrar,
    costoTotalVenta: normalizedItems.length > 0 ? costoTotalVenta : round2(Number(raw?.costoTotalVenta || 0)),
    actualizadoPor: actorEmail,
    updatedAt: nowIso
  };
}

const PURCHASE_ALLOWED_KEYS = [
  'number', 'date', 'fecha', 'supplier', 'items', 'gastosCompra',
  'paymentStatus', 'paymentMethod', 'metodoPago', 'paymentTerm', 'notes', 'payments',
  'expirationDate', 'orderNumber', 'linkedOrderId', 'invoiceSeries', 'sucursal', 'bodega',
  'receptionDate', 'receiverName', 'remisionNumber', 'creditDays', 'paymentReference',
  'discountTotal', 'applyRetencion1', 'applyRetencion2', 'tipoRetencionDgi',
  'alicuotaRetencionIr', 'retencionComprobante', 'bankAccountCodigo', 'bankAccountName',
  'origenFondos', 'cuentaBancariaId', 'cuentaBancariaNombre',
  'classification', 'tipoCompra', 'cuentaDebitoCodigo', 'isExempt',
  'status', 'estado', 'anuladaEn', 'anuladaPor', 'motivoAnulacion',
  'asientoId', 'numeroAsiento', 'accountingStatus', 'accountingError'
] as const;

export function sanitizeAndRecalculatePurchase(raw: any, actorEmail: string, forcedId?: string): Record<string, any> {
  const clean = pickAllowedFields<Record<string, any>>(raw, PURCHASE_ALLOWED_KEYS);
  const nowIso = new Date().toISOString();
  const docId = forcedId || (typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : `pur_${Date.now()}`);

  const rawItems = Array.isArray(clean.items) ? clean.items : [];
  let subtotal = 0;
  let taxTotal = 0;

  const normalizedItems = rawItems.map((it: any) => {
    const qty = Math.max(0, Number(it?.quantity ?? 0));
    const cost = Math.max(0, Number(it?.cost ?? 0));
    const lineSub = round2(qty * cost);
    const isExempt = Boolean(clean.isExempt) || it?.taxType === 'sin_iva' || it?.taxType === 'exento' || Number(it?.taxRate) === 0;
    const rate = isExempt ? 0 : (Number.isFinite(Number(it?.taxRate)) ? Math.max(0, Math.min(1, Number(it.taxRate) > 1 ? Number(it.taxRate) / 100 : Number(it.taxRate))) : 0.15);
    const lineTax = round2(lineSub * rate);

    subtotal = round2(subtotal + lineSub);
    taxTotal = round2(taxTotal + lineTax);

    return {
      ...pickAllowedFields(it, [
        'productId', 'code', 'name', 'unit', 'taxType', 'gastoAsignadoLinea', 'gastoAsignadoUnitario',
        'costoPuestoBodega', 'utilidadPorcentaje', 'modoUtilidad', 'aplicaImpuestoVenta',
        'tasaImpuestoVenta', 'precioVentaBase', 'precioVentaFinal', 'precioActualizadoEnCatalogo'
      ]),
      quantity: qty,
      cost: round2(cost),
      taxRate: rate,
      subtotal: lineSub
    };
  });

  if (normalizedItems.length === 0) {
    subtotal = Math.max(0, round2(Number(raw?.subtotal || 0)));
    taxTotal = clean.isExempt ? 0 : Math.max(0, round2(Number(raw?.taxTotal ?? raw?.iva ?? 0)));
  }

  const discountTotal = Math.min(subtotal, Math.max(0, round2(Number(clean.discountTotal || 0))));
  const baseImponible = Math.max(0, round2(subtotal - discountTotal));
  const total = round2(baseImponible + taxTotal);

  const retencion1Monto = clean.applyRetencion1 ? round2(baseImponible * 0.01) : 0;

  let ret2Rate = 0.02;
  if (clean.alicuotaRetencionIr !== undefined && Number.isFinite(Number(clean.alicuotaRetencionIr))) {
    const parsedRate = Number(clean.alicuotaRetencionIr);
    ret2Rate = parsedRate > 1 ? parsedRate / 100 : parsedRate;
    ret2Rate = Math.max(0, Math.min(0.35, ret2Rate));
  } else if (clean.tipoRetencionDgi === 'HONORARIOS_10') {
    ret2Rate = 0.10;
  } else if (clean.tipoRetencionDgi === 'ARRENDAMIENTO_12') {
    ret2Rate = 0.12;
  } else if (clean.tipoRetencionDgi === 'EXENTO') {
    ret2Rate = 0;
  }

  const retencion2Monto = clean.applyRetencion2 ? round2(baseImponible * ret2Rate) : 0;
  const retencionIVAMonto = Math.max(0, round2(Number(raw?.retencionIVAMonto || 0)));
  const totalRetenciones = round2(retencion1Monto + retencion2Monto + retencionIVAMonto);
  const netoAPagar = Math.max(0, round2(total - totalRetenciones));

  const gastosDetalle = Array.isArray(clean.gastosCompra?.detalle)
    ? clean.gastosCompra.detalle.map((d: any) => ({
        id: String(d?.id || `gc_${Date.now()}`),
        concepto: String(d?.concepto || ''),
        monto: Math.max(0, round2(Number(d?.monto || 0)))
      }))
    : [];
  const gastosCompraTotal = round2(gastosDetalle.reduce((acc: number, d: any) => acc + d.monto, 0));

  return {
    ...clean,
    id: docId,
    date: clean.date || String(clean.fecha || nowIso).slice(0, 10),
    fecha: clean.fecha || nowIso,
    items: normalizedItems.length > 0 ? normalizedItems : clean.items || [],
    subtotal,
    discountTotal,
    taxTotal,
    total,
    retencion1Monto,
    retencion2Monto,
    alicuotaRetencionIr: ret2Rate,
    totalRetenciones,
    netoAPagar,
    ...(clean.gastosCompra
      ? {
          gastosCompra: {
            ...pickAllowedFields(clean.gastosCompra, ['metodoProrrateo', 'formaPago', 'cuentaPagoCodigo', 'cuentaPagoNombre', 'capitalizarEnInventario']),
            detalle: gastosDetalle,
            total: gastosCompraTotal
          }
        }
      : {}),
    costoTotalBodega: round2(baseImponible + gastosCompraTotal),
    actualizadoPor: actorEmail,
    updatedAt: nowIso
  };
}

const EXPENSE_ALLOWED_KEYS = [
  'codigo', 'concepto', 'descripcion', 'fecha', 'date', 'fechaVencimiento', 'fechaPago',
  'tipoDocumento', 'tipoComprobante', 'numeroComprobante',
  'proveedor', 'proveedorId', 'rucProveedor', 'proveedorRuc', 'categoria', 'categoriaId', 'subcategoria',
  'centroCostoId', 'centroCostoNombre', 'tipoGasto', 'cuentaContable', 'cuentaContableCodigo', 'cuentaContableGasto',
  'metodoPago', 'cajaBanco', 'origenFondos', 'cuentaBancariaId', 'cuentaBancariaNombre',
  'numeroReferencia', 'referenciaPago', 'estado', 'observaciones', 'notas',
  'aplicaIva', 'ivaAcreditable', 'ivaRecuperable', 'aplicaRetencion', 'porcentajeRetencion', 'tipoRetencion',
  'subtotal', 'monto', 'montoPagado', 'saldoPendiente', 'pagos',
  'moneda', 'tipoCambio', 'asientoId', 'reversionAsientoId', 'accountingStatus',
  'motivoAnulacion', 'fechaAnulacion', 'anuladoPor'
] as const;

export function sanitizeAndRecalculateExpense(raw: any, actorEmail: string, forcedId?: string): Record<string, any> {
  const clean = pickAllowedFields<Record<string, any>>(raw, EXPENSE_ALLOWED_KEYS);
  const nowIso = new Date().toISOString();
  const docId = forcedId || (typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : `exp_${Date.now()}`);

  const subtotal = Math.max(0, round2(Number(clean.subtotal ?? clean.monto ?? 0)));
  const iva = clean.aplicaIva ? round2(subtotal * 0.15) : 0;
  const pctRet = clean.aplicaRetencion
    ? Math.max(0, Math.min(35, Number(clean.porcentajeRetencion ?? 2)))
    : 0;
  const retencion = clean.aplicaRetencion ? round2(subtotal * (pctRet / 100)) : 0;
  const total = round2(subtotal + iva);
  const netoAPagar = Math.max(0, round2(total - retencion));

  const rawPagos = Array.isArray(clean.pagos) ? clean.pagos : [];
  const sanitizedPagos = rawPagos
    .filter((p: any) => p && Number(p.monto || 0) > 0)
    .map((p: any, idx: number) => ({
      id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `gp_${Date.now()}_${idx}`,
      fecha: String(p.fecha || clean.fechaPago || nowIso).slice(0, 10),
      monto: Math.max(0, round2(Number(p.monto || 0))),
      metodoPago: String(p.metodoPago || clean.metodoPago || 'EFECTIVO'),
      cajaBanco: p.cajaBanco ? String(p.cajaBanco) : undefined,
      origenFondos: p.origenFondos === 'BANCO' || String(p.metodoPago || '').toUpperCase() !== 'EFECTIVO' ? 'BANCO' : 'CAJA',
      cuentaBancariaId: p.cuentaBancariaId ? String(p.cuentaBancariaId) : undefined,
      cuentaBancariaNombre: p.cuentaBancariaNombre ? String(p.cuentaBancariaNombre) : undefined,
      referencia: p.referencia ? String(p.referencia).slice(0, 120) : '',
      notas: p.notas ? String(p.notas).slice(0, 300) : '',
      asientoId: p.asientoId,
      creadoEn: p.creadoEn ? String(p.creadoEn) : nowIso,
    }));

  const normEstado = String(clean.estado || 'PAGADO').trim().toUpperCase();
  let montoPagado = 0;
  let saldoPendiente = netoAPagar;
  let resolvedEstado = clean.estado || 'PAGADO';

  if (normEstado === 'ANULADO') {
    montoPagado = sanitizedPagos.length > 0
      ? round2(sanitizedPagos.reduce((s: number, p: any) => s + Number(p.monto || 0), 0))
      : Math.max(0, round2(Number(clean.montoPagado || 0)));
    saldoPendiente = 0;
    resolvedEstado = 'ANULADO';
  } else if (sanitizedPagos.length > 0) {
    montoPagado = Math.min(netoAPagar, round2(sanitizedPagos.reduce((s: number, p: any) => s + Number(p.monto || 0), 0)));
    saldoPendiente = Math.max(0, round2(netoAPagar - montoPagado));
    resolvedEstado = saldoPendiente <= 0.005 ? 'PAGADO' : 'PARCIAL';
  } else if (normEstado === 'PAGADO') {
    montoPagado = netoAPagar;
    saldoPendiente = 0;
    resolvedEstado = 'PAGADO';
  } else if (normEstado === 'PARCIAL') {
    montoPagado = Math.min(netoAPagar, Math.max(0, round2(Number(clean.montoPagado || 0))));
    saldoPendiente = Math.max(0, round2(netoAPagar - montoPagado));
    resolvedEstado = saldoPendiente <= 0.005 ? 'PAGADO' : (montoPagado > 0 ? 'PARCIAL' : 'PENDIENTE');
  } else {
    montoPagado = 0;
    saldoPendiente = netoAPagar;
    resolvedEstado = 'PENDIENTE';
  }

  return {
    ...clean,
    id: docId,
    fecha: clean.fecha || clean.date || nowIso,
    subtotal,
    monto: subtotal,
    iva,
    igv: iva,
    retencion,
    porcentajeRetencion: pctRet,
    total,
    netoAPagar,
    estado: resolvedEstado,
    montoPagado,
    saldoPendiente,
    ...(sanitizedPagos.length > 0 ? { pagos: sanitizedPagos } : {}),
    creadoPor: actorEmail,
    actualizadoPor: actorEmail,
    updatedAt: nowIso
  };
}

const RETENTION_ALLOWED_KEYS = [
  'comprobanteNumero', 'numeroComprobante', 'fecha', 'tipo', 'tipoRetencion',
  'documentoReferencia', 'compraId', 'compraNumero', 'ventaNumero',
  'proveedorId', 'proveedorNombre', 'proveedorRuc', 'proveedorCliente',
  'clienteId', 'clienteNombre', 'clienteRuc', 'rucCedula',
  'baseImponible', 'subtotalBase', 'aplica1Porciento', 'aplica2Porciento',
  'porcentaje', 'alicuotaIr', 'alicuotaImi', 'periodo', 'notas'
] as const;

export function sanitizeAndRecalculateRetention(raw: any, actorEmail: string, forcedId?: string): Record<string, any> {
  const clean = pickAllowedFields<Record<string, any>>(raw, RETENTION_ALLOWED_KEYS);
  const docId = forcedId || (typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : `ret_${Date.now()}`);
  const baseImponible = Math.max(0, round2(Number(clean.baseImponible ?? clean.subtotalBase ?? 0)));
  const porcentaje = Math.max(0, Math.min(35, Number(clean.porcentaje ?? (clean.alicuotaIr ? Number(clean.alicuotaIr) * 100 : 2))));
  const monto1Porciento = clean.aplica1Porciento ? round2(baseImponible * 0.01) : 0;
  const monto2Porciento = clean.aplica2Porciento ? round2(baseImponible * (Number(clean.alicuotaIr || 0.02))) : 0;
  const computedByPct = round2(baseImponible * (porcentaje / 100));
  const montoRetenido = (clean.aplica1Porciento || clean.aplica2Porciento)
    ? round2(monto1Porciento + monto2Porciento)
    : computedByPct;

  return {
    ...clean,
    id: docId,
    baseImponible,
    subtotalBase: baseImponible,
    porcentaje,
    monto1Porciento,
    monto2Porciento,
    montoRetenido,
    totalRetenido: montoRetenido,
    estado: 'EMITIDO',
    creadoPor: actorEmail,
    createdAt: new Date().toISOString()
  };
}

export const PRODUCT_ALLOWED_KEYS = [
  'code', 'name', 'price', 'wholesalePrice', 'creditPrice', 'cost', 'stock', 'minStock', 'maxStock',
  'unit', 'brand', 'category', 'categories', 'subcategory', 'description', 'taxRate', 'taxType',
  'bodega', 'ubicacionBodega', 'stockPorBodega', 'active', 'activa',
  'collection', 'collections', 'collectionIds', 'gender', 'olfactoryFamily', 'topNotes', 'heartNotes', 'baseNotes',
  'mainAccords', 'recommendedSeason', 'usageOccasion', 'concentration', 'size', 'sizeMl',
  'mainImage', 'galleryImages', 'tags', 'catalogStatus', 'productStatus', 'customAttributes', 'archivedAt', 'updatedAt'
] as const;

export const PRODUCT_SHEET_ALLOWED_KEYS = [
  'name', 'brand', 'gender', 'size', 'sizeMl', 'concentration', 'description',
  'olfactoryFamily', 'topNotes', 'heartNotes', 'baseNotes',
  'mainAccords', 'recommendedSeason', 'usageOccasion',
  'mainImage', 'galleryImages',
  'category', 'categories', 'collection', 'collections', 'collectionIds', 'tags', 'catalogStatus',
  'customAttributes', 'updatedAt'
] as const;

export const CLIENT_ALLOWED_KEYS = [
  'code', 'name', 'nombreComercial', 'razonSocial', 'ruc', 'cedula', 'phone', 'email',
  'address', 'tipoCuenta', 'tipoCliente', 'persona', 'sexo', 'fechaIngreso', 'pais',
  'ciudad', 'url', 'estado', 'porcentajeDescuento', 'limiteCredito', 'porcentajeInteres',
  'aplicarLimiteCredito', 'tipoCredito', 'notas'
] as const;

export const SUPPLIER_ALLOWED_KEYS = [
  'code', 'name', 'nombreComercial', 'razonSocial', 'ruc', 'cedula', 'phone', 'email',
  'address', 'contactName', 'tipoCuenta', 'tipoProveedor', 'tipoCategoria', 'persona',
  'fechaIngreso', 'pais', 'ciudad', 'banco', 'cuentaBancaria', 'tipoCuentaBancaria',
  'monedaCuenta', 'limiteCredito', 'diasCredito', 'porcentajeDescuento',
  'porcentajeInteres', 'aplicarLimiteCredito', 'url', 'estado', 'notas'
] as const;

export const PERSONAL_ALLOWED_KEYS = [
  'codigo', 'codigoEmpleado', 'nombres', 'apellidos', 'dni', 'cedula', 'numeroInss', 'fechaNacimiento',
  'sexo', 'estadoCivil', 'telefono', 'telefonoEmergencia', 'contactoEmergencia', 'email', 'direccion',
  'departamentoId', 'departamento', 'puestoId', 'cargo', 'fechaIngreso', 'tipoContrato',
  'salarioBase', 'monedaSalario', 'periodoPago', 'banco', 'tipoCuenta', 'cuentaBancaria', 'ctaBancaria', 'metodoPago', 'estado', 'notas'
] as const;

export const TAX_PROFILE_ALLOWED_KEYS = [
  'razonSocial', 'nombreComercial', 'ruc', 'regimen', 'tipoContribuyente',
  'municipio', 'tasaAnticipoPropioIr', 'tasaImiMunicipal', 'agenteRetenedor',
  'alicuotaIva', 'notas'
] as const;

const PII_PERSONAL_FIELDS = ['dni', 'cedula', 'numeroInss', 'cuentaBancaria', 'telefonoEmergencia'] as const;

export function encryptPersonalSensitiveFields(record: Record<string, any>): Record<string, any> {
  const out = { ...record };
  for (const field of PII_PERSONAL_FIELDS) {
    if (out[field] && typeof out[field] === 'string' && out[field].trim()) {
      out[field] = encryptField(out[field].trim());
    }
  }
  return out;
}

export function decryptPersonalSensitiveFields(record: Record<string, any>): Record<string, any> {
  if (!record || typeof record !== 'object') return record;
  const out = { ...record };
  for (const field of PII_PERSONAL_FIELDS) {
    if (out[field] && typeof out[field] === 'string') {
      out[field] = decryptField(out[field]);
    }
  }
  return out;
}

const SENSITIVE_CREDENTIAL_FIELDS = new Set([
  'password',
  'passwordHash',
  'salt',
  'pin',
  'pinHash',
  'pinSalt',
  'token',
  'refreshToken',
  'accessToken',
  'idToken',
  'jwtSecret',
  'encryptionKey',
  'datosCifrados',
  'privateKey',
  'private_key',
  'client_secret',
  'clientSecret',
  'apiKey',
  'secret'
]);

export function scrubSensitiveRecord(value: any, depth = 0): any {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => scrubSensitiveRecord(item, depth + 1));
  if (typeof value !== 'object') return value;

  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (BLOCKED_KEYS.has(k) || SENSITIVE_CREDENTIAL_FIELDS.has(k)) continue;
    copy[k] = scrubSensitiveRecord(v, depth + 1);
  }
  return copy;
}

export function scrubCredentialsFromRecords(rows: any[]): any[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => scrubSensitiveRecord(row));
}

/**
 * Redacta rutas locales del servidor, cadenas de conexión y detalles técnicos en respuestas HTTP de error.
 */
export function safeServerErrorMessage(err: unknown, fallback = 'Error interno del servidor.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s'"]+/gi, '[DB_URI_REDACTED]')
    .replace(/[A-Za-z]:\\(?:[^\\\s'"]+\\)*[^\\\s'"]+/g, '[SERVER_PATH]')
    .replace(/\/(?:app|home|root|var|usr|etc|opt|tmp|Users)\/[^\s'"]+/g, '[SERVER_PATH]');
  if (process.env.NODE_ENV === 'production') {
    // En producción evitar filtrar errores SQL/stack crudos al cliente
    if (/syntax error|relation "|column "|ECONN|ETIMEDOUT|ENOENT|stack|at\s+\w+/i.test(cleaned)) {
      return fallback;
    }
  }
  return cleaned.slice(0, 300) || fallback;
}
