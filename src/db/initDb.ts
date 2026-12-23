/**
 * PostgreSQL / Supabase Automatic Zero-Touch Schema & Relational Segmentation Bootstrap
 * Régimen Simplificado de Cuota Fija — 43 Tablas Activas Segmentadas por Módulo (Libro de Operaciones)
 *
 * Qué hace automáticamente al conectar con `DATABASE_URL` (Supabase / PostgreSQL):
 * 1. Verifica si `CURRENT_MIGRATION_VERSION` ya fue aplicada (fast-path ~5ms).
 * 2. Crea / actualiza las 43 tablas activas individuales con `extra_json`, índices y RLS.
 * 3. Elimina de forma segura las 13 tablas obsoletas o sin uso y limpia columnas heredadas (`asiento_id`).
 */
import { createPool, isPostgresConfigured } from './index';
import {
  TABLES_WITH_EXTRA_JSON,
  migrateLegacyAppDocumentsToSingleSourceOfTruth,
} from '../repositories/postgresRelationalStore';

export const CURRENT_MIGRATION_VERSION = '20261222191000_productos_unified_columns';

let initializedPromise: Promise<boolean> | null = null;

export interface BusinessUniqueIndexSpec {
  name: string;
  table: string;
  keyExpr: string;
  whereClause: string;
  idColumn?: 'id';
}

/**
 * Índices únicos parciales por clave de negocio natural en PostgreSQL / Supabase.
 * Garantizan físicamente a nivel de motor de base de datos que ningún módulo pueda
 * duplicar registros por doble clic, reintentos de red o sincronización multi-dispositivo.
 */
export const BUSINESS_UNIQUE_INDEX_SPECS: readonly BusinessUniqueIndexSpec[] = [
  {
    name: 'uq_productos_codigo_norm',
    table: 'productos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_clientes_ruc_dni_real',
    table: 'clientes',
    keyExpr: 'LOWER(TRIM(ruc_dni))',
    whereClause: "ruc_dni IS NOT NULL AND TRIM(ruc_dni) <> '' AND UPPER(TRIM(ruc_dni)) NOT IN ('N/A', 'NA', 'CF', 'S/N', '0', '0000000000')",
  },
  {
    name: 'uq_proveedores_ruc_dni_real',
    table: 'proveedores',
    keyExpr: 'LOWER(TRIM(ruc_dni))',
    whereClause: "ruc_dni IS NOT NULL AND TRIM(ruc_dni) <> '' AND UPPER(TRIM(ruc_dni)) NOT IN ('N/A', 'NA', 'CF', 'S/N', '0', '0000000000')",
  },
  {
    name: 'uq_bodegas_codigo_norm',
    table: 'bodegas',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_ventas_numero_factura_norm',
    table: 'ventas',
    keyExpr: 'LOWER(TRIM(numero_factura))',
    whereClause: "numero_factura IS NOT NULL AND TRIM(numero_factura) <> ''",
  },
  {
    name: 'uq_compras_num_proveedor_norm',
    table: 'compras',
    keyExpr: "LOWER(TRIM(numero_factura)), LOWER(TRIM(COALESCE(proveedor_nombre, '')))",
    whereClause: "numero_factura IS NOT NULL AND TRIM(numero_factura) <> ''",
  },
  {
    name: 'uq_ordenes_compra_numero_norm',
    table: 'ordenes_compra',
    keyExpr: 'LOWER(TRIM(numero_orden))',
    whereClause: "numero_orden IS NOT NULL AND TRIM(numero_orden) <> ''",
  },
  {
    name: 'uq_notas_cd_numero_norm',
    table: 'notas_credito_debito',
    keyExpr: 'LOWER(TRIM(numero))',
    whereClause: "numero IS NOT NULL AND TRIM(numero) <> ''",
  },
  {
    name: 'uq_gastos_codigo_norm',
    table: 'gastos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_centros_costos_codigo_norm',
    table: 'centros_costos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_categorias_gastos_codigo_norm',
    table: 'categorias_gastos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_tipos_doc_gastos_codigo_norm',
    table: 'tipos_documento_gastos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_departamentos_codigo_norm',
    table: 'departamentos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_puestos_codigo_norm',
    table: 'puestos',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_cajas_codigo_norm',
    table: 'cajas',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_cuentas_bancarias_codigo_norm',
    table: 'cuentas_bancarias',
    keyExpr: 'LOWER(TRIM(codigo))',
    whereClause: "codigo IS NOT NULL AND TRIM(codigo) <> ''",
  },
  {
    name: 'uq_planillas_periodo_tipo_norm',
    table: 'planillas',
    keyExpr: "TRIM(periodo), UPPER(TRIM(COALESCE(tipo_periodo, 'MENSUAL')))",
    whereClause: "periodo IS NOT NULL AND TRIM(periodo) <> ''",
  },
  {
    name: 'uq_mov_fin_modulo_ref_activo',
    table: 'movimientos_financieros',
    keyExpr: 'UPPER(TRIM(modulo_origen)), TRIM(referencia_id)',
    whereClause: "referencia_id IS NOT NULL AND TRIM(referencia_id) <> '' AND UPPER(TRIM(modulo_origen)) NOT IN ('MANUAL', 'OPERACION') AND UPPER(TRIM(COALESCE(estado, 'ACTIVO'))) = 'ACTIVO'",
  },
] as const;

export const OBSOLETE_ERP_TABLES = [
  'lineas_asiento',
  'idempotency_keys',
  'asientos_contables',
  'secuencias_contables',
  'cuentas_contables',
  'app_documents',
  'users',
  'ventas_temporales',
  'presupuestos',
  'depreciaciones_activos',
  'activos_fijos',
  'tributos',
  'borradores_tributarios',
] as const;

export const ALL_ERP_TABLES = [
  'system_users',
  'sigma_schema_migrations',
  'categorias_financieras',
  'movimientos_financieros',
  'periodos_contables',
  'retenciones_fiscales',
  'clientes',
  'proveedores',
  'bodegas',
  'productos',
  'movimientos_inventario',
  'ajustes_inventario',
  'ventas',
  'detalle_ventas',
  'compras',
  'detalle_compras',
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
  'detalle_planilla',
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
  'parametros_sistema',
  'respaldos_automaticos',
  'logs_auditoria',
  'siro_collections',
  'siro_attributes',
  'siro_categories',
  'siro_club_prizes',
  'siro_club_codes',
  'siro_club_probability_versions',
  'siro_club_activations',
  'siro_media',
  'siro_web_orders',
] as const;

async function runSchemaAndSeed(): Promise<boolean> {
  if (!isPostgresConfigured()) {
    return false;
  }

  const pool = createPool();
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.sigma_schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    const already = await client.query(
      'SELECT 1 FROM public.sigma_schema_migrations WHERE version = $1 LIMIT 1',
      [CURRENT_MIGRATION_VERSION]
    );
    if (already.rows.length > 0) {
      return true;
    }

    await client.query('BEGIN');

    // =========================================================================
    // 1. SEGURIDAD Y USUARIOS DEL SISTEMA
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.system_users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL CHECK (role IN ('ADMINISTRADOR', 'CONTADOR', 'CAJERO', 'AUDITOR', 'RRHH', 'BODEGA')),
        status TEXT NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo')),
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        pin_salt TEXT,
        pin_hash TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        last_login TIMESTAMP,
        permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
        module_permissions JSONB,
        function_permissions JSONB
      );
    `);

    // =========================================================================
    // 2. CONTABILIDAD SIMPLIFICADA CUOTA FIJA
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.categorias_financieras (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        descripcion TEXT,
        es_sistema BOOLEAN NOT NULL DEFAULT FALSE,
        activa BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.movimientos_financieros (
        id TEXT PRIMARY KEY,
        numero TEXT NOT NULL UNIQUE,
        fecha DATE NOT NULL,
        periodo TEXT NOT NULL,
        tipo TEXT NOT NULL,
        categoria_id TEXT NOT NULL REFERENCES public.categorias_financieras(id),
        categoria_nombre TEXT NOT NULL,
        concepto TEXT NOT NULL,
        monto NUMERIC(14, 2) NOT NULL,
        moneda TEXT NOT NULL DEFAULT 'NIO',
        medio_pago TEXT NOT NULL DEFAULT 'CAJA',
        cuenta_bancaria_id TEXT,
        cuenta_bancaria_nombre TEXT,
        tercero_nombre TEXT,
        tercero_ruc TEXT,
        modulo_origen TEXT NOT NULL DEFAULT 'MANUAL',
        referencia_id TEXT,
        estado TEXT NOT NULL DEFAULT 'ACTIVO',
        motivo_anulacion TEXT,
        fecha_anulacion TIMESTAMP,
        anulado_por TEXT,
        usuario TEXT NOT NULL DEFAULT 'SISTEMA',
        notas TEXT,
        creado_en TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    // =========================================================================
    // 3. PERÍODOS MENSUALES, RETENCIONES Y AUDITORÍA
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.periodos_contables (
        id SERIAL PRIMARY KEY,
        periodo TEXT NOT NULL UNIQUE,
        mes INTEGER NOT NULL,
        anio INTEGER NOT NULL,
        estado TEXT NOT NULL DEFAULT 'ABIERTO',
        fecha_cierre TIMESTAMP,
        cerrado_por TEXT,
        notas TEXT,
        creado_por TEXT,
        reabierto_por TEXT,
        motivo_reapertura TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.retenciones_fiscales (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_comprobante TEXT NOT NULL UNIQUE,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        periodo TEXT,
        tipo TEXT NOT NULL,
        documento_referencia TEXT,
        proveedor_cliente TEXT NOT NULL,
        ruc_cedula TEXT,
        base_imponible NUMERIC(14, 2) NOT NULL,
        tipo_retencion TEXT NOT NULL,
        porcentaje NUMERIC(6, 2) NOT NULL,
        monto_retenido NUMERIC(14, 2) NOT NULL,
        concepto TEXT,
        notas TEXT,
        estado TEXT DEFAULT 'EMITIDO',
        creado_por TEXT DEFAULT 'ADMINISTRADOR',
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.logs_auditoria (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        usuario TEXT DEFAULT 'SISTEMA',
        rol TEXT,
        accion TEXT NOT NULL,
        modulo TEXT NOT NULL,
        tabla TEXT NOT NULL,
        registro_id TEXT,
        detalle_json JSONB,
        ip_origen TEXT DEFAULT '127.0.0.1',
        prev_hash TEXT,
        hash TEXT
      );
    `);

    // =========================================================================
    // 4. CLIENTES, PROVEEDORES, BODEGAS E INVENTARIO
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.clientes (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT,
        ruc_dni TEXT NOT NULL,
        razon_social TEXT NOT NULL,
        nombre_comercial TEXT,
        email TEXT,
        telefono TEXT,
        direccion TEXT,
        ciudad TEXT,
        tipo_cuenta TEXT DEFAULT 'Contado',
        limite_credito NUMERIC(12, 2) DEFAULT 0.00,
        saldo_cxc NUMERIC(12, 2) DEFAULT 0.00,
        notas TEXT,
        estado TEXT DEFAULT 'ACTIVO',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.proveedores (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT,
        ruc_dni TEXT NOT NULL,
        razon_social TEXT NOT NULL,
        nombre_comercial TEXT,
        contacto TEXT,
        email TEXT,
        telefono TEXT,
        direccion TEXT,
        tipo_cuenta TEXT DEFAULT 'Contado',
        tipo_proveedor TEXT DEFAULT 'Proveedor',
        categoria_fiscal TEXT,
        dias_credito INTEGER DEFAULT 0,
        banco_enc TEXT,
        cuenta_bancaria_enc TEXT,
        saldo_cxp NUMERIC(12, 2) DEFAULT 0.00,
        notas TEXT,
        estado TEXT DEFAULT 'ACTIVO',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.bodegas (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        ubicacion TEXT,
        descripcion TEXT,
        encargado TEXT,
        es_principal BOOLEAN DEFAULT FALSE,
        estado TEXT DEFAULT 'Activa',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.productos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        categoria TEXT DEFAULT 'General',
        subcategoria TEXT,
        marca TEXT,
        unidad TEXT DEFAULT 'UND',
        bodega TEXT,
        precio_venta NUMERIC(12, 2) NOT NULL,
        precio_mayoreo NUMERIC(12, 2) DEFAULT 0.00,
        precio_credito NUMERIC(12, 2) DEFAULT 0.00,
        costo_unitario NUMERIC(12, 2) NOT NULL,
        tipo_impuesto TEXT DEFAULT 'sin_iva',
        tasa_impuesto NUMERIC(6, 2) DEFAULT 0.00,
        stock_actual NUMERIC(12, 2) DEFAULT 0.00,
        stock_minimo NUMERIC(12, 2) DEFAULT 5.00,
        stock_maximo NUMERIC(12, 2) DEFAULT 500.00,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.movimientos_inventario (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
        producto_codigo TEXT,
        producto_nombre TEXT,
        tipo TEXT NOT NULL,
        cantidad NUMERIC(12, 2) NOT NULL,
        stock_anterior NUMERIC(12, 2),
        stock_nuevo NUMERIC(12, 2),
        costo_unitario NUMERIC(12, 2) NOT NULL,
        total NUMERIC(12, 2) NOT NULL,
        concepto TEXT,
        referencia TEXT,
        bodega_nombre TEXT,
        usuario TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.ajustes_inventario (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
        producto_codigo TEXT,
        producto_nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        motivo TEXT NOT NULL,
        cantidad NUMERIC(12, 2) NOT NULL,
        costo_unitario NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        costo_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        bodega_nombre TEXT,
        notas TEXT,
        usuario TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // =========================================================================
    // 5. VENTAS, COMPRAS, ÓRDENES, NOTAS Y GASTOS
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.ventas (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_factura TEXT NOT NULL UNIQUE,
        cliente_id INTEGER REFERENCES public.clientes(id) ON DELETE SET NULL,
        cliente_nombre TEXT NOT NULL,
        cliente_ruc TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        fecha_vencimiento TIMESTAMP,
        subtotal NUMERIC(12, 2) NOT NULL,
        igv NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        descuento_total NUMERIC(12, 2) DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL,
        monto_pagado NUMERIC(12, 2) DEFAULT 0.00,
        costo_total_venta NUMERIC(12, 2) DEFAULT 0.00,
        termino_pago TEXT DEFAULT 'Contado',
        estado_pago TEXT DEFAULT 'PAGADO',
        metodo_pago TEXT DEFAULT 'EFECTIVO',
        tipo_documento TEXT DEFAULT 'factura',
        vendedor TEXT,
        notas TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.detalle_ventas (
        id SERIAL PRIMARY KEY,
        venta_id INTEGER NOT NULL REFERENCES public.ventas(id) ON DELETE CASCADE,
        producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
        producto_codigo TEXT,
        producto_nombre TEXT NOT NULL,
        unidad TEXT,
        cantidad NUMERIC(12, 2) NOT NULL,
        precio_unitario NUMERIC(12, 2) NOT NULL,
        descuento_pct NUMERIC(6, 2) DEFAULT 0.00,
        subtotal NUMERIC(12, 2) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public.compras (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_factura TEXT NOT NULL,
        numero_orden TEXT,
        proveedor_id INTEGER REFERENCES public.proveedores(id) ON DELETE SET NULL,
        proveedor_nombre TEXT NOT NULL,
        proveedor_ruc TEXT,
        bodega TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        fecha_vencimiento TIMESTAMP,
        subtotal NUMERIC(12, 2) NOT NULL,
        igv NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        descuento_total NUMERIC(12, 2) DEFAULT 0.00,
        total_retenciones NUMERIC(12, 2) DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL,
        neto_a_pagar NUMERIC(12, 2) DEFAULT 0.00,
        estado_pago TEXT DEFAULT 'PAGADO',
        metodo_pago TEXT DEFAULT 'EFECTIVO',
        notas TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.detalle_compras (
        id SERIAL PRIMARY KEY,
        compra_id INTEGER NOT NULL REFERENCES public.compras(id) ON DELETE CASCADE,
        producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
        producto_codigo TEXT,
        producto_nombre TEXT NOT NULL,
        unidad TEXT,
        cantidad NUMERIC(12, 2) NOT NULL,
        precio_unitario NUMERIC(12, 2) NOT NULL,
        subtotal NUMERIC(12, 2) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public.ordenes_compra (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_orden TEXT NOT NULL,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        fecha_entrega_esperada TIMESTAMP,
        proveedor_id INTEGER REFERENCES public.proveedores(id) ON DELETE SET NULL,
        proveedor_nombre TEXT NOT NULL,
        proveedor_ruc TEXT,
        subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        impuesto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        estado TEXT NOT NULL DEFAULT 'borrador',
        tipo_pago TEXT,
        bodega TEXT,
        comprador TEXT,
        notas TEXT,
        items_json JSONB,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.notas_credito_debito (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero TEXT NOT NULL,
        tipo TEXT NOT NULL,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        factura_id TEXT,
        numero_factura TEXT,
        tercero_nombre TEXT NOT NULL,
        tercero_ruc TEXT,
        motivo TEXT NOT NULL,
        subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        impuesto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        reingresa_inventario BOOLEAN DEFAULT FALSE,
        origen_fondos TEXT,
        estado TEXT NOT NULL DEFAULT 'activa',
        notas TEXT,
        items_json JSONB,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.gastos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        categoria TEXT NOT NULL,
        subcategoria TEXT,
        centro_costo TEXT,
        concepto TEXT NOT NULL,
        monto NUMERIC(12, 2) NOT NULL,
        igv NUMERIC(12, 2) DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL,
        proveedor TEXT,
        proveedor_ruc TEXT,
        tipo_comprobante TEXT,
        comprobante TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        metodo_pago TEXT DEFAULT 'EFECTIVO',
        moneda TEXT DEFAULT 'NIO',
        estado TEXT DEFAULT 'APROBADO',
        notas TEXT,
        creado_por TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.centros_costos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        departamento TEXT,
        responsable TEXT,
        presupuesto_mensual NUMERIC(12, 2) DEFAULT 0.00,
        presupuesto_anual NUMERIC(12, 2) DEFAULT 0.00,
        descripcion TEXT,
        estado TEXT DEFAULT 'Activo',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.categorias_gastos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        tipo_gasto TEXT DEFAULT 'Operativo',
        presupuesto_mensual NUMERIC(12, 2) DEFAULT 0.00,
        descripcion TEXT,
        estado TEXT DEFAULT 'Activa',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.tipos_documento_gastos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        prefijo TEXT,
        requiere_numero BOOLEAN DEFAULT FALSE,
        aplica_iva BOOLEAN DEFAULT FALSE,
        aplica_retencion BOOLEAN DEFAULT FALSE,
        descripcion TEXT,
        estado TEXT DEFAULT 'Activo',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // =========================================================================
    // 6. RECURSOS HUMANOS Y PLANILLAS
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.departamentos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        responsable TEXT,
        descripcion TEXT,
        presupuesto_anual NUMERIC(12, 2) DEFAULT 0.00,
        estado TEXT DEFAULT 'Activo',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.puestos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL,
        titulo TEXT NOT NULL,
        departamento TEXT,
        salario_min NUMERIC(12, 2) DEFAULT 0.00,
        salario_max NUMERIC(12, 2) DEFAULT 0.00,
        nivel_requerido TEXT,
        descripcion TEXT,
        estado TEXT DEFAULT 'Activo',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.personal (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo_empleado TEXT,
        dni_enc TEXT NOT NULL,
        nombres TEXT NOT NULL,
        apellidos TEXT NOT NULL,
        cargo TEXT NOT NULL,
        departamento TEXT DEFAULT 'Operaciones',
        salario_base_enc TEXT NOT NULL,
        periodo_pago TEXT DEFAULT 'Mensual',
        fecha_ingreso TEXT NOT NULL,
        telefono TEXT,
        email TEXT,
        tipo_contrato TEXT,
        estado TEXT DEFAULT 'ACTIVO',
        cta_bancaria_enc TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.planillas (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        periodo TEXT NOT NULL,
        tipo_periodo TEXT DEFAULT 'MENSUAL',
        fecha_proceso TIMESTAMP NOT NULL DEFAULT NOW(),
        total_remuneraciones NUMERIC(12, 2) NOT NULL,
        total_inss_laboral NUMERIC(12, 2) DEFAULT 0.00,
        total_inss_patronal NUMERIC(12, 2) DEFAULT 0.00,
        total_inatec NUMERIC(12, 2) DEFAULT 0.00,
        total_ir NUMERIC(12, 2) DEFAULT 0.00,
        total_deducciones NUMERIC(12, 2) NOT NULL,
        total_aportes NUMERIC(12, 2) NOT NULL,
        neto_pagar NUMERIC(12, 2) NOT NULL,
        origen_fondos TEXT,
        estado TEXT DEFAULT 'PROCESADO',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.detalle_planilla (
        id SERIAL PRIMARY KEY,
        planilla_id INTEGER NOT NULL REFERENCES public.planillas(id) ON DELETE CASCADE,
        empleado_id INTEGER REFERENCES public.personal(id) ON DELETE SET NULL,
        empleado_nombre TEXT NOT NULL,
        cargo TEXT,
        departamento TEXT,
        salario_base NUMERIC(12, 2) NOT NULL,
        bonificaciones NUMERIC(12, 2) DEFAULT 0.00,
        inss_laboral NUMERIC(12, 2) DEFAULT 0.00,
        inss_patronal NUMERIC(12, 2) DEFAULT 0.00,
        inatec NUMERIC(12, 2) DEFAULT 0.00,
        impuesto_renta NUMERIC(12, 2) DEFAULT 0.00,
        otras_deducciones NUMERIC(12, 2) DEFAULT 0.00,
        neto NUMERIC(12, 2) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS public.asistencia (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        empleado_id INTEGER REFERENCES public.personal(id) ON DELETE SET NULL,
        empleado_nombre TEXT NOT NULL,
        fecha DATE NOT NULL,
        hora_entrada TEXT,
        hora_salida TEXT,
        estado TEXT NOT NULL DEFAULT 'Presente',
        horas_extras NUMERIC(6, 2) DEFAULT 0.00,
        minutos_tardanza INTEGER DEFAULT 0,
        observacion TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.vacaciones (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        empleado_id INTEGER REFERENCES public.personal(id) ON DELETE SET NULL,
        empleado_nombre TEXT NOT NULL,
        dias_solicitados NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
        fecha_inicio DATE,
        fecha_fin DATE,
        fecha_retorno DATE,
        estado TEXT NOT NULL DEFAULT 'Pendiente',
        observacion TEXT,
        fecha_solicitud TIMESTAMP DEFAULT NOW(),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.liquidaciones (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        empleado_id INTEGER REFERENCES public.personal(id) ON DELETE SET NULL,
        empleado_nombre TEXT NOT NULL,
        cargo TEXT,
        departamento TEXT,
        fecha_ingreso TEXT,
        fecha_salida TEXT,
        motivo_salida TEXT,
        salario_mensual NUMERIC(12, 2) DEFAULT 0.00,
        indemnizacion NUMERIC(12, 2) DEFAULT 0.00,
        vacaciones_truncas NUMERIC(12, 2) DEFAULT 0.00,
        aguinaldo_trunco NUMERIC(12, 2) DEFAULT 0.00,
        monto_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        deducciones NUMERIC(12, 2) DEFAULT 0.00,
        monto_neto NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        origen_fondos TEXT,
        estado TEXT NOT NULL DEFAULT 'Borrador',
        fecha_calculo TIMESTAMP DEFAULT NOW(),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.aguinaldos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        periodo_anio TEXT NOT NULL,
        empleado_id INTEGER REFERENCES public.personal(id) ON DELETE SET NULL,
        empleado_nombre TEXT NOT NULL,
        fecha_ingreso TEXT,
        meses_trabajados NUMERIC(6, 2) DEFAULT 0.00,
        salario_promedio NUMERIC(12, 2) DEFAULT 0.00,
        monto_aguinaldo NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        origen_fondos TEXT,
        estado TEXT NOT NULL DEFAULT 'Calculado',
        fecha_pago TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // =========================================================================
    // 7. CUENTAS POR COBRAR, CUENTAS POR PAGAR, CAJA, BANCOS, ACTIVOS Y TRIBUTOS
    // =========================================================================
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.cuentas_por_cobrar (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_factura TEXT,
        venta_id INTEGER REFERENCES public.ventas(id) ON DELETE SET NULL,
        cliente_id INTEGER REFERENCES public.clientes(id) ON DELETE SET NULL,
        cliente_nombre TEXT NOT NULL,
        cliente_ruc TEXT,
        fecha_emision TIMESTAMP NOT NULL DEFAULT NOW(),
        fecha_vencimiento TIMESTAMP NOT NULL,
        monto_total NUMERIC(12, 2) NOT NULL,
        monto_pagado NUMERIC(12, 2) DEFAULT 0.00,
        saldo_pendiente NUMERIC(12, 2) NOT NULL,
        estado TEXT DEFAULT 'PENDIENTE',
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pagos_cxc (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        cxc_id INTEGER REFERENCES public.cuentas_por_cobrar(id) ON DELETE CASCADE,
        numero_factura TEXT,
        cliente_nombre TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        monto NUMERIC(12, 2) NOT NULL,
        tipo TEXT DEFAULT 'abono',
        metodo_pago TEXT NOT NULL,
        referencia TEXT,
        notas TEXT,
        cuenta_bancaria_id TEXT,
        cuenta_bancaria_nombre TEXT
      );

      CREATE TABLE IF NOT EXISTS public.cuentas_por_pagar (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        numero_factura TEXT,
        compra_id INTEGER REFERENCES public.compras(id) ON DELETE SET NULL,
        proveedor_id INTEGER REFERENCES public.proveedores(id) ON DELETE SET NULL,
        proveedor_nombre TEXT NOT NULL,
        proveedor_ruc TEXT,
        fecha_emision TIMESTAMP NOT NULL DEFAULT NOW(),
        fecha_vencimiento TIMESTAMP NOT NULL,
        monto_total NUMERIC(12, 2) NOT NULL,
        monto_pagado NUMERIC(12, 2) DEFAULT 0.00,
        saldo_pendiente NUMERIC(12, 2) NOT NULL,
        estado TEXT DEFAULT 'PENDIENTE',
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.pagos_cxp (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        cxp_id INTEGER REFERENCES public.cuentas_por_pagar(id) ON DELETE CASCADE,
        numero_factura TEXT,
        proveedor_nombre TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        monto NUMERIC(12, 2) NOT NULL,
        tipo TEXT DEFAULT 'abono',
        metodo_pago TEXT NOT NULL,
        referencia TEXT,
        notas TEXT,
        cuenta_bancaria_id TEXT,
        cuenta_bancaria_nombre TEXT
      );

      CREATE TABLE IF NOT EXISTS public.cajas (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        cajero TEXT NOT NULL,
        saldo_inicial NUMERIC(12, 2) DEFAULT 0.00,
        saldo_actual NUMERIC(12, 2) DEFAULT 0.00,
        estado TEXT DEFAULT 'ABIERTA',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.movimientos_caja (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        caja_id INTEGER REFERENCES public.cajas(id) ON DELETE SET NULL,
        caja_nombre TEXT,
        tipo TEXT NOT NULL,
        monto NUMERIC(12, 2) NOT NULL,
        concepto TEXT NOT NULL,
        modulo_origen TEXT NOT NULL,
        referencia_id TEXT,
        usuario TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.arqueos_caja (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        caja_id INTEGER REFERENCES public.cajas(id) ON DELETE SET NULL,
        caja_nombre TEXT,
        cajero TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        saldo_esperado NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        saldo_contado NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        diferencia NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        estado TEXT DEFAULT 'CERRADO',
        observaciones TEXT,
        detalle_json JSONB,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.cuentas_bancarias (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        codigo TEXT,
        banco TEXT NOT NULL,
        nombre TEXT,
        numero_cuenta TEXT,
        numero_cuenta_enc TEXT NOT NULL DEFAULT '',
        tipo_cuenta TEXT DEFAULT 'Cuenta Corriente',
        titular TEXT,
        moneda TEXT DEFAULT 'NIO',
        saldo_inicial NUMERIC(12, 2) DEFAULT 0.00,
        saldo NUMERIC(12, 2) DEFAULT 0.00,
        cci_enc TEXT,
        estado TEXT DEFAULT 'ACTIVA',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.movimientos_banco (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        cuenta_bancaria_id INTEGER REFERENCES public.cuentas_bancarias(id) ON DELETE SET NULL,
        codigo_cuenta TEXT,
        banco_nombre TEXT,
        tipo TEXT NOT NULL,
        monto NUMERIC(12, 2) NOT NULL,
        moneda TEXT DEFAULT 'NIO',
        concepto TEXT NOT NULL,
        referencia TEXT,
        beneficiario TEXT,
        modulo_origen TEXT,
        conciliado BOOLEAN DEFAULT FALSE,
        fecha TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.parametros_sistema (
        clave TEXT PRIMARY KEY,
        categoria TEXT NOT NULL,
        valor_json JSONB NOT NULL,
        actualizado_por TEXT,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.respaldos_automaticos (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        fecha TIMESTAMP NOT NULL DEFAULT NOW(),
        tipo TEXT DEFAULT 'AUTOMATICO',
        creado_por TEXT,
        tamano_bytes INTEGER DEFAULT 0,
        contenido_json JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // =========================================================================
    // 8. ACTUALIZACIÓN INCREMENTAL NO DESTRUCTIVA PARA BASES YA EXISTENTES
    // =========================================================================
    await client.query(`
      ALTER TABLE public.periodos_contables
        ADD COLUMN IF NOT EXISTS creado_por TEXT,
        ADD COLUMN IF NOT EXISTS reabierto_por TEXT,
        ADD COLUMN IF NOT EXISTS motivo_reapertura TEXT,
        ADD COLUMN IF NOT EXISTS snapshot_cierre JSONB;

      ALTER TABLE public.movimientos_financieros
        ADD COLUMN IF NOT EXISTS partidas_json JSONB,
        ADD COLUMN IF NOT EXISTS es_traslado_interno BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

      ALTER TABLE public.retenciones_fiscales
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS periodo TEXT,
        ADD COLUMN IF NOT EXISTS notas TEXT;

      ALTER TABLE public.logs_auditoria
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS rol TEXT,
        ADD COLUMN IF NOT EXISTS prev_hash TEXT,
        ADD COLUMN IF NOT EXISTS hash TEXT;

      ALTER TABLE public.clientes
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS codigo TEXT,
        ADD COLUMN IF NOT EXISTS nombre_comercial TEXT,
        ADD COLUMN IF NOT EXISTS ciudad TEXT,
        ADD COLUMN IF NOT EXISTS tipo_cuenta TEXT DEFAULT 'Contado',
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.proveedores
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS codigo TEXT,
        ADD COLUMN IF NOT EXISTS nombre_comercial TEXT,
        ADD COLUMN IF NOT EXISTS contacto TEXT,
        ADD COLUMN IF NOT EXISTS tipo_cuenta TEXT DEFAULT 'Contado',
        ADD COLUMN IF NOT EXISTS tipo_proveedor TEXT DEFAULT 'Proveedor',
        ADD COLUMN IF NOT EXISTS categoria_fiscal TEXT,
        ADD COLUMN IF NOT EXISTS dias_credito INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS subcategoria TEXT,
        ADD COLUMN IF NOT EXISTS marca TEXT,
        ADD COLUMN IF NOT EXISTS bodega TEXT,
        ADD COLUMN IF NOT EXISTS precio_mayoreo NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS precio_credito NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS tipo_impuesto TEXT DEFAULT 'sin_iva',
        ADD COLUMN IF NOT EXISTS tasa_impuesto NUMERIC(6, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS descripcion TEXT,
        ADD COLUMN IF NOT EXISTS genero TEXT,
        ADD COLUMN IF NOT EXISTS concentracion TEXT,
        ADD COLUMN IF NOT EXISTS tamano TEXT,
        ADD COLUMN IF NOT EXISTS tamano_ml NUMERIC(10, 2),
        ADD COLUMN IF NOT EXISTS familia_olfativa TEXT,
        ADD COLUMN IF NOT EXISTS notas_salida TEXT,
        ADD COLUMN IF NOT EXISTS notas_corazon TEXT,
        ADD COLUMN IF NOT EXISTS notas_fondo TEXT,
        ADD COLUMN IF NOT EXISTS acordes_principales JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS temporadas_recomendadas JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS ocasiones_uso JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS categorias_json JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS coleccion TEXT,
        ADD COLUMN IF NOT EXISTS colecciones_json JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS coleccion_ids_json JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS etiquetas_json JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS imagen_principal TEXT,
        ADD COLUMN IF NOT EXISTS galeria_imagenes_json JSONB DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS estado_catalogo TEXT DEFAULT 'publicado',
        ADD COLUMN IF NOT EXISTS estado_producto TEXT DEFAULT 'activo',
        ADD COLUMN IF NOT EXISTS atributos_personalizados_json JSONB DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS archivado_en TIMESTAMP,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
      ALTER TABLE public.productos
        ALTER COLUMN unidad SET DEFAULT 'UND';

      UPDATE public.productos
      SET
        descripcion = COALESCE(descripcion, NULLIF(extra_json->>'description', '')),
        genero = COALESCE(genero, NULLIF(TRIM(extra_json->>'gender'), '')),
        concentracion = COALESCE(concentracion, NULLIF(TRIM(extra_json->>'concentration'), '')),
        tamano = COALESCE(tamano, NULLIF(TRIM(extra_json->>'size'), '')),
        tamano_ml = COALESCE(
          tamano_ml,
          CASE WHEN COALESCE(extra_json->>'sizeMl', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (extra_json->>'sizeMl')::numeric ELSE NULL END
        ),
        familia_olfativa = COALESCE(familia_olfativa, NULLIF(TRIM(extra_json->>'olfactoryFamily'), '')),
        notas_salida = COALESCE(notas_salida, NULLIF(TRIM(extra_json->>'topNotes'), '')),
        notas_corazon = COALESCE(notas_corazon, NULLIF(TRIM(extra_json->>'heartNotes'), '')),
        notas_fondo = COALESCE(notas_fondo, NULLIF(TRIM(extra_json->>'baseNotes'), '')),
        acordes_principales = CASE
          WHEN (acordes_principales IS NULL OR acordes_principales = '[]'::jsonb) AND jsonb_typeof(extra_json->'mainAccords') = 'array'
            THEN extra_json->'mainAccords'
          ELSE COALESCE(acordes_principales, '[]'::jsonb)
        END,
        temporadas_recomendadas = CASE
          WHEN (temporadas_recomendadas IS NULL OR temporadas_recomendadas = '[]'::jsonb) AND jsonb_typeof(extra_json->'recommendedSeason') = 'array'
            THEN extra_json->'recommendedSeason'
          ELSE COALESCE(temporadas_recomendadas, '[]'::jsonb)
        END,
        ocasiones_uso = CASE
          WHEN (ocasiones_uso IS NULL OR ocasiones_uso = '[]'::jsonb) AND jsonb_typeof(extra_json->'usageOccasion') = 'array'
            THEN extra_json->'usageOccasion'
          ELSE COALESCE(ocasiones_uso, '[]'::jsonb)
        END,
        categorias_json = CASE
          WHEN (categorias_json IS NULL OR categorias_json = '[]'::jsonb) AND jsonb_typeof(extra_json->'categories') = 'array'
            THEN extra_json->'categories'
          WHEN (categorias_json IS NULL OR categorias_json = '[]'::jsonb) AND NULLIF(TRIM(COALESCE(categoria, '')), '') IS NOT NULL
            THEN jsonb_build_array(TRIM(categoria))
          ELSE COALESCE(categorias_json, '[]'::jsonb)
        END,
        coleccion = COALESCE(coleccion, NULLIF(TRIM(extra_json->>'collection'), '')),
        colecciones_json = CASE
          WHEN (colecciones_json IS NULL OR colecciones_json = '[]'::jsonb) AND jsonb_typeof(extra_json->'collections') = 'array'
            THEN extra_json->'collections'
          ELSE COALESCE(colecciones_json, '[]'::jsonb)
        END,
        coleccion_ids_json = CASE
          WHEN (coleccion_ids_json IS NULL OR coleccion_ids_json = '[]'::jsonb) AND jsonb_typeof(extra_json->'collectionIds') = 'array'
            THEN extra_json->'collectionIds'
          ELSE COALESCE(coleccion_ids_json, '[]'::jsonb)
        END,
        etiquetas_json = CASE
          WHEN (etiquetas_json IS NULL OR etiquetas_json = '[]'::jsonb) AND jsonb_typeof(extra_json->'tags') = 'array'
            THEN extra_json->'tags'
          ELSE COALESCE(etiquetas_json, '[]'::jsonb)
        END,
        imagen_principal = COALESCE(imagen_principal, NULLIF(TRIM(extra_json->>'mainImage'), '')),
        galeria_imagenes_json = CASE
          WHEN (galeria_imagenes_json IS NULL OR galeria_imagenes_json = '[]'::jsonb) AND jsonb_typeof(extra_json->'galleryImages') = 'array'
            THEN extra_json->'galleryImages'
          ELSE COALESCE(galeria_imagenes_json, '[]'::jsonb)
        END,
        estado_catalogo = COALESCE(
          NULLIF(TRIM(estado_catalogo), ''),
          CASE
            WHEN LOWER(TRIM(COALESCE(extra_json->>'catalogStatus', ''))) IN ('borrador', 'publicado', 'archivado')
              THEN LOWER(TRIM(extra_json->>'catalogStatus'))
            WHEN LOWER(TRIM(COALESCE(extra_json->>'productStatus', ''))) = 'borrador' THEN 'borrador'
            WHEN LOWER(TRIM(COALESCE(extra_json->>'productStatus', ''))) = 'archivado' THEN 'archivado'
            ELSE 'publicado'
          END
        ),
        estado_producto = COALESCE(
          NULLIF(TRIM(estado_producto), ''),
          CASE
            WHEN LOWER(TRIM(COALESCE(extra_json->>'productStatus', ''))) IN ('activo', 'borrador', 'archivado', 'agotado')
              THEN LOWER(TRIM(extra_json->>'productStatus'))
            WHEN COALESCE(stock_actual, 0) <= 0 THEN 'agotado'
            ELSE 'activo'
          END
        ),
        atributos_personalizados_json = CASE
          WHEN (atributos_personalizados_json IS NULL OR atributos_personalizados_json = '{}'::jsonb) AND jsonb_typeof(extra_json->'customAttributes') = 'object'
            THEN extra_json->'customAttributes'
          ELSE COALESCE(atributos_personalizados_json, '{}'::jsonb)
        END
      WHERE extra_json IS NOT NULL;

      ALTER TABLE public.movimientos_inventario
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS producto_codigo TEXT,
        ADD COLUMN IF NOT EXISTS producto_nombre TEXT,
        ADD COLUMN IF NOT EXISTS stock_anterior NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS stock_nuevo NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS concepto TEXT,
        ADD COLUMN IF NOT EXISTS bodega_nombre TEXT,
        ADD COLUMN IF NOT EXISTS usuario TEXT;
      ALTER TABLE public.movimientos_inventario
        ALTER COLUMN producto_id DROP NOT NULL;

      ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS cliente_ruc TEXT,
        ADD COLUMN IF NOT EXISTS fecha_vencimiento TIMESTAMP,
        ADD COLUMN IF NOT EXISTS descuento_total NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS monto_pagado NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS costo_total_venta NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS termino_pago TEXT DEFAULT 'Contado',
        ADD COLUMN IF NOT EXISTS tipo_documento TEXT DEFAULT 'factura',
        ADD COLUMN IF NOT EXISTS vendedor TEXT,
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
      ALTER TABLE public.ventas
        ALTER COLUMN igv SET DEFAULT 0.00;

      ALTER TABLE public.detalle_ventas
        ADD COLUMN IF NOT EXISTS producto_codigo TEXT,
        ADD COLUMN IF NOT EXISTS unidad TEXT,
        ADD COLUMN IF NOT EXISTS descuento_pct NUMERIC(6, 2) DEFAULT 0.00;
      ALTER TABLE public.detalle_ventas
        ALTER COLUMN producto_id DROP NOT NULL;

      ALTER TABLE public.compras
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS numero_orden TEXT,
        ADD COLUMN IF NOT EXISTS proveedor_ruc TEXT,
        ADD COLUMN IF NOT EXISTS bodega TEXT,
        ADD COLUMN IF NOT EXISTS fecha_vencimiento TIMESTAMP,
        ADD COLUMN IF NOT EXISTS descuento_total NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS total_retenciones NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS neto_a_pagar NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
      ALTER TABLE public.compras
        ALTER COLUMN igv SET DEFAULT 0.00;

      ALTER TABLE public.detalle_compras
        ADD COLUMN IF NOT EXISTS producto_codigo TEXT,
        ADD COLUMN IF NOT EXISTS unidad TEXT;
      ALTER TABLE public.detalle_compras
        ALTER COLUMN producto_id DROP NOT NULL;

      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'movimientos_inventario') THEN
          ALTER TABLE public.movimientos_inventario DROP CONSTRAINT IF EXISTS movimientos_inventario_producto_id_fkey;
          ALTER TABLE public.movimientos_inventario
            ADD CONSTRAINT movimientos_inventario_producto_id_fkey
            FOREIGN KEY (producto_id) REFERENCES public.productos(id) ON DELETE SET NULL;
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ajustes_inventario') THEN
          ALTER TABLE public.ajustes_inventario ALTER COLUMN producto_id DROP NOT NULL;
          ALTER TABLE public.ajustes_inventario DROP CONSTRAINT IF EXISTS ajustes_inventario_producto_id_fkey;
          ALTER TABLE public.ajustes_inventario
            ADD CONSTRAINT ajustes_inventario_producto_id_fkey
            FOREIGN KEY (producto_id) REFERENCES public.productos(id) ON DELETE SET NULL;
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'detalle_ventas') THEN
          ALTER TABLE public.detalle_ventas DROP CONSTRAINT IF EXISTS detalle_ventas_producto_id_fkey;
          ALTER TABLE public.detalle_ventas
            ADD CONSTRAINT detalle_ventas_producto_id_fkey
            FOREIGN KEY (producto_id) REFERENCES public.productos(id) ON DELETE SET NULL;
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'detalle_compras') THEN
          ALTER TABLE public.detalle_compras DROP CONSTRAINT IF EXISTS detalle_compras_producto_id_fkey;
          ALTER TABLE public.detalle_compras
            ADD CONSTRAINT detalle_compras_producto_id_fkey
            FOREIGN KEY (producto_id) REFERENCES public.productos(id) ON DELETE SET NULL;
        END IF;
      END $$;

      ALTER TABLE public.gastos
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS subcategoria TEXT,
        ADD COLUMN IF NOT EXISTS centro_costo TEXT,
        ADD COLUMN IF NOT EXISTS proveedor_ruc TEXT,
        ADD COLUMN IF NOT EXISTS tipo_comprobante TEXT,
        ADD COLUMN IF NOT EXISTS moneda TEXT DEFAULT 'NIO',
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS creado_por TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
      ALTER TABLE public.gastos
        ALTER COLUMN igv SET DEFAULT 0.00;

      ALTER TABLE public.personal
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS codigo_empleado TEXT,
        ADD COLUMN IF NOT EXISTS periodo_pago TEXT DEFAULT 'Mensual',
        ADD COLUMN IF NOT EXISTS telefono TEXT,
        ADD COLUMN IF NOT EXISTS email TEXT,
        ADD COLUMN IF NOT EXISTS tipo_contrato TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.planillas
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS tipo_periodo TEXT DEFAULT 'MENSUAL',
        ADD COLUMN IF NOT EXISTS total_inss_laboral NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS total_inss_patronal NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS total_inatec NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS total_ir NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS origen_fondos TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.detalle_planilla
        ADD COLUMN IF NOT EXISTS cargo TEXT,
        ADD COLUMN IF NOT EXISTS departamento TEXT,
        ADD COLUMN IF NOT EXISTS otras_deducciones NUMERIC(12, 2) DEFAULT 0.00;
      ALTER TABLE public.detalle_planilla
        ALTER COLUMN empleado_id DROP NOT NULL;

      ALTER TABLE public.cuentas_por_cobrar
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS numero_factura TEXT,
        ADD COLUMN IF NOT EXISTS cliente_ruc TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.pagos_cxc
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS numero_factura TEXT,
        ADD COLUMN IF NOT EXISTS cliente_nombre TEXT,
        ADD COLUMN IF NOT EXISTS tipo TEXT DEFAULT 'abono',
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS cuenta_bancaria_id TEXT,
        ADD COLUMN IF NOT EXISTS cuenta_bancaria_nombre TEXT;
      ALTER TABLE public.pagos_cxc
        ALTER COLUMN cxc_id DROP NOT NULL;

      ALTER TABLE public.cuentas_por_pagar
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS numero_factura TEXT,
        ADD COLUMN IF NOT EXISTS proveedor_ruc TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.pagos_cxp
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS numero_factura TEXT,
        ADD COLUMN IF NOT EXISTS proveedor_nombre TEXT,
        ADD COLUMN IF NOT EXISTS tipo TEXT DEFAULT 'abono',
        ADD COLUMN IF NOT EXISTS notas TEXT,
        ADD COLUMN IF NOT EXISTS cuenta_bancaria_id TEXT,
        ADD COLUMN IF NOT EXISTS cuenta_bancaria_nombre TEXT;
      ALTER TABLE public.pagos_cxp
        ALTER COLUMN cxp_id DROP NOT NULL;

      ALTER TABLE public.cajas
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

      ALTER TABLE public.movimientos_caja
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS caja_nombre TEXT,
        ADD COLUMN IF NOT EXISTS referencia_id TEXT,
        ADD COLUMN IF NOT EXISTS usuario TEXT;
      ALTER TABLE public.movimientos_caja
        ALTER COLUMN caja_id DROP NOT NULL;

      ALTER TABLE public.cuentas_bancarias
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS codigo TEXT,
        ADD COLUMN IF NOT EXISTS nombre TEXT,
        ADD COLUMN IF NOT EXISTS numero_cuenta TEXT,
        ADD COLUMN IF NOT EXISTS titular TEXT,
        ADD COLUMN IF NOT EXISTS saldo_inicial NUMERIC(12, 2) DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();
      ALTER TABLE public.cuentas_bancarias
        ALTER COLUMN moneda SET DEFAULT 'NIO',
        ALTER COLUMN numero_cuenta_enc SET DEFAULT '';

      ALTER TABLE public.movimientos_banco
        ADD COLUMN IF NOT EXISTS source_id TEXT,
        ADD COLUMN IF NOT EXISTS codigo_cuenta TEXT,
        ADD COLUMN IF NOT EXISTS banco_nombre TEXT,
        ADD COLUMN IF NOT EXISTS moneda TEXT DEFAULT 'NIO',
        ADD COLUMN IF NOT EXISTS beneficiario TEXT,
        ADD COLUMN IF NOT EXISTS modulo_origen TEXT;
      ALTER TABLE public.movimientos_banco
        ALTER COLUMN cuenta_bancaria_id DROP NOT NULL;

      ALTER TABLE IF EXISTS public.ventas DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.compras DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.gastos DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.planillas DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.pagos_cxc DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.pagos_cxp DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.movimientos_caja DROP COLUMN IF EXISTS asiento_id;
      ALTER TABLE IF EXISTS public.movimientos_banco DROP COLUMN IF EXISTS asiento_id;

      CREATE TABLE IF NOT EXISTS public.siro_collections (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT DEFAULT '',
        cover_image TEXT,
        category TEXT,
        display_order INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        product_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        visual_config_json JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_attributes (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        field_type TEXT NOT NULL DEFAULT 'texto',
        required BOOLEAN NOT NULL DEFAULT FALSE,
        options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        display_order INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_categories (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT,
        display_order INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        parent_id TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_club_prizes (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        name TEXT NOT NULL,
        description TEXT,
        prize_type TEXT NOT NULL DEFAULT 'descuento_porcentaje',
        discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
        image_or_icon TEXT,
        probability NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
        available_qty INTEGER NOT NULL DEFAULT 100,
        claimed_qty INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ACTIVO',
        starts_at TIMESTAMP,
        ends_at TIMESTAMP,
        display_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_club_codes (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        code TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'DISPONIBLE',
        batch_id TEXT,
        prize_id TEXT,
        prize_name TEXT,
        prize_type TEXT,
        discount_percent NUMERIC(6, 2) DEFAULT 0.00,
        discount_amount NUMERIC(12, 2) DEFAULT 0.00,
        issued_at TIMESTAMP NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMP,
        claimed_at TIMESTAMP,
        redeemed_at TIMESTAMP,
        order_ref TEXT,
        channel TEXT,
        notes TEXT,
        created_by TEXT,
        history_json JSONB
      );

      CREATE TABLE IF NOT EXISTS public.siro_club_probability_versions (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        version_number INTEGER NOT NULL,
        label TEXT NOT NULL,
        total_probability NUMERIC(6, 2) NOT NULL,
        snapshot_json JSONB NOT NULL,
        created_by TEXT NOT NULL DEFAULT 'SISTEMA',
        notes TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_club_activations (
        id SERIAL PRIMARY KEY,
        source_id TEXT,
        code_id TEXT NOT NULL,
        code TEXT NOT NULL,
        action TEXT NOT NULL,
        prize_id TEXT,
        prize_name TEXT,
        discount_percent NUMERIC(6, 2),
        order_ref TEXT,
        ip_address TEXT,
        actor TEXT,
        details TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_media (
        id TEXT PRIMARY KEY,
        filename TEXT,
        mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg')),
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
        sha256 TEXT,
        binary_data BYTEA NOT NULL,
        uploaded_by TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.siro_web_orders (
        id SERIAL PRIMARY KEY,
        source_id TEXT NOT NULL,
        order_number TEXT NOT NULL,
        channel TEXT NOT NULL DEFAULT 'whatsapp',
        status TEXT NOT NULL DEFAULT 'pendiente',
        customer_name TEXT NOT NULL,
        customer_phone TEXT,
        customer_notes TEXT,
        items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        shipping NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        promo_code TEXT,
        masked_code TEXT,
        prize_id TEXT,
        prize_name TEXT,
        discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
        discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
        stock_updates_json JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    // Agregar columna aditiva extra_json JSONB en todas las tablas relacionales individuales
    // para preservar metadatos extendidos de la interfaz directamente en cada tabla sin usar app_documents
    for (const tbl of TABLES_WITH_EXTRA_JSON) {
      await client.query(`SAVEPOINT sp_extra_json_${tbl}`);
      try {
        await client.query(`ALTER TABLE public.${tbl} ADD COLUMN IF NOT EXISTS extra_json JSONB`);
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT sp_extra_json_${tbl}`);
      }
      await client.query(`RELEASE SAVEPOINT sp_extra_json_${tbl}`);
    }

    // =========================================================================
    // 9. ÍNDICES ÚNICOS DE SINCRONIZACIÓN (source_id) E ÍNDICES DE RENDIMIENTO
    // =========================================================================
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_clientes_source_id ON public.clientes (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_proveedores_source_id ON public.proveedores (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_bodegas_source_id ON public.bodegas (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_productos_source_id ON public.productos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_movimientos_inventario_source_id ON public.movimientos_inventario (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ajustes_inventario_source_id ON public.ajustes_inventario (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ventas_source_id ON public.ventas (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_compras_source_id ON public.compras (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ordenes_compra_source_id ON public.ordenes_compra (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_notas_credito_debito_source_id ON public.notas_credito_debito (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_gastos_source_id ON public.gastos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_centros_costos_source_id ON public.centros_costos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_categorias_gastos_source_id ON public.categorias_gastos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_tipos_documento_gastos_source_id ON public.tipos_documento_gastos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_departamentos_source_id ON public.departamentos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_puestos_source_id ON public.puestos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_source_id ON public.personal (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_planillas_source_id ON public.planillas (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_asistencia_source_id ON public.asistencia (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_vacaciones_source_id ON public.vacaciones (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_liquidaciones_source_id ON public.liquidaciones (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_aguinaldos_source_id ON public.aguinaldos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_cuentas_por_cobrar_source_id ON public.cuentas_por_cobrar (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_cxc_source_id ON public.pagos_cxc (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_cuentas_por_pagar_source_id ON public.cuentas_por_pagar (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_cxp_source_id ON public.pagos_cxp (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_cajas_source_id ON public.cajas (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_movimientos_caja_source_id ON public.movimientos_caja (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_arqueos_caja_source_id ON public.arqueos_caja (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_cuentas_bancarias_source_id ON public.cuentas_bancarias (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_movimientos_banco_source_id ON public.movimientos_banco (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_retenciones_fiscales_source_id ON public.retenciones_fiscales (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_respaldos_automaticos_source_id ON public.respaldos_automaticos (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_logs_auditoria_source_id ON public.logs_auditoria (source_id);

      CREATE INDEX IF NOT EXISTS idx_system_users_role_status ON public.system_users (role, status);
      CREATE INDEX IF NOT EXISTS idx_cat_fin_tipo_activa ON public.categorias_financieras (tipo, activa);
      CREATE INDEX IF NOT EXISTS idx_mov_fin_periodo_fecha ON public.movimientos_financieros (periodo, fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_mov_fin_tipo_estado ON public.movimientos_financieros (tipo, estado);
      CREATE INDEX IF NOT EXISTS idx_mov_fin_referencia ON public.movimientos_financieros (modulo_origen, referencia_id);
      CREATE INDEX IF NOT EXISTS idx_periodos_contables_anio_mes ON public.periodos_contables (anio, mes);
      CREATE INDEX IF NOT EXISTS idx_retenciones_fiscales_fecha ON public.retenciones_fiscales (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_clientes_ruc_dni ON public.clientes (ruc_dni);
      CREATE INDEX IF NOT EXISTS idx_proveedores_ruc_dni ON public.proveedores (ruc_dni);
      CREATE INDEX IF NOT EXISTS idx_movimientos_inventario_producto_fecha ON public.movimientos_inventario (producto_id, fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_ajustes_inventario_fecha ON public.ajustes_inventario (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_ventas_fecha ON public.ventas (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_ventas_cliente_id ON public.ventas (cliente_id);
      CREATE INDEX IF NOT EXISTS idx_detalle_ventas_venta_id ON public.detalle_ventas (venta_id);
      CREATE INDEX IF NOT EXISTS idx_compras_fecha ON public.compras (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_compras_proveedor_id ON public.compras (proveedor_id);
      CREATE INDEX IF NOT EXISTS idx_detalle_compras_compra_id ON public.detalle_compras (compra_id);
      CREATE INDEX IF NOT EXISTS idx_ordenes_compra_fecha ON public.ordenes_compra (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_notas_credito_debito_fecha ON public.notas_credito_debito (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_gastos_fecha ON public.gastos (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_planillas_periodo ON public.planillas (periodo);
      CREATE INDEX IF NOT EXISTS idx_detalle_planilla_planilla_id ON public.detalle_planilla (planilla_id);
      CREATE INDEX IF NOT EXISTS idx_asistencia_fecha ON public.asistencia (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_cxc_estado_vencimiento ON public.cuentas_por_cobrar (estado, fecha_vencimiento);
      CREATE INDEX IF NOT EXISTS idx_pagos_cxc_cxc_id ON public.pagos_cxc (cxc_id);
      CREATE INDEX IF NOT EXISTS idx_cxp_estado_vencimiento ON public.cuentas_por_pagar (estado, fecha_vencimiento);
      CREATE INDEX IF NOT EXISTS idx_pagos_cxp_cxp_id ON public.pagos_cxp (cxp_id);
      CREATE INDEX IF NOT EXISTS idx_movimientos_caja_caja_fecha ON public.movimientos_caja (caja_id, fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_arqueos_caja_fecha ON public.arqueos_caja (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_cuentas_bancarias_estado ON public.cuentas_bancarias (estado);
      CREATE INDEX IF NOT EXISTS idx_movimientos_banco_cuenta_fecha ON public.movimientos_banco (cuenta_bancaria_id, fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_parametros_sistema_categoria ON public.parametros_sistema (categoria);
      CREATE INDEX IF NOT EXISTS idx_respaldos_automaticos_fecha ON public.respaldos_automaticos (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_logs_auditoria_fecha ON public.logs_auditoria (fecha DESC);
      CREATE INDEX IF NOT EXISTS idx_logs_auditoria_modulo ON public.logs_auditoria (modulo);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_collections_source_id ON public.siro_collections (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_collections_order ON public.siro_collections (display_order);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_attributes_source_id ON public.siro_attributes (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_attributes_order ON public.siro_attributes (display_order);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_categories_source_id ON public.siro_categories (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_categories_order ON public.siro_categories (display_order);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_club_prizes_source_id ON public.siro_club_prizes (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_club_prizes_status ON public.siro_club_prizes (status);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_club_codes_source_id ON public.siro_club_codes (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_club_codes_status ON public.siro_club_codes (status);
      CREATE INDEX IF NOT EXISTS idx_siro_club_codes_order_ref ON public.siro_club_codes (order_ref) WHERE order_ref IS NOT NULL AND TRIM(order_ref) <> '';
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_club_prob_ver_source_id ON public.siro_club_probability_versions (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_club_prob_ver_num ON public.siro_club_probability_versions (version_number);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_club_activations_source_id ON public.siro_club_activations (source_id);
      CREATE INDEX IF NOT EXISTS idx_siro_club_activations_code ON public.siro_club_activations (code);
      CREATE INDEX IF NOT EXISTS idx_siro_club_activations_created ON public.siro_club_activations (created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_media_sha256 ON public.siro_media (sha256) WHERE sha256 IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_web_orders_source_id ON public.siro_web_orders (source_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_siro_web_orders_order_number ON public.siro_web_orders (order_number);
      CREATE INDEX IF NOT EXISTS idx_siro_web_orders_created ON public.siro_web_orders (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_siro_web_orders_promo_code ON public.siro_web_orders (promo_code) WHERE promo_code IS NOT NULL AND TRIM(promo_code) <> '';
    `);

    // =========================================================================
    // 10. SEMILLA DE 17 CATEGORÍAS FINANCIERAS Y PERÍODOS MENSUALES
    // =========================================================================
    await client.query(`
      INSERT INTO public.categorias_financieras (id, nombre, tipo, descripcion, es_sistema, activa) VALUES
        ('cat_ing_ventas', 'Ventas de Contado', 'INGRESO', 'Ingresos por ventas directas sin IVA (Cuota Fija)', TRUE, TRUE),
        ('cat_ing_cobros_cxc', 'Cobros de Clientes', 'INGRESO', 'Abonos y cancelaciones de facturas de crédito', TRUE, TRUE),
        ('cat_ing_aportes', 'Aportes de Capital', 'INGRESO', 'Dinero aportado por el propietario para capital de trabajo', TRUE, TRUE),
        ('cat_ing_prestamos', 'Préstamo Recibido', 'INGRESO', 'Dinero recibido por préstamo bancario o financiamiento externo', TRUE, TRUE),
        ('cat_ing_otros', 'Otros Ingresos', 'INGRESO', 'Ingresos varios, notas de débito o venta de activos', TRUE, TRUE),
        ('cat_ing_ganancia_cambiaria', 'Ganancia Cambiaria', 'INGRESO', 'Diferencial cambiario a favor al convertir moneda (sin efecto en Caja/Banco)', TRUE, TRUE),
        ('cat_egr_compras', 'Compra de Mercadería', 'EGRESO', 'Compras al contado con IVA absorbido 100% al costo', TRUE, TRUE),
        ('cat_egr_pagos_cxp', 'Pago a Proveedores', 'EGRESO', 'Abonos y cancelaciones de compras al crédito', TRUE, TRUE),
        ('cat_egr_gastos_operativos', 'Gastos Operativos', 'EGRESO', 'Alquiler, energía, agua, internet, transporte y servicios', TRUE, TRUE),
        ('cat_egr_planilla', 'Planilla y Salarios', 'EGRESO', 'Sueldos, salarios, aguinaldos, INSS e INATEC', TRUE, TRUE),
        ('cat_egr_cuota_fija_dgi', 'Pago Cuota Fija DGI', 'EGRESO', 'Entero mensual de Cuota Fija Unificada DGI', TRUE, TRUE),
        ('cat_egr_imi_alcaldia', 'Impuesto Municipal (IMI / Alcaldía)', 'EGRESO', 'Pago de IMI 1% o Cuota Fija Municipal a la Alcaldía', TRUE, TRUE),
        ('cat_egr_activos', 'Adquisición de Activos', 'EGRESO', 'Compra de mobiliario, equipos, vehículos o herramientas', TRUE, TRUE),
        ('cat_egr_retiros', 'Retiros del Propietario', 'EGRESO', 'Retiros personales o distribución de utilidades', TRUE, TRUE),
        ('cat_egr_pago_prestamo', 'Pago de Cuota de Préstamo', 'EGRESO', 'Pago de cuota de préstamo separando abono a capital de intereses', TRUE, TRUE),
        ('cat_egr_devoluciones', 'Devoluciones y Reembolsos', 'EGRESO', 'Devoluciones a clientes por notas de crédito o anulaciones', TRUE, TRUE),
        ('cat_egr_perdida_cambiaria', 'Pérdida Cambiaria', 'EGRESO', 'Diferencial cambiario en contra al convertir moneda (sin efecto en Caja/Banco)', TRUE, TRUE),
        ('cat_trf_cuentas', 'Transferencia entre Caja y Bancos', 'TRANSFERENCIA', 'Depósitos de caja a banco, retiros o traslados internos', TRUE, TRUE),
        ('cat_trf_ajustes', 'Ajustes de Caja e Inventario', 'TRANSFERENCIA', 'Sobrantes, faltantes de arqueo o ajustes de inventario', TRUE, TRUE)
      ON CONFLICT (id) DO UPDATE SET
        nombre = EXCLUDED.nombre,
        tipo = EXCLUDED.tipo,
        descripcion = EXCLUDED.descripcion,
        es_sistema = TRUE,
        activa = TRUE;

      UPDATE public.movimientos_financieros
      SET tipo = 'INGRESO',
          categoria_id = 'cat_ing_ganancia_cambiaria',
          categoria_nombre = 'Ganancia Cambiaria',
          medio_pago = 'OTRO',
          updated_at = NOW()
      WHERE (COALESCE(referencia_id, '') LIKE '%-fx' OR LOWER(COALESCE(concepto, '')) LIKE '%ganancia cambiaria%')
        AND LOWER(COALESCE(concepto, '')) LIKE '%ganancia%'
        AND (tipo <> 'INGRESO' OR categoria_id <> 'cat_ing_ganancia_cambiaria' OR medio_pago <> 'OTRO');

      UPDATE public.movimientos_financieros
      SET tipo = 'EGRESO',
          categoria_id = 'cat_egr_perdida_cambiaria',
          categoria_nombre = 'Pérdida Cambiaria',
          medio_pago = 'OTRO',
          updated_at = NOW()
      WHERE (COALESCE(referencia_id, '') LIKE '%-fx' OR LOWER(COALESCE(concepto, '')) LIKE '%pérdida cambiaria%' OR LOWER(COALESCE(concepto, '')) LIKE '%perdida cambiaria%')
        AND (LOWER(COALESCE(concepto, '')) LIKE '%pérdida%' OR LOWER(COALESCE(concepto, '')) LIKE '%perdida%')
        AND (tipo <> 'EGRESO' OR categoria_id <> 'cat_egr_perdida_cambiaria' OR medio_pago <> 'OTRO');
    `);

    const currentYear = new Date().getFullYear();
    const years = [currentYear - 1, currentYear];
    for (const y of years) {
      for (let m = 1; m <= 12; m++) {
        const perCode = `${y}-${String(m).padStart(2, '0')}`;
        await client.query(
          `INSERT INTO public.periodos_contables (periodo, mes, anio, estado, creado_por)
           VALUES ($1, $2, $3, 'ABIERTO', 'SISTEMA_INICIAL')
           ON CONFLICT (periodo) DO NOTHING`,
          [perCode, m, y]
        );
      }
    }

    // =========================================================================
    // 11. MIGRACIÓN FINAL DE RESIDUOS EN app_documents Y DEPURACIÓN DE 7 TABLAS OBSOLETAS
    // =========================================================================
    const prevSegmented = await client.query(
      `SELECT 1 FROM public.sigma_schema_migrations WHERE version = '20261202010000_relational_segmentation_all_modules' LIMIT 1`
    );
    const migStats = await migrateLegacyAppDocumentsToSingleSourceOfTruth(client, {
      alreadySegmented: prevSegmented.rows.length > 0,
    });

    // Eliminar de forma segura las 13 tablas obsoletas o sin uso activo (catálogo contable antiguo, app_documents, users y tablas descartadas)
    for (const obsoleteTbl of OBSOLETE_ERP_TABLES) {
      await client.query(`SAVEPOINT sp_drop_${obsoleteTbl}`);
      try {
        await client.query(`DROP TABLE IF EXISTS public.${obsoleteTbl} CASCADE`);
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT sp_drop_${obsoleteTbl}`);
      }
      await client.query(`RELEASE SAVEPOINT sp_drop_${obsoleteTbl}`);
    }

    // =========================================================================
    // 11b. DEDUPLICACIÓN SEGURA E ÍNDICES ÚNICOS DE CLAVE DE NEGOCIO NATURAL
    // =========================================================================
    // Antes de crear cada índice único parcial, conserva la fila más completa
    // (con source_id / extra_json y mayor id) y depura posibles duplicados heredados.
    let dedupRemovedTotal = 0;
    for (const spec of BUSINESS_UNIQUE_INDEX_SPECS) {
      const spDedup = `sp_dedup_${spec.name}`;
      await client.query(`SAVEPOINT ${spDedup}`);
      try {
        const hasSourceId = spec.table !== 'movimientos_financieros';
        const orderPreference = hasSourceId
          ? `(CASE WHEN source_id IS NOT NULL AND TRIM(source_id) <> '' THEN 0 ELSE 1 END), (CASE WHEN extra_json IS NOT NULL THEN 0 ELSE 1 END), id DESC`
          : `(CASE WHEN extra_json IS NOT NULL THEN 0 ELSE 1 END), updated_at DESC NULLS LAST, id DESC`;
        const dedupRes = await client.query(`
          DELETE FROM public.${spec.table}
          WHERE ctid IN (
            SELECT ctid FROM (
              SELECT ctid,
                     ROW_NUMBER() OVER (
                       PARTITION BY ${spec.keyExpr}
                       ORDER BY ${orderPreference}
                     ) AS rn
              FROM public.${spec.table}
              WHERE ${spec.whereClause}
            ) ranked
            WHERE ranked.rn > 1
          )
        `);
        dedupRemovedTotal += Number(dedupRes.rowCount || 0);

        await client.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS ${spec.name}
           ON public.${spec.table} (${spec.keyExpr})
           WHERE ${spec.whereClause}`
        );
      } catch (dedupErr: any) {
        await client.query(`ROLLBACK TO SAVEPOINT ${spDedup}`);
        console.warn(`[DB] Aviso al aplicar índice anti-duplicado ${spec.name}:`, dedupErr?.message || dedupErr);
      }
      await client.query(`RELEASE SAVEPOINT ${spDedup}`);
    }

    // =========================================================================
    // 12. ACTIVAR ROW LEVEL SECURITY (RLS) Y REVOCAR ANON/AUTHENTICATED EN LAS 43 TABLAS
    // =========================================================================
    const roleCheck = await client.query(
      `SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`
    );
    const presentRoles = new Set<string>(roleCheck.rows.map((r: any) => String(r.rolname)));
    for (const tbl of ALL_ERP_TABLES) {
      await client.query(`SAVEPOINT sp_rls_${tbl}`);
      try {
        await client.query(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`);
        if (presentRoles.has('anon')) {
          await client.query(`REVOKE ALL ON TABLE public.${tbl} FROM anon`);
        }
        if (presentRoles.has('authenticated')) {
          await client.query(`REVOKE ALL ON TABLE public.${tbl} FROM authenticated`);
        }
      } catch {
        await client.query(`ROLLBACK TO SAVEPOINT sp_rls_${tbl}`);
      }
      await client.query(`RELEASE SAVEPOINT sp_rls_${tbl}`);
    }

    // =========================================================================
    // 13. REGISTRAR MIGRACIÓN COMO COMPLETADA
    // =========================================================================
    await client.query(
      `INSERT INTO public.sigma_schema_migrations (version)
       VALUES ($1)
       ON CONFLICT (version) DO NOTHING`,
      [CURRENT_MIGRATION_VERSION]
    );

    await client.query('COMMIT');
    console.log(
      `[DB] Auto-migración ${CURRENT_MIGRATION_VERSION} aplicada exitosamente (${ALL_ERP_TABLES.length} tablas activas + ${BUSINESS_UNIQUE_INDEX_SPECS.length} candados anti-duplicado + RLS | duplicados_limpiados=${dedupRemovedTotal}, migrados=${migStats.migrated}, enriquecidos=${migStats.enriched}).`
    );
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function initializeDatabaseSchemaAndSeed(): Promise<boolean> {
  if (!isPostgresConfigured()) {
    return false;
  }
  if (!initializedPromise) {
    initializedPromise = runSchemaAndSeed().catch((err: any) => {
      initializedPromise = null;
      console.error('[DB] Error initializing PostgreSQL schema:', err?.message || err);
      throw err;
    });
  }
  return initializedPromise;
}

export function resetDatabaseInitStateForTests(): void {
  initializedPromise = null;
}
