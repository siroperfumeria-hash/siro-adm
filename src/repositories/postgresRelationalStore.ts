import {
  type PgExecutorLike,
  syncDocumentToRelationalTable,
  deleteDocumentFromRelationalTable,
} from './postgresRelationalSync';

/**
 * Motor Directo de Persistencia Relacional (Fuente Única de Verdad por Módulo).
 *
 * Cada módulo del ERP lee, crea, actualiza y elimina DIRECTAMENTE sobre su propia tabla
 * individual en PostgreSQL / Supabase, SIN duplicar registros en `app_documents`.
 *
 * Reglas de integridad:
 * 1. Todas las tablas y columnas provienen estrictamente de listas blancas estáticas (allowlists).
 * 2. Todas las consultas son 100% parametrizadas ($1, $2, ...).
 * 3. Al hidratar cada fila, las columnas relacionales de PostgreSQL tienen precedencia
 *    sobre `extra_json`, de modo que cualquier edición o borrado directo en Supabase
 *    (Table Editor / SQL) se refleja de inmediato en el ERP.
 */

export const TABLES_WITH_EXTRA_JSON = [
  'clientes',
  'proveedores',
  'bodegas',
  'productos',
  'movimientos_inventario',
  'ajustes_inventario',
  'ventas',
  'compras',
  'ordenes_compra',
  'notas_credito_debito',
  'gastos',
  'centros_costos',
  'categorias_gastos',
  'tipos_documento_gastos',
  'departamentos',
  'puestos',
  'personal',
  'planillas',
  'asistencia',
  'vacaciones',
  'liquidaciones',
  'aguinaldos',
  'cuentas_por_cobrar',
  'pagos_cxc',
  'cuentas_por_pagar',
  'pagos_cxp',
  'cajas',
  'movimientos_caja',
  'arqueos_caja',
  'cuentas_bancarias',
  'movimientos_banco',
  'categorias_financieras',
  'movimientos_financieros',
  'retenciones_fiscales',
  'periodos_contables',
  'logs_auditoria',
  'siro_collections',
  'siro_attributes',
  'siro_categories',
  'siro_club_prizes',
  'siro_club_codes',
  'siro_club_probability_versions',
  'siro_club_activations',
] as const;

interface RelationalCollectionConfig {
  table: string;
  keyCol: 'source_id' | 'id' | 'clave' | 'periodo';
  hasNumericId?: boolean;
  hasExtraJson: boolean;
  orderBy: string;
  categoryFilter?: string;
  keyPrefix?: string;
  hydrate: (row: any, extras?: { childRows?: any[] }) => Record<string, any>;
}

function parseJsonObject(val: any): Record<string, any> {
  if (!val) return {};
  if (typeof val === 'object' && !Array.isArray(val)) return { ...val };
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function parseJsonArray(val: any): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function numOr(val: any, fallback: number): number {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function isoOr(val: any, fallback = ''): string {
  if (!val) return fallback;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString();
  const s = String(val).trim();
  return s || fallback;
}

function dateOnlyOr(val: any, fallback = ''): string {
  const iso = isoOr(val, fallback);
  return iso ? iso.slice(0, 10) : fallback;
}

function rowId(row: any): string {
  if (row?.source_id !== null && row?.source_id !== undefined && String(row.source_id).trim() !== '') {
    return String(row.source_id).trim();
  }
  if (row?.id !== null && row?.id !== undefined) {
    return String(row.id);
  }
  return '';
}

function hydrateParametroSistema(row: any, keyPrefix: string): Record<string, any> {
  const payload = parseJsonObject(row.valor_json);
  const rawClave = String(row.clave || '');
  const strippedId = rawClave.startsWith(keyPrefix) ? rawClave.slice(keyPrefix.length) : rawClave;
  return {
    ...payload,
    id: payload.id || strippedId,
  };
}

function hydrateCliente(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const ruc = row.ruc_dni ?? extra.ruc ?? '';
  const isGenericSeed =
    String(ruc).trim() === '2222222222' &&
    (!row.source_id || String(row.source_id) === 'cli-generic');
  const id = isGenericSeed ? 'cli-generic' : rowId(row);
  const razonSocial = row.razon_social ?? extra.razonSocial ?? extra.name ?? 'Cliente';
  const nombreComercial =
    row.nombre_comercial ??
    extra.nombreComercial ??
    (isGenericSeed ? 'CLIENTES VARIOS' : razonSocial);
  const displayName = isGenericSeed
    ? (row.nombre_comercial || extra.name || 'CLIENTES VARIOS')
    : (row.razon_social || row.nombre_comercial || extra.name || 'Cliente');

  return {
    ...extra,
    id,
    code: row.codigo ?? extra.code ?? (isGenericSeed ? 'CN-0000001' : `CLI-${String(row.id ?? '').padStart(3, '0')}`),
    ruc: String(ruc),
    name: displayName,
    razonSocial,
    nombreComercial,
    email: row.email ?? extra.email ?? '',
    phone: row.telefono ?? extra.phone ?? '',
    address: row.direccion ?? extra.address ?? '',
    ciudad: row.ciudad ?? extra.ciudad ?? '',
    tipoCuenta: row.tipo_cuenta ?? extra.tipoCuenta ?? 'Contado',
    limiteCredito: numOr(row.limite_credito, numOr(extra.limiteCredito, 0)),
    saldoCxC: numOr(row.saldo_cxc, numOr(extra.saldoCxC, 0)),
    notas: row.notas ?? extra.notas ?? '',
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydrateProveedor(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const razonSocial = row.razon_social ?? extra.razonSocial ?? extra.name ?? 'Proveedor';
  return {
    ...extra,
    id: rowId(row),
    code: row.codigo ?? extra.code ?? `PRV-${String(row.id ?? '').padStart(3, '0')}`,
    ruc: row.ruc_dni ?? extra.ruc ?? '',
    name: row.razon_social ?? extra.name ?? 'Proveedor',
    razonSocial,
    nombreComercial: row.nombre_comercial ?? extra.nombreComercial ?? razonSocial,
    contactName: row.contacto ?? extra.contactName ?? '',
    email: row.email ?? extra.email ?? '',
    phone: row.telefono ?? extra.phone ?? '',
    address: row.direccion ?? extra.address ?? '',
    tipoCuenta: row.tipo_cuenta ?? extra.tipoCuenta ?? 'Contado',
    tipoProveedor: row.tipo_proveedor ?? extra.tipoProveedor ?? 'Proveedor',
    categoriaFiscal: row.categoria_fiscal ?? extra.categoriaFiscal,
    diasCredito: numOr(row.dias_credito, numOr(extra.diasCredito, 0)),
    saldoCxP: numOr(row.saldo_cxp, numOr(extra.saldoCxP, 0)),
    notas: row.notas ?? extra.notas ?? '',
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydrateBodega(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    code: row.codigo ?? extra.code ?? '',
    codigo: row.codigo ?? extra.codigo ?? '',
    name: row.nombre ?? extra.name ?? 'Bodega',
    nombre: row.nombre ?? extra.nombre ?? 'Bodega',
    location: row.ubicacion ?? extra.location ?? '',
    ubicacion: row.ubicacion ?? extra.ubicacion ?? '',
    description: row.descripcion ?? extra.description ?? '',
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    manager: row.encargado ?? extra.manager ?? '',
    encargado: row.encargado ?? extra.encargado ?? '',
    isDefault: row.es_principal !== null && row.es_principal !== undefined ? Boolean(row.es_principal) : Boolean(extra.isDefault),
    esPrincipal: row.es_principal !== null && row.es_principal !== undefined ? Boolean(row.es_principal) : Boolean(extra.esPrincipal),
    capacity: extra.capacity !== undefined ? numOr(extra.capacity, 0) : undefined,
    status: row.estado ?? extra.status ?? 'Activa',
    estado: row.estado ?? extra.estado ?? 'Activa',
  };
}

function hydrateProducto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const colCategories = parseJsonArray(row.categorias_json);
  const colCollections = parseJsonArray(row.colecciones_json);
  const colCollectionIds = parseJsonArray(row.coleccion_ids_json);
  const colAccords = parseJsonArray(row.acordes_principales);
  const colSeasons = parseJsonArray(row.temporadas_recomendadas);
  const colOccasions = parseJsonArray(row.ocasiones_uso);
  const colTags = parseJsonArray(row.etiquetas_json);
  const colGallery = parseJsonArray(row.galeria_imagenes_json);
  const colCustomAttrs = parseJsonObject(row.atributos_personalizados_json);
  const extraCustomAttrs = parseJsonObject(extra.customAttributes);
  const stockVal = numOr(row.stock_actual, numOr(extra.stock, 0));

  return {
    ...extra,
    id: rowId(row),
    code: String(row.codigo ?? extra.code ?? ''),
    name: String(row.nombre ?? extra.name ?? 'Producto'),
    category: String(row.categoria ?? extra.category ?? 'General'),
    categories: colCategories.length > 0 ? colCategories : parseJsonArray(extra.categories),
    subcategory: row.subcategoria ?? extra.subcategory,
    brand: row.marca ?? extra.brand,
    unit: String(row.unidad ?? extra.unit ?? 'UND'),
    bodega: row.bodega ?? extra.bodega,
    price: numOr(row.precio_venta, numOr(extra.price, 0)),
    wholesalePrice: row.precio_mayoreo !== null && row.precio_mayoreo !== undefined ? numOr(row.precio_mayoreo, 0) : extra.wholesalePrice,
    creditPrice: row.precio_credito !== null && row.precio_credito !== undefined ? numOr(row.precio_credito, 0) : extra.creditPrice,
    cost: numOr(row.costo_unitario, numOr(extra.cost, 0)),
    taxType: row.tipo_impuesto ?? extra.taxType ?? 'sin_iva',
    taxRate: numOr(row.tasa_impuesto, numOr(extra.taxRate, 0)),
    stock: stockVal,
    minStock: numOr(row.stock_minimo, numOr(extra.minStock, 5)),
    maxStock: row.stock_maximo !== null && row.stock_maximo !== undefined ? numOr(row.stock_maximo, 500) : extra.maxStock,
    description: row.descripcion ?? extra.description ?? '',
    gender: row.genero ?? extra.gender,
    concentration: row.concentracion ?? extra.concentration,
    size: row.tamano ?? extra.size,
    sizeMl: row.tamano_ml !== null && row.tamano_ml !== undefined ? numOr(row.tamano_ml, 0) || undefined : extra.sizeMl,
    olfactoryFamily: row.familia_olfativa ?? extra.olfactoryFamily,
    topNotes: row.notas_salida ?? extra.topNotes,
    heartNotes: row.notas_corazon ?? extra.heartNotes,
    baseNotes: row.notas_fondo ?? extra.baseNotes,
    mainAccords: colAccords.length > 0 ? colAccords : parseJsonArray(extra.mainAccords),
    recommendedSeason: colSeasons.length > 0 ? colSeasons : parseJsonArray(extra.recommendedSeason),
    usageOccasion: colOccasions.length > 0 ? colOccasions : parseJsonArray(extra.usageOccasion),
    collection: row.coleccion ?? extra.collection ?? '',
    collections: colCollections.length > 0 ? colCollections : parseJsonArray(extra.collections),
    collectionIds: colCollectionIds.length > 0 ? colCollectionIds : parseJsonArray(extra.collectionIds),
    tags: colTags.length > 0 ? colTags : parseJsonArray(extra.tags),
    mainImage: row.imagen_principal ?? extra.mainImage,
    galleryImages: colGallery.length > 0 ? colGallery : parseJsonArray(extra.galleryImages),
    catalogStatus: row.estado_catalogo ?? extra.catalogStatus,
    productStatus: row.estado_producto ?? extra.productStatus ?? (stockVal <= 0 ? 'agotado' : 'activo'),
    customAttributes: Object.keys(colCustomAttrs).length > 0 ? colCustomAttrs : extraCustomAttrs,
    archivedAt: row.archivado_en ? isoOr(row.archivado_en) : extra.archivedAt,
    updatedAt: row.updated_at ? isoOr(row.updated_at) : extra.updatedAt,
  };
}

function hydrateMovimientoInventario(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const qtyVal = numOr(row.cantidad, numOr(extra.quantity ?? extra.cantidad, 0));
  const unitCostVal = numOr(row.costo_unitario, numOr(extra.unitCost ?? extra.costoUnitario, 0));
  const totalVal = numOr(
    row.total,
    numOr(extra.totalValue ?? extra.totalCost ?? extra.total, Number((qtyVal * unitCostVal).toFixed(2)))
  );
  const rawType = String(row.tipo ?? extra.type ?? extra.tipo ?? 'entrada').trim();
  const normalizedType = rawType.toLowerCase();
  const resolvedProductId =
    extra.productId !== undefined && extra.productId !== null && String(extra.productId).trim() !== ''
      ? String(extra.productId)
      : row.producto_id !== null && row.producto_id !== undefined
        ? String(row.producto_id)
        : '';
  const bodegaVal = String(row.bodega_nombre ?? extra.bodegaNombre ?? extra.bodega ?? '');

  return {
    ...extra,
    id: rowId(row),
    productId: resolvedProductId,
    productCode: String(row.producto_codigo ?? extra.productCode ?? ''),
    productName: String(row.producto_nombre ?? extra.productName ?? 'Producto'),
    type: normalizedType,
    tipo: normalizedType,
    quantity: qtyVal,
    cantidad: qtyVal,
    previousStock: numOr(row.stock_anterior, numOr(extra.previousStock, 0)),
    newStock: numOr(row.stock_nuevo, numOr(extra.newStock, 0)),
    unitCost: unitCostVal,
    totalValue: totalVal,
    totalCost: totalVal,
    concept: String(row.concepto ?? extra.concept ?? ''),
    concepto: String(row.concepto ?? extra.concepto ?? ''),
    reference: String(row.referencia ?? extra.reference ?? ''),
    referencia: String(row.referencia ?? extra.referencia ?? ''),
    bodega: bodegaVal,
    bodegaNombre: bodegaVal,
    user: String(row.usuario ?? extra.user ?? 'SISTEMA'),
    usuario: String(row.usuario ?? extra.usuario ?? 'SISTEMA'),
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
  };
}

function hydrateAjusteInventario(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const qtyVal = numOr(row.cantidad, numOr(extra.quantity ?? extra.cantidad, 0));
  const unitCostVal = numOr(row.costo_unitario, numOr(extra.unitCost ?? extra.costoUnitario, 0));
  const totalCostVal = numOr(
    row.costo_total,
    numOr(extra.totalCost ?? extra.costoTotal, Number((qtyVal * unitCostVal).toFixed(2)))
  );
  const rawType = String(row.tipo ?? extra.type ?? extra.tipo ?? 'salida').trim().toLowerCase();

  return {
    ...extra,
    id: rowId(row),
    code: String(row.codigo ?? extra.code ?? ''),
    codigo: String(row.codigo ?? extra.codigo ?? ''),
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    productId:
      extra.productId !== undefined && extra.productId !== null && String(extra.productId).trim() !== ''
        ? String(extra.productId)
        : row.producto_id !== null && row.producto_id !== undefined
          ? String(row.producto_id)
          : '',
    productCode: String(row.producto_codigo ?? extra.productCode ?? ''),
    productName: String(row.producto_nombre ?? extra.productName ?? 'Producto'),
    type: rawType,
    tipo: rawType,
    reason: String(row.motivo ?? extra.reason ?? 'otro'),
    motivo: String(row.motivo ?? extra.motivo ?? 'otro'),
    quantity: qtyVal,
    unitCost: unitCostVal,
    totalCost: totalCostVal,
    bodega: String(row.bodega_nombre ?? extra.bodega ?? ''),
    notes: String(row.notas ?? extra.notes ?? ''),
    user: String(row.usuario ?? extra.user ?? 'SISTEMA'),
  };
}

function hydrateVenta(row: any, extras?: { childRows?: any[] }): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const existingClient = extra.client && typeof extra.client === 'object' ? extra.client : {};
  const hydratedItems =
    Array.isArray(extra.items) && extra.items.length > 0
      ? extra.items
      : (extras?.childRows || []).map((d: any) => ({
          productId: d.producto_id ? String(d.producto_id) : (d.producto_codigo || String(d.id)),
          code: String(d.producto_codigo || ''),
          name: String(d.producto_nombre || 'Producto'),
          unit: String(d.unidad || 'UND'),
          quantity: numOr(d.cantidad, 1),
          price: numOr(d.precio_unitario, 0),
          discountPercent: numOr(d.descuento_pct, 0),
          subtotal: numOr(d.subtotal, numOr(d.cantidad, 1) * numOr(d.precio_unitario, 0)),
        }));

  const invoiceNum = String(row.numero_factura ?? extra.number ?? extra.invoiceNumber ?? rowId(row) ?? '');
  const rawPayStatus = String(row.estado_pago ?? extra.paymentStatus ?? 'PAGADO').trim();
  const upperPayStatus = rawPayStatus.toUpperCase();
  const normalizedInvoiceStatus =
    extra.status && ['completada', 'reembolsada', 'temporal', 'anulada'].includes(String(extra.status).toLowerCase())
      ? String(extra.status).toLowerCase()
      : upperPayStatus.includes('ANUL')
        ? 'anulada'
        : upperPayStatus.includes('REEMB')
          ? 'reembolsada'
          : 'completada';
  const expDate = row.fecha_vencimiento ? isoOr(row.fecha_vencimiento) : (extra.expirationDate ?? extra.dueDate);
  const taxVal = numOr(row.igv, numOr(extra.taxTotal ?? extra.tax, 0));
  const discountVal = numOr(row.descuento_total, numOr(extra.discountTotal ?? extra.discount, 0));
  const costVal = numOr(row.costo_total_venta, numOr(extra.costoTotalVenta ?? extra.totalCost, 0));

  const hydratedPayments: any[] = Array.isArray(extra.payments) ? extra.payments : [];
  const paymentTermVal = String(row.termino_pago ?? extra.paymentTerm ?? 'Contado');
  const paymentMethodVal = String(row.metodo_pago ?? extra.paymentMethod ?? 'EFECTIVO');
  const normTerm = paymentTermVal.toLowerCase();
  const normMethod = paymentMethodVal.toLowerCase();
  const isCreditSale =
    normTerm.includes('créd') ||
    normTerm.includes('cred') ||
    normMethod.includes('créd') ||
    normMethod.includes('cred') ||
    upperPayStatus === 'PENDIENTE' ||
    upperPayStatus === 'PENDIENTE_Y_ENVIO' ||
    hydratedPayments.length > 0;

  const sumExtraPayments = hydratedPayments.reduce((acc, p) => {
    const t = String(p?.type || 'abono').toLowerCase();
    const pm = String(p?.paymentMethod || '').toLowerCase();
    if (t === 'nota_debito' || pm === 'nota de débito' || pm === 'nota de debito') return acc;
    return acc + numOr(p?.amount ?? p?.monto, 0);
  }, 0);

  // Para ventas a crédito, amountPaid representa EXCLUSIVAMENTE la prima inicial en POS;
  // los abonos posteriores viven en `payments[]`. Nunca sobrescribir amountPaid con row.monto_pagado
  // (que en SQL acumula prima + abonos CxC) porque duplicaría el monto cobrado y generaría una
  // prima inicial fantasma en Contabilidad.
  const hasExplicitExtraAmountPaid =
    extra.amountPaid !== undefined &&
    extra.amountPaid !== null &&
    Number.isFinite(Number(extra.amountPaid));
  const hydratedAmountPaid = isCreditSale
    ? hasExplicitExtraAmountPaid
      ? Math.max(0, Number(Number(extra.amountPaid).toFixed(2)))
      : Math.max(0, Number((numOr(row.monto_pagado, 0) - sumExtraPayments).toFixed(2)))
    : numOr(row.monto_pagado, numOr(extra.amountPaid, 0));

  return {
    ...extra,
    id: rowId(row),
    invoiceNumber: invoiceNum,
    number: invoiceNum,
    client: {
      phone: '',
      email: '',
      address: '',
      ...existingClient,
      id: String(existingClient.id || (row.cliente_id ? String(row.cliente_id) : 'cli-generic')),
      name: String(row.cliente_nombre ?? existingClient.name ?? 'Consumidor Final'),
      ruc: String(row.cliente_ruc ?? existingClient.ruc ?? '2222222222'),
    },
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    expirationDate: expDate,
    dueDate: expDate,
    subtotal: numOr(row.subtotal, numOr(extra.subtotal, 0)),
    taxTotal: taxVal,
    tax: taxVal,
    discountTotal: discountVal,
    discount: discountVal,
    total: numOr(row.total, numOr(extra.total, 0)),
    amountPaid: hydratedAmountPaid,
    costoTotalVenta: costVal,
    totalCost: costVal,
    paymentTerm: paymentTermVal,
    paymentStatus: rawPayStatus,
    status: normalizedInvoiceStatus,
    paymentMethod: paymentMethodVal,
    documentType: row.tipo_documento ?? extra.documentType ?? 'factura',
    sellerName: row.vendedor ?? extra.sellerName ?? extra.seller,
    seller: row.vendedor ?? extra.seller ?? extra.sellerName,
    notes: row.notas ?? extra.notes,
    payments: hydratedPayments,
    items: hydratedItems,
  };
}

function hydrateCompra(row: any, extras?: { childRows?: any[] }): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const existingSupplier = extra.supplier && typeof extra.supplier === 'object' ? extra.supplier : {};
  const hydratedItems =
    Array.isArray(extra.items) && extra.items.length > 0
      ? extra.items
      : (extras?.childRows || []).map((d: any) => ({
          productId: d.producto_id ? String(d.producto_id) : (d.producto_codigo || String(d.id)),
          code: String(d.producto_codigo || ''),
          name: String(d.producto_nombre || 'Producto'),
          unit: String(d.unidad || 'UND'),
          quantity: numOr(d.cantidad, 1),
          cost: numOr(d.precio_unitario, 0),
          taxRate: 0,
          subtotal: numOr(d.subtotal, numOr(d.cantidad, 1) * numOr(d.precio_unitario, 0)),
        }));

  const purchaseNum = String(row.numero_factura ?? extra.number ?? extra.invoiceNumber ?? rowId(row) ?? '');
  const rawRowEstadoPago = String(row.estado_pago ?? '').trim().toLowerCase();
  const rawExtraStatus = String(extra.status ?? extra.estado ?? '').trim().toLowerCase();
  const isAnulada = rawExtraStatus.startsWith('anulad') || rawRowEstadoPago.startsWith('anulad');

  const rawPayStatus = String(
    extra.paymentStatus ?? (!rawRowEstadoPago.startsWith('anulad') ? row.estado_pago : undefined) ?? 'pagado'
  )
    .trim()
    .toLowerCase();
  const normalizedPaymentStatus: 'pagado' | 'pendiente' =
    rawPayStatus.includes('pend') || rawPayStatus.includes('cred') ? 'pendiente' : 'pagado';
  const expDate = row.fecha_vencimiento ? isoOr(row.fecha_vencimiento) : (extra.expirationDate ?? extra.dueDate);
  const discountVal = numOr(row.descuento_total, numOr(extra.discountTotal ?? extra.discount, 0));

  return {
    ...extra,
    id: rowId(row),
    number: purchaseNum,
    invoiceNumber: purchaseNum,
    orderNumber: row.numero_orden ?? extra.orderNumber,
    supplier: {
      phone: '',
      email: '',
      address: '',
      ...existingSupplier,
      id: String(existingSupplier.id || (row.proveedor_id ? String(row.proveedor_id) : '')),
      name: String(row.proveedor_nombre ?? existingSupplier.name ?? 'Proveedor'),
      ruc: String(row.proveedor_ruc ?? existingSupplier.ruc ?? ''),
    },
    bodega: row.bodega ?? extra.bodega,
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    expirationDate: expDate,
    dueDate: expDate,
    subtotal: numOr(row.subtotal, numOr(extra.subtotal, 0)),
    taxTotal: numOr(row.igv, numOr(extra.taxTotal, 0)),
    discountTotal: discountVal,
    discount: discountVal,
    totalRetenciones: numOr(row.total_retenciones, numOr(extra.totalRetenciones, 0)),
    total: numOr(row.total, numOr(extra.total, 0)),
    netoAPagar: numOr(row.neto_a_pagar, numOr(extra.netoAPagar, numOr(row.total, 0))),
    paymentStatus: normalizedPaymentStatus,
    status: isAnulada ? 'anulada' : 'activa',
    anuladaEn: extra.anuladaEn,
    anuladaPor: extra.anuladaPor,
    motivoAnulacion: extra.motivoAnulacion,
    paymentMethod: String(row.metodo_pago ?? extra.paymentMethod ?? 'Efectivo'),
    notes: row.notas ?? extra.notes,
    payments: Array.isArray(extra.payments) ? extra.payments : [],
    items: hydratedItems,
  };
}

function hydrateOrdenCompra(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const existingSupplier = extra.supplier && typeof extra.supplier === 'object' ? extra.supplier : {};
  const items = Array.isArray(extra.items) && extra.items.length > 0 ? extra.items : parseJsonArray(row.items_json);
  const rawStatus = String(row.estado ?? extra.status ?? 'borrador').trim().toLowerCase();
  const normalizedStatus = ['borrador', 'solicitada', 'aprobada', 'recibida'].includes(rawStatus)
    ? rawStatus
    : 'borrador';
  return {
    ...extra,
    id: rowId(row),
    orderNumber: String(row.numero_orden ?? extra.orderNumber ?? rowId(row) ?? ''),
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    expectedDeliveryDate: row.fecha_entrega_esperada ? isoOr(row.fecha_entrega_esperada) : extra.expectedDeliveryDate,
    supplier: {
      phone: '',
      email: '',
      address: '',
      ...existingSupplier,
      id: String(existingSupplier.id || (row.proveedor_id ? String(row.proveedor_id) : '')),
      name: String(row.proveedor_nombre ?? existingSupplier.name ?? 'Proveedor'),
      ruc: String(row.proveedor_ruc ?? existingSupplier.ruc ?? ''),
    },
    subtotal: numOr(row.subtotal, numOr(extra.subtotal, 0)),
    taxTotal: numOr(row.impuesto, numOr(extra.taxTotal, 0)),
    total: numOr(row.total, numOr(extra.total, 0)),
    status: normalizedStatus,
    paymentTerm: row.tipo_pago ?? extra.paymentTerm,
    bodega: row.bodega ?? extra.bodega,
    buyerName: row.comprador ?? extra.buyerName,
    notes: row.notas ?? extra.notes,
    items,
  };
}

function hydrateNotaCreditoDebito(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const existingClient = extra.client && typeof extra.client === 'object' ? extra.client : {};
  const items = Array.isArray(extra.items) && extra.items.length > 0 ? extra.items : parseJsonArray(row.items_json);
  const taxVal = numOr(row.impuesto, numOr(extra.taxTotal ?? extra.tax, 0));
  const noteNum = String(row.numero ?? extra.number ?? extra.numero ?? rowId(row) ?? '');
  const rawType = String(row.tipo ?? extra.type ?? extra.tipo ?? 'credito').toLowerCase();
  const normalizedType = rawType.includes('deb') ? 'debito' : 'credito';
  const rawStatus = String(row.estado ?? extra.status ?? 'activa').toLowerCase();
  const normalizedStatus = rawStatus.includes('anul') ? 'anulada' : 'activa';
  return {
    ...extra,
    id: rowId(row),
    number: noteNum,
    numero: noteNum,
    type: normalizedType,
    tipo: normalizedType,
    date: isoOr(row.fecha, extra.date || new Date().toISOString()),
    invoiceId: String(row.factura_id ?? extra.invoiceId ?? ''),
    invoiceNumber: String(row.numero_factura ?? extra.invoiceNumber ?? ''),
    client: {
      phone: '',
      email: '',
      address: '',
      ...existingClient,
      id: String(existingClient.id || 'cli-generic'),
      name: String(row.tercero_nombre ?? existingClient.name ?? extra.clientName ?? 'Consumidor Final'),
      ruc: String(row.tercero_ruc ?? existingClient.ruc ?? extra.clientRuc ?? ''),
    },
    clientName: String(row.tercero_nombre ?? existingClient.name ?? extra.clientName ?? ''),
    clientRuc: String(row.tercero_ruc ?? existingClient.ruc ?? extra.clientRuc ?? ''),
    reason: String(row.motivo ?? extra.reason ?? ''),
    subtotal: numOr(row.subtotal, numOr(extra.subtotal, 0)),
    taxTotal: taxVal,
    tax: taxVal,
    total: numOr(row.total, numOr(extra.total, 0)),
    restockInventory: row.reingresa_inventario !== null && row.reingresa_inventario !== undefined ? Boolean(row.reingresa_inventario) : Boolean(extra.restockInventory ?? extra.reingresaInventario),
    reingresaInventario: row.reingresa_inventario !== null && row.reingresa_inventario !== undefined ? Boolean(row.reingresa_inventario) : Boolean(extra.reingresaInventario ?? extra.restockInventory),
    origenFondos: row.origen_fondos ?? extra.origenFondos,
    status: normalizedStatus,
    notes: row.notas ?? extra.notes,
    items,
  };
}

function hydrateGasto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const ivaVal = numOr(row.igv, numOr(extra.iva, numOr(extra.igv, 0)));
  const comprobanteVal = row.comprobante ?? extra.numeroComprobante ?? extra.comprobante ?? '';
  const centroCostoVal = row.centro_costo ?? extra.centroCostoNombre ?? extra.centroCosto;
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    categoria: row.categoria ?? extra.categoria ?? 'Operativo',
    subcategoria: row.subcategoria ?? extra.subcategoria,
    centroCosto: centroCostoVal,
    centroCostoNombre: centroCostoVal,
    concepto: row.concepto ?? extra.concepto ?? '',
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    iva: ivaVal,
    igv: ivaVal,
    total: numOr(row.total, numOr(extra.total, 0)),
    proveedor: row.proveedor ?? extra.proveedor ?? '',
    proveedorRuc: row.proveedor_ruc ?? extra.proveedorRuc ?? '',
    tipoComprobante: row.tipo_comprobante ?? extra.tipoComprobante,
    comprobante: comprobanteVal,
    numeroComprobante: comprobanteVal,
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    metodoPago: row.metodo_pago ?? extra.metodoPago ?? 'EFECTIVO',
    moneda: row.moneda ?? extra.moneda ?? 'NIO',
    estado: row.estado ?? extra.estado ?? 'APROBADO',
    notas: row.notas ?? extra.notas ?? '',
    creadoPor: row.creado_por ?? extra.creadoPor,
  };
}

function hydrateCentroCosto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    nombre: row.nombre ?? extra.nombre ?? '',
    departamento: row.departamento ?? extra.departamento ?? '',
    responsable: row.responsable ?? extra.responsable ?? '',
    presupuestoMensual: numOr(row.presupuesto_mensual, numOr(extra.presupuestoMensual, 0)),
    presupuestoAnual: numOr(row.presupuesto_anual, numOr(extra.presupuestoAnual, 0)),
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydrateCategoriaGasto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    nombre: row.nombre ?? extra.nombre ?? '',
    tipoGasto: row.tipo_gasto ?? extra.tipoGasto ?? 'Operativo',
    presupuestoMensual: numOr(row.presupuesto_mensual, numOr(extra.presupuestoMensual, 0)),
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    estado: row.estado ?? extra.estado ?? 'Activa',
  };
}

function hydrateTipoDocumentoGasto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    nombre: row.nombre ?? extra.nombre ?? '',
    prefijo: row.prefijo ?? extra.prefijo ?? '',
    requiereNumero: row.requiere_numero !== null && row.requiere_numero !== undefined ? Boolean(row.requiere_numero) : Boolean(extra.requiereNumero),
    aplicaIva: row.aplica_iva !== null && row.aplica_iva !== undefined ? Boolean(row.aplica_iva) : Boolean(extra.aplicaIva),
    aplicaRetencion: row.aplica_retencion !== null && row.aplica_retencion !== undefined ? Boolean(row.aplica_retencion) : Boolean(extra.aplicaRetencion),
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydrateCxC(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    numeroFactura: row.numero_factura ?? extra.numeroFactura ?? '',
    clienteNombre: row.cliente_nombre ?? extra.clienteNombre ?? '',
    clienteRuc: row.cliente_ruc ?? extra.clienteRuc ?? '',
    fechaEmision: isoOr(row.fecha_emision, extra.fechaEmision || new Date().toISOString()),
    fechaVencimiento: isoOr(row.fecha_vencimiento, extra.fechaVencimiento || new Date().toISOString()),
    montoTotal: numOr(row.monto_total, numOr(extra.montoTotal, 0)),
    montoPagado: numOr(row.monto_pagado, numOr(extra.montoPagado, 0)),
    saldoPendiente: numOr(row.saldo_pendiente, numOr(extra.saldoPendiente, 0)),
    estado: row.estado ?? extra.estado ?? 'PENDIENTE',
  };
}

function hydratePagoCxC(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    numeroFactura: row.numero_factura ?? extra.numeroFactura ?? '',
    clienteNombre: row.cliente_nombre ?? extra.clienteNombre ?? '',
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    tipo: row.tipo ?? extra.tipo ?? 'abono',
    metodoPago: row.metodo_pago ?? extra.metodoPago ?? 'EFECTIVO',
    referencia: row.referencia ?? extra.referencia ?? '',
    notas: row.notas ?? extra.notas ?? '',
    cuentaBancariaId: row.cuenta_bancaria_id ?? extra.cuentaBancariaId,
    cuentaBancariaNombre: row.cuenta_bancaria_nombre ?? extra.cuentaBancariaNombre,
  };
}

function hydrateCxP(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    numeroFactura: row.numero_factura ?? extra.numeroFactura ?? '',
    proveedorNombre: row.proveedor_nombre ?? extra.proveedorNombre ?? '',
    proveedorRuc: row.proveedor_ruc ?? extra.proveedorRuc ?? '',
    fechaEmision: isoOr(row.fecha_emision, extra.fechaEmision || new Date().toISOString()),
    fechaVencimiento: isoOr(row.fecha_vencimiento, extra.fechaVencimiento || new Date().toISOString()),
    montoTotal: numOr(row.monto_total, numOr(extra.montoTotal, 0)),
    montoPagado: numOr(row.monto_pagado, numOr(extra.montoPagado, 0)),
    saldoPendiente: numOr(row.saldo_pendiente, numOr(extra.saldoPendiente, 0)),
    estado: row.estado ?? extra.estado ?? 'PENDIENTE',
  };
}

function hydratePagoCxP(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    numeroFactura: row.numero_factura ?? extra.numeroFactura ?? '',
    proveedorNombre: row.proveedor_nombre ?? extra.proveedorNombre ?? '',
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    tipo: row.tipo ?? extra.tipo ?? 'abono',
    metodoPago: row.metodo_pago ?? extra.metodoPago ?? 'EFECTIVO',
    referencia: row.referencia ?? extra.referencia ?? '',
    notas: row.notas ?? extra.notas ?? '',
    cuentaBancariaId: row.cuenta_bancaria_id ?? extra.cuentaBancariaId,
    cuentaBancariaNombre: row.cuenta_bancaria_nombre ?? extra.cuentaBancariaNombre,
  };
}

function hydrateCaja(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    nombre: row.nombre ?? extra.nombre ?? 'Caja Principal',
    cajero: row.cajero ?? extra.cajero ?? 'Cajero',
    saldoInicial: numOr(row.saldo_inicial, numOr(extra.saldoInicial, 0)),
    saldoActual: numOr(row.saldo_actual, numOr(extra.saldoActual, 0)),
    estado: row.estado ?? extra.estado ?? 'ABIERTA',
  };
}

function hydrateMovimientoCaja(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    cajaId: extra.cajaId ?? (row.caja_id ? String(row.caja_id) : 'caja_principal'),
    cajaNombre: row.caja_nombre ?? extra.cajaNombre ?? 'Caja Principal',
    tipo: row.tipo ?? extra.tipo ?? 'INGRESO',
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    concepto: row.concepto ?? extra.concepto ?? '',
    moduloOrigen: row.modulo_origen ?? extra.moduloOrigen ?? 'CAJA',
    referenciaId: row.referencia_id ?? extra.referenciaId,
    usuario: row.usuario ?? extra.usuario ?? 'SISTEMA',
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
  };
}

function hydrateArqueoCaja(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const detalle = parseJsonObject(row.detalle_json);
  return {
    ...detalle,
    ...extra,
    id: rowId(row),
    cajaId: extra.cajaId ?? (row.caja_id ? String(row.caja_id) : 'caja_principal'),
    cajaNombre: row.caja_nombre ?? extra.cajaNombre ?? 'Caja Principal',
    cajero: row.cajero ?? extra.cajero ?? '',
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    saldoEsperado: numOr(row.saldo_esperado, numOr(extra.saldoEsperado, 0)),
    saldoContado: numOr(row.saldo_contado, numOr(extra.saldoContado, 0)),
    diferencia: numOr(row.diferencia, numOr(extra.diferencia, 0)),
    estado: row.estado ?? extra.estado ?? 'CERRADO',
    observaciones: row.observaciones ?? extra.observaciones ?? '',
  };
}

function hydrateCuentaBancaria(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    banco: row.banco ?? extra.banco ?? '',
    nombre: row.nombre ?? extra.nombre ?? row.banco ?? '',
    numeroCuenta: row.numero_cuenta ?? extra.numeroCuenta ?? '',
    numeroCuentaEnc: row.numero_cuenta_enc ?? extra.numeroCuentaEnc ?? '',
    tipoCuenta: row.tipo_cuenta ?? extra.tipoCuenta ?? 'Cuenta Corriente',
    titular: row.titular ?? extra.titular ?? '',
    moneda: row.moneda ?? extra.moneda ?? 'NIO',
    saldoInicial: numOr(row.saldo_inicial, numOr(extra.saldoInicial, 0)),
    saldo: numOr(row.saldo, numOr(extra.saldo, 0)),
    saldoActual: numOr(row.saldo, numOr(extra.saldoActual, 0)),
    cciEnc: row.cci_enc ?? extra.cciEnc,
    estado: row.estado ?? extra.estado ?? 'ACTIVA',
  };
}

function hydrateMovimientoBanco(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    cuentaId: extra.cuentaId ?? (row.cuenta_bancaria_id ? String(row.cuenta_bancaria_id) : ''),
    codigoCuenta: row.codigo_cuenta ?? extra.codigoCuenta ?? '',
    bancoNombre: row.banco_nombre ?? extra.bancoNombre ?? '',
    tipo: row.tipo ?? extra.tipo ?? 'DEPOSITO',
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    moneda: row.moneda ?? extra.moneda ?? 'NIO',
    concepto: row.concepto ?? extra.concepto ?? '',
    referencia: row.referencia ?? extra.referencia ?? '',
    beneficiario: row.beneficiario ?? extra.beneficiario ?? extra.contrapartida ?? '',
    moduloOrigen: row.modulo_origen ?? extra.moduloOrigen ?? 'BANCO',
    metodoPago: extra.metodoPago ?? extra.metodo ?? undefined,
    creadoPor: extra.creadoPor ?? undefined,
    subtipoBancario: extra.subtipoBancario ?? undefined,
    estadoCheque: extra.estadoCheque ?? undefined,
    tasaCambioAplicada: extra.tasaCambioAplicada !== undefined ? numOr(extra.tasaCambioAplicada, 0) : undefined,
    tasaCambioOficial: extra.tasaCambioOficial !== undefined ? numOr(extra.tasaCambioOficial, 0) : undefined,
    montoDestino: extra.montoDestino !== undefined ? numOr(extra.montoDestino, 0) : undefined,
    monedaDestino: extra.monedaDestino ?? undefined,
    diferencialCambiarioNIO: extra.diferencialCambiarioNIO !== undefined ? numOr(extra.diferencialCambiarioNIO, 0) : undefined,
    diferencialCambiarioTipo: extra.diferencialCambiarioTipo ?? undefined,
    conciliado: row.conciliado !== null && row.conciliado !== undefined ? Boolean(row.conciliado) : Boolean(extra.conciliado),
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
  };
}

function hydrateCategoriaFinanciera(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: String(row.id),
    nombre: row.nombre ?? extra.nombre ?? '',
    tipo: row.tipo ?? extra.tipo ?? 'EGRESO',
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    esSistema:
      row.es_sistema !== null && row.es_sistema !== undefined
        ? Boolean(row.es_sistema)
        : Boolean(extra.esSistema),
    activa:
      row.activa !== null && row.activa !== undefined
        ? Boolean(row.activa)
        : extra.activa !== false,
  };
}

function hydrateMovimientoFinanciero(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  let partidas = extra.partidas;
  if (row.partidas_json !== null && row.partidas_json !== undefined) {
    if (Array.isArray(row.partidas_json)) {
      partidas = row.partidas_json;
    } else if (typeof row.partidas_json === 'string') {
      try {
        const parsed = JSON.parse(row.partidas_json);
        if (Array.isArray(parsed)) partidas = parsed;
      } catch {}
    }
  }
  const esTrasladoInterno =
    typeof row.es_traslado_interno === 'boolean'
      ? row.es_traslado_interno
      : Boolean(extra.esTrasladoInterno);
  return {
    ...extra,
    id: String(row.id),
    numero: row.numero ?? extra.numero ?? '',
    fecha: dateOnlyOr(row.fecha, extra.fecha || ''),
    periodo: row.periodo ?? extra.periodo ?? '',
    tipo: row.tipo ?? extra.tipo ?? 'INGRESO',
    categoriaId: row.categoria_id ?? extra.categoriaId ?? '',
    categoriaNombre: row.categoria_nombre ?? extra.categoriaNombre ?? '',
    concepto: row.concepto ?? extra.concepto ?? '',
    monto: numOr(row.monto, numOr(extra.monto, 0)),
    moneda: row.moneda ?? extra.moneda ?? 'NIO',
    medioPago: row.medio_pago ?? extra.medioPago ?? 'CAJA',
    cuentaBancariaId: row.cuenta_bancaria_id ?? extra.cuentaBancariaId,
    cuentaBancariaNombre: row.cuenta_bancaria_nombre ?? extra.cuentaBancariaNombre,
    terceroNombre: row.tercero_nombre ?? extra.terceroNombre,
    terceroRuc: row.tercero_ruc ?? extra.terceroRuc,
    moduloOrigen: row.modulo_origen ?? extra.moduloOrigen ?? 'MANUAL',
    referenciaId: row.referencia_id ?? extra.referenciaId,
    estado: row.estado ?? extra.estado ?? 'ACTIVO',
    motivoAnulacion: row.motivo_anulacion ?? extra.motivoAnulacion,
    fechaAnulacion: row.fecha_anulacion ? isoOr(row.fecha_anulacion) : extra.fechaAnulacion,
    anuladoPor: row.anulado_por ?? extra.anuladoPor,
    usuario: row.usuario ?? extra.usuario ?? 'SISTEMA',
    notas: row.notas ?? extra.notas ?? '',
    creadoEn: row.creado_en ? isoOr(row.creado_en) : extra.creadoEn,
    esTrasladoInterno,
    ...(Array.isArray(partidas) ? { partidas } : {}),
  };
}

function hydrateDepartamento(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    nombre: row.nombre ?? extra.nombre ?? '',
    responsable: row.responsable ?? extra.responsable ?? '',
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    presupuestoAnual: numOr(row.presupuesto_anual, numOr(extra.presupuestoAnual, 0)),
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydratePuesto(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo ?? extra.codigo ?? '',
    titulo: row.titulo ?? extra.titulo ?? '',
    nombre: row.titulo ?? extra.nombre ?? '',
    departamento: row.departamento ?? extra.departamento ?? '',
    salarioMin: numOr(row.salario_min, numOr(extra.salarioMin, 0)),
    salarioMax: numOr(row.salario_max, numOr(extra.salarioMax, 0)),
    nivelRequerido: row.nivel_requerido ?? extra.nivelRequerido ?? '',
    descripcion: row.descripcion ?? extra.descripcion ?? '',
    estado: row.estado ?? extra.estado ?? 'Activo',
  };
}

function hydratePersonal(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codigo: row.codigo_empleado ?? extra.codigo ?? '',
    codigoEmpleado: row.codigo_empleado ?? extra.codigoEmpleado ?? '',
    dni: row.dni_enc ?? extra.dni ?? '',
    dniEnc: row.dni_enc ?? extra.dniEnc ?? '',
    nombres: row.nombres ?? extra.nombres ?? '',
    apellidos: row.apellidos ?? extra.apellidos ?? '',
    cargo: row.cargo ?? extra.cargo ?? '',
    departamento: row.departamento ?? extra.departamento ?? 'Operaciones',
    salarioBase: row.salario_base_enc ?? extra.salarioBase ?? '0',
    salarioBaseEnc: row.salario_base_enc ?? extra.salarioBaseEnc ?? '0',
    periodoPago: row.periodo_pago ?? extra.periodoPago ?? 'Mensual',
    fechaIngreso: row.fecha_ingreso ?? extra.fechaIngreso ?? '',
    telefono: row.telefono ?? extra.telefono ?? '',
    email: row.email ?? extra.email ?? '',
    tipoContrato: row.tipo_contrato ?? extra.tipoContrato ?? '',
    estado: row.estado ?? extra.estado ?? 'ACTIVO',
    ctaBancaria: row.cta_bancaria_enc ?? extra.ctaBancaria ?? '',
    ctaBancariaEnc: row.cta_bancaria_enc ?? extra.ctaBancariaEnc ?? '',
  };
}

function hydratePlanilla(row: any, extras?: { childRows?: any[] }): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const detalles =
    Array.isArray(extra.detalles) && extra.detalles.length > 0
      ? extra.detalles
      : (extras?.childRows || []).map((d: any) => ({
          empleadoId: d.empleado_id ? String(d.empleado_id) : String(d.id),
          empleadoNombre: d.empleado_nombre || '',
          cargo: d.cargo || '',
          departamento: d.departamento || '',
          salarioBase: numOr(d.salario_base, 0),
          bonificaciones: numOr(d.bonificaciones, 0),
          inssLaboral: numOr(d.inss_laboral, 0),
          inssPatronal: numOr(d.inss_patronal, 0),
          inatec: numOr(d.inatec, 0),
          impuestoRenta: numOr(d.impuesto_renta, 0),
          otrasDeducciones: numOr(d.otras_deducciones, 0),
          neto: numOr(d.neto, 0),
        }));

  return {
    ...extra,
    id: rowId(row),
    periodo: row.periodo ?? extra.periodo ?? '',
    tipoPeriodo: row.tipo_periodo ?? extra.tipoPeriodo ?? 'MENSUAL',
    fechaProceso: isoOr(row.fecha_proceso, extra.fechaProceso || new Date().toISOString()),
    totalRemuneraciones: numOr(row.total_remuneraciones, numOr(extra.totalRemuneraciones, 0)),
    totalInssLaboral: numOr(row.total_inss_laboral, numOr(extra.totalInssLaboral, 0)),
    totalInssPatronal: numOr(row.total_inss_patronal, numOr(extra.totalInssPatronal, 0)),
    totalInatec: numOr(row.total_inatec, numOr(extra.totalInatec, 0)),
    totalIr: numOr(row.total_ir, numOr(extra.totalIr, 0)),
    totalDeducciones: numOr(row.total_deducciones, numOr(extra.totalDeducciones, 0)),
    totalAportes: numOr(row.total_aportes, numOr(extra.totalAportes, 0)),
    netoPagar: numOr(row.neto_pagar, numOr(extra.netoPagar, 0)),
    origenFondos: row.origen_fondos ?? extra.origenFondos,
    estado: row.estado ?? extra.estado ?? 'PROCESADO',
    detalles,
  };
}

function hydrateAsistencia(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    empleadoId: extra.empleadoId ?? (row.empleado_id ? String(row.empleado_id) : ''),
    empleadoNombre: row.empleado_nombre ?? extra.empleadoNombre ?? '',
    fecha: dateOnlyOr(row.fecha, extra.fecha || ''),
    horaEntrada: row.hora_entrada ?? extra.horaEntrada ?? '',
    horaSalida: row.hora_salida ?? extra.horaSalida ?? '',
    estado: row.estado ?? extra.estado ?? 'Presente',
    horasExtras: numOr(row.horas_extras, numOr(extra.horasExtras, 0)),
    minutosTardanza: numOr(row.minutos_tardanza, numOr(extra.minutosTardanza, 0)),
    observacion: row.observacion ?? extra.observacion ?? '',
  };
}

function hydrateVacacion(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    empleadoId: extra.empleadoId ?? (row.empleado_id ? String(row.empleado_id) : ''),
    empleadoNombre: row.empleado_nombre ?? extra.empleadoNombre ?? '',
    diasSolicitados: numOr(row.dias_solicitados, numOr(extra.diasSolicitados, 0)),
    fechaInicio: row.fecha_inicio ? dateOnlyOr(row.fecha_inicio) : extra.fechaInicio,
    fechaFin: row.fecha_fin ? dateOnlyOr(row.fecha_fin) : extra.fechaFin,
    fechaRetorno: row.fecha_retorno ? dateOnlyOr(row.fecha_retorno) : extra.fechaRetorno,
    estado: row.estado ?? extra.estado ?? 'Pendiente',
    observacion: row.observacion ?? extra.observacion ?? '',
    fechaSolicitud: isoOr(row.fecha_solicitud, extra.fechaSolicitud || ''),
  };
}

function hydrateLiquidacion(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    empleadoId: extra.empleadoId ?? (row.empleado_id ? String(row.empleado_id) : ''),
    empleadoNombre: row.empleado_nombre ?? extra.empleadoNombre ?? '',
    cargo: row.cargo ?? extra.cargo ?? '',
    departamento: row.departamento ?? extra.departamento ?? '',
    fechaIngreso: row.fecha_ingreso ?? extra.fechaIngreso ?? '',
    fechaSalida: row.fecha_salida ?? extra.fechaSalida ?? '',
    motivoSalida: row.motivo_salida ?? extra.motivoSalida ?? '',
    salarioMensual: numOr(row.salario_mensual, numOr(extra.salarioMensual, 0)),
    indemnizacion: numOr(row.indemnizacion, numOr(extra.indemnizacion, 0)),
    vacacionesTruncas: numOr(row.vacaciones_truncas, numOr(extra.vacacionesTruncas, 0)),
    aguinaldoTrunco: numOr(row.aguinaldo_trunco, numOr(extra.aguinaldoTrunco, 0)),
    montoTotal: numOr(row.monto_total, numOr(extra.montoTotal, 0)),
    deducciones: numOr(row.deducciones, numOr(extra.deducciones, 0)),
    montoNeto: numOr(row.monto_neto, numOr(extra.montoNeto, 0)),
    origenFondos: row.origen_fondos ?? extra.origenFondos,
    estado: row.estado ?? extra.estado ?? 'Borrador',
    fechaCalculo: isoOr(row.fecha_calculo, extra.fechaCalculo || ''),
  };
}

function hydrateAguinaldo(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    periodoAnio: row.periodo_anio ?? extra.periodoAnio ?? '',
    empleadoId: extra.empleadoId ?? (row.empleado_id ? String(row.empleado_id) : ''),
    empleadoNombre: row.empleado_nombre ?? extra.empleadoNombre ?? '',
    fechaIngreso: row.fecha_ingreso ?? extra.fechaIngreso ?? '',
    mesesTrabajados: numOr(row.meses_trabajados, numOr(extra.mesesTrabajados, 0)),
    salarioPromedio: numOr(row.salario_promedio, numOr(extra.salarioPromedio, 0)),
    montoAguinaldo: numOr(row.monto_aguinaldo, numOr(extra.montoAguinaldo, 0)),
    origenFondos: row.origen_fondos ?? extra.origenFondos,
    estado: row.estado ?? extra.estado ?? 'Calculado',
    fechaPago: row.fecha_pago ? isoOr(row.fecha_pago) : extra.fechaPago,
  };
}

function hydrateRetencionFiscal(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    numeroComprobante: row.numero_comprobante ?? extra.numeroComprobante ?? '',
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    periodo: row.periodo ?? extra.periodo ?? '',
    tipo: row.tipo ?? extra.tipo ?? 'COMPRAS',
    documentoReferencia: row.documento_referencia ?? extra.documentoReferencia ?? '',
    proveedorCliente: row.proveedor_cliente ?? extra.proveedorCliente ?? '',
    rucCedula: row.ruc_cedula ?? extra.rucCedula ?? '',
    baseImponible: numOr(row.base_imponible, numOr(extra.baseImponible, 0)),
    tipoRetencion: row.tipo_retencion ?? extra.tipoRetencion ?? '',
    porcentaje: numOr(row.porcentaje, numOr(extra.porcentaje, 0)),
    montoRetenido: numOr(row.monto_retenido, numOr(extra.montoRetenido, 0)),
    concepto: row.concepto ?? extra.concepto ?? '',
    notas: row.notas ?? extra.notas ?? '',
    estado: row.estado ?? extra.estado ?? 'EMITIDO',
    creadoPor: row.creado_por ?? extra.creadoPor ?? 'ADMINISTRADOR',
  };
}

function hydratePeriodoContable(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const periodo = row.periodo ?? extra.periodo ?? '';
  let snapshotCierre = extra.snapshotCierre;
  if (row.snapshot_cierre !== null && row.snapshot_cierre !== undefined) {
    if (typeof row.snapshot_cierre === 'object') {
      snapshotCierre = row.snapshot_cierre;
    } else if (typeof row.snapshot_cierre === 'string') {
      try {
        snapshotCierre = JSON.parse(row.snapshot_cierre);
      } catch {}
    }
  }
  return {
    ...extra,
    id: extra.id || (periodo ? `per_${periodo}` : String(row.id)),
    periodo,
    mes: numOr(row.mes, numOr(extra.mes, 1)),
    anio: numOr(row.anio, numOr(extra.anio, new Date().getFullYear())),
    estado: row.estado ?? extra.estado ?? 'ABIERTO',
    fechaCierre: row.fecha_cierre ? isoOr(row.fecha_cierre) : extra.fechaCierre,
    cerradoPor: row.cerrado_por ?? extra.cerradoPor,
    notas: row.notas ?? extra.notas,
    creadoPor: row.creado_por ?? extra.creadoPor,
    reabiertoPor: row.reabierto_por ?? extra.reabiertoPor,
    motivoReapertura: row.motivo_reapertura ?? extra.motivoReapertura,
    ...(snapshotCierre ? { snapshotCierre } : {}),
  };
}

function hydrateLogAuditoria(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  let detalleJsonStr = '';
  if (typeof extra.detalleJson === 'string') {
    detalleJsonStr = extra.detalleJson;
  } else if (typeof row.detalle_json === 'string') {
    detalleJsonStr = row.detalle_json;
  } else if (row.detalle_json !== null && row.detalle_json !== undefined) {
    try {
      detalleJsonStr = JSON.stringify(row.detalle_json);
    } catch {
      detalleJsonStr = '';
    }
  }
  return {
    ...extra,
    id: rowId(row),
    fecha: isoOr(row.fecha, extra.fecha || new Date().toISOString()),
    usuario: row.usuario ?? extra.usuario ?? 'SISTEMA',
    rol: row.rol ?? extra.rol ?? '',
    accion: row.accion ?? extra.accion ?? 'EVENTO',
    modulo: row.modulo ?? extra.modulo ?? 'SISTEMA',
    tabla: row.tabla ?? extra.tabla ?? 'general',
    registroId: row.registro_id ?? extra.registroId ?? '',
    detalleJson: detalleJsonStr,
    ipOrigen: row.ip_origen ?? extra.ipOrigen ?? '127.0.0.1',
    prevHash: row.prev_hash ?? extra.prevHash ?? '',
    hash: row.hash ?? extra.hash ?? '',
  };
}

function hydrateRespaldoAutomatico(row: any): Record<string, any> {
  const contenido = parseJsonObject(row.contenido_json);
  return {
    ...contenido,
    id: rowId(row),
    fecha: isoOr(row.fecha, contenido.fecha || contenido.createdAt || ''),
    tipo: row.tipo ?? contenido.tipo ?? 'AUTOMATICO',
    creadoPor: row.creado_por ?? contenido.creadoPor ?? contenido.createdBy,
    tamanoBytes: numOr(row.tamano_bytes, 0),
  };
}

function hydrateSiroCollection(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const productIds =
    Array.isArray(row.product_ids_json)
      ? row.product_ids_json
      : parseJsonArray(row.product_ids_json).length > 0
      ? parseJsonArray(row.product_ids_json)
      : Array.isArray(extra.productIds)
      ? extra.productIds
      : [];
  const visualConfig = parseJsonObject(row.visual_config_json);
  return {
    ...extra,
    id: rowId(row),
    name: String(row.name ?? extra.name ?? ''),
    slug: String(row.slug ?? extra.slug ?? ''),
    description: String(row.description ?? extra.description ?? ''),
    coverImage: row.cover_image ?? extra.coverImage ?? '',
    category: row.category ?? extra.category ?? '',
    displayOrder: numOr(row.display_order, numOr(extra.displayOrder, 0)),
    isActive: row.is_active !== null && row.is_active !== undefined ? Boolean(row.is_active) : extra.isActive !== false,
    productIds,
    visualConfig: Object.keys(visualConfig).length > 0 ? visualConfig : (extra.visualConfig || {}),
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
    updatedAt: isoOr(row.updated_at, extra.updatedAt || new Date().toISOString()),
  };
}

function hydrateSiroAttribute(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const options =
    Array.isArray(row.options_json)
      ? row.options_json
      : parseJsonArray(row.options_json).length > 0
      ? parseJsonArray(row.options_json)
      : Array.isArray(extra.options)
      ? extra.options
      : [];
  return {
    ...extra,
    id: rowId(row),
    name: String(row.name ?? extra.name ?? ''),
    key: String(row.key ?? extra.key ?? ''),
    fieldType: String(row.field_type ?? extra.fieldType ?? 'texto'),
    required: row.required !== null && row.required !== undefined ? Boolean(row.required) : Boolean(extra.required),
    options,
    displayOrder: numOr(row.display_order, numOr(extra.displayOrder, 0)),
    isActive: row.is_active !== null && row.is_active !== undefined ? Boolean(row.is_active) : extra.isActive !== false,
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
    updatedAt: isoOr(row.updated_at, extra.updatedAt || new Date().toISOString()),
  };
}

function hydrateSiroCategory(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    name: String(row.name ?? extra.name ?? ''),
    slug: String(row.slug ?? extra.slug ?? ''),
    description: row.description ?? extra.description ?? '',
    displayOrder: numOr(row.display_order, numOr(extra.displayOrder, 0)),
    isActive: row.is_active !== null && row.is_active !== undefined ? Boolean(row.is_active) : extra.isActive !== false,
    parentId: row.parent_id ?? extra.parentId ?? undefined,
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
    updatedAt: isoOr(row.updated_at, extra.updatedAt || new Date().toISOString()),
  };
}

function hydrateSiroClubPrize(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    name: String(row.name ?? extra.name ?? ''),
    description: row.description ?? extra.description ?? '',
    prizeType: String(row.prize_type ?? extra.prizeType ?? 'descuento_porcentaje'),
    discountPercent: numOr(row.discount_percent, numOr(extra.discountPercent, 0)),
    imageOrIcon: row.image_or_icon ?? extra.imageOrIcon ?? '',
    probability: numOr(row.probability, numOr(extra.probability, 0)),
    availableQty: numOr(row.available_qty, numOr(extra.availableQty, 0)),
    claimedQty: numOr(row.claimed_qty, numOr(extra.claimedQty, 0)),
    status: String(row.status ?? extra.status ?? 'ACTIVO'),
    startsAt: row.starts_at ? isoOr(row.starts_at) : (extra.startsAt ?? undefined),
    endsAt: row.ends_at ? isoOr(row.ends_at) : (extra.endsAt ?? undefined),
    displayOrder: numOr(row.display_order, numOr(extra.displayOrder, 0)),
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
    updatedAt: isoOr(row.updated_at, extra.updatedAt || new Date().toISOString()),
  };
}

function hydrateSiroClubCode(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const history =
    Array.isArray(row.history_json)
      ? row.history_json
      : parseJsonArray(row.history_json).length > 0
      ? parseJsonArray(row.history_json)
      : Array.isArray(extra.history)
      ? extra.history
      : [];
  return {
    ...extra,
    id: rowId(row),
    code: String(row.code ?? extra.code ?? ''),
    status: String(row.status ?? extra.status ?? 'DISPONIBLE'),
    batchId: row.batch_id ?? extra.batchId ?? undefined,
    prizeId: row.prize_id ?? extra.prizeId ?? undefined,
    prizeName: row.prize_name ?? extra.prizeName ?? undefined,
    prizeType: row.prize_type ?? extra.prizeType ?? undefined,
    discountPercent: row.discount_percent !== null && row.discount_percent !== undefined ? numOr(row.discount_percent, 0) : extra.discountPercent,
    discountAmount: row.discount_amount !== null && row.discount_amount !== undefined ? numOr(row.discount_amount, 0) : extra.discountAmount,
    issuedAt: isoOr(row.issued_at, extra.issuedAt || new Date().toISOString()),
    expiresAt: row.expires_at ? isoOr(row.expires_at) : (extra.expiresAt ?? undefined),
    claimedAt: row.claimed_at ? isoOr(row.claimed_at) : (extra.claimedAt ?? undefined),
    redeemedAt: row.redeemed_at ? isoOr(row.redeemed_at) : (extra.redeemedAt ?? undefined),
    orderRef: row.order_ref ?? extra.orderRef ?? undefined,
    channel: row.channel ?? extra.channel ?? undefined,
    notes: row.notes ?? extra.notes ?? undefined,
    createdBy: row.created_by ?? extra.createdBy ?? undefined,
    history,
  };
}

function hydrateSiroClubProbVersion(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  const snapshot =
    Array.isArray(row.snapshot_json)
      ? row.snapshot_json
      : parseJsonArray(row.snapshot_json).length > 0
      ? parseJsonArray(row.snapshot_json)
      : Array.isArray(extra.snapshot)
      ? extra.snapshot
      : [];
  return {
    ...extra,
    id: rowId(row),
    versionNumber: numOr(row.version_number, numOr(extra.versionNumber, 1)),
    label: String(row.label ?? extra.label ?? ''),
    totalProbability: numOr(row.total_probability, numOr(extra.totalProbability, 100)),
    snapshot,
    createdBy: String(row.created_by ?? extra.createdBy ?? 'SISTEMA'),
    notes: row.notes ?? extra.notes ?? undefined,
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
  };
}

function hydrateSiroClubActivation(row: any): Record<string, any> {
  const extra = parseJsonObject(row.extra_json);
  return {
    ...extra,
    id: rowId(row),
    codeId: String(row.code_id ?? extra.codeId ?? ''),
    code: String(row.code ?? extra.code ?? ''),
    action: String(row.action ?? extra.action ?? 'VALIDADO'),
    prizeId: row.prize_id ?? extra.prizeId ?? undefined,
    prizeName: row.prize_name ?? extra.prizeName ?? undefined,
    discountPercent: row.discount_percent !== null && row.discount_percent !== undefined ? numOr(row.discount_percent, 0) : extra.discountPercent,
    orderRef: row.order_ref ?? extra.orderRef ?? undefined,
    ipAddress: row.ip_address ?? extra.ipAddress ?? undefined,
    actor: row.actor ?? extra.actor ?? undefined,
    details: row.details ?? extra.details ?? undefined,
    createdAt: isoOr(row.created_at, extra.createdAt || new Date().toISOString()),
  };
}

export const RELATIONAL_COLLECTIONS: Record<string, RelationalCollectionConfig> = {
  clientes: {
    table: 'clientes',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCliente,
  },
  proveedores: {
    table: 'proveedores',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateProveedor,
  },
  bodegas: {
    table: 'bodegas',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateBodega,
  },
  productos: {
    table: 'productos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateProducto,
  },
  items: {
    table: 'productos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateProducto,
  },
  movimientos_inventario: {
    table: 'movimientos_inventario',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoInventario,
  },
  inventario_movimientos: {
    table: 'movimientos_inventario',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoInventario,
  },
  kardex_movimientos: {
    table: 'movimientos_inventario',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoInventario,
  },
  ajustes_inventario: {
    table: 'ajustes_inventario',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateAjusteInventario,
  },
  inventario_ajustes: {
    table: 'ajustes_inventario',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateAjusteInventario,
  },
  ventas: {
    table: 'ventas',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateVenta,
  },
  compras: {
    table: 'compras',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateCompra,
  },
  ordenes_compra: {
    table: 'ordenes_compra',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateOrdenCompra,
  },
  notas_credito_debito: {
    table: 'notas_credito_debito',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateNotaCreditoDebito,
  },
  gastos: {
    table: 'gastos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateGasto,
  },
  centros_costos: {
    table: 'centros_costos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCentroCosto,
  },
  categorias_gastos: {
    table: 'categorias_gastos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCategoriaGasto,
  },
  tipos_documento_gastos: {
    table: 'tipos_documento_gastos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateTipoDocumentoGasto,
  },
  cuentas_por_cobrar: {
    table: 'cuentas_por_cobrar',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCxC,
  },
  pagos_cxc: {
    table: 'pagos_cxc',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydratePagoCxC,
  },
  cuentas_por_pagar: {
    table: 'cuentas_por_pagar',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCxP,
  },
  pagos_cxp: {
    table: 'pagos_cxp',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydratePagoCxP,
  },
  cajas: {
    table: 'cajas',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCaja,
  },
  movimientosCaja: {
    table: 'movimientos_caja',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoCaja,
  },
  movimientos_caja: {
    table: 'movimientos_caja',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoCaja,
  },
  arqueos_caja: {
    table: 'arqueos_caja',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateArqueoCaja,
  },
  cuentasBancarias: {
    table: 'cuentas_bancarias',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateCuentaBancaria,
  },
  movimientosBancos: {
    table: 'movimientos_banco',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoBanco,
  },
  categorias_financieras: {
    table: 'categorias_financieras',
    keyCol: 'id',
    hasNumericId: false,
    hasExtraJson: true,
    orderBy: 'tipo ASC, nombre ASC',
    hydrate: hydrateCategoriaFinanciera,
  },
  movimientos_financieros: {
    table: 'movimientos_financieros',
    keyCol: 'id',
    hasNumericId: false,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoFinanciero,
  },
  transacciones_financieras: {
    table: 'movimientos_financieros',
    keyCol: 'id',
    hasNumericId: false,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateMovimientoFinanciero,
  },
  departamentos: {
    table: 'departamentos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateDepartamento,
  },
  puestos: {
    table: 'puestos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydratePuesto,
  },
  personal: {
    table: 'personal',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydratePersonal,
  },
  planillas: {
    table: 'planillas',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha_proceso ASC, id ASC',
    hydrate: hydratePlanilla,
  },
  asistencia: {
    table: 'asistencia',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateAsistencia,
  },
  vacaciones: {
    table: 'vacaciones',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateVacacion,
  },
  liquidaciones: {
    table: 'liquidaciones',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateLiquidacion,
  },
  aguinaldo: {
    table: 'aguinaldos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'id ASC',
    hydrate: hydrateAguinaldo,
  },
  retencionesFiscales: {
    table: 'retenciones_fiscales',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateRetencionFiscal,
  },
  retenciones_tributarias: {
    table: 'retenciones_fiscales',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateRetencionFiscal,
  },
  periodos_contables: {
    table: 'periodos_contables',
    keyCol: 'periodo',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'anio ASC, mes ASC, id ASC',
    hydrate: hydratePeriodoContable,
  },
  logsAuditoria: {
    table: 'logs_auditoria',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateLogAuditoria,
  },
  auditoria: {
    table: 'logs_auditoria',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'fecha ASC, id ASC',
    hydrate: hydrateLogAuditoria,
  },
  respaldos_automaticos: {
    table: 'respaldos_automaticos',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: false,
    orderBy: 'fecha DESC, id DESC',
    hydrate: hydrateRespaldoAutomatico,
  },
  parametros_generales: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'parametros_generales',
    keyPrefix: 'parametros_generales:',
    hydrate: (row) => hydrateParametroSistema(row, 'parametros_generales:'),
  },
  configuracion: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'configuracion',
    keyPrefix: 'configuracion:',
    hydrate: (row) => hydrateParametroSistema(row, 'configuracion:'),
  },
  pos_settings: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'pos_settings',
    keyPrefix: 'pos_settings:',
    hydrate: (row) => hydrateParametroSistema(row, 'pos_settings:'),
  },
  sistema_meta: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'sistema_meta',
    keyPrefix: 'sistema_meta:',
    hydrate: (row) => hydrateParametroSistema(row, 'sistema_meta:'),
  },
  fcm_tokens: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'fcm_tokens',
    keyPrefix: 'fcm_tokens:',
    hydrate: (row) => hydrateParametroSistema(row, 'fcm_tokens:'),
  },
  push_history: {
    table: 'parametros_sistema',
    keyCol: 'clave',
    hasExtraJson: false,
    orderBy: 'updated_at ASC, clave ASC',
    categoryFilter: 'push_history',
    keyPrefix: 'push_history:',
    hydrate: (row) => hydrateParametroSistema(row, 'push_history:'),
  },
  siro_collections: {
    table: 'siro_collections',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'display_order ASC, id ASC',
    hydrate: hydrateSiroCollection,
  },
  siro_attributes: {
    table: 'siro_attributes',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'display_order ASC, id ASC',
    hydrate: hydrateSiroAttribute,
  },
  siro_categories: {
    table: 'siro_categories',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'display_order ASC, id ASC',
    hydrate: hydrateSiroCategory,
  },
  siro_club_prizes: {
    table: 'siro_club_prizes',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'display_order ASC, id ASC',
    hydrate: hydrateSiroClubPrize,
  },
  siro_club_codes: {
    table: 'siro_club_codes',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'issued_at DESC, id DESC',
    hydrate: hydrateSiroClubCode,
  },
  siro_club_probability_versions: {
    table: 'siro_club_probability_versions',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'version_number DESC, id DESC',
    hydrate: hydrateSiroClubProbVersion,
  },
  siro_club_activations: {
    table: 'siro_club_activations',
    keyCol: 'source_id',
    hasNumericId: true,
    hasExtraJson: true,
    orderBy: 'created_at DESC, id DESC',
    hydrate: hydrateSiroClubActivation,
  },
};

export function isRelationalCollection(collection: string): boolean {
  return Object.prototype.hasOwnProperty.call(RELATIONAL_COLLECTIONS, collection);
}

export function getRelationalTableName(collection: string): string | null {
  return RELATIONAL_COLLECTIONS[collection]?.table ?? null;
}

async function loadChildMap(
  ex: PgExecutorLike,
  collection: string,
  parentIds: number[]
): Promise<Map<number, any[]>> {
  const map = new Map<number, any[]>();
  if (parentIds.length === 0) return map;

  let sql = '';
  let fkCol = '';
  if (collection === 'ventas') {
    sql = `SELECT * FROM public.detalle_ventas WHERE venta_id = ANY($1::int[]) ORDER BY id ASC`;
    fkCol = 'venta_id';
  } else if (collection === 'compras') {
    sql = `SELECT * FROM public.detalle_compras WHERE compra_id = ANY($1::int[]) ORDER BY id ASC`;
    fkCol = 'compra_id';
  } else if (collection === 'planillas') {
    sql = `SELECT * FROM public.detalle_planilla WHERE planilla_id = ANY($1::int[]) ORDER BY id ASC`;
    fkCol = 'planilla_id';
  } else {
    return map;
  }

  try {
    const { rows } = await ex.query(sql, [parentIds]);
    for (const r of rows || []) {
      const pid = Number(r[fkCol]);
      if (!map.has(pid)) map.set(pid, []);
      map.get(pid)!.push(r);
    }
  } catch {
    // Fallback gracefully if mock/empty child table
  }
  return map;
}

export async function readRelationalCollection(
  ex: PgExecutorLike,
  collection: string
): Promise<any[]> {
  const cfg = RELATIONAL_COLLECTIONS[collection];
  if (!cfg) return [];

  let rows: any[] = [];
  if (cfg.categoryFilter) {
    const res = await ex.query(
      `SELECT * FROM public.${cfg.table} WHERE categoria = $1 ORDER BY ${cfg.orderBy}`,
      [cfg.categoryFilter]
    );
    rows = res.rows || [];
  } else {
    const res = await ex.query(
      `SELECT * FROM public.${cfg.table} ORDER BY ${cfg.orderBy}`
    );
    rows = res.rows || [];
  }

  const needsChildren =
    collection === 'ventas' ||
    collection === 'compras' ||
    collection === 'planillas';

  const parentIds = needsChildren
    ? rows
        .filter((r: any) => {
          const exObj = parseJsonObject(r.extra_json);
          if (collection === 'ventas' || collection === 'compras') {
            return !Array.isArray(exObj.items) || exObj.items.length === 0;
          }
          return !Array.isArray(exObj.detalles) || exObj.detalles.length === 0;
        })
        .map((r: any) => Number(r.id))
        .filter((n: number) => Number.isFinite(n))
    : [];

  const childMap = needsChildren ? await loadChildMap(ex, collection, parentIds) : new Map<number, any[]>();

  return rows.map((row: any) =>
    cfg.hydrate(row, needsChildren ? { childRows: childMap.get(Number(row.id)) || [] } : undefined)
  );
}

export async function readRelationalDoc(
  ex: PgExecutorLike,
  collection: string,
  docId: string
): Promise<any | null> {
  const cfg = RELATIONAL_COLLECTIONS[collection];
  if (!cfg) return null;

  let rows: any[] = [];
  if (cfg.keyPrefix) {
    const clave = `${cfg.keyPrefix}${docId}`;
    const res = await ex.query(
      `SELECT * FROM public.${cfg.table} WHERE clave = $1 LIMIT 1`,
      [clave]
    );
    rows = res.rows || [];
  } else if (collection === 'periodos_contables') {
    const periodoCode = docId.replace(/^per_/, '');
    const res = await ex.query(
      `SELECT * FROM public.periodos_contables WHERE periodo = $1 OR periodo = $2 OR id::text = $1 LIMIT 1`,
      [docId, periodoCode]
    );
    rows = res.rows || [];
  } else if (collection === 'clientes' && docId === 'cli-generic') {
    const res = await ex.query(
      `SELECT * FROM public.clientes WHERE source_id = $1 OR ruc_dni = '2222222222' ORDER BY id ASC LIMIT 1`,
      [docId]
    );
    rows = res.rows || [];
  } else if (cfg.hasNumericId) {
    const res = await ex.query(
      `SELECT * FROM public.${cfg.table} WHERE TRIM(COALESCE(${cfg.keyCol}, '')) = $1 OR id::text = $1 LIMIT 1`,
      [String(docId || '').trim()]
    );
    rows = res.rows || [];
  } else {
    const res = await ex.query(
      `SELECT * FROM public.${cfg.table} WHERE TRIM(COALESCE(${cfg.keyCol}, '')) = $1 LIMIT 1`,
      [String(docId || '').trim()]
    );
    rows = res.rows || [];
  }

  if (!rows || rows.length === 0) return null;
  const row = rows[0];

  const needsChildren =
    collection === 'ventas' ||
    collection === 'compras' ||
    collection === 'planillas';

  let childRows: any[] = [];
  if (needsChildren && Number.isFinite(Number(row.id))) {
    const childMap = await loadChildMap(ex, collection, [Number(row.id)]);
    childRows = childMap.get(Number(row.id)) || [];
  }

  return cfg.hydrate(row, needsChildren ? { childRows } : undefined);
}

async function attachExtraJson(
  ex: PgExecutorLike,
  collection: string,
  docId: string,
  doc: Record<string, any>
): Promise<void> {
  const cfg = RELATIONAL_COLLECTIONS[collection];
  if (!cfg || !cfg.hasExtraJson) return;

  const payload = JSON.stringify({ ...doc, id: docId });
  if (collection === 'periodos_contables') {
    const periodo = String(doc.periodo || docId.replace(/^per_/, '')).trim();
    await ex.query(
      `UPDATE public.periodos_contables SET extra_json = $2::jsonb WHERE periodo = $1`,
      [periodo, payload]
    );
    return;
  }
  if (collection === 'movimientos_financieros' || collection === 'transacciones_financieras') {
    const modUpper = String(doc.moduloOrigen || '').trim().toUpperCase();
    const refId = doc.referenciaId ?? doc.referencia;
    if (refId && modUpper && modUpper !== 'MANUAL' && modUpper !== 'OPERACION') {
      await ex.query(
        `UPDATE public.movimientos_financieros
         SET extra_json = $2::jsonb
         WHERE id = $1
            OR (UPPER(TRIM(modulo_origen)) = $3 AND TRIM(referencia_id) = $4 AND UPPER(TRIM(COALESCE(estado, 'ACTIVO'))) = 'ACTIVO')`,
        [docId, payload, modUpper, String(refId).trim()]
      );
      return;
    }
  }
  if (cfg.hasNumericId) {
    await ex.query(
      `UPDATE public.${cfg.table} SET extra_json = $2::jsonb WHERE TRIM(COALESCE(${cfg.keyCol}, '')) = $1 OR id::text = $1`,
      [String(docId || '').trim(), payload]
    );
    return;
  }
  await ex.query(
    `UPDATE public.${cfg.table} SET extra_json = $2::jsonb WHERE TRIM(COALESCE(${cfg.keyCol}, '')) = $1`,
    [String(docId || '').trim(), payload]
  );
}

export async function readRelationalProductByCode(
  ex: PgExecutorLike,
  code: string
): Promise<Record<string, any> | null> {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) return null;
  const res = await ex.query(
    `SELECT * FROM public.productos WHERE LOWER(TRIM(codigo)) = LOWER(TRIM($1)) ORDER BY id ASC LIMIT 1`,
    [cleanCode]
  );
  if (!res.rows || res.rows.length === 0) return null;
  return hydrateProducto(res.rows[0]);
}

export async function writeRelationalDoc(
  ex: PgExecutorLike,
  collection: string,
  docId: string,
  doc: Record<string, any>
): Promise<void> {
  await syncDocumentToRelationalTable(ex, collection, docId, doc);
  await attachExtraJson(ex, collection, docId, doc);
}

export async function deleteRelationalDoc(
  ex: PgExecutorLike,
  collection: string,
  docId: string
): Promise<void> {
  await deleteDocumentFromRelationalTable(ex, collection, docId);
}

export async function clearRelationalCollection(
  ex: PgExecutorLike,
  collection: string
): Promise<void> {
  const cfg = RELATIONAL_COLLECTIONS[collection];
  if (!cfg) return;

  if (cfg.categoryFilter) {
    await ex.query(`DELETE FROM public.${cfg.table} WHERE categoria = $1`, [cfg.categoryFilter]);
    return;
  }

  await ex.query(`DELETE FROM public.${cfg.table}`);
}

export async function getLatestAuditHashFromRelationalTable(ex: PgExecutorLike): Promise<string> {
  const { rows } = await ex.query(
    `SELECT hash
     FROM public.logs_auditoria
     WHERE hash IS NOT NULL AND hash <> ''
     ORDER BY fecha DESC, id DESC
     LIMIT 1`
  );
  return rows?.[0]?.hash ? String(rows[0].hash) : 'GENESIS_SIGMA_ERP_AUDIT_TRAIL';
}

/**
 * Migración única y segura desde `app_documents` hacia las tablas relacionales individuales
 * como FUENTE ÚNICA DE VERDAD:
 * - Si el proyecto YA había ejecutado la segmentación previa (`alreadySegmented = true`) y la tabla
 *   destino ya contiene filas, NO resucita filas borradas manualmente en Supabase: solo enriquece
 *   `extra_json` en las filas existentes donde aún es NULL.
 * - Si la tabla destino está vacía o es una actualización desde antes de la segmentación, copia
 *   cada fila (incluyendo `extra_json`) dentro de su propio SAVEPOINT.
 * - Finalmente elimina de `app_documents` las colecciones ya migradas para evitar duplicación.
 */
export async function migrateLegacyAppDocumentsToSingleSourceOfTruth(
  ex: PgExecutorLike,
  opts: { alreadySegmented: boolean }
): Promise<{
  migrated: number;
  enriched: number;
  cleaned: number;
  skipped: number;
}> {
  try {
    const existsRes = await ex.query(`SELECT to_regclass('public.app_documents') AS reg`);
    if (!existsRes.rows?.[0]?.reg) {
      return { migrated: 0, enriched: 0, cleaned: 0, skipped: 0 };
    }
  } catch {
    return { migrated: 0, enriched: 0, cleaned: 0, skipped: 0 };
  }

  const { rows } = await ex.query(
    `SELECT collection, doc_id, data
     FROM public.app_documents
     ORDER BY updated_at ASC, doc_id ASC`
  );

  if (!rows || rows.length === 0) {
    return { migrated: 0, enriched: 0, cleaned: 0, skipped: 0 };
  }

  const byCollection = new Map<string, Array<{ doc_id: string; data: any }>>();
  for (const r of rows) {
    const col = String(r.collection || '');
    if (!isRelationalCollection(col)) continue;
    if (!byCollection.has(col)) byCollection.set(col, []);
    byCollection.get(col)!.push({ doc_id: String(r.doc_id), data: r.data });
  }

  const collectionOrder = Object.keys(RELATIONAL_COLLECTIONS);
  const sortedCollections = Array.from(byCollection.keys()).sort((a, b) => {
    const ia = collectionOrder.indexOf(a);
    const ib = collectionOrder.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  let migrated = 0;
  let enriched = 0;
  let cleaned = 0;
  let skipped = 0;
  let spIdx = 0;

  for (const col of sortedCollections) {
    const cfg = RELATIONAL_COLLECTIONS[col];
    const docs = byCollection.get(col) || [];
    if (!cfg || docs.length === 0) continue;

    let existingRowCount = 0;
    try {
      const countRes = cfg.categoryFilter
        ? await ex.query(`SELECT COUNT(*)::int AS cnt FROM public.${cfg.table} WHERE categoria = $1`, [cfg.categoryFilter])
        : await ex.query(`SELECT COUNT(*)::int AS cnt FROM public.${cfg.table}`);
      existingRowCount = Number(countRes.rows?.[0]?.cnt || 0);
    } catch {
      existingRowCount = 0;
    }

    const enrichOnly = opts.alreadySegmented && existingRowCount > 0;

    for (const item of docs) {
      const spName = `sp_sot_mig_${spIdx++}`;
      try {
        const payload = typeof item.data === 'string' ? JSON.parse(item.data) : (item.data || {});
        await ex.query(`SAVEPOINT ${spName}`);
        if (enrichOnly) {
          if (cfg.hasExtraJson) {
            const serialized = JSON.stringify({ ...payload, id: item.doc_id });
            if (col === 'periodos_contables') {
              const perCode = String(payload.periodo || item.doc_id.replace(/^per_/, '')).trim();
              const upd = await ex.query(
                `UPDATE public.periodos_contables SET extra_json = $2::jsonb WHERE periodo = $1 AND extra_json IS NULL`,
                [perCode, serialized]
              );
              if (Number(upd.rowCount || 0) > 0) enriched++;
            } else if (cfg.hasNumericId) {
              const upd = await ex.query(
                `UPDATE public.${cfg.table} SET extra_json = $2::jsonb WHERE (${cfg.keyCol} = $1 OR id::text = $1) AND extra_json IS NULL`,
                [item.doc_id, serialized]
              );
              if (Number(upd.rowCount || 0) > 0) enriched++;
            } else {
              const upd = await ex.query(
                `UPDATE public.${cfg.table} SET extra_json = $2::jsonb WHERE ${cfg.keyCol} = $1 AND extra_json IS NULL`,
                [item.doc_id, serialized]
              );
              if (Number(upd.rowCount || 0) > 0) enriched++;
            }
          }
        } else {
          await writeRelationalDoc(ex, col, item.doc_id, payload);
          migrated++;
        }
        await ex.query(`RELEASE SAVEPOINT ${spName}`);
      } catch (err: any) {
        await ex.query(`ROLLBACK TO SAVEPOINT ${spName}`).catch(() => {});
        await ex.query(`RELEASE SAVEPOINT ${spName}`).catch(() => {});
        skipped++;
        console.warn(`[RelationalSOT Migration] Omitido ${col}/${item.doc_id}:`, err?.message || err);
      }
    }

    // Limpiar la colección ya migrada de app_documents para evitar duplicación y resurrecciones
    const spClean = `sp_sot_clean_${spIdx++}`;
    try {
      await ex.query(`SAVEPOINT ${spClean}`);
      const delRes = await ex.query(`DELETE FROM public.app_documents WHERE collection = $1`, [col]);
      await ex.query(`RELEASE SAVEPOINT ${spClean}`);
      cleaned += Number(delRes.rowCount || 0);
    } catch {
      await ex.query(`ROLLBACK TO SAVEPOINT ${spClean}`).catch(() => {});
      await ex.query(`RELEASE SAVEPOINT ${spClean}`).catch(() => {});
    }
  }

  return { migrated, enriched, cleaned, skipped };
}
