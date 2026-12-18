/**
 * Escapes strings for SQL literals
 */
function escapeSql(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return isNaN(val) ? '0' : String(val);
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (typeof val === 'object') {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'`;
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

/**
 * ESQUEMA EMPRESARIAL RELACIONAL PARA SQLITE (Sigma ERP - Régimen Cuota Fija)
 * Sincronizado con el esquema limpio de 43 tablas en PostgreSQL / Supabase.
 */
export const SQLITE_ACCOUNTING_DDL = `
-- ====================================================================
-- SIGMA ERP - ESQUEMA RELACIONAL SQLITE (CONTABILIDAD SIMPLIFICADA)
-- Sincronizado con Supabase (sin tablas ni columnas heredadas obsoletas)
-- ====================================================================

PRAGMA foreign_keys = ON;

-- 1. CATEGORÍAS FINANCIERAS (CATÁLOGO DE INGRESOS, EGRESOS Y TRANSFERENCIAS)
CREATE TABLE IF NOT EXISTS categorias_financieras (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('INGRESO', 'EGRESO', 'TRANSFERENCIA')),
  descripcion TEXT DEFAULT '',
  es_sistema INTEGER NOT NULL DEFAULT 0,
  activa INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cat_fin_tipo ON categorias_financieras(tipo);

-- 2. MOVIMIENTOS FINANCIEROS (LIBRO ÚNICO DE OPERACIONES)
CREATE TABLE IF NOT EXISTS movimientos_financieros (
  id TEXT PRIMARY KEY,
  numero TEXT NOT NULL UNIQUE,
  fecha TEXT NOT NULL,
  periodo TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('INGRESO', 'EGRESO', 'TRANSFERENCIA')),
  categoria_id TEXT NOT NULL,
  categoria_nombre TEXT NOT NULL,
  concepto TEXT NOT NULL,
  monto REAL NOT NULL DEFAULT 0.00,
  moneda TEXT NOT NULL DEFAULT 'NIO',
  medio_pago TEXT NOT NULL DEFAULT 'CAJA',
  cuenta_bancaria_id TEXT,
  cuenta_bancaria_nombre TEXT,
  tercero_nombre TEXT,
  tercero_ruc TEXT,
  modulo_origen TEXT NOT NULL DEFAULT 'MANUAL',
  referencia_id TEXT,
  estado TEXT NOT NULL DEFAULT 'ACTIVO' CHECK(estado IN ('ACTIVO', 'ANULADO')),
  motivo_anulacion TEXT,
  fecha_anulacion TEXT,
  anulado_por TEXT,
  usuario TEXT NOT NULL DEFAULT 'SISTEMA',
  notas TEXT,
  creado_en TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (categoria_id) REFERENCES categorias_financieras(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_mov_fin_fecha ON movimientos_financieros(fecha);
CREATE INDEX IF NOT EXISTS idx_mov_fin_periodo ON movimientos_financieros(periodo);
CREATE INDEX IF NOT EXISTS idx_mov_fin_modulo ON movimientos_financieros(modulo_origen);

-- 3. PERÍODOS CONTABLES
CREATE TABLE IF NOT EXISTS periodos_contables (
  id TEXT PRIMARY KEY,
  periodo TEXT NOT NULL UNIQUE,
  mes INTEGER NOT NULL,
  anio INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'ABIERTO',
  fecha_cierre TEXT,
  cerrado_por TEXT,
  notas TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- 4. CLIENTES
CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  code TEXT,
  name TEXT NOT NULL,
  nombre_comercial TEXT,
  razon_social TEXT,
  ruc TEXT NOT NULL,
  cedula TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  tipo_cuenta TEXT DEFAULT 'Contado',
  limite_credito REAL DEFAULT 0.00,
  saldo_cxc REAL DEFAULT 0.00,
  estado TEXT DEFAULT 'Activo',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clientes_ruc ON clientes(ruc);

-- 5. PROVEEDORES
CREATE TABLE IF NOT EXISTS proveedores (
  id TEXT PRIMARY KEY,
  code TEXT,
  name TEXT NOT NULL,
  razon_social TEXT,
  ruc TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  saldo_cxp REAL DEFAULT 0.00,
  estado TEXT DEFAULT 'Activo',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_proveedores_ruc ON proveedores(ruc);

-- 6. PRODUCTOS E INVENTARIO
CREATE TABLE IF NOT EXISTS productos (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  wholesale_price REAL,
  credit_price REAL,
  cost REAL NOT NULL DEFAULT 0.00,
  stock REAL NOT NULL DEFAULT 0.00,
  min_stock REAL NOT NULL DEFAULT 5.00,
  category TEXT DEFAULT 'General',
  unit TEXT DEFAULT 'UND',
  tax_rate REAL DEFAULT 0.00,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_productos_code ON productos(code);
CREATE INDEX IF NOT EXISTS idx_productos_cat ON productos(category);

-- 7. VENTAS (FACTURAS Y COMPROBANTES)
CREATE TABLE IF NOT EXISTS ventas (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  client_id TEXT,
  client_name TEXT NOT NULL,
  client_ruc TEXT,
  subtotal REAL NOT NULL DEFAULT 0.00,
  tax_total REAL NOT NULL DEFAULT 0.00,
  discount_total REAL DEFAULT 0.00,
  total REAL NOT NULL DEFAULT 0.00,
  payment_method TEXT DEFAULT 'Efectivo',
  payment_term TEXT DEFAULT 'Contado',
  payment_status TEXT DEFAULT 'completada',
  seller_name TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (client_id) REFERENCES clientes(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ventas_number ON ventas(number);
CREATE INDEX IF NOT EXISTS idx_ventas_date ON ventas(date);

-- 8. COMPRAS
CREATE TABLE IF NOT EXISTS compras (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  supplier_id TEXT,
  supplier_name TEXT NOT NULL,
  supplier_ruc TEXT,
  subtotal REAL NOT NULL DEFAULT 0.00,
  tax_total REAL NOT NULL DEFAULT 0.00,
  total REAL NOT NULL DEFAULT 0.00,
  payment_status TEXT DEFAULT 'pagado',
  payment_method TEXT DEFAULT 'Efectivo',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (supplier_id) REFERENCES proveedores(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_compras_number ON compras(number);

-- 9. ORDENES DE COMPRA
CREATE TABLE IF NOT EXISTS ordenes_compra (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL,
  date TEXT NOT NULL,
  expected_delivery_date TEXT,
  supplier_id TEXT,
  supplier_name TEXT NOT NULL,
  supplier_ruc TEXT,
  subtotal REAL NOT NULL DEFAULT 0.00,
  tax_total REAL NOT NULL DEFAULT 0.00,
  total REAL NOT NULL DEFAULT 0.00,
  status TEXT DEFAULT 'solicitada',
  payment_term TEXT DEFAULT 'Contado',
  delivery_address TEXT,
  buyer_name TEXT,
  notes TEXT,
  linked_purchase_id TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (supplier_id) REFERENCES proveedores(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_oc_number ON ordenes_compra(order_number);

-- 10. GASTOS OPERATIVOS
CREATE TABLE IF NOT EXISTS gastos (
  id TEXT PRIMARY KEY,
  codigo TEXT,
  categoria TEXT NOT NULL,
  concepto TEXT NOT NULL,
  monto REAL NOT NULL,
  igv REAL DEFAULT 0.00,
  total REAL NOT NULL,
  proveedor TEXT,
  comprobante TEXT,
  fecha TEXT NOT NULL,
  metodo_pago TEXT DEFAULT 'Efectivo',
  created_at TEXT DEFAULT (datetime('now'))
);

-- 11. CAJAS Y BANCOS (TESORERÍA)
CREATE TABLE IF NOT EXISTS cajas (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  cajero TEXT NOT NULL,
  saldo_inicial REAL DEFAULT 0.00,
  saldo_actual REAL DEFAULT 0.00,
  estado TEXT DEFAULT 'ABIERTA'
);

CREATE TABLE IF NOT EXISTS movimientos_caja (
  id TEXT PRIMARY KEY,
  caja_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  monto REAL NOT NULL,
  concepto TEXT NOT NULL,
  modulo_origen TEXT DEFAULT 'CAJA',
  referencia_id TEXT,
  fecha TEXT NOT NULL,
  FOREIGN KEY (caja_id) REFERENCES cajas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cuentas_bancarias (
  id TEXT PRIMARY KEY,
  codigo TEXT,
  banco TEXT NOT NULL,
  nombre TEXT,
  tipo_cuenta TEXT DEFAULT 'Cuenta Corriente',
  titular TEXT,
  moneda TEXT DEFAULT 'NIO',
  saldo_inicial REAL DEFAULT 0.00,
  saldo REAL DEFAULT 0.00,
  estado TEXT DEFAULT 'ACTIVA'
);

CREATE TABLE IF NOT EXISTS movimientos_banco (
  id TEXT PRIMARY KEY,
  cuenta_bancaria_id TEXT,
  banco_nombre TEXT,
  tipo TEXT NOT NULL,
  monto REAL NOT NULL,
  moneda TEXT DEFAULT 'NIO',
  concepto TEXT NOT NULL,
  referencia TEXT,
  beneficiario TEXT,
  modulo_origen TEXT DEFAULT 'BANCO',
  conciliado INTEGER DEFAULT 0,
  fecha TEXT NOT NULL,
  FOREIGN KEY (cuenta_bancaria_id) REFERENCES cuentas_bancarias(id) ON DELETE SET NULL
);

-- 12. PLANILLAS Y NÓMINA (RRHH)
CREATE TABLE IF NOT EXISTS personal (
  id TEXT PRIMARY KEY,
  dni TEXT NOT NULL,
  nombres TEXT NOT NULL,
  apellidos TEXT NOT NULL,
  cargo TEXT NOT NULL,
  departamento TEXT DEFAULT 'Operaciones',
  salario_base REAL NOT NULL DEFAULT 0.00,
  fecha_ingreso TEXT,
  estado TEXT DEFAULT 'Activo'
);

CREATE TABLE IF NOT EXISTS planillas (
  id TEXT PRIMARY KEY,
  periodo TEXT NOT NULL,
  fecha_proceso TEXT NOT NULL,
  total_remuneraciones REAL NOT NULL,
  total_deducciones REAL NOT NULL,
  total_aportes REAL NOT NULL,
  neto_pagar REAL NOT NULL,
  estado TEXT DEFAULT 'PROCESADO'
);

-- 13. AUDITORÍA DEL SISTEMA
CREATE TABLE IF NOT EXISTS logs_auditoria (
  id TEXT PRIMARY KEY,
  fecha TEXT NOT NULL,
  usuario TEXT NOT NULL,
  accion TEXT NOT NULL,
  modulo TEXT NOT NULL,
  registro_id TEXT,
  detalle_json TEXT,
  ip_origen TEXT DEFAULT '127.0.0.1'
);

CREATE INDEX IF NOT EXISTS idx_audit_fecha ON logs_auditoria(fecha);
`;

const EXPORT_TABLE_MAPPING: Record<string, string> = {
  categorias_financieras: 'categorias_financieras',
  movimientos_financieros: 'movimientos_financieros',
  transacciones_financieras: 'movimientos_financieros',
  periodos_contables: 'periodos_contables',
  clientes: 'clientes',
  proveedores: 'proveedores',
  bodegas: 'bodegas',
  productos: 'productos',
  inventario_movimientos: 'movimientos_inventario',
  movimientos_inventario: 'movimientos_inventario',
  inventario_ajustes: 'ajustes_inventario',
  ajustes_inventario: 'ajustes_inventario',
  ventas: 'ventas',
  notas_credito_debito: 'notas_credito_debito',
  compras: 'compras',
  ordenes_compra: 'ordenes_compra',
  gastos: 'gastos',
  centros_costos: 'centros_costos',
  categorias_gastos: 'categorias_gastos',
  tipos_documento_gastos: 'tipos_documento_gastos',
  cuentas_por_cobrar: 'cuentas_por_cobrar',
  pagos_cxc: 'pagos_cxc',
  cuentas_por_pagar: 'cuentas_por_pagar',
  pagos_cxp: 'pagos_cxp',
  cajas: 'cajas',
  movimientosCaja: 'movimientos_caja',
  movimientos_caja: 'movimientos_caja',
  arqueos_caja: 'arqueos_caja',
  cuentasBancarias: 'cuentas_bancarias',
  cuentas_bancarias: 'cuentas_bancarias',
  movimientosBancos: 'movimientos_banco',
  movimientos_banco: 'movimientos_banco',
  departamentos: 'departamentos',
  puestos: 'puestos',
  personal: 'personal',
  planillas: 'planillas',
  asistencia: 'asistencia',
  vacaciones: 'vacaciones',
  liquidaciones: 'liquidaciones',
  aguinaldo: 'aguinaldos',
  aguinaldos: 'aguinaldos',
  retenciones_tributarias: 'retenciones_fiscales',
  retenciones_fiscales: 'retenciones_fiscales',
  logsAuditoria: 'logs_auditoria',
  logs_auditoria: 'logs_auditoria',
};

/**
 * Generates an executable .sql script file with pure relational schema & data
 */
export function generateSqlScript(tablas: Record<string, any[]>): string {
  const lines: string[] = [];

  lines.push('-- ====================================================================');
  lines.push('-- SIGMA ERP - RESPALDO RELACIONAL SQLITE / SQL');
  lines.push(`-- Generado el: ${new Date().toLocaleString('es-ES')}`);
  lines.push('-- Esquema limpio sincronizado con Supabase (Contabilidad Simplificada)');
  lines.push('-- ====================================================================');
  lines.push('');
  lines.push('PRAGMA foreign_keys = OFF;');
  lines.push('BEGIN TRANSACTION;');
  lines.push('');

  lines.push(SQLITE_ACCOUNTING_DDL);
  lines.push('');

  const toSafeSqlIdentifier = (raw: string, fallback = 'col_x'): string => {
    const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_]/g, '_');
    if (!clean || !/^[a-zA-Z_]/.test(clean)) return `${fallback}_${clean}`.slice(0, 63);
    return clean.slice(0, 63);
  };

  for (const [tablaName, rows] of Object.entries(tablas)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const rawTarget = EXPORT_TABLE_MAPPING[tablaName] || tablaName;
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(rawTarget)) continue;
    const targetTable = rawTarget;

    const columnsSet = new Set<string>();
    columnsSet.add('id');

    rows.forEach(row => {
      if (row && typeof row === 'object') {
        Object.keys(row).forEach(key => {
          if (/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(key)) {
            columnsSet.add(key);
          }
        });
      }
    });

    const columns = Array.from(columnsSet);
    lines.push(`-- Datos para tabla: ${targetTable} (${rows.length} registros)`);

    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const vals = columns.map(col => escapeSql(row[col]));
      lines.push(`INSERT OR REPLACE INTO "${targetTable}" (${columns.map(c => `"${toSafeSqlIdentifier(c)}"`).join(', ')}) VALUES (${vals.join(', ')});`);
    }
    lines.push('');
  }

  lines.push('COMMIT;');
  lines.push('PRAGMA foreign_keys = ON;');
  lines.push('');
  return lines.join('\n');
}

/**
 * Generates a real binary .sqlite database file with accounting DDL and populated tables
 */
export async function generateSqliteBinary(tablas: Record<string, any[]>): Promise<Buffer> {
  const isNode = typeof window === 'undefined';
  const sqlJsMod: any = await import('sql.js');
  const initSqlJs = sqlJsMod?.default || sqlJsMod;
  const SQL = await initSqlJs(isNode ? undefined : {
    locateFile: () => '/sql-wasm.wasm'
  });
  const db = new SQL.Database();

  db.run('PRAGMA foreign_keys = OFF;');
  db.run(SQLITE_ACCOUNTING_DDL);

  for (const [tablaName, rows] of Object.entries(tablas)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const targetTable = EXPORT_TABLE_MAPPING[tablaName] || tablaName;
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(targetTable)) continue;

    const columnsSet = new Set<string>();
    columnsSet.add('id');

    rows.forEach(row => {
      if (row && typeof row === 'object') {
        Object.keys(row).forEach(key => {
          if (/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(key)) {
            columnsSet.add(key);
          }
        });
      }
    });

    const columns = Array.from(columnsSet);

    try {
      db.run(`SELECT 1 FROM "${targetTable}" LIMIT 1;`);
    } catch {
      const colDefs = columns.map(c => (c === 'id' ? `"${c}" TEXT PRIMARY KEY` : `"${c}" TEXT`));
      db.run(`CREATE TABLE IF NOT EXISTS "${targetTable}" (${colDefs.join(', ')});`);
    }

    try {
      const placeholders = columns.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT OR REPLACE INTO "${targetTable}" (${columns.map(c => `"${c}"`).join(', ')}) VALUES (${placeholders});`);

      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const params = columns.map(col => {
          const val = row[col];
          if (val === null || val === undefined) return null;
          if (typeof val === 'object') return JSON.stringify(val);
          if (typeof val === 'boolean') return val ? 1 : 0;
          return String(val);
        });
        stmt.run(params);
      }
      stmt.free();
    } catch (insertErr) {
      console.warn(`Aviso insertando en SQLite para ${targetTable}:`, insertErr);
    }
  }

  db.run('PRAGMA foreign_keys = ON;');
  const binaryData = db.export();
  db.close();
  return Buffer.from(binaryData);
}
