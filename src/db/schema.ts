import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  timestamp,
  boolean,
  date,
  jsonb,
  index,
  uniqueIndex,
  customType,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// =====================================================================
// ESQUEMA RELACIONAL LIMPIO SIGMA ERP (43 TABLAS ACTIVAS)
// Sincronizado 1:1 con supabase_schema.sql, src/db/initDb.ts y postgresRelationalSync.ts
// =====================================================================

// 1. CONTROL DE MIGRACIONES Y SEGURIDAD (2 TABLAS)

export const sigmaSchemaMigrations = pgTable('sigma_schema_migrations', {
  version: text('version').primaryKey(),
  appliedAt: timestamp('applied_at').notNull().defaultNow(),
});

export const systemUsers = pgTable(
  'system_users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull().unique(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull().default(''),
    role: text('role').notNull(),
    status: text('status').notNull().default('Activo'),
    salt: text('salt').notNull(),
    passwordHash: text('password_hash').notNull(),
    pinSalt: text('pin_salt'),
    pinHash: text('pin_hash'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    lastLogin: timestamp('last_login'),
    permissions: jsonb('permissions').$type<Record<string, boolean>>().notNull().default({}),
    modulePermissions: jsonb('module_permissions').$type<Record<string, boolean>>(),
    functionPermissions: jsonb('function_permissions').$type<Record<string, boolean>>(),
  },
  (table) => [index('idx_system_users_role_status').on(table.role, table.status)]
);

// 2. CONTABILIDAD SIMPLIFICADA · LIBRO DE OPERACIONES CUOTA FIJA (4 TABLAS)

export const categoriasFinancieras = pgTable(
  'categorias_financieras',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    tipo: text('tipo').notNull(),
    descripcion: text('descripcion'),
    esSistema: boolean('es_sistema').notNull().default(false),
    activa: boolean('activa').notNull().default(true),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('idx_cat_fin_tipo_activa').on(table.tipo, table.activa)]
);

export const movimientosFinancieros = pgTable(
  'movimientos_financieros',
  {
    id: text('id').primaryKey(),
    numero: text('numero').notNull().unique(),
    fecha: date('fecha').notNull(),
    periodo: text('periodo').notNull(),
    tipo: text('tipo').notNull(),
    categoriaId: text('categoria_id')
      .notNull()
      .references(() => categoriasFinancieras.id),
    categoriaNombre: text('categoria_nombre').notNull(),
    concepto: text('concepto').notNull(),
    monto: numeric('monto', { precision: 14, scale: 2 }).notNull(),
    moneda: text('moneda').notNull().default('NIO'),
    medioPago: text('medio_pago').notNull().default('CAJA'),
    cuentaBancariaId: text('cuenta_bancaria_id'),
    cuentaBancariaNombre: text('cuenta_bancaria_nombre'),
    terceroNombre: text('tercero_nombre'),
    terceroRuc: text('tercero_ruc'),
    moduloOrigen: text('modulo_origen').notNull().default('MANUAL'),
    referenciaId: text('referencia_id'),
    estado: text('estado').notNull().default('ACTIVO'),
    motivoAnulacion: text('motivo_anulacion'),
    fechaAnulacion: timestamp('fecha_anulacion'),
    anuladoPor: text('anulado_por'),
    usuario: text('usuario').notNull().default('SISTEMA'),
    notas: text('notas'),
    partidasJson: jsonb('partidas_json'),
    esTrasladoInterno: boolean('es_traslado_interno').notNull().default(false),
    extraJson: jsonb('extra_json'),
    creadoEn: timestamp('creado_en').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('idx_mov_fin_periodo_fecha').on(table.periodo, table.fecha),
    index('idx_mov_fin_tipo_estado').on(table.tipo, table.estado),
    index('idx_mov_fin_referencia').on(table.moduloOrigen, table.referenciaId),
  ]
);

export const periodosContables = pgTable(
  'periodos_contables',
  {
    id: serial('id').primaryKey(),
    periodo: text('periodo').notNull().unique(),
    mes: integer('mes').notNull(),
    anio: integer('anio').notNull(),
    estado: text('estado').notNull().default('ABIERTO'),
    fechaCierre: timestamp('fecha_cierre'),
    cerradoPor: text('cerrado_por'),
    notas: text('notas'),
    creadoPor: text('creado_por'),
    reabiertoPor: text('reabierto_por'),
    motivoReapertura: text('motivo_reapertura'),
    snapshotCierre: jsonb('snapshot_cierre'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [index('idx_periodos_contables_anio_mes').on(table.anio, table.mes)]
);

export const retencionesFiscales = pgTable(
  'retenciones_fiscales',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroComprobante: text('numero_comprobante').notNull().unique(),
    fecha: timestamp('fecha').notNull().defaultNow(),
    periodo: text('periodo'),
    tipo: text('tipo').notNull(),
    documentoReferencia: text('documento_referencia'),
    proveedorCliente: text('proveedor_cliente').notNull(),
    rucCedula: text('ruc_cedula'),
    baseImponible: numeric('base_imponible', { precision: 14, scale: 2 }).notNull(),
    tipoRetencion: text('tipo_retencion').notNull(),
    porcentaje: numeric('porcentaje', { precision: 6, scale: 2 }).notNull(),
    montoRetenido: numeric('monto_retenido', { precision: 14, scale: 2 }).notNull(),
    concepto: text('concepto'),
    notas: text('notas'),
    estado: text('estado').default('EMITIDO'),
    creadoPor: text('creado_por').default('ADMINISTRADOR'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_retenciones_fiscales_source_id').on(table.sourceId),
    index('idx_retenciones_fiscales_fecha').on(table.fecha),
  ]
);

// 3. CATÁLOGOS BASE E INVENTARIO (6 TABLAS)

export const clientes = pgTable(
  'clientes',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo'),
    rucDni: text('ruc_dni').notNull(),
    razonSocial: text('razon_social').notNull(),
    nombreComercial: text('nombre_comercial'),
    email: text('email'),
    telefono: text('telefono'),
    direccion: text('direccion'),
    ciudad: text('ciudad'),
    tipoCuenta: text('tipo_cuenta').default('Contado'),
    limiteCredito: numeric('limite_credito', { precision: 12, scale: 2 }).default('0.00'),
    saldoCxc: numeric('saldo_cxc', { precision: 12, scale: 2 }).default('0.00'),
    notas: text('notas'),
    estado: text('estado').default('ACTIVO'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_clientes_source_id').on(table.sourceId),
    index('idx_clientes_ruc_dni').on(table.rucDni),
  ]
);

export const proveedores = pgTable(
  'proveedores',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo'),
    rucDni: text('ruc_dni').notNull(),
    razonSocial: text('razon_social').notNull(),
    nombreComercial: text('nombre_comercial'),
    contacto: text('contacto'),
    email: text('email'),
    telefono: text('telefono'),
    direccion: text('direccion'),
    tipoCuenta: text('tipo_cuenta').default('Contado'),
    tipoProveedor: text('tipo_proveedor').default('Proveedor'),
    categoriaFiscal: text('categoria_fiscal'),
    diasCredito: integer('dias_credito').default(0),
    bancoEnc: text('banco_enc'),
    cuentaBancariaEnc: text('cuenta_bancaria_enc'),
    saldoCxp: numeric('saldo_cxp', { precision: 12, scale: 2 }).default('0.00'),
    notas: text('notas'),
    estado: text('estado').default('ACTIVO'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_proveedores_source_id').on(table.sourceId),
    index('idx_proveedores_ruc_dni').on(table.rucDni),
  ]
);

export const bodegas = pgTable(
  'bodegas',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    ubicacion: text('ubicacion'),
    descripcion: text('descripcion'),
    encargado: text('encargado'),
    esPrincipal: boolean('es_principal').default(false),
    estado: text('estado').default('Activa'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_bodegas_source_id').on(table.sourceId)]
);

export const productos = pgTable(
  'productos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull().unique(),
    nombre: text('nombre').notNull(),
    categoria: text('categoria').default('General'),
    subcategoria: text('subcategoria'),
    marca: text('marca'),
    unidad: text('unidad').default('UND'),
    bodega: text('bodega'),
    precioVenta: numeric('precio_venta', { precision: 12, scale: 2 }).notNull(),
    precioMayoreo: numeric('precio_mayoreo', { precision: 12, scale: 2 }).default('0.00'),
    precioCredito: numeric('precio_credito', { precision: 12, scale: 2 }).default('0.00'),
    costoUnitario: numeric('costo_unitario', { precision: 12, scale: 2 }).notNull(),
    tipoImpuesto: text('tipo_impuesto').default('sin_iva'),
    tasaImpuesto: numeric('tasa_impuesto', { precision: 6, scale: 2 }).default('0.00'),
    stockActual: numeric('stock_actual', { precision: 12, scale: 2 }).default('0.00'),
    stockMinimo: numeric('stock_minimo', { precision: 12, scale: 2 }).default('5.00'),
    stockMaximo: numeric('stock_maximo', { precision: 12, scale: 2 }).default('500.00'),
    // Campos unificados de Productos SIRO y Gestor de Fichas
    descripcion: text('descripcion'),
    genero: text('genero'),
    concentracion: text('concentracion'),
    tamano: text('tamano'),
    tamanoMl: numeric('tamano_ml', { precision: 10, scale: 2 }),
    familiaOlfativa: text('familia_olfativa'),
    notasSalida: text('notas_salida'),
    notasCorazon: text('notas_corazon'),
    notasFondo: text('notas_fondo'),
    acordesPrincipales: jsonb('acordes_principales').default([]),
    temporadasRecomendadas: jsonb('temporadas_recomendadas').default([]),
    ocasionesUso: jsonb('ocasiones_uso').default([]),
    categoriasJson: jsonb('categorias_json').default([]),
    coleccion: text('coleccion'),
    coleccionesJson: jsonb('colecciones_json').default([]),
    coleccionIdsJson: jsonb('coleccion_ids_json').default([]),
    etiquetasJson: jsonb('etiquetas_json').default([]),
    imagenPrincipal: text('imagen_principal'),
    galeriaImagenesJson: jsonb('galeria_imagenes_json').default([]),
    estadoCatalogo: text('estado_catalogo').default('publicado'),
    estadoProducto: text('estado_producto').default('activo'),
    atributosPersonalizadosJson: jsonb('atributos_personalizados_json').default({}),
    archivadoEn: timestamp('archivado_en'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_productos_source_id').on(table.sourceId)]
);

export const movimientosInventario = pgTable(
  'movimientos_inventario',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    productoId: integer('producto_id').references(() => productos.id, { onDelete: 'set null' }),
    productoCodigo: text('producto_codigo'),
    productoNombre: text('producto_nombre'),
    tipo: text('tipo').notNull(),
    cantidad: numeric('cantidad', { precision: 12, scale: 2 }).notNull(),
    stockAnterior: numeric('stock_anterior', { precision: 12, scale: 2 }),
    stockNuevo: numeric('stock_nuevo', { precision: 12, scale: 2 }),
    costoUnitario: numeric('costo_unitario', { precision: 12, scale: 2 }).notNull(),
    total: numeric('total', { precision: 12, scale: 2 }).notNull(),
    concepto: text('concepto'),
    referencia: text('referencia'),
    bodegaNombre: text('bodega_nombre'),
    usuario: text('usuario'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_movimientos_inventario_source_id').on(table.sourceId),
    index('idx_movimientos_inventario_producto_fecha').on(table.productoId, table.fecha),
  ]
);

export const ajustesInventario = pgTable(
  'ajustes_inventario',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    fecha: timestamp('fecha').notNull().defaultNow(),
    productoId: integer('producto_id').references(() => productos.id, { onDelete: 'set null' }),
    productoCodigo: text('producto_codigo'),
    productoNombre: text('producto_nombre').notNull(),
    tipo: text('tipo').notNull(),
    motivo: text('motivo').notNull(),
    cantidad: numeric('cantidad', { precision: 12, scale: 2 }).notNull(),
    costoUnitario: numeric('costo_unitario', { precision: 12, scale: 2 }).notNull().default('0.00'),
    costoTotal: numeric('costo_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    bodegaNombre: text('bodega_nombre'),
    notas: text('notas'),
    usuario: text('usuario'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_ajustes_inventario_source_id').on(table.sourceId),
    index('idx_ajustes_inventario_fecha').on(table.fecha),
  ]
);

// 4. VENTAS Y COMPRAS (6 TABLAS)

export const ventas = pgTable(
  'ventas',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroFactura: text('numero_factura').notNull().unique(),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    clienteNombre: text('cliente_nombre').notNull(),
    clienteRuc: text('cliente_ruc'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    fechaVencimiento: timestamp('fecha_vencimiento'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    igv: numeric('igv', { precision: 12, scale: 2 }).notNull().default('0.00'),
    descuentoTotal: numeric('descuento_total', { precision: 12, scale: 2 }).default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull(),
    montoPagado: numeric('monto_pagado', { precision: 12, scale: 2 }).default('0.00'),
    costoTotalVenta: numeric('costo_total_venta', { precision: 12, scale: 2 }).default('0.00'),
    terminoPago: text('termino_pago').default('Contado'),
    estadoPago: text('estado_pago').default('PAGADO'),
    metodoPago: text('metodo_pago').default('EFECTIVO'),
    tipoDocumento: text('tipo_documento').default('factura'),
    vendedor: text('vendedor'),
    notas: text('notas'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_ventas_source_id').on(table.sourceId),
    index('idx_ventas_fecha').on(table.fecha),
    index('idx_ventas_cliente_id').on(table.clienteId),
  ]
);

export const detalleVentas = pgTable(
  'detalle_ventas',
  {
    id: serial('id').primaryKey(),
    ventaId: integer('venta_id')
      .notNull()
      .references(() => ventas.id, { onDelete: 'cascade' }),
    productoId: integer('producto_id').references(() => productos.id, { onDelete: 'set null' }),
    productoCodigo: text('producto_codigo'),
    productoNombre: text('producto_nombre').notNull(),
    unidad: text('unidad'),
    cantidad: numeric('cantidad', { precision: 12, scale: 2 }).notNull(),
    precioUnitario: numeric('precio_unitario', { precision: 12, scale: 2 }).notNull(),
    descuentoPct: numeric('descuento_pct', { precision: 6, scale: 2 }).default('0.00'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('idx_detalle_ventas_venta_id').on(table.ventaId)]
);

export const notasCreditoDebito = pgTable(
  'notas_credito_debito',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numero: text('numero').notNull(),
    tipo: text('tipo').notNull(),
    fecha: timestamp('fecha').notNull().defaultNow(),
    facturaId: text('factura_id'),
    numeroFactura: text('numero_factura'),
    terceroNombre: text('tercero_nombre').notNull(),
    terceroRuc: text('tercero_ruc'),
    motivo: text('motivo').notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0.00'),
    impuesto: numeric('impuesto', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    reingresaInventario: boolean('reingresa_inventario').default(false),
    origenFondos: text('origen_fondos'),
    estado: text('estado').notNull().default('activa'),
    notas: text('notas'),
    itemsJson: jsonb('items_json'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_notas_credito_debito_source_id').on(table.sourceId),
    index('idx_notas_credito_debito_fecha').on(table.fecha),
  ]
);

export const compras = pgTable(
  'compras',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroFactura: text('numero_factura').notNull(),
    numeroOrden: text('numero_orden'),
    proveedorId: integer('proveedor_id').references(() => proveedores.id, { onDelete: 'set null' }),
    proveedorNombre: text('proveedor_nombre').notNull(),
    proveedorRuc: text('proveedor_ruc'),
    bodega: text('bodega'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    fechaVencimiento: timestamp('fecha_vencimiento'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    igv: numeric('igv', { precision: 12, scale: 2 }).notNull().default('0.00'),
    descuentoTotal: numeric('descuento_total', { precision: 12, scale: 2 }).default('0.00'),
    totalRetenciones: numeric('total_retenciones', { precision: 12, scale: 2 }).default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull(),
    netoAPagar: numeric('neto_a_pagar', { precision: 12, scale: 2 }).default('0.00'),
    estadoPago: text('estado_pago').default('PAGADO'),
    metodoPago: text('metodo_pago').default('EFECTIVO'),
    notas: text('notas'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_compras_source_id').on(table.sourceId),
    index('idx_compras_fecha').on(table.fecha),
    index('idx_compras_proveedor_id').on(table.proveedorId),
  ]
);

export const detalleCompras = pgTable(
  'detalle_compras',
  {
    id: serial('id').primaryKey(),
    compraId: integer('compra_id')
      .notNull()
      .references(() => compras.id, { onDelete: 'cascade' }),
    productoId: integer('producto_id').references(() => productos.id, { onDelete: 'set null' }),
    productoCodigo: text('producto_codigo'),
    productoNombre: text('producto_nombre').notNull(),
    unidad: text('unidad'),
    cantidad: numeric('cantidad', { precision: 12, scale: 2 }).notNull(),
    precioUnitario: numeric('precio_unitario', { precision: 12, scale: 2 }).notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('idx_detalle_compras_compra_id').on(table.compraId)]
);

export const ordenesCompra = pgTable(
  'ordenes_compra',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroOrden: text('numero_orden').notNull(),
    fecha: timestamp('fecha').notNull().defaultNow(),
    fechaEntregaEsperada: timestamp('fecha_entrega_esperada'),
    proveedorId: integer('proveedor_id').references(() => proveedores.id, { onDelete: 'set null' }),
    proveedorNombre: text('proveedor_nombre').notNull(),
    proveedorRuc: text('proveedor_ruc'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0.00'),
    impuesto: numeric('impuesto', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    estado: text('estado').notNull().default('borrador'),
    tipoPago: text('tipo_pago'),
    bodega: text('bodega'),
    comprador: text('comprador'),
    notas: text('notas'),
    itemsJson: jsonb('items_json'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_ordenes_compra_source_id').on(table.sourceId),
    index('idx_ordenes_compra_fecha').on(table.fecha),
  ]
);

// 5. GASTOS OPERATIVOS Y PRESUPUESTO POR ÁREA (4 TABLAS)

export const gastos = pgTable(
  'gastos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    categoria: text('categoria').notNull(),
    subcategoria: text('subcategoria'),
    centroCosto: text('centro_costo'),
    concepto: text('concepto').notNull(),
    monto: numeric('monto', { precision: 12, scale: 2 }).notNull(),
    igv: numeric('igv', { precision: 12, scale: 2 }).default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull(),
    proveedor: text('proveedor'),
    proveedorRuc: text('proveedor_ruc'),
    tipoComprobante: text('tipo_comprobante'),
    comprobante: text('comprobante'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    metodoPago: text('metodo_pago').default('EFECTIVO'),
    moneda: text('moneda').default('NIO'),
    estado: text('estado').default('APROBADO'),
    notas: text('notas'),
    creadoPor: text('creado_por'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_gastos_source_id').on(table.sourceId),
    index('idx_gastos_fecha').on(table.fecha),
  ]
);

export const centrosCostos = pgTable(
  'centros_costos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    departamento: text('departamento'),
    responsable: text('responsable'),
    presupuestoMensual: numeric('presupuesto_mensual', { precision: 12, scale: 2 }).default('0.00'),
    presupuestoAnual: numeric('presupuesto_anual', { precision: 12, scale: 2 }).default('0.00'),
    descripcion: text('descripcion'),
    estado: text('estado').default('Activo'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_centros_costos_source_id').on(table.sourceId)]
);

export const categoriasGastos = pgTable(
  'categorias_gastos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    tipoGasto: text('tipo_gasto').default('Operativo'),
    presupuestoMensual: numeric('presupuesto_mensual', { precision: 12, scale: 2 }).default('0.00'),
    descripcion: text('descripcion'),
    estado: text('estado').default('Activa'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_categorias_gastos_source_id').on(table.sourceId)]
);

export const tiposDocumentoGastos = pgTable(
  'tipos_documento_gastos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    prefijo: text('prefijo'),
    requiereNumero: boolean('requiere_numero').default(false),
    aplicaIva: boolean('aplica_iva').default(false),
    aplicaRetencion: boolean('aplica_retencion').default(false),
    descripcion: text('descripcion'),
    estado: text('estado').default('Activo'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_tipos_documento_gastos_source_id').on(table.sourceId)]
);

// 6. RECURSOS HUMANOS Y PLANILLA (9 TABLAS)

export const departamentos = pgTable(
  'departamentos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    responsable: text('responsable'),
    descripcion: text('descripcion'),
    presupuestoAnual: numeric('presupuesto_anual', { precision: 12, scale: 2 }).default('0.00'),
    estado: text('estado').default('Activo'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_departamentos_source_id').on(table.sourceId)]
);

export const puestos = pgTable(
  'puestos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull(),
    titulo: text('titulo').notNull(),
    departamento: text('departamento'),
    salarioMin: numeric('salario_min', { precision: 12, scale: 2 }).default('0.00'),
    salarioMax: numeric('salario_max', { precision: 12, scale: 2 }).default('0.00'),
    nivelRequerido: text('nivel_requerido'),
    descripcion: text('descripcion'),
    estado: text('estado').default('Activo'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_puestos_source_id').on(table.sourceId)]
);

export const personal = pgTable(
  'personal',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigoEmpleado: text('codigo_empleado'),
    dniEnc: text('dni_enc').notNull(),
    nombres: text('nombres').notNull(),
    apellidos: text('apellidos').notNull(),
    cargo: text('cargo').notNull(),
    departamento: text('departamento').default('Operaciones'),
    salarioBaseEnc: text('salario_base_enc').notNull(),
    periodoPago: text('periodo_pago').default('Mensual'),
    fechaIngreso: text('fecha_ingreso').notNull(),
    telefono: text('telefono'),
    email: text('email'),
    tipoContrato: text('tipo_contrato'),
    estado: text('estado').default('ACTIVO'),
    ctaBancariaEnc: text('cta_bancaria_enc'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_personal_source_id').on(table.sourceId)]
);

export const planillas = pgTable(
  'planillas',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    periodo: text('periodo').notNull(),
    tipoPeriodo: text('tipo_periodo').default('MENSUAL'),
    fechaProceso: timestamp('fecha_proceso').notNull().defaultNow(),
    totalRemuneraciones: numeric('total_remuneraciones', { precision: 12, scale: 2 }).notNull(),
    totalInssLaboral: numeric('total_inss_laboral', { precision: 12, scale: 2 }).default('0.00'),
    totalInssPatronal: numeric('total_inss_patronal', { precision: 12, scale: 2 }).default('0.00'),
    totalInatec: numeric('total_inatec', { precision: 12, scale: 2 }).default('0.00'),
    totalIr: numeric('total_ir', { precision: 12, scale: 2 }).default('0.00'),
    totalDeducciones: numeric('total_deducciones', { precision: 12, scale: 2 }).notNull(),
    totalAportes: numeric('total_aportes', { precision: 12, scale: 2 }).notNull(),
    netoPagar: numeric('neto_pagar', { precision: 12, scale: 2 }).notNull(),
    origenFondos: text('origen_fondos'),
    estado: text('estado').default('PROCESADO'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_planillas_source_id').on(table.sourceId),
    index('idx_planillas_periodo').on(table.periodo),
  ]
);

export const detallePlanilla = pgTable(
  'detalle_planilla',
  {
    id: serial('id').primaryKey(),
    planillaId: integer('planilla_id')
      .notNull()
      .references(() => planillas.id, { onDelete: 'cascade' }),
    empleadoId: integer('empleado_id').references(() => personal.id, { onDelete: 'set null' }),
    empleadoNombre: text('empleado_nombre').notNull(),
    cargo: text('cargo'),
    departamento: text('departamento'),
    salarioBase: numeric('salario_base', { precision: 12, scale: 2 }).notNull(),
    bonificaciones: numeric('bonificaciones', { precision: 12, scale: 2 }).default('0.00'),
    inssLaboral: numeric('inss_laboral', { precision: 12, scale: 2 }).default('0.00'),
    inssPatronal: numeric('inss_patronal', { precision: 12, scale: 2 }).default('0.00'),
    inatec: numeric('inatec', { precision: 12, scale: 2 }).default('0.00'),
    impuestoRenta: numeric('impuesto_renta', { precision: 12, scale: 2 }).default('0.00'),
    otrasDeducciones: numeric('otras_deducciones', { precision: 12, scale: 2 }).default('0.00'),
    neto: numeric('neto', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('idx_detalle_planilla_planilla_id').on(table.planillaId)]
);

export const asistencia = pgTable(
  'asistencia',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    empleadoId: integer('empleado_id').references(() => personal.id, { onDelete: 'set null' }),
    empleadoNombre: text('empleado_nombre').notNull(),
    fecha: date('fecha').notNull(),
    horaEntrada: text('hora_entrada'),
    horaSalida: text('hora_salida'),
    estado: text('estado').notNull().default('Presente'),
    horasExtras: numeric('horas_extras', { precision: 6, scale: 2 }).default('0.00'),
    minutosTardanza: integer('minutos_tardanza').default(0),
    observacion: text('observacion'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_asistencia_source_id').on(table.sourceId),
    index('idx_asistencia_fecha').on(table.fecha),
  ]
);

export const vacaciones = pgTable(
  'vacaciones',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    empleadoId: integer('empleado_id').references(() => personal.id, { onDelete: 'set null' }),
    empleadoNombre: text('empleado_nombre').notNull(),
    diasSolicitados: numeric('dias_solicitados', { precision: 6, scale: 2 }).notNull().default('0.00'),
    fechaInicio: date('fecha_inicio'),
    fechaFin: date('fecha_fin'),
    fechaRetorno: date('fecha_retorno'),
    estado: text('estado').notNull().default('Pendiente'),
    observacion: text('observacion'),
    fechaSolicitud: timestamp('fecha_solicitud').defaultNow(),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_vacaciones_source_id').on(table.sourceId)]
);

export const liquidaciones = pgTable(
  'liquidaciones',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    empleadoId: integer('empleado_id').references(() => personal.id, { onDelete: 'set null' }),
    empleadoNombre: text('empleado_nombre').notNull(),
    cargo: text('cargo'),
    departamento: text('departamento'),
    fechaIngreso: text('fecha_ingreso'),
    fechaSalida: text('fecha_salida'),
    motivoSalida: text('motivo_salida'),
    salarioMensual: numeric('salario_mensual', { precision: 12, scale: 2 }).default('0.00'),
    indemnizacion: numeric('indemnizacion', { precision: 12, scale: 2 }).default('0.00'),
    vacacionesTruncas: numeric('vacaciones_truncas', { precision: 12, scale: 2 }).default('0.00'),
    aguinaldoTrunco: numeric('aguinaldo_trunco', { precision: 12, scale: 2 }).default('0.00'),
    montoTotal: numeric('monto_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    deducciones: numeric('deducciones', { precision: 12, scale: 2 }).default('0.00'),
    montoNeto: numeric('monto_neto', { precision: 12, scale: 2 }).notNull().default('0.00'),
    origenFondos: text('origen_fondos'),
    estado: text('estado').notNull().default('Borrador'),
    fechaCalculo: timestamp('fecha_calculo').defaultNow(),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_liquidaciones_source_id').on(table.sourceId)]
);

export const aguinaldos = pgTable(
  'aguinaldos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    periodoAnio: text('periodo_anio').notNull(),
    empleadoId: integer('empleado_id').references(() => personal.id, { onDelete: 'set null' }),
    empleadoNombre: text('empleado_nombre').notNull(),
    fechaIngreso: text('fecha_ingreso'),
    mesesTrabajados: numeric('meses_trabajados', { precision: 6, scale: 2 }).default('0.00'),
    salarioPromedio: numeric('salario_promedio', { precision: 12, scale: 2 }).default('0.00'),
    montoAguinaldo: numeric('monto_aguinaldo', { precision: 12, scale: 2 }).notNull().default('0.00'),
    origenFondos: text('origen_fondos'),
    estado: text('estado').notNull().default('Calculado'),
    fechaPago: timestamp('fecha_pago'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_aguinaldos_source_id').on(table.sourceId)]
);

// 7. CARTERA · CUENTAS POR COBRAR Y POR PAGAR (4 TABLAS)

export const cuentasPorCobrar = pgTable(
  'cuentas_por_cobrar',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroFactura: text('numero_factura'),
    ventaId: integer('venta_id').references(() => ventas.id, { onDelete: 'set null' }),
    clienteId: integer('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
    clienteNombre: text('cliente_nombre').notNull(),
    clienteRuc: text('cliente_ruc'),
    fechaEmision: timestamp('fecha_emision').notNull().defaultNow(),
    fechaVencimiento: timestamp('fecha_vencimiento').notNull(),
    montoTotal: numeric('monto_total', { precision: 12, scale: 2 }).notNull(),
    montoPagado: numeric('monto_pagado', { precision: 12, scale: 2 }).default('0.00'),
    saldoPendiente: numeric('saldo_pendiente', { precision: 12, scale: 2 }).notNull(),
    estado: text('estado').default('PENDIENTE'),
    extraJson: jsonb('extra_json'),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_cuentas_por_cobrar_source_id').on(table.sourceId),
    index('idx_cxc_estado_vencimiento').on(table.estado, table.fechaVencimiento),
  ]
);

export const pagosCxc = pgTable(
  'pagos_cxc',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    cxcId: integer('cxc_id').references(() => cuentasPorCobrar.id, { onDelete: 'cascade' }),
    numeroFactura: text('numero_factura'),
    clienteNombre: text('cliente_nombre'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    monto: numeric('monto', { precision: 12, scale: 2 }).notNull(),
    tipo: text('tipo').default('abono'),
    metodoPago: text('metodo_pago').notNull(),
    referencia: text('referencia'),
    notas: text('notas'),
    cuentaBancariaId: text('cuenta_bancaria_id'),
    cuentaBancariaNombre: text('cuenta_bancaria_nombre'),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_pagos_cxc_source_id').on(table.sourceId),
    index('idx_pagos_cxc_cxc_id').on(table.cxcId),
  ]
);

export const cuentasPorPagar = pgTable(
  'cuentas_por_pagar',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    numeroFactura: text('numero_factura'),
    compraId: integer('compra_id').references(() => compras.id, { onDelete: 'set null' }),
    proveedorId: integer('proveedor_id').references(() => proveedores.id, { onDelete: 'set null' }),
    proveedorNombre: text('proveedor_nombre').notNull(),
    proveedorRuc: text('proveedor_ruc'),
    fechaEmision: timestamp('fecha_emision').notNull().defaultNow(),
    fechaVencimiento: timestamp('fecha_vencimiento').notNull(),
    montoTotal: numeric('monto_total', { precision: 12, scale: 2 }).notNull(),
    montoPagado: numeric('monto_pagado', { precision: 12, scale: 2 }).default('0.00'),
    saldoPendiente: numeric('saldo_pendiente', { precision: 12, scale: 2 }).notNull(),
    estado: text('estado').default('PENDIENTE'),
    extraJson: jsonb('extra_json'),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_cuentas_por_pagar_source_id').on(table.sourceId),
    index('idx_cxp_estado_vencimiento').on(table.estado, table.fechaVencimiento),
  ]
);

export const pagosCxp = pgTable(
  'pagos_cxp',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    cxpId: integer('cxp_id').references(() => cuentasPorPagar.id, { onDelete: 'cascade' }),
    numeroFactura: text('numero_factura'),
    proveedorNombre: text('proveedor_nombre'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    monto: numeric('monto', { precision: 12, scale: 2 }).notNull(),
    tipo: text('tipo').default('abono'),
    metodoPago: text('metodo_pago').notNull(),
    referencia: text('referencia'),
    notas: text('notas'),
    cuentaBancariaId: text('cuenta_bancaria_id'),
    cuentaBancariaNombre: text('cuenta_bancaria_nombre'),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_pagos_cxp_source_id').on(table.sourceId),
    index('idx_pagos_cxp_cxp_id').on(table.cxpId),
  ]
);

// 8. TESORERÍA · CAJA Y BANCOS (5 TABLAS)

export const cajas = pgTable(
  'cajas',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo').notNull().unique(),
    nombre: text('nombre').notNull(),
    cajero: text('cajero').notNull(),
    saldoInicial: numeric('saldo_inicial', { precision: 12, scale: 2 }).default('0.00'),
    saldoActual: numeric('saldo_actual', { precision: 12, scale: 2 }).default('0.00'),
    estado: text('estado').default('ABIERTA'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [uniqueIndex('uq_cajas_source_id').on(table.sourceId)]
);

export const movimientosCaja = pgTable(
  'movimientos_caja',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    cajaId: integer('caja_id').references(() => cajas.id, { onDelete: 'set null' }),
    cajaNombre: text('caja_nombre'),
    tipo: text('tipo').notNull(),
    monto: numeric('monto', { precision: 12, scale: 2 }).notNull(),
    concepto: text('concepto').notNull(),
    moduloOrigen: text('modulo_origen').notNull(),
    referenciaId: text('referencia_id'),
    usuario: text('usuario'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_movimientos_caja_source_id').on(table.sourceId),
    index('idx_movimientos_caja_caja_fecha').on(table.cajaId, table.fecha),
  ]
);

export const arqueosCaja = pgTable(
  'arqueos_caja',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    cajaId: integer('caja_id').references(() => cajas.id, { onDelete: 'set null' }),
    cajaNombre: text('caja_nombre'),
    cajero: text('cajero'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    saldoEsperado: numeric('saldo_esperado', { precision: 12, scale: 2 }).notNull().default('0.00'),
    saldoContado: numeric('saldo_contado', { precision: 12, scale: 2 }).notNull().default('0.00'),
    diferencia: numeric('diferencia', { precision: 12, scale: 2 }).notNull().default('0.00'),
    estado: text('estado').default('CERRADO'),
    observaciones: text('observaciones'),
    detalleJson: jsonb('detalle_json'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_arqueos_caja_source_id').on(table.sourceId),
    index('idx_arqueos_caja_fecha').on(table.fecha),
  ]
);

export const cuentasBancarias = pgTable(
  'cuentas_bancarias',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codigo: text('codigo'),
    banco: text('banco').notNull(),
    nombre: text('nombre'),
    numeroCuenta: text('numero_cuenta'),
    numeroCuentaEnc: text('numero_cuenta_enc').notNull().default(''),
    tipoCuenta: text('tipo_cuenta').default('Cuenta Corriente'),
    titular: text('titular'),
    moneda: text('moneda').default('NIO'),
    saldoInicial: numeric('saldo_inicial', { precision: 12, scale: 2 }).default('0.00'),
    saldo: numeric('saldo', { precision: 12, scale: 2 }).default('0.00'),
    cciEnc: text('cci_enc'),
    estado: text('estado').default('ACTIVA'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_cuentas_bancarias_source_id').on(table.sourceId),
    index('idx_cuentas_bancarias_estado').on(table.estado),
  ]
);

export const movimientosBanco = pgTable(
  'movimientos_banco',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    cuentaBancariaId: integer('cuenta_bancaria_id').references(() => cuentasBancarias.id, { onDelete: 'set null' }),
    codigoCuenta: text('codigo_cuenta'),
    bancoNombre: text('banco_nombre'),
    tipo: text('tipo').notNull(),
    monto: numeric('monto', { precision: 12, scale: 2 }).notNull(),
    moneda: text('moneda').default('NIO'),
    concepto: text('concepto').notNull(),
    referencia: text('referencia'),
    beneficiario: text('beneficiario'),
    moduloOrigen: text('modulo_origen'),
    conciliado: boolean('conciliado').default(false),
    fecha: timestamp('fecha').notNull().defaultNow(),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_movimientos_banco_source_id').on(table.sourceId),
    index('idx_movimientos_banco_cuenta_fecha').on(table.cuentaBancariaId, table.fecha),
  ]
);

// 9. SISTEMA · PARÁMETROS, RESPALDOS Y AUDITORÍA (3 TABLAS)

export const parametrosSistema = pgTable(
  'parametros_sistema',
  {
    clave: text('clave').primaryKey(),
    categoria: text('categoria').notNull(),
    valorJson: jsonb('valor_json').notNull(),
    actualizadoPor: text('actualizado_por'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_parametros_sistema_categoria').on(table.categoria)]
);

export const respaldosAutomaticos = pgTable(
  'respaldos_automaticos',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    tipo: text('tipo').default('AUTOMATICO'),
    creadoPor: text('creado_por'),
    tamanoBytes: integer('tamano_bytes').default(0),
    contenidoJson: jsonb('contenido_json').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_respaldos_automaticos_source_id').on(table.sourceId),
    index('idx_respaldos_automaticos_fecha').on(table.fecha),
  ]
);

export const logsAuditoria = pgTable(
  'logs_auditoria',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    fecha: timestamp('fecha').notNull().defaultNow(),
    usuario: text('usuario').default('SISTEMA'),
    rol: text('rol'),
    accion: text('accion').notNull(),
    modulo: text('modulo').notNull(),
    tabla: text('tabla').notNull(),
    registroId: text('registro_id'),
    detalleJson: jsonb('detalle_json'),
    ipOrigen: text('ip_origen').default('127.0.0.1'),
    prevHash: text('prev_hash'),
    hash: text('hash'),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_logs_auditoria_source_id').on(table.sourceId),
    index('idx_logs_auditoria_fecha').on(table.fecha),
    index('idx_logs_auditoria_modulo').on(table.modulo),
  ]
);

// =====================================================================
// 10. SIRO ADMIN · COLECCIONES, ATRIBUTOS, CATEGORÍAS Y SIRO CLUB (7 TABLAS)
// =====================================================================

export const siroCollections = pgTable(
  'siro_collections',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').default(''),
    coverImage: text('cover_image'),
    category: text('category'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    productIdsJson: jsonb('product_ids_json').$type<string[]>().notNull().default([]),
    visualConfigJson: jsonb('visual_config_json'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_collections_source_id').on(table.sourceId),
    index('idx_siro_collections_order').on(table.displayOrder),
  ]
);

export const siroAttributes = pgTable(
  'siro_attributes',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    name: text('name').notNull(),
    key: text('key').notNull(),
    fieldType: text('field_type').notNull().default('texto'),
    required: boolean('required').notNull().default(false),
    optionsJson: jsonb('options_json').$type<string[]>().notNull().default([]),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_attributes_source_id').on(table.sourceId),
    index('idx_siro_attributes_order').on(table.displayOrder),
  ]
);

export const siroCategories = pgTable(
  'siro_categories',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    parentId: text('parent_id'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_categories_source_id').on(table.sourceId),
    index('idx_siro_categories_order').on(table.displayOrder),
  ]
);

export const siroClubPrizes = pgTable(
  'siro_club_prizes',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    name: text('name').notNull(),
    description: text('description'),
    prizeType: text('prize_type').notNull().default('descuento_porcentaje'),
    discountPercent: numeric('discount_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    imageOrIcon: text('image_or_icon'),
    probability: numeric('probability', { precision: 6, scale: 2 }).notNull().default('0.00'),
    availableQty: integer('available_qty').notNull().default(100),
    claimedQty: integer('claimed_qty').notNull().default(0),
    status: text('status').notNull().default('ACTIVO'),
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    displayOrder: integer('display_order').notNull().default(0),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_club_prizes_source_id').on(table.sourceId),
    index('idx_siro_club_prizes_status').on(table.status),
  ]
);

export const siroClubCodes = pgTable(
  'siro_club_codes',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    code: text('code').notNull().unique(),
    status: text('status').notNull().default('DISPONIBLE'),
    batchId: text('batch_id'),
    prizeId: text('prize_id'),
    prizeName: text('prize_name'),
    prizeType: text('prize_type'),
    discountPercent: numeric('discount_percent', { precision: 6, scale: 2 }).default('0.00'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00'),
    issuedAt: timestamp('issued_at').notNull().defaultNow(),
    expiresAt: timestamp('expires_at'),
    claimedAt: timestamp('claimed_at'),
    redeemedAt: timestamp('redeemed_at'),
    orderRef: text('order_ref'),
    channel: text('channel'),
    notes: text('notes'),
    createdBy: text('created_by'),
    historyJson: jsonb('history_json'),
    extraJson: jsonb('extra_json'),
  },
  (table) => [
    uniqueIndex('uq_siro_club_codes_source_id').on(table.sourceId),
    index('idx_siro_club_codes_status').on(table.status),
  ]
);

export const siroClubProbabilityVersions = pgTable(
  'siro_club_probability_versions',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    versionNumber: integer('version_number').notNull(),
    label: text('label').notNull(),
    totalProbability: numeric('total_probability', { precision: 6, scale: 2 }).notNull(),
    snapshotJson: jsonb('snapshot_json').notNull(),
    createdBy: text('created_by').notNull().default('SISTEMA'),
    notes: text('notes'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_club_prob_ver_source_id').on(table.sourceId),
    index('idx_siro_club_prob_ver_num').on(table.versionNumber),
  ]
);

export const siroClubActivations = pgTable(
  'siro_club_activations',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id'),
    codeId: text('code_id').notNull(),
    code: text('code').notNull(),
    action: text('action').notNull(),
    prizeId: text('prize_id'),
    prizeName: text('prize_name'),
    discountPercent: numeric('discount_percent', { precision: 6, scale: 2 }),
    orderRef: text('order_ref'),
    ipAddress: text('ip_address'),
    actor: text('actor'),
    details: text('details'),
    extraJson: jsonb('extra_json'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_club_activations_source_id').on(table.sourceId),
    index('idx_siro_club_activations_code').on(table.code),
    index('idx_siro_club_activations_created').on(table.createdAt),
  ]
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const siroMedia = pgTable(
  'siro_media',
  {
    id: text('id').primaryKey(),
    filename: text('filename'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256'),
    binaryData: bytea('binary_data').notNull(),
    uploadedBy: text('uploaded_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_media_sha256').on(table.sha256),
  ]
);

export const siroWebOrders = pgTable(
  'siro_web_orders',
  {
    id: serial('id').primaryKey(),
    sourceId: text('source_id').notNull(),
    orderNumber: text('order_number').notNull(),
    channel: text('channel').notNull().default('whatsapp'),
    status: text('status').notNull().default('pendiente'),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone'),
    customerNotes: text('customer_notes'),
    itemsJson: jsonb('items_json').notNull().default([]),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0.00'),
    shipping: numeric('shipping', { precision: 12, scale: 2 }).notNull().default('0.00'),
    promoCode: text('promo_code'),
    maskedCode: text('masked_code'),
    prizeId: text('prize_id'),
    prizeName: text('prize_name'),
    discountPercent: numeric('discount_percent', { precision: 6, scale: 2 }).notNull().default('0.00'),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    stockUpdatesJson: jsonb('stock_updates_json').default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_siro_web_orders_source_id').on(table.sourceId),
    uniqueIndex('uq_siro_web_orders_order_number').on(table.orderNumber),
    index('idx_siro_web_orders_created').on(table.createdAt),
    index('idx_siro_web_orders_promo_code').on(table.promoCode),
  ]
);

// =====================================================================
// RELACIONES DRIZZLE ORM
// =====================================================================

export const categoriasFinancierasRelations = relations(categoriasFinancieras, ({ many }) => ({
  movimientos: many(movimientosFinancieros),
}));

export const movimientosFinancierosRelations = relations(movimientosFinancieros, ({ one }) => ({
  categoria: one(categoriasFinancieras, {
    fields: [movimientosFinancieros.categoriaId],
    references: [categoriasFinancieras.id],
  }),
}));

export const ventasRelations = relations(ventas, ({ one, many }) => ({
  cliente: one(clientes, { fields: [ventas.clienteId], references: [clientes.id] }),
  detalles: many(detalleVentas),
  cuentasPorCobrar: many(cuentasPorCobrar),
}));

export const detalleVentasRelations = relations(detalleVentas, ({ one }) => ({
  venta: one(ventas, { fields: [detalleVentas.ventaId], references: [ventas.id] }),
  producto: one(productos, { fields: [detalleVentas.productoId], references: [productos.id] }),
}));

export const comprasRelations = relations(compras, ({ one, many }) => ({
  proveedor: one(proveedores, { fields: [compras.proveedorId], references: [proveedores.id] }),
  detalles: many(detalleCompras),
  cuentasPorPagar: many(cuentasPorPagar),
}));

export const detalleComprasRelations = relations(detalleCompras, ({ one }) => ({
  compra: one(compras, { fields: [detalleCompras.compraId], references: [compras.id] }),
  producto: one(productos, { fields: [detalleCompras.productoId], references: [productos.id] }),
}));

export const planillasRelations = relations(planillas, ({ many }) => ({
  detalles: many(detallePlanilla),
}));

export const detallePlanillaRelations = relations(detallePlanilla, ({ one }) => ({
  planilla: one(planillas, { fields: [detallePlanilla.planillaId], references: [planillas.id] }),
  empleado: one(personal, { fields: [detallePlanilla.empleadoId], references: [personal.id] }),
}));

export const cuentasPorCobrarRelations = relations(cuentasPorCobrar, ({ one, many }) => ({
  venta: one(ventas, { fields: [cuentasPorCobrar.ventaId], references: [ventas.id] }),
  cliente: one(clientes, { fields: [cuentasPorCobrar.clienteId], references: [clientes.id] }),
  pagos: many(pagosCxc),
}));

export const pagosCxcRelations = relations(pagosCxc, ({ one }) => ({
  cxc: one(cuentasPorCobrar, { fields: [pagosCxc.cxcId], references: [cuentasPorCobrar.id] }),
}));

export const cuentasPorPagarRelations = relations(cuentasPorPagar, ({ one, many }) => ({
  compra: one(compras, { fields: [cuentasPorPagar.compraId], references: [compras.id] }),
  proveedor: one(proveedores, { fields: [cuentasPorPagar.proveedorId], references: [proveedores.id] }),
  pagos: many(pagosCxp),
}));

export const pagosCxpRelations = relations(pagosCxp, ({ one }) => ({
  cxp: one(cuentasPorPagar, { fields: [pagosCxp.cxpId], references: [cuentasPorPagar.id] }),
}));

export const cajasRelations = relations(cajas, ({ many }) => ({
  movimientos: many(movimientosCaja),
  arqueos: many(arqueosCaja),
}));

export const movimientosCajaRelations = relations(movimientosCaja, ({ one }) => ({
  caja: one(cajas, { fields: [movimientosCaja.cajaId], references: [cajas.id] }),
}));

export const cuentasBancariasRelations = relations(cuentasBancarias, ({ many }) => ({
  movimientos: many(movimientosBanco),
}));

export const movimientosBancoRelations = relations(movimientosBanco, ({ one }) => ({
  cuentaBancaria: one(cuentasBancarias, {
    fields: [movimientosBanco.cuentaBancariaId],
    references: [cuentasBancarias.id],
  }),
}));
