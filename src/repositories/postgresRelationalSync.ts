import type { PgQueryResult } from './postgresUserRepository';

export interface PgExecutorLike {
  query<T = any>(sql: string, params?: any[]): Promise<PgQueryResult<T>>;
}

function toNum(val: any, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : fallback;
}

function toInt(val: any, fallback = 0): number {
  const n = parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(val: any, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val).trim();
}

function toNullableStr(val: any): string | null {
  const s = toStr(val, '');
  return s ? s : null;
}

function toTimestamp(val: any, fallbackNow = true): string | null {
  if (!val) return fallbackNow ? new Date().toISOString() : null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString();
  const s = String(val).trim();
  if (!s) return fallbackNow ? new Date().toISOString() : null;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  // Intentar formato DD/MM/YYYY
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (dmy) {
    const iso = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    if (!Number.isNaN(iso.getTime())) return iso.toISOString();
  }
  return fallbackNow ? new Date().toISOString() : null;
}

function toDateOnly(val: any, fallbackNow = true): string | null {
  const ts = toTimestamp(val, fallbackNow);
  return ts ? ts.slice(0, 10) : null;
}

function toJsonSafe(val: any): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    try {
      JSON.parse(val);
      return val;
    } catch {
      return JSON.stringify({ raw: val });
    }
  }
  try {
    return JSON.stringify(val);
  } catch {
    return null;
  }
}

const REQUIRED_PRODUCTOS_UNIFIED_COLUMNS = [
  'stock_maximo',
  'descripcion',
  'genero',
  'concentracion',
  'tamano',
  'tamano_ml',
  'familia_olfativa',
  'notas_salida',
  'notas_corazon',
  'notas_fondo',
  'acordes_principales',
  'temporadas_recomendadas',
  'ocasiones_uso',
  'categorias_json',
  'coleccion',
  'colecciones_json',
  'coleccion_ids_json',
  'etiquetas_json',
  'imagen_principal',
  'galeria_imagenes_json',
  'estado_catalogo',
  'estado_producto',
  'atributos_personalizados_json',
  'archivado_en',
] as const;

let productosUnifiedColsEnsured = false;

async function ensureProductosUnifiedColumns(ex: PgExecutorLike): Promise<void> {
  if (productosUnifiedColsEnsured) return;
  try {
    const colRes = await ex.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'productos'`
    );
    const existing = new Set((colRes.rows || []).map((r) => String(r.column_name || '').toLowerCase()));
    const missing = REQUIRED_PRODUCTOS_UNIFIED_COLUMNS.filter((c) => !existing.has(c));
    if (missing.length === 0) {
      productosUnifiedColsEnsured = true;
      return;
    }
    await ex.query(`
      ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS stock_maximo NUMERIC(12, 2) DEFAULT 500.00,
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
        ADD COLUMN IF NOT EXISTS archivado_en TIMESTAMP;
    `);
    productosUnifiedColsEnsured = true;
  } catch {
    // Si el rol no tiene DDL o estamos en una transacción restringida, dejamos que el error real sea reportado claramente.
  }
}

async function resolveClienteId(ex: PgExecutorLike, clientObj: any, fallbackId?: any): Promise<number | null> {
  const sid = toNullableStr(clientObj?.id ?? fallbackId);
  const ruc = toNullableStr(clientObj?.ruc ?? clientObj?.rucDni);
  if (sid) {
    const r = await ex.query(`SELECT id FROM public.clientes WHERE source_id = $1 LIMIT 1`, [sid]);
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  if (ruc) {
    const r = await ex.query(`SELECT id FROM public.clientes WHERE ruc_dni = $1 LIMIT 1`, [ruc]);
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  return null;
}

async function resolveProveedorId(ex: PgExecutorLike, supObj: any, fallbackId?: any): Promise<number | null> {
  const sid = toNullableStr(supObj?.id ?? fallbackId);
  const ruc = toNullableStr(supObj?.ruc ?? supObj?.rucDni);
  if (sid) {
    const r = await ex.query(`SELECT id FROM public.proveedores WHERE source_id = $1 LIMIT 1`, [sid]);
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  if (ruc) {
    const r = await ex.query(`SELECT id FROM public.proveedores WHERE ruc_dni = $1 LIMIT 1`, [ruc]);
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  return null;
}

async function resolveProductoId(ex: PgExecutorLike, prodId: any, prodCode: any): Promise<number | null> {
  const sid = toNullableStr(prodId);
  const code = toNullableStr(prodCode);
  if (sid) {
    const r = await ex.query(
      `SELECT id FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1 ORDER BY id ASC LIMIT 1`,
      [sid]
    );
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  if (code) {
    const r = await ex.query(
      `SELECT id FROM public.productos WHERE LOWER(TRIM(codigo)) = LOWER(TRIM($1)) ORDER BY id ASC LIMIT 1`,
      [code]
    );
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  return null;
}

async function resolveEmpleadoId(ex: PgExecutorLike, empId: any): Promise<number | null> {
  const sid = toNullableStr(empId);
  if (!sid) return null;
  const r = await ex.query(`SELECT id FROM public.personal WHERE source_id = $1 LIMIT 1`, [sid]);
  if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  const numId = parseInt(sid, 10);
  if (Number.isFinite(numId) && String(numId) === sid) {
    const r2 = await ex.query(`SELECT id FROM public.personal WHERE id = $1 LIMIT 1`, [numId]);
    if (r2.rows?.[0]?.id) return Number(r2.rows[0].id);
  }
  return null;
}

async function resolveCajaId(ex: PgExecutorLike, cajaId: any): Promise<number | null> {
  const sid = toNullableStr(cajaId);
  if (sid) {
    const r = await ex.query(
      `SELECT id FROM public.cajas WHERE source_id = $1 OR codigo = $1 LIMIT 1`,
      [sid]
    );
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  const fallback = await ex.query(`SELECT id FROM public.cajas ORDER BY id ASC LIMIT 1`);
  return fallback.rows?.[0]?.id ? Number(fallback.rows[0].id) : null;
}

async function resolveCuentaBancariaId(ex: PgExecutorLike, cuentaId: any, bancoNombre?: any): Promise<number | null> {
  const sid = toNullableStr(cuentaId);
  if (sid) {
    const r = await ex.query(
      `SELECT id FROM public.cuentas_bancarias WHERE source_id = $1 OR codigo = $1 LIMIT 1`,
      [sid]
    );
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  const bName = toNullableStr(bancoNombre);
  if (bName) {
    const r = await ex.query(
      `SELECT id FROM public.cuentas_bancarias WHERE LOWER(banco) = LOWER($1) OR LOWER(COALESCE(nombre, '')) = LOWER($1) LIMIT 1`,
      [bName]
    );
    if (r.rows?.[0]?.id) return Number(r.rows[0].id);
  }
  return null;
}

const IGNORED_GENERIC_RUC = new Set(['N/A', 'NA', 'CF', 'S/N', '0', '0000000000', '']);

function isRealRucDni(val: string | null | undefined): boolean {
  const norm = String(val || '').trim().toUpperCase();
  return Boolean(norm) && !IGNORED_GENERIC_RUC.has(norm);
}

const SINGLE_KEY_ANCHOR_ALLOWLIST: Record<string, { table: string; column: string }> = {
  clientes_ruc: { table: 'clientes', column: 'ruc_dni' },
  proveedores_ruc: { table: 'proveedores', column: 'ruc_dni' },
  bodegas_codigo: { table: 'bodegas', column: 'codigo' },
  ordenes_compra_numero: { table: 'ordenes_compra', column: 'numero_orden' },
  notas_cd_numero: { table: 'notas_credito_debito', column: 'numero' },
  gastos_codigo: { table: 'gastos', column: 'codigo' },
  centros_costos_codigo: { table: 'centros_costos', column: 'codigo' },
  categorias_gastos_codigo: { table: 'categorias_gastos', column: 'codigo' },
  tipos_doc_gastos_codigo: { table: 'tipos_documento_gastos', column: 'codigo' },
  cuentas_bancarias_codigo: { table: 'cuentas_bancarias', column: 'codigo' },
  departamentos_codigo: { table: 'departamentos', column: 'codigo' },
  puestos_codigo: { table: 'puestos', column: 'codigo' },
};

/**
 * Si ya existe una fila con la misma clave natural de negocio (ej. codigo, numero, ruc_dni real)
 * pero sin source_id o con otro source_id, la vincula atómicamente al source_id entrante para que
 * el posterior INSERT ... ON CONFLICT (source_id) DO UPDATE actualice la misma fila sin duplicarla.
 */
async function anchorNaturalKeyToSourceId(
  ex: PgExecutorLike,
  specKey: keyof typeof SINGLE_KEY_ANCHOR_ALLOWLIST,
  sid: string,
  naturalValue: string | null | undefined
): Promise<void> {
  const cleanVal = toStr(naturalValue, '');
  if (!cleanVal || !sid) return;
  const spec = SINGLE_KEY_ANCHOR_ALLOWLIST[specKey];
  if (!spec) return;
  await ex.query(
    `UPDATE public.${spec.table}
     SET source_id = $1
     WHERE id = (
       SELECT id FROM public.${spec.table}
       WHERE LOWER(TRIM(${spec.column})) = LOWER(TRIM($2))
         AND (source_id IS NULL OR source_id <> $1)
       ORDER BY id ASC
       LIMIT 1
     )
     AND NOT EXISTS (SELECT 1 FROM public.${spec.table} WHERE source_id = $1)`,
    [sid, cleanVal]
  );
}

/**
 * Proyecta un documento de cualquier módulo hacia su tabla relacional individual en PostgreSQL.
 * 100% parametrizado e idempotente (ON CONFLICT DO UPDATE + anclaje por clave natural anti-duplicados).
 */
export async function syncDocumentToRelationalTable(
  ex: PgExecutorLike,
  collection: string,
  docId: string,
  doc: Record<string, any>
): Promise<void> {
  if (!doc || typeof doc !== 'object') return;
  const sid = toStr(docId || doc.id);
  if (!sid) return;

  switch (collection) {
    case 'clientes': {
      const codigo = toNullableStr(doc.code ?? doc.codigo);
      const rucDni = toStr(doc.ruc ?? doc.rucDni ?? doc.cedula, 'N/A');
      const razonSocial = toStr(doc.razonSocial ?? doc.name ?? doc.nombre, 'Cliente');
      const nombreComercial = toNullableStr(doc.nombreComercial ?? doc.name);
      const email = toNullableStr(doc.email);
      const telefono = toNullableStr(doc.phone ?? doc.telefono);
      const direccion = toNullableStr(doc.address ?? doc.direccion);
      const ciudad = toNullableStr(doc.ciudad);
      const tipoCuenta = toStr(doc.tipoCuenta, 'Contado');
      const limiteCredito = toNum(doc.limiteCredito, 0);
      const saldoCxc = toNum(doc.saldoCxC, 0);
      const notas = toNullableStr(doc.notas);
      const estado = toStr(doc.estado, 'ACTIVO');

      // Vincular fila existente sembrada/creada en Supabase sin source_id (ej. Consumidor Final id=1)
      if (sid === 'cli-generic' || /^\d+$/.test(sid)) {
        const existingSeed = await ex.query(
          `SELECT id FROM public.clientes
           WHERE source_id = $1
              OR (source_id IS NULL AND (id::text = $1 OR ($1 = 'cli-generic' AND ruc_dni = '2222222222')))
           ORDER BY id ASC
           LIMIT 1`,
          [sid]
        );
        if (existingSeed.rows?.[0]?.id) {
          await ex.query(
            `UPDATE public.clientes SET
              source_id = $1,
              codigo = $2,
              ruc_dni = $3,
              razon_social = $4,
              nombre_comercial = $5,
              email = $6,
              telefono = $7,
              direccion = $8,
              ciudad = $9,
              tipo_cuenta = $10,
              limite_credito = $11,
              saldo_cxc = $12,
              notas = $13,
              estado = $14,
              updated_at = NOW()
             WHERE id = $15`,
            [
              sid,
              codigo,
              rucDni,
              razonSocial,
              nombreComercial,
              email,
              telefono,
              direccion,
              ciudad,
              tipoCuenta,
              limiteCredito,
              saldoCxc,
              notas,
              estado,
              existingSeed.rows[0].id,
            ]
          );
          return;
        }
      }

      if (isRealRucDni(rucDni)) {
        await anchorNaturalKeyToSourceId(ex, 'clientes_ruc', sid, rucDni);
      }

      await ex.query(
        `INSERT INTO public.clientes
          (source_id, codigo, ruc_dni, razon_social, nombre_comercial, email, telefono, direccion, ciudad, tipo_cuenta, limite_credito, saldo_cxc, notas, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          ruc_dni = EXCLUDED.ruc_dni,
          razon_social = EXCLUDED.razon_social,
          nombre_comercial = EXCLUDED.nombre_comercial,
          email = EXCLUDED.email,
          telefono = EXCLUDED.telefono,
          direccion = EXCLUDED.direccion,
          ciudad = EXCLUDED.ciudad,
          tipo_cuenta = EXCLUDED.tipo_cuenta,
          limite_credito = EXCLUDED.limite_credito,
          saldo_cxc = EXCLUDED.saldo_cxc,
          notas = EXCLUDED.notas,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          codigo,
          rucDni,
          razonSocial,
          nombreComercial,
          email,
          telefono,
          direccion,
          ciudad,
          tipoCuenta,
          limiteCredito,
          saldoCxc,
          notas,
          estado,
        ]
      );
      return;
    }

    case 'proveedores': {
      const rucDni = toStr(doc.ruc ?? doc.rucDni ?? doc.cedula, 'N/A');
      if (isRealRucDni(rucDni)) {
        await anchorNaturalKeyToSourceId(ex, 'proveedores_ruc', sid, rucDni);
      }
      await ex.query(
        `INSERT INTO public.proveedores
          (source_id, codigo, ruc_dni, razon_social, nombre_comercial, contacto, email, telefono, direccion, tipo_cuenta, tipo_proveedor, categoria_fiscal, dias_credito, banco_enc, cuenta_bancaria_enc, saldo_cxp, notas, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          ruc_dni = EXCLUDED.ruc_dni,
          razon_social = EXCLUDED.razon_social,
          nombre_comercial = EXCLUDED.nombre_comercial,
          contacto = EXCLUDED.contacto,
          email = EXCLUDED.email,
          telefono = EXCLUDED.telefono,
          direccion = EXCLUDED.direccion,
          tipo_cuenta = EXCLUDED.tipo_cuenta,
          tipo_proveedor = EXCLUDED.tipo_proveedor,
          categoria_fiscal = EXCLUDED.categoria_fiscal,
          dias_credito = EXCLUDED.dias_credito,
          banco_enc = EXCLUDED.banco_enc,
          cuenta_bancaria_enc = EXCLUDED.cuenta_bancaria_enc,
          saldo_cxp = EXCLUDED.saldo_cxp,
          notas = EXCLUDED.notas,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toNullableStr(doc.code ?? doc.codigo),
          rucDni,
          toStr(doc.razonSocial ?? doc.name ?? doc.nombre, 'Proveedor'),
          toNullableStr(doc.nombreComercial ?? doc.name),
          toNullableStr(doc.contactName ?? doc.contacto),
          toNullableStr(doc.email),
          toNullableStr(doc.phone ?? doc.telefono),
          toNullableStr(doc.address ?? doc.direccion),
          toStr(doc.tipoCuenta, 'Contado'),
          toStr(doc.tipoProveedor, 'Proveedor'),
          toNullableStr(doc.categoriaFiscal),
          toInt(doc.diasCredito, 0),
          toNullableStr(doc.bancoEnc ?? doc.banco),
          toNullableStr(doc.cuentaBancariaEnc ?? doc.cuentaBancaria),
          toNum(doc.saldoCxP, 0),
          toNullableStr(doc.notas),
          toStr(doc.estado, 'ACTIVO'),
        ]
      );
      return;
    }

    case 'bodegas': {
      const bodegaCodigo = toStr(doc.code ?? doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'bodegas_codigo', sid, bodegaCodigo);
      await ex.query(
        `INSERT INTO public.bodegas
          (source_id, codigo, nombre, ubicacion, descripcion, encargado, es_principal, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          nombre = EXCLUDED.nombre,
          ubicacion = EXCLUDED.ubicacion,
          descripcion = EXCLUDED.descripcion,
          encargado = EXCLUDED.encargado,
          es_principal = EXCLUDED.es_principal,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.code ?? doc.codigo, sid),
          toStr(doc.name ?? doc.nombre, 'Bodega'),
          toNullableStr(doc.location ?? doc.ubicacion),
          toNullableStr(doc.description ?? doc.descripcion),
          toNullableStr(doc.manager ?? doc.encargado),
          Boolean(doc.isDefault ?? doc.esPrincipal),
          toStr(doc.status ?? doc.estado, 'Activa'),
        ]
      );
      return;
    }

    case 'productos':
    case 'items': {
      await ensureProductosUnifiedColumns(ex);
      const codigo = toStr(doc.code ?? doc.codigo, sid);
      const stockVal = toNum(doc.stock ?? doc.stockActual, 0);
      const minStockVal = toNum(doc.minStock ?? doc.stockMinimo, 5);
      const maxStockVal = toNum(doc.maxStock ?? doc.stockMaximo, 500);
      const primaryCategory = toStr(doc.category ?? doc.categoria, 'General');
      const categoriesArr = Array.isArray(doc.categories)
        ? Array.from(new Set([primaryCategory, ...doc.categories.map((c: any) => toStr(c)).filter(Boolean)]))
        : primaryCategory
        ? [primaryCategory]
        : [];
      const rawCollections = Array.isArray(doc.collections)
        ? doc.collections.map((c: any) => toStr(c)).filter(Boolean)
        : [];
      const primaryCollection = toNullableStr(doc.collection ?? doc.coleccion) || rawCollections[0] || null;
      const collectionsArr = primaryCollection
        ? Array.from(new Set([primaryCollection, ...rawCollections]))
        : rawCollections;
      const collectionIdsArr = Array.isArray(doc.collectionIds)
        ? doc.collectionIds.map((c: any) => toStr(c)).filter(Boolean)
        : [];
      const rawSizeMl = doc.sizeMl ?? doc.tamanoMl;
      const parsedSizeMl =
        rawSizeMl !== null && rawSizeMl !== undefined && rawSizeMl !== '' && Number.isFinite(Number(rawSizeMl)) && Number(rawSizeMl) > 0
          ? Number(Number(rawSizeMl).toFixed(2))
          : null;
      const rawProdStatus = toStr(doc.productStatus ?? doc.estadoProducto, '').toLowerCase();
      const estadoProducto = ['activo', 'borrador', 'archivado', 'agotado'].includes(rawProdStatus)
        ? rawProdStatus
        : stockVal <= 0
        ? 'agotado'
        : 'activo';
      const rawCatStatus = toStr(doc.catalogStatus ?? doc.estadoCatalogo, '').toLowerCase();
      const estadoCatalogo = ['borrador', 'publicado', 'archivado'].includes(rawCatStatus)
        ? rawCatStatus
        : estadoProducto === 'borrador'
        ? 'borrador'
        : estadoProducto === 'archivado'
        ? 'archivado'
        : 'publicado';
      const customAttrsObj =
        doc.customAttributes && typeof doc.customAttributes === 'object' && !Array.isArray(doc.customAttributes)
          ? doc.customAttributes
          : {};

      const params = [
        sid,
        codigo,
        toStr(doc.name ?? doc.nombre, 'Producto'),
        primaryCategory,
        toNullableStr(doc.subcategory ?? doc.subcategoria),
        toNullableStr(doc.brand ?? doc.marca),
        toStr(doc.unit ?? doc.unidad, 'UND'),
        toNullableStr(doc.bodega),
        toNum(doc.price ?? doc.precioVenta, 0),
        toNum(doc.wholesalePrice ?? doc.precioMayoreo, 0),
        toNum(doc.creditPrice ?? doc.precioCredito, 0),
        toNum(doc.cost ?? doc.costoUnitario, 0),
        toStr(doc.taxType ?? doc.tipoImpuesto, 'sin_iva'),
        toNum(doc.taxRate ?? doc.tasaImpuesto, 0),
        stockVal,
        minStockVal,
        maxStockVal,
        toNullableStr(doc.description ?? doc.descripcion),
        toNullableStr(doc.gender ?? doc.genero),
        toNullableStr(doc.concentration ?? doc.concentracion),
        toNullableStr(doc.size ?? doc.tamano),
        parsedSizeMl,
        toNullableStr(doc.olfactoryFamily ?? doc.familiaOlfativa),
        toNullableStr(doc.topNotes ?? doc.notasSalida),
        toNullableStr(doc.heartNotes ?? doc.notasCorazon),
        toNullableStr(doc.baseNotes ?? doc.notasFondo),
        toJsonSafe(Array.isArray(doc.mainAccords) ? doc.mainAccords : []) || '[]',
        toJsonSafe(Array.isArray(doc.recommendedSeason) ? doc.recommendedSeason : []) || '[]',
        toJsonSafe(Array.isArray(doc.usageOccasion) ? doc.usageOccasion : []) || '[]',
        toJsonSafe(categoriesArr) || '[]',
        primaryCollection,
        toJsonSafe(collectionsArr) || '[]',
        toJsonSafe(collectionIdsArr) || '[]',
        toJsonSafe(Array.isArray(doc.tags) ? doc.tags : []) || '[]',
        toNullableStr(doc.mainImage ?? doc.imagenPrincipal),
        toJsonSafe(Array.isArray(doc.galleryImages) ? doc.galleryImages : []) || '[]',
        estadoCatalogo,
        estadoProducto,
        toJsonSafe(customAttrsObj) || '{}',
        toTimestamp(doc.archivedAt ?? doc.archivadoEn, false),
      ];

      // Resolver si ya existe por source_id o por codigo único (insensible a mayúsculas/espacios)
      const existing = await ex.query(
        `SELECT id FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR LOWER(TRIM(codigo)) = LOWER(TRIM($2)) ORDER BY id ASC LIMIT 1`,
        [sid.trim(), codigo]
      );
      if (existing.rows?.[0]?.id) {
        await ex.query(
          `UPDATE public.productos SET
            source_id = $1,
            codigo = $2,
            nombre = $3,
            categoria = $4,
            subcategoria = $5,
            marca = $6,
            unidad = $7,
            bodega = $8,
            precio_venta = $9,
            precio_mayoreo = $10,
            precio_credito = $11,
            costo_unitario = $12,
            tipo_impuesto = $13,
            tasa_impuesto = $14,
            stock_actual = $15,
            stock_minimo = $16,
            stock_maximo = $17,
            descripcion = $18,
            genero = $19,
            concentracion = $20,
            tamano = $21,
            tamano_ml = $22,
            familia_olfativa = $23,
            notas_salida = $24,
            notas_corazon = $25,
            notas_fondo = $26,
            acordes_principales = $27::jsonb,
            temporadas_recomendadas = $28::jsonb,
            ocasiones_uso = $29::jsonb,
            categorias_json = $30::jsonb,
            coleccion = $31,
            colecciones_json = $32::jsonb,
            coleccion_ids_json = $33::jsonb,
            etiquetas_json = $34::jsonb,
            imagen_principal = $35,
            galeria_imagenes_json = $36::jsonb,
            estado_catalogo = $37,
            estado_producto = $38,
            atributos_personalizados_json = $39::jsonb,
            archivado_en = $40,
            updated_at = NOW()
           WHERE id = $41`,
          [...params, existing.rows[0].id]
        );
      } else {
        await ex.query(
          `INSERT INTO public.productos
            (source_id, codigo, nombre, categoria, subcategoria, marca, unidad, bodega, precio_venta, precio_mayoreo, precio_credito, costo_unitario, tipo_impuesto, tasa_impuesto, stock_actual, stock_minimo, stock_maximo, descripcion, genero, concentracion, tamano, tamano_ml, familia_olfativa, notas_salida, notas_corazon, notas_fondo, acordes_principales, temporadas_recomendadas, ocasiones_uso, categorias_json, coleccion, colecciones_json, coleccion_ids_json, etiquetas_json, imagen_principal, galeria_imagenes_json, estado_catalogo, estado_producto, atributos_personalizados_json, archivado_en, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb,$28::jsonb,$29::jsonb,$30::jsonb,$31,$32::jsonb,$33::jsonb,$34::jsonb,$35,$36::jsonb,$37,$38,$39::jsonb,$40,NOW())
           ON CONFLICT (source_id) DO UPDATE SET
            codigo = EXCLUDED.codigo,
            nombre = EXCLUDED.nombre,
            categoria = EXCLUDED.categoria,
            subcategoria = EXCLUDED.subcategoria,
            marca = EXCLUDED.marca,
            unidad = EXCLUDED.unidad,
            bodega = EXCLUDED.bodega,
            precio_venta = EXCLUDED.precio_venta,
            precio_mayoreo = EXCLUDED.precio_mayoreo,
            precio_credito = EXCLUDED.precio_credito,
            costo_unitario = EXCLUDED.costo_unitario,
            tipo_impuesto = EXCLUDED.tipo_impuesto,
            tasa_impuesto = EXCLUDED.tasa_impuesto,
            stock_actual = EXCLUDED.stock_actual,
            stock_minimo = EXCLUDED.stock_minimo,
            stock_maximo = EXCLUDED.stock_maximo,
            descripcion = EXCLUDED.descripcion,
            genero = EXCLUDED.genero,
            concentracion = EXCLUDED.concentracion,
            tamano = EXCLUDED.tamano,
            tamano_ml = EXCLUDED.tamano_ml,
            familia_olfativa = EXCLUDED.familia_olfativa,
            notas_salida = EXCLUDED.notas_salida,
            notas_corazon = EXCLUDED.notas_corazon,
            notas_fondo = EXCLUDED.notas_fondo,
            acordes_principales = EXCLUDED.acordes_principales,
            temporadas_recomendadas = EXCLUDED.temporadas_recomendadas,
            ocasiones_uso = EXCLUDED.ocasiones_uso,
            categorias_json = EXCLUDED.categorias_json,
            coleccion = EXCLUDED.coleccion,
            colecciones_json = EXCLUDED.colecciones_json,
            coleccion_ids_json = EXCLUDED.coleccion_ids_json,
            etiquetas_json = EXCLUDED.etiquetas_json,
            imagen_principal = EXCLUDED.imagen_principal,
            galeria_imagenes_json = EXCLUDED.galeria_imagenes_json,
            estado_catalogo = EXCLUDED.estado_catalogo,
            estado_producto = EXCLUDED.estado_producto,
            atributos_personalizados_json = EXCLUDED.atributos_personalizados_json,
            archivado_en = EXCLUDED.archivado_en,
            updated_at = NOW()`,
          params
        );
      }
      return;
    }

    case 'movimientos_inventario':
    case 'inventario_movimientos':
    case 'kardex_movimientos': {
      const prodId = await resolveProductoId(ex, doc.productId ?? doc.productoId, doc.productCode ?? doc.productoCodigo);
      await ex.query(
        `INSERT INTO public.movimientos_inventario
          (source_id, producto_id, producto_codigo, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, costo_unitario, total, concepto, referencia, bodega_nombre, usuario, fecha, extra_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)
         ON CONFLICT (source_id) DO UPDATE SET
          producto_id = EXCLUDED.producto_id,
          producto_codigo = COALESCE(EXCLUDED.producto_codigo, public.movimientos_inventario.producto_codigo),
          producto_nombre = COALESCE(EXCLUDED.producto_nombre, public.movimientos_inventario.producto_nombre),
          tipo = EXCLUDED.tipo,
          cantidad = EXCLUDED.cantidad,
          stock_anterior = EXCLUDED.stock_anterior,
          stock_nuevo = EXCLUDED.stock_nuevo,
          costo_unitario = EXCLUDED.costo_unitario,
          total = EXCLUDED.total,
          concepto = COALESCE(EXCLUDED.concepto, public.movimientos_inventario.concepto),
          referencia = EXCLUDED.referencia,
          bodega_nombre = COALESCE(EXCLUDED.bodega_nombre, public.movimientos_inventario.bodega_nombre),
          usuario = COALESCE(EXCLUDED.usuario, public.movimientos_inventario.usuario),
          fecha = EXCLUDED.fecha,
          extra_json = COALESCE(EXCLUDED.extra_json, public.movimientos_inventario.extra_json)`,
        [
          sid,
          prodId,
          toNullableStr(doc.productCode ?? doc.productoCodigo),
          toNullableStr(doc.productName ?? doc.productoNombre),
          toStr(doc.type ?? doc.tipo, 'AJUSTE'),
          toNum(doc.quantity ?? doc.cantidad, 0),
          doc.previousStock !== undefined ? toNum(doc.previousStock) : null,
          doc.newStock !== undefined ? toNum(doc.newStock) : null,
          toNum(doc.unitCost ?? doc.costoUnitario, 0),
          toNum(doc.totalValue ?? doc.total, 0),
          toNullableStr(doc.concept ?? doc.concepto),
          toNullableStr(doc.reference ?? doc.referencia),
          toNullableStr(doc.bodegaNombre ?? doc.bodega),
          toNullableStr(doc.user ?? doc.usuario),
          toTimestamp(doc.date ?? doc.fecha, true),
          JSON.stringify(doc),
        ]
      );
      return;
    }

    case 'ajustes_inventario':
    case 'inventario_ajustes': {
      const prodId = await resolveProductoId(ex, doc.productId ?? doc.productoId, doc.productCode ?? doc.productoCodigo);
      await ex.query(
        `INSERT INTO public.ajustes_inventario
          (source_id, codigo, fecha, producto_id, producto_codigo, producto_nombre, tipo, motivo, cantidad, costo_unitario, costo_total, bodega_nombre, notas, usuario)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          fecha = EXCLUDED.fecha,
          producto_id = EXCLUDED.producto_id,
          producto_codigo = EXCLUDED.producto_codigo,
          producto_nombre = EXCLUDED.producto_nombre,
          tipo = EXCLUDED.tipo,
          motivo = EXCLUDED.motivo,
          cantidad = EXCLUDED.cantidad,
          costo_unitario = EXCLUDED.costo_unitario,
          costo_total = EXCLUDED.costo_total,
          bodega_nombre = EXCLUDED.bodega_nombre,
          notas = EXCLUDED.notas,
          usuario = EXCLUDED.usuario`,
        [
          sid,
          toStr(doc.code ?? doc.codigo, sid),
          toTimestamp(doc.date ?? doc.fecha, true),
          prodId,
          toNullableStr(doc.productCode ?? doc.productoCodigo),
          toStr(doc.productName ?? doc.productoNombre, 'Producto'),
          toStr(doc.type ?? doc.tipo, 'salida'),
          toStr(doc.reason ?? doc.motivo, 'otro'),
          toNum(doc.quantity ?? doc.cantidad, 0),
          toNum(doc.unitCost ?? doc.costoUnitario, 0),
          toNum(doc.totalCost ?? doc.costoTotal, 0),
          toNullableStr(doc.bodegaNombre ?? doc.bodega),
          toNullableStr(doc.notes ?? doc.notas),
          toNullableStr(doc.user ?? doc.usuario),
        ]
      );
      return;
    }

    case 'ventas': {
      const numFactura = toStr(doc.number ?? doc.numeroFactura, sid);
      const clienteId = await resolveClienteId(ex, doc.client, doc.clienteId);
      const clienteNombre = toStr(doc.client?.name ?? doc.clienteNombre, 'Cliente General');
      const clienteRuc = toNullableStr(doc.client?.ruc ?? doc.clienteRuc);
      const fecha = toTimestamp(doc.date ?? doc.fecha, true)!;
      const fechaVenc = toTimestamp(doc.expirationDate ?? doc.fechaVencimiento, false);
      const subtotal = toNum(doc.subtotal, 0);
      const igv = toNum(doc.taxTotal ?? doc.igv, 0);
      const descuento = toNum(doc.discountTotal ?? doc.globalDiscountAmount, 0);
      const total = toNum(doc.total, 0);
      const costoTotal = toNum(doc.costoTotalVenta, 0);
      const terminoPago = toStr(doc.paymentTerm, 'Contado');
      const estadoPago = toStr(doc.paymentStatus ?? doc.status, terminoPago === 'Crédito' ? 'PENDIENTE' : 'PAGADO');
      const metodoPago = toStr(doc.paymentMethod ?? doc.metodoPago, 'EFECTIVO');

      const payments: any[] = Array.isArray(doc.payments) ? doc.payments : [];
      const sumPagos = Number(
        payments
          .reduce((acc, p) => {
            const t = String(p?.type || 'abono').toLowerCase();
            const pm = String(p?.paymentMethod || '').toLowerCase();
            if (t === 'nota_debito' || pm === 'nota de débito' || pm === 'nota de debito') return acc;
            return acc + toNum(p?.amount ?? p?.monto, 0);
          }, 0)
          .toFixed(2)
      );
      const debitAdj = Number(
        payments
          .reduce((acc, p) => {
            const t = String(p?.type || '').toLowerCase();
            const pm = String(p?.paymentMethod || '').toLowerCase();
            return t === 'nota_debito' || pm === 'nota de débito' || pm === 'nota de debito'
              ? acc + toNum(p?.amount ?? p?.monto, 0)
              : acc;
          }, 0)
          .toFixed(2)
      );
      const isCredit =
        terminoPago.toLowerCase().includes('créd') ||
        terminoPago.toLowerCase().includes('cred') ||
        metodoPago.toLowerCase().includes('créd') ||
        metodoPago.toLowerCase().includes('cred') ||
        estadoPago.toLowerCase() === 'pendiente' ||
        estadoPago.toLowerCase() === 'pendiente_y_envio' ||
        payments.length > 0;
      const primaInicial = isCredit
        ? Math.max(0, toNum(doc.amountPaid, 0))
        : toNum(doc.amountPaid, total);
      const totalConAjustes = Number((total + debitAdj).toFixed(2));
      const totalAbonado = Number((primaInicial + sumPagos).toFixed(2));
      const montoPagado = isCredit ? Math.min(totalConAjustes, totalAbonado) : primaInicial;

      // Upsert venta por source_id o numero_factura (insensible a mayúsculas/espacios)
      const existing = await ex.query(
        `SELECT id FROM public.ventas WHERE source_id = $1 OR LOWER(TRIM(numero_factura)) = LOWER(TRIM($2)) ORDER BY id ASC LIMIT 1`,
        [sid, numFactura]
      );
      let ventaDbId: number;
      if (existing.rows?.[0]?.id) {
        ventaDbId = Number(existing.rows[0].id);
        await ex.query(
          `UPDATE public.ventas SET
            source_id = $1,
            numero_factura = $2,
            cliente_id = $3,
            cliente_nombre = $4,
            cliente_ruc = $5,
            fecha = $6,
            fecha_vencimiento = $7,
            subtotal = $8,
            igv = $9,
            descuento_total = $10,
            total = $11,
            monto_pagado = $12,
            costo_total_venta = $13,
            termino_pago = $14,
            estado_pago = $15,
            metodo_pago = $16,
            tipo_documento = $17,
            vendedor = $18,
            notas = $19,
            updated_at = NOW()
           WHERE id = $20`,
          [
            sid, numFactura, clienteId, clienteNombre, clienteRuc, fecha, fechaVenc,
            subtotal, igv, descuento, total, montoPagado, costoTotal,
            terminoPago, estadoPago, metodoPago,
            toStr(doc.documentType, 'factura'),
            toNullableStr(doc.sellerName),
            toNullableStr(doc.notes ?? doc.notas),
            ventaDbId,
          ]
        );
      } else {
        const inserted = await ex.query(
          `INSERT INTO public.ventas
            (source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento, subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago, estado_pago, metodo_pago, tipo_documento, vendedor, notas, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW())
           ON CONFLICT (numero_factura) DO UPDATE SET
            source_id = EXCLUDED.source_id,
            cliente_id = EXCLUDED.cliente_id,
            cliente_nombre = EXCLUDED.cliente_nombre,
            cliente_ruc = EXCLUDED.cliente_ruc,
            fecha = EXCLUDED.fecha,
            fecha_vencimiento = EXCLUDED.fecha_vencimiento,
            subtotal = EXCLUDED.subtotal,
            igv = EXCLUDED.igv,
            descuento_total = EXCLUDED.descuento_total,
            total = EXCLUDED.total,
            monto_pagado = EXCLUDED.monto_pagado,
            costo_total_venta = EXCLUDED.costo_total_venta,
            termino_pago = EXCLUDED.termino_pago,
            estado_pago = EXCLUDED.estado_pago,
            metodo_pago = EXCLUDED.metodo_pago,
            tipo_documento = EXCLUDED.tipo_documento,
            vendedor = EXCLUDED.vendedor,
            notas = EXCLUDED.notas,
            updated_at = NOW()
           RETURNING id`,
          [
            sid, numFactura, clienteId, clienteNombre, clienteRuc, fecha, fechaVenc,
            subtotal, igv, descuento, total, montoPagado, costoTotal,
            terminoPago, estadoPago, metodoPago,
            toStr(doc.documentType, 'factura'),
            toNullableStr(doc.sellerName),
            toNullableStr(doc.notes ?? doc.notas),
          ]
        );
        ventaDbId = Number(inserted.rows[0].id);
      }

      // Sincronizar detalle_ventas
      const items: any[] = Array.isArray(doc.items) ? doc.items : [];
      if (items.length > 0) {
        await ex.query(`DELETE FROM public.detalle_ventas WHERE venta_id = $1`, [ventaDbId]);
        for (const it of items) {
          const prodId = await resolveProductoId(ex, it?.productId, it?.code);
          await ex.query(
            `INSERT INTO public.detalle_ventas
              (venta_id, producto_id, producto_codigo, producto_nombre, unidad, cantidad, precio_unitario, descuento_pct, subtotal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              ventaDbId,
              prodId,
              toNullableStr(it?.code),
              toStr(it?.name, 'Item'),
              toNullableStr(it?.unit),
              toNum(it?.quantity, 0),
              toNum(it?.price, 0),
              toNum(it?.discountPercent, 0),
              toNum(it?.subtotal, 0),
            ]
          );
        }
      }

      // Si es venta a crédito o tiene abonos, segmentar automáticamente en cuentas_por_cobrar y pagos_cxc
      if (isCredit && toStr(doc.status).toLowerCase() !== 'anulada') {
        const saldoPendiente = Math.max(0, Number((totalConAjustes - totalAbonado).toFixed(2)));
        const cxcEstado =
          saldoPendiente <= 0.009 ? 'CANCELADO' : totalAbonado > 0 ? 'PARCIAL' : 'PENDIENTE';
        const cxcSourceId = `cxc_venta_${sid}`;
        const cxcRes = await ex.query(
          `INSERT INTO public.cuentas_por_cobrar
            (source_id, numero_factura, venta_id, cliente_id, cliente_nombre, cliente_ruc, fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
           ON CONFLICT (source_id) DO UPDATE SET
            numero_factura = EXCLUDED.numero_factura,
            venta_id = EXCLUDED.venta_id,
            cliente_id = EXCLUDED.cliente_id,
            cliente_nombre = EXCLUDED.cliente_nombre,
            cliente_ruc = EXCLUDED.cliente_ruc,
            fecha_vencimiento = EXCLUDED.fecha_vencimiento,
            monto_total = EXCLUDED.monto_total,
            monto_pagado = EXCLUDED.monto_pagado,
            saldo_pendiente = EXCLUDED.saldo_pendiente,
            estado = EXCLUDED.estado,
            updated_at = NOW()
           RETURNING id`,
          [
            cxcSourceId,
            numFactura,
            ventaDbId,
            clienteId,
            clienteNombre,
            clienteRuc,
            fecha,
            fechaVenc || fecha,
            totalConAjustes,
            totalAbonado,
            saldoPendiente,
            cxcEstado,
          ]
        );
        const cxcId = Number(cxcRes.rows[0].id);

        for (let i = 0; i < payments.length; i++) {
          const p = payments[i];
          const pSid = toStr(p?.id, `${cxcSourceId}_pay_${i + 1}`);
          await ex.query(
            `INSERT INTO public.pagos_cxc
              (source_id, cxc_id, numero_factura, cliente_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             ON CONFLICT (source_id) DO UPDATE SET
              cxc_id = EXCLUDED.cxc_id,
              numero_factura = EXCLUDED.numero_factura,
              cliente_nombre = EXCLUDED.cliente_nombre,
              fecha = EXCLUDED.fecha,
              monto = EXCLUDED.monto,
              tipo = EXCLUDED.tipo,
              metodo_pago = EXCLUDED.metodo_pago,
              referencia = EXCLUDED.referencia,
              notas = EXCLUDED.notas,
              cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
              cuenta_bancaria_nombre = EXCLUDED.cuenta_bancaria_nombre`,
            [
              pSid,
              cxcId,
              numFactura,
              clienteNombre,
              toTimestamp(p?.date ?? p?.fecha, true),
              toNum(p?.amount ?? p?.monto, 0),
              toStr(p?.type, 'abono'),
              toStr(p?.paymentMethod ?? p?.metodoPago, 'Efectivo'),
              toNullableStr(p?.reference ?? p?.referencia),
              toNullableStr(p?.notes ?? p?.notas),
              toNullableStr(p?.bankAccountCodigo),
              toNullableStr(p?.bankAccountName),
            ]
          );
        }
      }
      return;
    }

    case 'compras': {
      const numFactura = toStr(doc.number ?? doc.numeroFactura, sid);
      const proveedorId = await resolveProveedorId(ex, doc.supplier, doc.proveedorId);
      const proveedorNombre = toStr(doc.supplier?.name ?? doc.proveedorNombre, 'Proveedor General');
      const proveedorRuc = toNullableStr(doc.supplier?.ruc ?? doc.proveedorRuc);
      const fecha = toTimestamp(doc.date ?? doc.fecha, true)!;
      const fechaVenc = toTimestamp(doc.expirationDate ?? doc.fechaVencimiento, false);
      const subtotal = toNum(doc.subtotal, 0);
      const igv = toNum(doc.taxTotal ?? doc.igv, 0);
      const descuento = toNum(doc.discountTotal, 0);
      const totalRet = toNum(doc.totalRetenciones, 0);
      const total = toNum(doc.total, 0);
      const netoAPagar = toNum(doc.netoAPagar ?? total, total);
      const isAnulada =
        String(doc.status ?? doc.estado ?? '').trim().toLowerCase().startsWith('anulad');
      const estadoPago = isAnulada ? 'anulada' : toStr(doc.paymentStatus, 'pendiente');
      const metodoPago = toStr(doc.paymentMethod, 'EFECTIVO');

      // Resolver compra existente por source_id O por clave natural (numero_factura + proveedor_nombre)
      const existing = await ex.query(
        `SELECT id FROM public.compras
         WHERE source_id = $1
            OR (LOWER(TRIM(numero_factura)) = LOWER(TRIM($2)) AND LOWER(TRIM(COALESCE(proveedor_nombre, ''))) = LOWER(TRIM($3)))
         ORDER BY id ASC
         LIMIT 1`,
        [sid, numFactura, proveedorNombre]
      );
      let compraDbId: number;
      if (existing.rows?.[0]?.id) {
        compraDbId = Number(existing.rows[0].id);
        await ex.query(
          `UPDATE public.compras SET
            source_id = $1,
            numero_factura = $2,
            numero_orden = $3,
            proveedor_id = $4,
            proveedor_nombre = $5,
            proveedor_ruc = $6,
            bodega = $7,
            fecha = $8,
            fecha_vencimiento = $9,
            subtotal = $10,
            igv = $11,
            descuento_total = $12,
            total_retenciones = $13,
            total = $14,
            neto_a_pagar = $15,
            estado_pago = $16,
            metodo_pago = $17,
            notas = $18,
            updated_at = NOW()
           WHERE id = $19`,
          [
            sid,
            numFactura,
            toNullableStr(doc.orderNumber),
            proveedorId,
            proveedorNombre,
            proveedorRuc,
            toNullableStr(doc.bodega),
            fecha,
            fechaVenc,
            subtotal,
            igv,
            descuento,
            totalRet,
            total,
            netoAPagar,
            estadoPago,
            metodoPago,
            toNullableStr(doc.notes ?? doc.notas),
            compraDbId,
          ]
        );
      } else {
        const inserted = await ex.query(
          `INSERT INTO public.compras
            (source_id, numero_factura, numero_orden, proveedor_id, proveedor_nombre, proveedor_ruc, bodega, fecha, fecha_vencimiento, subtotal, igv, descuento_total, total_retenciones, total, neto_a_pagar, estado_pago, metodo_pago, notas, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW())
           ON CONFLICT (source_id) DO UPDATE SET
            numero_factura = EXCLUDED.numero_factura,
            numero_orden = EXCLUDED.numero_orden,
            proveedor_id = EXCLUDED.proveedor_id,
            proveedor_nombre = EXCLUDED.proveedor_nombre,
            proveedor_ruc = EXCLUDED.proveedor_ruc,
            bodega = EXCLUDED.bodega,
            fecha = EXCLUDED.fecha,
            fecha_vencimiento = EXCLUDED.fecha_vencimiento,
            subtotal = EXCLUDED.subtotal,
            igv = EXCLUDED.igv,
            descuento_total = EXCLUDED.descuento_total,
            total_retenciones = EXCLUDED.total_retenciones,
            total = EXCLUDED.total,
            neto_a_pagar = EXCLUDED.neto_a_pagar,
            estado_pago = EXCLUDED.estado_pago,
            metodo_pago = EXCLUDED.metodo_pago,
            notas = EXCLUDED.notas,
            updated_at = NOW()
           RETURNING id`,
          [
            sid,
            numFactura,
            toNullableStr(doc.orderNumber),
            proveedorId,
            proveedorNombre,
            proveedorRuc,
            toNullableStr(doc.bodega),
            fecha,
            fechaVenc,
            subtotal,
            igv,
            descuento,
            totalRet,
            total,
            netoAPagar,
            estadoPago,
            metodoPago,
            toNullableStr(doc.notes ?? doc.notas),
          ]
        );
        compraDbId = Number(inserted.rows[0].id);
      }

      // Sincronizar detalle_compras
      const items: any[] = Array.isArray(doc.items) ? doc.items : [];
      if (items.length > 0) {
        await ex.query(`DELETE FROM public.detalle_compras WHERE compra_id = $1`, [compraDbId]);
        for (const it of items) {
          const prodId = await resolveProductoId(ex, it?.productId, it?.code);
          await ex.query(
            `INSERT INTO public.detalle_compras
              (compra_id, producto_id, producto_codigo, producto_nombre, unidad, cantidad, precio_unitario, subtotal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              compraDbId,
              prodId,
              toNullableStr(it?.code),
              toStr(it?.name, 'Item'),
              toNullableStr(it?.unit),
              toNum(it?.quantity, 0),
              toNum(it?.cost ?? it?.price, 0),
              toNum(it?.subtotal, 0),
            ]
          );
        }
      }

      // Segmentar compras pendientes o con abonos en cuentas_por_pagar y pagos_cxp
      const payments: any[] = Array.isArray(doc.payments) ? doc.payments : [];
      const cxpSourceId = `cxp_compra_${sid}`;
      if (isAnulada) {
        await ex.query(
          `UPDATE public.cuentas_por_pagar
           SET saldo_pendiente = 0, estado = 'ANULADO', updated_at = NOW()
           WHERE source_id = $1 OR compra_id = $2`,
          [cxpSourceId, compraDbId]
        );
        return;
      }

      const isCredit =
        estadoPago.toLowerCase() === 'pendiente' ||
        metodoPago.toLowerCase().includes('créd') ||
        metodoPago.toLowerCase().includes('cred') ||
        payments.length > 0;
      if (isCredit) {
        const sumPagos = payments.reduce((acc, p) => {
          const t = String(p?.type || 'abono').toLowerCase();
          if (t === 'nota_debito') return acc;
          return acc + toNum(p?.amount ?? p?.monto, 0);
        }, 0);
        const debitAdj = payments.reduce(
          (acc, p) => (String(p?.type || '').toLowerCase() === 'nota_debito' ? acc + toNum(p?.amount, 0) : acc),
          0
        );
        const totalConAjustes = Number((netoAPagar + debitAdj).toFixed(2));
        const saldoPendiente =
          estadoPago.toLowerCase() === 'pagado' && payments.length === 0
            ? 0
            : Math.max(0, Number((totalConAjustes - sumPagos).toFixed(2)));
        const cxpEstado =
          saldoPendiente <= 0.009 ? 'CANCELADO' : sumPagos > 0 ? 'PARCIAL' : 'PENDIENTE';
        const cxpRes = await ex.query(
          `INSERT INTO public.cuentas_por_pagar
            (source_id, numero_factura, compra_id, proveedor_id, proveedor_nombre, proveedor_ruc, fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
           ON CONFLICT (source_id) DO UPDATE SET
            numero_factura = EXCLUDED.numero_factura,
            compra_id = EXCLUDED.compra_id,
            proveedor_id = EXCLUDED.proveedor_id,
            proveedor_nombre = EXCLUDED.proveedor_nombre,
            proveedor_ruc = EXCLUDED.proveedor_ruc,
            fecha_vencimiento = EXCLUDED.fecha_vencimiento,
            monto_total = EXCLUDED.monto_total,
            monto_pagado = EXCLUDED.monto_pagado,
            saldo_pendiente = EXCLUDED.saldo_pendiente,
            estado = EXCLUDED.estado,
            updated_at = NOW()
           RETURNING id`,
          [
            cxpSourceId,
            numFactura,
            compraDbId,
            proveedorId,
            proveedorNombre,
            proveedorRuc,
            fecha,
            fechaVenc || fecha,
            totalConAjustes,
            sumPagos,
            saldoPendiente,
            cxpEstado,
          ]
        );
        const cxpId = Number(cxpRes.rows[0].id);

        for (let i = 0; i < payments.length; i++) {
          const p = payments[i];
          const pSid = toStr(p?.id, `${cxpSourceId}_pay_${i + 1}`);
          await ex.query(
            `INSERT INTO public.pagos_cxp
              (source_id, cxp_id, numero_factura, proveedor_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             ON CONFLICT (source_id) DO UPDATE SET
              cxp_id = EXCLUDED.cxp_id,
              numero_factura = EXCLUDED.numero_factura,
              proveedor_nombre = EXCLUDED.proveedor_nombre,
              fecha = EXCLUDED.fecha,
              monto = EXCLUDED.monto,
              tipo = EXCLUDED.tipo,
              metodo_pago = EXCLUDED.metodo_pago,
              referencia = EXCLUDED.referencia,
              notas = EXCLUDED.notas,
              cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
              cuenta_bancaria_nombre = EXCLUDED.cuenta_bancaria_nombre`,
            [
              pSid,
              cxpId,
              numFactura,
              proveedorNombre,
              toTimestamp(p?.date ?? p?.fecha, true),
              toNum(p?.amount ?? p?.monto, 0),
              toStr(p?.type, 'abono'),
              toStr(p?.paymentMethod ?? p?.metodoPago, 'Efectivo'),
              toNullableStr(p?.reference ?? p?.referencia),
              toNullableStr(p?.notes ?? p?.notas),
              toNullableStr(p?.bankAccountCodigo),
              toNullableStr(p?.bankAccountName),
            ]
          );
        }
      }
      return;
    }

    case 'ordenes_compra': {
      const proveedorId = await resolveProveedorId(ex, doc.supplier, doc.proveedorId);
      const numeroOrden = toStr(doc.orderNumber ?? doc.numeroOrden, sid);
      await anchorNaturalKeyToSourceId(ex, 'ordenes_compra_numero', sid, numeroOrden);
      await ex.query(
        `INSERT INTO public.ordenes_compra
          (source_id, numero_orden, fecha, fecha_entrega_esperada, proveedor_id, proveedor_nombre, proveedor_ruc, subtotal, impuesto, total, estado, tipo_pago, bodega, comprador, notas, items_json, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          numero_orden = EXCLUDED.numero_orden,
          fecha = EXCLUDED.fecha,
          fecha_entrega_esperada = EXCLUDED.fecha_entrega_esperada,
          proveedor_id = EXCLUDED.proveedor_id,
          proveedor_nombre = EXCLUDED.proveedor_nombre,
          proveedor_ruc = EXCLUDED.proveedor_ruc,
          subtotal = EXCLUDED.subtotal,
          impuesto = EXCLUDED.impuesto,
          total = EXCLUDED.total,
          estado = EXCLUDED.estado,
          tipo_pago = EXCLUDED.tipo_pago,
          bodega = EXCLUDED.bodega,
          comprador = EXCLUDED.comprador,
          notas = EXCLUDED.notas,
          items_json = EXCLUDED.items_json,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.orderNumber ?? doc.numeroOrden, sid),
          toTimestamp(doc.date ?? doc.fecha, true),
          toTimestamp(doc.expectedDeliveryDate, false),
          proveedorId,
          toStr(doc.supplier?.name ?? doc.proveedorNombre, 'Proveedor'),
          toNullableStr(doc.supplier?.ruc ?? doc.proveedorRuc),
          toNum(doc.subtotal, 0),
          toNum(doc.taxTotal, 0),
          toNum(doc.total, 0),
          toStr(doc.status ?? doc.estado, 'borrador'),
          toNullableStr(doc.paymentType ?? doc.paymentTerm),
          toNullableStr(doc.bodega),
          toNullableStr(doc.buyerName),
          toNullableStr(doc.notes ?? doc.notas),
          toJsonSafe(doc.items ?? []),
        ]
      );
      return;
    }

    case 'notas_credito_debito': {
      const notaNumero = toStr(doc.number ?? doc.numero, sid);
      await anchorNaturalKeyToSourceId(ex, 'notas_cd_numero', sid, notaNumero);
      await ex.query(
        `INSERT INTO public.notas_credito_debito
          (source_id, numero, tipo, fecha, factura_id, numero_factura, tercero_nombre, tercero_ruc, motivo, subtotal, impuesto, total, reingresa_inventario, origen_fondos, estado, notas, items_json, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          numero = EXCLUDED.numero,
          tipo = EXCLUDED.tipo,
          fecha = EXCLUDED.fecha,
          factura_id = EXCLUDED.factura_id,
          numero_factura = EXCLUDED.numero_factura,
          tercero_nombre = EXCLUDED.tercero_nombre,
          tercero_ruc = EXCLUDED.tercero_ruc,
          motivo = EXCLUDED.motivo,
          subtotal = EXCLUDED.subtotal,
          impuesto = EXCLUDED.impuesto,
          total = EXCLUDED.total,
          reingresa_inventario = EXCLUDED.reingresa_inventario,
          origen_fondos = EXCLUDED.origen_fondos,
          estado = EXCLUDED.estado,
          notas = EXCLUDED.notas,
          items_json = EXCLUDED.items_json,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.number ?? doc.numero, sid),
          toStr(doc.type ?? doc.tipo, 'credito'),
          toTimestamp(doc.date ?? doc.fecha, true),
          toNullableStr(doc.invoiceId),
          toNullableStr(doc.invoiceNumber),
          toStr(doc.client?.name ?? doc.supplier?.name ?? doc.terceroNombre, 'Tercero'),
          toNullableStr(doc.client?.ruc ?? doc.supplier?.ruc ?? doc.terceroRuc),
          toStr(doc.reason ?? doc.motivo, 'Ajuste'),
          toNum(doc.subtotal, 0),
          toNum(doc.taxTotal, 0),
          toNum(doc.total, 0),
          Boolean(doc.restockInventory),
          toNullableStr(doc.origenFondos ?? doc.refundMethod),
          toStr(doc.status ?? doc.estado, 'activa'),
          toNullableStr(doc.notes ?? doc.notas),
          toJsonSafe(doc.items ?? []),
        ]
      );
      return;
    }

    case 'gastos': {
      const gastoCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'gastos_codigo', sid, gastoCodigo);
      await ex.query(
        `INSERT INTO public.gastos
          (source_id, codigo, categoria, subcategoria, centro_costo, concepto, monto, igv, total, proveedor, proveedor_ruc, tipo_comprobante, comprobante, fecha, metodo_pago, moneda, estado, notas, creado_por, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          categoria = EXCLUDED.categoria,
          subcategoria = EXCLUDED.subcategoria,
          centro_costo = EXCLUDED.centro_costo,
          concepto = EXCLUDED.concepto,
          monto = EXCLUDED.monto,
          igv = EXCLUDED.igv,
          total = EXCLUDED.total,
          proveedor = EXCLUDED.proveedor,
          proveedor_ruc = EXCLUDED.proveedor_ruc,
          tipo_comprobante = EXCLUDED.tipo_comprobante,
          comprobante = EXCLUDED.comprobante,
          fecha = EXCLUDED.fecha,
          metodo_pago = EXCLUDED.metodo_pago,
          moneda = EXCLUDED.moneda,
          estado = EXCLUDED.estado,
          notas = EXCLUDED.notas,
          creado_por = EXCLUDED.creado_por,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.codigo, sid),
          toStr(doc.categoria, 'Operativo'),
          toNullableStr(doc.subcategoria),
          toNullableStr(doc.centroCostoNombre ?? doc.centroCostoId),
          toStr(doc.concepto, 'Gasto operativo'),
          toNum(doc.subtotal ?? doc.monto, 0),
          toNum(doc.iva ?? doc.igv, 0),
          toNum(doc.total ?? doc.monto, 0),
          toNullableStr(doc.proveedor),
          toNullableStr(doc.proveedorRuc),
          toNullableStr(doc.tipoComprobante),
          toNullableStr(doc.numeroComprobante ?? doc.comprobante),
          toTimestamp(doc.fecha, true),
          toStr(doc.metodoPago, 'EFECTIVO'),
          toStr(doc.moneda, 'NIO'),
          toStr(doc.estado, 'APROBADO'),
          toNullableStr(doc.notas),
          toNullableStr(doc.creadoPor),
        ]
      );
      return;
    }

    case 'centros_costos': {
      const ccCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'centros_costos_codigo', sid, ccCodigo);
      await ex.query(
        `INSERT INTO public.centros_costos
          (source_id, codigo, nombre, departamento, responsable, presupuesto_mensual, presupuesto_anual, descripcion, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          nombre = EXCLUDED.nombre,
          departamento = EXCLUDED.departamento,
          responsable = EXCLUDED.responsable,
          presupuesto_mensual = EXCLUDED.presupuesto_mensual,
          presupuesto_anual = EXCLUDED.presupuesto_anual,
          descripcion = EXCLUDED.descripcion,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          ccCodigo,
          toStr(doc.nombre, 'Centro de Costo'),
          toNullableStr(doc.departamento),
          toNullableStr(doc.responsable),
          toNum(doc.presupuestoMensual, 0),
          toNum(doc.presupuestoAnual, 0),
          toNullableStr(doc.descripcion),
          toStr(doc.estado, 'Activo'),
        ]
      );
      return;
    }

    case 'categorias_gastos': {
      const catGastoCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'categorias_gastos_codigo', sid, catGastoCodigo);
      await ex.query(
        `INSERT INTO public.categorias_gastos
          (source_id, codigo, nombre, tipo_gasto, presupuesto_mensual, descripcion, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          nombre = EXCLUDED.nombre,
          tipo_gasto = EXCLUDED.tipo_gasto,
          presupuesto_mensual = EXCLUDED.presupuesto_mensual,
          descripcion = EXCLUDED.descripcion,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          catGastoCodigo,
          toStr(doc.nombre, 'Categoría'),
          toStr(doc.tipoGasto, 'Operativo'),
          toNum(doc.presupuestoMensual, 0),
          toNullableStr(doc.descripcion),
          toStr(doc.estado, 'Activa'),
        ]
      );
      return;
    }

    case 'tipos_documento_gastos': {
      const tdCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'tipos_doc_gastos_codigo', sid, tdCodigo);
      await ex.query(
        `INSERT INTO public.tipos_documento_gastos
          (source_id, codigo, nombre, prefijo, requiere_numero, aplica_iva, aplica_retencion, descripcion, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          nombre = EXCLUDED.nombre,
          prefijo = EXCLUDED.prefijo,
          requiere_numero = EXCLUDED.requiere_numero,
          aplica_iva = EXCLUDED.aplica_iva,
          aplica_retencion = EXCLUDED.aplica_retencion,
          descripcion = EXCLUDED.descripcion,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.codigo, sid),
          toStr(doc.nombre, 'Documento'),
          toNullableStr(doc.prefijo),
          Boolean(doc.requiereNumero),
          Boolean(doc.aplicaIva),
          Boolean(doc.aplicaRetencion),
          toNullableStr(doc.descripcion),
          toStr(doc.estado, 'Activo'),
        ]
      );
      return;
    }

    case 'cuentas_por_cobrar': {
      const clienteId = await resolveClienteId(ex, doc.client, doc.clienteId);
      const fechaEmision = toTimestamp(doc.fechaEmision, true)!;
      await ex.query(
        `INSERT INTO public.cuentas_por_cobrar
          (source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          numero_factura = EXCLUDED.numero_factura,
          cliente_id = EXCLUDED.cliente_id,
          cliente_nombre = EXCLUDED.cliente_nombre,
          cliente_ruc = EXCLUDED.cliente_ruc,
          fecha_vencimiento = EXCLUDED.fecha_vencimiento,
          monto_total = EXCLUDED.monto_total,
          monto_pagado = EXCLUDED.monto_pagado,
          saldo_pendiente = EXCLUDED.saldo_pendiente,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toNullableStr(doc.numeroFactura ?? doc.number),
          clienteId,
          toStr(doc.clienteNombre ?? doc.client?.name, 'Cliente'),
          toNullableStr(doc.clienteRuc ?? doc.client?.ruc),
          fechaEmision,
          toTimestamp(doc.fechaVencimiento, false) || fechaEmision,
          toNum(doc.montoTotal ?? doc.total, 0),
          toNum(doc.montoPagado, 0),
          toNum(doc.saldoPendiente, 0),
          toStr(doc.estado, 'PENDIENTE'),
        ]
      );
      return;
    }

    case 'pagos_cxc': {
      await ex.query(
        `INSERT INTO public.pagos_cxc
          (source_id, numero_factura, cliente_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (source_id) DO UPDATE SET
          numero_factura = EXCLUDED.numero_factura,
          cliente_nombre = EXCLUDED.cliente_nombre,
          fecha = EXCLUDED.fecha,
          monto = EXCLUDED.monto,
          tipo = EXCLUDED.tipo,
          metodo_pago = EXCLUDED.metodo_pago,
          referencia = EXCLUDED.referencia,
          notas = EXCLUDED.notas,
          cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
          cuenta_bancaria_nombre = EXCLUDED.cuenta_bancaria_nombre`,
        [
          sid,
          toNullableStr(doc.numeroFactura ?? doc.invoiceNumber),
          toNullableStr(doc.clienteNombre ?? doc.clientName),
          toTimestamp(doc.date ?? doc.fecha, true),
          toNum(doc.amount ?? doc.monto, 0),
          toStr(doc.type ?? doc.tipo, 'abono'),
          toStr(doc.paymentMethod ?? doc.metodoPago, 'Efectivo'),
          toNullableStr(doc.reference ?? doc.referencia),
          toNullableStr(doc.notes ?? doc.notas),
          toNullableStr(doc.bankAccountCodigo ?? doc.cuentaBancariaId),
          toNullableStr(doc.bankAccountName ?? doc.cuentaBancariaNombre),
        ]
      );
      return;
    }

    case 'cuentas_por_pagar': {
      const proveedorId = await resolveProveedorId(ex, doc.supplier, doc.proveedorId);
      const fechaEmision = toTimestamp(doc.fechaEmision, true)!;
      await ex.query(
        `INSERT INTO public.cuentas_por_pagar
          (source_id, numero_factura, proveedor_id, proveedor_nombre, proveedor_ruc, fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          numero_factura = EXCLUDED.numero_factura,
          proveedor_id = EXCLUDED.proveedor_id,
          proveedor_nombre = EXCLUDED.proveedor_nombre,
          proveedor_ruc = EXCLUDED.proveedor_ruc,
          fecha_vencimiento = EXCLUDED.fecha_vencimiento,
          monto_total = EXCLUDED.monto_total,
          monto_pagado = EXCLUDED.monto_pagado,
          saldo_pendiente = EXCLUDED.saldo_pendiente,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toNullableStr(doc.numeroFactura ?? doc.number),
          proveedorId,
          toStr(doc.proveedorNombre ?? doc.supplier?.name, 'Proveedor'),
          toNullableStr(doc.proveedorRuc ?? doc.supplier?.ruc),
          fechaEmision,
          toTimestamp(doc.fechaVencimiento, false) || fechaEmision,
          toNum(doc.montoTotal ?? doc.total, 0),
          toNum(doc.montoPagado, 0),
          toNum(doc.saldoPendiente, 0),
          toStr(doc.estado, 'PENDIENTE'),
        ]
      );
      return;
    }

    case 'pagos_cxp': {
      await ex.query(
        `INSERT INTO public.pagos_cxp
          (source_id, numero_factura, proveedor_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (source_id) DO UPDATE SET
          numero_factura = EXCLUDED.numero_factura,
          proveedor_nombre = EXCLUDED.proveedor_nombre,
          fecha = EXCLUDED.fecha,
          monto = EXCLUDED.monto,
          tipo = EXCLUDED.tipo,
          metodo_pago = EXCLUDED.metodo_pago,
          referencia = EXCLUDED.referencia,
          notas = EXCLUDED.notas,
          cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
          cuenta_bancaria_nombre = EXCLUDED.cuenta_bancaria_nombre`,
        [
          sid,
          toNullableStr(doc.numeroFactura ?? doc.purchaseNumber),
          toNullableStr(doc.proveedorNombre ?? doc.supplierName),
          toTimestamp(doc.date ?? doc.fecha, true),
          toNum(doc.amount ?? doc.monto, 0),
          toStr(doc.type ?? doc.tipo, 'abono'),
          toStr(doc.paymentMethod ?? doc.metodoPago, 'Efectivo'),
          toNullableStr(doc.reference ?? doc.referencia),
          toNullableStr(doc.notes ?? doc.notas),
          toNullableStr(doc.bankAccountCodigo ?? doc.cuentaBancariaId),
          toNullableStr(doc.bankAccountName ?? doc.cuentaBancariaNombre),
        ]
      );
      return;
    }

    case 'cajas': {
      const codigo = toStr(doc.codigo, sid);
      const existing = await ex.query(
        `SELECT id FROM public.cajas WHERE source_id = $1 OR LOWER(TRIM(codigo)) = LOWER(TRIM($2)) ORDER BY id ASC LIMIT 1`,
        [sid, codigo]
      );
      if (existing.rows?.[0]?.id) {
        await ex.query(
          `UPDATE public.cajas SET
            source_id = $1,
            codigo = $2,
            nombre = $3,
            cajero = $4,
            saldo_inicial = $5,
            saldo_actual = $6,
            estado = $7,
            updated_at = NOW()
           WHERE id = $8`,
          [
            sid,
            codigo,
            toStr(doc.nombre, 'Caja Principal'),
            toStr(doc.cajero, 'Cajero'),
            toNum(doc.saldoInicial, 0),
            toNum(doc.saldoActual, 0),
            toStr(doc.estado, 'ABIERTA'),
            existing.rows[0].id,
          ]
        );
      } else {
        await ex.query(
          `INSERT INTO public.cajas
            (source_id, codigo, nombre, cajero, saldo_inicial, saldo_actual, estado, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
           ON CONFLICT (source_id) DO UPDATE SET
            codigo = EXCLUDED.codigo,
            nombre = EXCLUDED.nombre,
            cajero = EXCLUDED.cajero,
            saldo_inicial = EXCLUDED.saldo_inicial,
            saldo_actual = EXCLUDED.saldo_actual,
            estado = EXCLUDED.estado,
            updated_at = NOW()`,
          [
            sid,
            codigo,
            toStr(doc.nombre, 'Caja Principal'),
            toStr(doc.cajero, 'Cajero'),
            toNum(doc.saldoInicial, 0),
            toNum(doc.saldoActual, 0),
            toStr(doc.estado, 'ABIERTA'),
          ]
        );
      }
      return;
    }

    case 'movimientosCaja':
    case 'movimientos_caja': {
      const cajaId = await resolveCajaId(ex, doc.cajaId);
      await ex.query(
        `INSERT INTO public.movimientos_caja
          (source_id, caja_id, caja_nombre, tipo, monto, concepto, modulo_origen, referencia_id, usuario, fecha)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (source_id) DO UPDATE SET
          caja_id = EXCLUDED.caja_id,
          caja_nombre = EXCLUDED.caja_nombre,
          tipo = EXCLUDED.tipo,
          monto = EXCLUDED.monto,
          concepto = EXCLUDED.concepto,
          modulo_origen = EXCLUDED.modulo_origen,
          referencia_id = EXCLUDED.referencia_id,
          usuario = EXCLUDED.usuario,
          fecha = EXCLUDED.fecha`,
        [
          sid,
          cajaId,
          toNullableStr(doc.cajaNombre),
          toStr(doc.tipo, 'INGRESO').toUpperCase(),
          toNum(doc.monto, 0),
          toStr(doc.concepto, 'Movimiento de caja'),
          toStr(doc.moduloOrigen, 'CAJA'),
          toNullableStr(doc.referenciaId ?? doc.referencia),
          toNullableStr(doc.usuario ?? doc.cajero),
          toTimestamp(doc.fecha, true),
        ]
      );
      return;
    }

    case 'arqueos_caja': {
      const cajaId = await resolveCajaId(ex, doc.cajaId);
      await ex.query(
        `INSERT INTO public.arqueos_caja
          (source_id, caja_id, caja_nombre, cajero, fecha, saldo_esperado, saldo_contado, diferencia, estado, observaciones, detalle_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (source_id) DO UPDATE SET
          caja_id = EXCLUDED.caja_id,
          caja_nombre = EXCLUDED.caja_nombre,
          cajero = EXCLUDED.cajero,
          fecha = EXCLUDED.fecha,
          saldo_esperado = EXCLUDED.saldo_esperado,
          saldo_contado = EXCLUDED.saldo_contado,
          diferencia = EXCLUDED.diferencia,
          estado = EXCLUDED.estado,
          observaciones = EXCLUDED.observaciones,
          detalle_json = EXCLUDED.detalle_json`,
        [
          sid,
          cajaId,
          toNullableStr(doc.cajaNombre),
          toNullableStr(doc.cajero ?? doc.usuario),
          toTimestamp(doc.fecha ?? doc.fechaCierre, true),
          toNum(doc.saldoEsperado ?? doc.saldoSistema, 0),
          toNum(doc.saldoContado ?? doc.montoFisico ?? doc.efectivoContado, 0),
          toNum(doc.diferencia, 0),
          toStr(doc.estado, 'CERRADO'),
          toNullableStr(doc.observaciones ?? doc.notas),
          toJsonSafe(doc),
        ]
      );
      return;
    }

    case 'cuentasBancarias': {
      const banco = toStr(doc.banco ?? doc.nombre, 'Banco');
      const numCta = toStr(doc.numeroCuenta ?? doc.numero_cuenta, '');
      const moneda = toStr(doc.moneda, 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
      const nombre = toStr(doc.nombre, numCta ? `${banco} — ${numCta} (${moneda})` : `${banco} (${moneda})`);
      const cuentaCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'cuentas_bancarias_codigo', sid, cuentaCodigo);
      await ex.query(
        `INSERT INTO public.cuentas_bancarias
          (source_id, codigo, banco, nombre, numero_cuenta, numero_cuenta_enc, tipo_cuenta, titular, moneda, saldo_inicial, saldo, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          banco = EXCLUDED.banco,
          nombre = EXCLUDED.nombre,
          numero_cuenta = EXCLUDED.numero_cuenta,
          numero_cuenta_enc = EXCLUDED.numero_cuenta_enc,
          tipo_cuenta = EXCLUDED.tipo_cuenta,
          titular = EXCLUDED.titular,
          moneda = EXCLUDED.moneda,
          saldo_inicial = EXCLUDED.saldo_inicial,
          saldo = EXCLUDED.saldo,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.codigo, sid),
          banco,
          nombre,
          toNullableStr(numCta),
          toStr(doc.numeroCuentaEnc ?? numCta, ''),
          toStr(doc.tipoCuenta, 'Cuenta Corriente'),
          toNullableStr(doc.titular),
          moneda,
          toNum(doc.saldoInicial ?? doc.saldo, 0),
          toNum(doc.saldo, 0),
          toStr(doc.estado, 'Activa'),
        ]
      );
      return;
    }

    case 'movimientosBancos': {
      const bcoId = await resolveCuentaBancariaId(
        ex,
        doc.cuentaBancariaId ?? doc.codigoCuenta,
        doc.nombreBanco ?? doc.banco
      );
      await ex.query(
        `INSERT INTO public.movimientos_banco
          (source_id, cuenta_bancaria_id, codigo_cuenta, banco_nombre, tipo, monto, moneda, concepto, referencia, beneficiario, modulo_origen, conciliado, fecha)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (source_id) DO UPDATE SET
          cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
          codigo_cuenta = EXCLUDED.codigo_cuenta,
          banco_nombre = EXCLUDED.banco_nombre,
          tipo = EXCLUDED.tipo,
          monto = EXCLUDED.monto,
          moneda = EXCLUDED.moneda,
          concepto = EXCLUDED.concepto,
          referencia = EXCLUDED.referencia,
          beneficiario = EXCLUDED.beneficiario,
          modulo_origen = EXCLUDED.modulo_origen,
          conciliado = EXCLUDED.conciliado,
          fecha = EXCLUDED.fecha`,
        [
          sid,
          bcoId,
          toNullableStr(doc.codigoCuenta ?? doc.cuentaBancariaId),
          toNullableStr(doc.nombreBanco ?? doc.banco),
          toStr(doc.tipo, 'DEPOSITO').toUpperCase(),
          toNum(doc.monto, 0),
          toStr(doc.moneda, 'NIO'),
          toStr(doc.concepto, 'Movimiento bancario'),
          toNullableStr(doc.referencia),
          toNullableStr(doc.beneficiario ?? doc.contrapartida),
          toNullableStr(doc.moduloOrigen),
          Boolean(doc.conciliado),
          toTimestamp(doc.fecha, true),
        ]
      );
      return;
    }

    case 'categorias_financieras': {
      const tipo = toStr(doc.tipo, 'EGRESO').toUpperCase();
      await ex.query(
        `INSERT INTO public.categorias_financieras
          (id, nombre, tipo, descripcion, es_sistema, activa)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO UPDATE SET
          nombre = EXCLUDED.nombre,
          tipo = EXCLUDED.tipo,
          descripcion = EXCLUDED.descripcion,
          es_sistema = EXCLUDED.es_sistema,
          activa = EXCLUDED.activa`,
        [
          sid,
          toStr(doc.nombre, 'Categoría'),
          ['INGRESO', 'EGRESO', 'TRANSFERENCIA'].includes(tipo) ? tipo : 'EGRESO',
          toNullableStr(doc.descripcion),
          Boolean(doc.esSistema ?? doc.es_sistema),
          doc.activa === undefined ? true : Boolean(doc.activa),
        ]
      );
      return;
    }

    case 'movimientos_financieros':
    case 'transacciones_financieras': {
      const fecha = toDateOnly(doc.fecha, true)!;
      const periodo = toStr(doc.periodo, fecha.slice(0, 7));
      const tipoNorm = toStr(doc.tipo, 'EGRESO').toUpperCase();
      const defaultCatId =
        tipoNorm === 'INGRESO'
          ? 'cat_ing_otros'
          : tipoNorm === 'TRANSFERENCIA'
          ? 'cat_trf_ajustes'
          : 'cat_egr_gastos_operativos';
      const catId = toStr(doc.categoriaId, defaultCatId);
      const catNombreFallback = toStr(doc.categoriaNombre, 'Movimiento');
      const catExists = await ex.query(`SELECT id, nombre FROM public.categorias_financieras WHERE id = $1 LIMIT 1`, [catId]);
      let resolvedCatId = catExists.rows?.[0]?.id;
      let resolvedCatName = toStr(doc.categoriaNombre, catExists.rows?.[0]?.nombre || catNombreFallback);
      if (!resolvedCatId) {
        await ex.query(
          `INSERT INTO public.categorias_financieras (id, nombre, tipo, descripcion, es_sistema, activa)
           VALUES ($1, $2, $3, $4, FALSE, TRUE)
           ON CONFLICT (id) DO NOTHING`,
          [
            catId,
            catNombreFallback,
            ['INGRESO', 'EGRESO', 'TRANSFERENCIA'].includes(tipoNorm) ? tipoNorm : 'EGRESO',
            'Categoría sincronizada desde Libro de Operaciones',
          ]
        );
        resolvedCatId = catId;
      }
      const moduloOrigen = toStr(doc.moduloOrigen, 'MANUAL');
      const moduloUpper = moduloOrigen.toUpperCase();
      const referenciaId = toNullableStr(doc.referenciaId ?? doc.referencia);
      const estadoMov = toStr(doc.estado, 'ACTIVO');

      // Anti-duplicación del Libro de Operaciones: si ya existe un movimiento ACTIVO para el mismo
      // (modulo_origen, referencia_id) con otro id (ej. escrito por el servidor y luego por sync cliente),
      // actualizar esa misma fila en lugar de insertar un duplicado.
      let targetMovId = sid;
      if (
        referenciaId &&
        moduloUpper !== 'MANUAL' &&
        moduloUpper !== 'OPERACION' &&
        estadoMov.toUpperCase() === 'ACTIVO'
      ) {
        const dupRes = await ex.query(
          `SELECT id FROM public.movimientos_financieros
           WHERE UPPER(TRIM(modulo_origen)) = $1
             AND TRIM(referencia_id) = $2
             AND UPPER(TRIM(COALESCE(estado, 'ACTIVO'))) = 'ACTIVO'
           ORDER BY updated_at DESC NULLS LAST, id ASC
           LIMIT 1`,
          [moduloUpper, referenciaId]
        );
        if (dupRes.rows?.[0]?.id) {
          targetMovId = String(dupRes.rows[0].id);
        }
      }

      const rawPartidas = Array.isArray(doc.partidas)
        ? doc.partidas
        : Array.isArray(doc.partidasJson)
        ? doc.partidasJson
        : null;
      const esTraslado =
        Boolean(doc.esTrasladoInterno ?? doc.es_traslado_interno) ||
        tipoNorm === 'TRANSFERENCIA' ||
        resolvedCatId === 'cat_trf_cuentas';

      await ex.query(
        `INSERT INTO public.movimientos_financieros
          (id, numero, fecha, periodo, tipo, categoria_id, categoria_nombre, concepto, monto, moneda, medio_pago, cuenta_bancaria_id, cuenta_bancaria_nombre, tercero_nombre, tercero_ruc, modulo_origen, referencia_id, estado, motivo_anulacion, fecha_anulacion, anulado_por, usuario, notas, partidas_json, es_traslado_interno, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,NOW())
         ON CONFLICT (id) DO UPDATE SET
          numero = EXCLUDED.numero,
          fecha = EXCLUDED.fecha,
          periodo = EXCLUDED.periodo,
          tipo = EXCLUDED.tipo,
          categoria_id = EXCLUDED.categoria_id,
          categoria_nombre = EXCLUDED.categoria_nombre,
          concepto = EXCLUDED.concepto,
          monto = EXCLUDED.monto,
          moneda = EXCLUDED.moneda,
          medio_pago = EXCLUDED.medio_pago,
          cuenta_bancaria_id = EXCLUDED.cuenta_bancaria_id,
          cuenta_bancaria_nombre = EXCLUDED.cuenta_bancaria_nombre,
          tercero_nombre = EXCLUDED.tercero_nombre,
          tercero_ruc = EXCLUDED.tercero_ruc,
          modulo_origen = EXCLUDED.modulo_origen,
          referencia_id = EXCLUDED.referencia_id,
          estado = EXCLUDED.estado,
          motivo_anulacion = EXCLUDED.motivo_anulacion,
          fecha_anulacion = EXCLUDED.fecha_anulacion,
          anulado_por = EXCLUDED.anulado_por,
          usuario = EXCLUDED.usuario,
          notas = EXCLUDED.notas,
          partidas_json = COALESCE(EXCLUDED.partidas_json, public.movimientos_financieros.partidas_json),
          es_traslado_interno = EXCLUDED.es_traslado_interno,
          updated_at = NOW()`,
        [
          targetMovId,
          toStr(doc.numero, `MOV-${targetMovId}`),
          fecha,
          periodo,
          ['INGRESO', 'EGRESO', 'TRANSFERENCIA', 'AJUSTE'].includes(tipoNorm) ? tipoNorm : 'EGRESO',
          resolvedCatId,
          resolvedCatName,
          toStr(doc.concepto ?? doc.descripcion, 'Operación financiera'),
          toNum(doc.monto, 0),
          toStr(doc.moneda, 'NIO'),
          toStr(doc.medioPago ?? doc.metodoPago, 'CAJA'),
          toNullableStr(doc.cuentaBancariaId),
          toNullableStr(doc.cuentaBancariaNombre),
          toNullableStr(doc.terceroNombre),
          toNullableStr(doc.terceroRuc),
          moduloOrigen,
          referenciaId,
          estadoMov,
          toNullableStr(doc.motivoAnulacion ?? doc.motivo_anulacion),
          toTimestamp(doc.fechaAnulacion ?? doc.fecha_anulacion, false),
          toNullableStr(doc.anuladoPor ?? doc.anulado_por),
          toStr(doc.usuario, 'SISTEMA'),
          toNullableStr(doc.notas),
          rawPartidas ? JSON.stringify(rawPartidas) : null,
          esTraslado,
        ]
      );
      return;
    }

    case 'departamentos': {
      const deptCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'departamentos_codigo', sid, deptCodigo);
      await ex.query(
        `INSERT INTO public.departamentos
          (source_id, codigo, nombre, responsable, descripcion, presupuesto_anual, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          nombre = EXCLUDED.nombre,
          responsable = EXCLUDED.responsable,
          descripcion = EXCLUDED.descripcion,
          presupuesto_anual = EXCLUDED.presupuesto_anual,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          deptCodigo,
          toStr(doc.nombre, 'Departamento'),
          toNullableStr(doc.responsable),
          toNullableStr(doc.descripcion),
          toNum(doc.presupuestoAnual, 0),
          toStr(doc.estado, 'Activo'),
        ]
      );
      return;
    }

    case 'puestos': {
      const puestoCodigo = toStr(doc.codigo, sid);
      await anchorNaturalKeyToSourceId(ex, 'puestos_codigo', sid, puestoCodigo);
      await ex.query(
        `INSERT INTO public.puestos
          (source_id, codigo, titulo, departamento, salario_min, salario_max, nivel_requerido, descripcion, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo = EXCLUDED.codigo,
          titulo = EXCLUDED.titulo,
          departamento = EXCLUDED.departamento,
          salario_min = EXCLUDED.salario_min,
          salario_max = EXCLUDED.salario_max,
          nivel_requerido = EXCLUDED.nivel_requerido,
          descripcion = EXCLUDED.descripcion,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.codigo, sid),
          toStr(doc.titulo ?? doc.nombre, 'Puesto'),
          toNullableStr(doc.departamento),
          toNum(doc.salarioMin, 0),
          toNum(doc.salarioMax, 0),
          toNullableStr(doc.nivelRequerido),
          toNullableStr(doc.descripcion),
          toStr(doc.estado, 'Activo'),
        ]
      );
      return;
    }

    case 'personal': {
      await ex.query(
        `INSERT INTO public.personal
          (source_id, codigo_empleado, dni_enc, nombres, apellidos, cargo, departamento, salario_base_enc, periodo_pago, fecha_ingreso, telefono, email, tipo_contrato, estado, cta_bancaria_enc, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          codigo_empleado = EXCLUDED.codigo_empleado,
          dni_enc = EXCLUDED.dni_enc,
          nombres = EXCLUDED.nombres,
          apellidos = EXCLUDED.apellidos,
          cargo = EXCLUDED.cargo,
          departamento = EXCLUDED.departamento,
          salario_base_enc = EXCLUDED.salario_base_enc,
          periodo_pago = EXCLUDED.periodo_pago,
          fecha_ingreso = EXCLUDED.fecha_ingreso,
          telefono = EXCLUDED.telefono,
          email = EXCLUDED.email,
          tipo_contrato = EXCLUDED.tipo_contrato,
          estado = EXCLUDED.estado,
          cta_bancaria_enc = EXCLUDED.cta_bancaria_enc,
          updated_at = NOW()`,
        [
          sid,
          toNullableStr(doc.codigoEmpleado),
          toStr(doc.dniEnc ?? doc.dni, 'N/A'),
          toStr(doc.nombres, 'Empleado'),
          toStr(doc.apellidos, ''),
          toStr(doc.cargo, 'Colaborador'),
          toStr(doc.departamento, 'Operaciones'),
          toStr(doc.salarioBaseEnc ?? doc.salarioBase, '0.00'),
          toStr(doc.periodoPago, 'Mensual'),
          toStr(doc.fechaIngreso, new Date().toISOString().slice(0, 10)),
          toNullableStr(doc.telefono),
          toNullableStr(doc.email),
          toNullableStr(doc.tipoContrato),
          toStr(doc.estado, 'Activo'),
          toNullableStr(doc.ctaBancariaEnc ?? doc.ctaBancaria),
        ]
      );
      return;
    }

    case 'planillas': {
      const planPeriodo = toStr(doc.periodo, new Date().toISOString().slice(0, 7));
      const planTipoPeriodo = toStr(doc.tipoPeriodo, 'MENSUAL');
      await ex.query(
        `UPDATE public.planillas
         SET source_id = $1
         WHERE id = (
           SELECT id FROM public.planillas
           WHERE TRIM(periodo) = TRIM($2)
             AND UPPER(TRIM(COALESCE(tipo_periodo, 'MENSUAL'))) = UPPER(TRIM($3))
             AND (source_id IS NULL OR source_id <> $1)
           ORDER BY id ASC
           LIMIT 1
         )
         AND NOT EXISTS (SELECT 1 FROM public.planillas WHERE source_id = $1)`,
        [sid, planPeriodo, planTipoPeriodo]
      );
      const res = await ex.query(
        `INSERT INTO public.planillas
          (source_id, periodo, tipo_periodo, fecha_proceso, total_remuneraciones, total_inss_laboral, total_inss_patronal, total_inatec, total_ir, total_deducciones, total_aportes, neto_pagar, origen_fondos, estado, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          periodo = EXCLUDED.periodo,
          tipo_periodo = EXCLUDED.tipo_periodo,
          fecha_proceso = EXCLUDED.fecha_proceso,
          total_remuneraciones = EXCLUDED.total_remuneraciones,
          total_inss_laboral = EXCLUDED.total_inss_laboral,
          total_inss_patronal = EXCLUDED.total_inss_patronal,
          total_inatec = EXCLUDED.total_inatec,
          total_ir = EXCLUDED.total_ir,
          total_deducciones = EXCLUDED.total_deducciones,
          total_aportes = EXCLUDED.total_aportes,
          neto_pagar = EXCLUDED.neto_pagar,
          origen_fondos = EXCLUDED.origen_fondos,
          estado = EXCLUDED.estado,
          updated_at = NOW()
         RETURNING id`,
        [
          sid,
          toStr(doc.periodo, new Date().toISOString().slice(0, 7)),
          toStr(doc.tipoPeriodo, 'MENSUAL'),
          toTimestamp(doc.fechaProceso, true),
          toNum(doc.totalRemuneraciones ?? doc.totalBruto, 0),
          toNum(doc.totalInssLaboral, 0),
          toNum(doc.totalInssPatronal, 0),
          toNum(doc.totalInatec, 0),
          toNum(doc.totalRetencionIR ?? doc.retencionIR ?? doc.irLaboral, 0),
          toNum(doc.totalDeducciones, 0),
          toNum(doc.totalAportes, 0),
          toNum(doc.netoPagar, 0),
          toNullableStr(doc.origenFondos),
          toStr(doc.estado, 'PROCESADO'),
        ]
      );
      const planillaDbId = Number(res.rows[0].id);
      const detalles: any[] = Array.isArray(doc.detalles) ? doc.detalles : [];
      if (detalles.length > 0) {
        await ex.query(`DELETE FROM public.detalle_planilla WHERE planilla_id = $1`, [planillaDbId]);
        for (const d of detalles) {
          const empId = await resolveEmpleadoId(ex, d?.empleadoId);
          await ex.query(
            `INSERT INTO public.detalle_planilla
              (planilla_id, empleado_id, empleado_nombre, cargo, departamento, salario_base, bonificaciones, inss_laboral, inss_patronal, inatec, impuesto_renta, otras_deducciones, neto)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              planillaDbId,
              empId,
              toStr(d?.empleadoNombre, 'Empleado'),
              toNullableStr(d?.cargo),
              toNullableStr(d?.departamento),
              toNum(d?.salarioBase, 0),
              toNum(d?.bonificaciones, 0),
              toNum(d?.inssLaboral, 0),
              toNum(d?.inssPatronal, 0),
              toNum(d?.inatec, 0),
              toNum(d?.impuestoRenta, 0),
              toNum(d?.otrasDeducciones, 0),
              toNum(d?.neto, 0),
            ]
          );
        }
      }
      return;
    }

    case 'asistencia': {
      const empId = await resolveEmpleadoId(ex, doc.empleadoId);
      await ex.query(
        `INSERT INTO public.asistencia
          (source_id, empleado_id, empleado_nombre, fecha, hora_entrada, hora_salida, estado, horas_extras, minutos_tardanza, observacion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (source_id) DO UPDATE SET
          empleado_id = EXCLUDED.empleado_id,
          empleado_nombre = EXCLUDED.empleado_nombre,
          fecha = EXCLUDED.fecha,
          hora_entrada = EXCLUDED.hora_entrada,
          hora_salida = EXCLUDED.hora_salida,
          estado = EXCLUDED.estado,
          horas_extras = EXCLUDED.horas_extras,
          minutos_tardanza = EXCLUDED.minutos_tardanza,
          observacion = EXCLUDED.observacion`,
        [
          sid,
          empId,
          toStr(doc.empleadoNombre, 'Empleado'),
          toDateOnly(doc.fecha, true),
          toNullableStr(doc.horaEntrada),
          toNullableStr(doc.horaSalida),
          toStr(doc.estado, 'Presente'),
          toNum(doc.horasExtras, 0),
          toInt(doc.minutosTardanza, 0),
          toNullableStr(doc.observacion),
        ]
      );
      return;
    }

    case 'vacaciones': {
      const empId = await resolveEmpleadoId(ex, doc.empleadoId);
      await ex.query(
        `INSERT INTO public.vacaciones
          (source_id, empleado_id, empleado_nombre, dias_solicitados, fecha_inicio, fecha_fin, fecha_retorno, estado, observacion, fecha_solicitud, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          empleado_id = EXCLUDED.empleado_id,
          empleado_nombre = EXCLUDED.empleado_nombre,
          dias_solicitados = EXCLUDED.dias_solicitados,
          fecha_inicio = EXCLUDED.fecha_inicio,
          fecha_fin = EXCLUDED.fecha_fin,
          fecha_retorno = EXCLUDED.fecha_retorno,
          estado = EXCLUDED.estado,
          observacion = EXCLUDED.observacion,
          updated_at = NOW()`,
        [
          sid,
          empId,
          toStr(doc.empleadoNombre, 'Empleado'),
          toNum(doc.diasSolicitados, 0),
          toDateOnly(doc.fechaInicio, false),
          toDateOnly(doc.fechaFin, false),
          toDateOnly(doc.fechaRetorno, false),
          toStr(doc.estado, 'Pendiente'),
          toNullableStr(doc.observacion),
          toTimestamp(doc.fechaSolicitud, true),
        ]
      );
      return;
    }

    case 'liquidaciones': {
      const empId = await resolveEmpleadoId(ex, doc.empleadoId);
      await ex.query(
        `INSERT INTO public.liquidaciones
          (source_id, empleado_id, empleado_nombre, cargo, departamento, fecha_ingreso, fecha_salida, motivo_salida, salario_mensual, indemnizacion, vacaciones_truncas, aguinaldo_trunco, monto_total, deducciones, monto_neto, origen_fondos, estado, fecha_calculo, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          empleado_id = EXCLUDED.empleado_id,
          empleado_nombre = EXCLUDED.empleado_nombre,
          cargo = EXCLUDED.cargo,
          departamento = EXCLUDED.departamento,
          fecha_ingreso = EXCLUDED.fecha_ingreso,
          fecha_salida = EXCLUDED.fecha_salida,
          motivo_salida = EXCLUDED.motivo_salida,
          salario_mensual = EXCLUDED.salario_mensual,
          indemnizacion = EXCLUDED.indemnizacion,
          vacaciones_truncas = EXCLUDED.vacaciones_truncas,
          aguinaldo_trunco = EXCLUDED.aguinaldo_trunco,
          monto_total = EXCLUDED.monto_total,
          deducciones = EXCLUDED.deducciones,
          monto_neto = EXCLUDED.monto_neto,
          origen_fondos = EXCLUDED.origen_fondos,
          estado = EXCLUDED.estado,
          updated_at = NOW()`,
        [
          sid,
          empId,
          toStr(doc.empleadoNombre, 'Empleado'),
          toNullableStr(doc.cargo),
          toNullableStr(doc.departamento),
          toNullableStr(doc.fechaIngreso),
          toNullableStr(doc.fechaSalida),
          toNullableStr(doc.motivoSalida),
          toNum(doc.salarioMensual, 0),
          toNum(doc.indemnizacion, 0),
          toNum(doc.vacacionesTruncas, 0),
          toNum(doc.aguinaldoTrunco, 0),
          toNum(doc.montoTotal, 0),
          toNum(doc.deducciones, 0),
          toNum(doc.montoNeto, 0),
          toNullableStr(doc.origenFondos),
          toStr(doc.estado, 'Borrador'),
          toTimestamp(doc.fechaCalculo, true),
        ]
      );
      return;
    }

    case 'aguinaldo': {
      const empId = await resolveEmpleadoId(ex, doc.empleadoId);
      await ex.query(
        `INSERT INTO public.aguinaldos
          (source_id, periodo_anio, empleado_id, empleado_nombre, fecha_ingreso, meses_trabajados, salario_promedio, monto_aguinaldo, origen_fondos, estado, fecha_pago, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          periodo_anio = EXCLUDED.periodo_anio,
          empleado_id = EXCLUDED.empleado_id,
          empleado_nombre = EXCLUDED.empleado_nombre,
          fecha_ingreso = EXCLUDED.fecha_ingreso,
          meses_trabajados = EXCLUDED.meses_trabajados,
          salario_promedio = EXCLUDED.salario_promedio,
          monto_aguinaldo = EXCLUDED.monto_aguinaldo,
          origen_fondos = EXCLUDED.origen_fondos,
          estado = EXCLUDED.estado,
          fecha_pago = EXCLUDED.fecha_pago,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.periodoAnio, String(new Date().getFullYear())),
          empId,
          toStr(doc.empleadoNombre, 'Empleado'),
          toNullableStr(doc.fechaIngreso),
          toNum(doc.mesesTrabajados, 0),
          toNum(doc.salarioPromedio, 0),
          toNum(doc.montoAguinaldo, 0),
          toNullableStr(doc.origenFondos),
          toStr(doc.estado, 'Calculado'),
          toTimestamp(doc.fechaPago, false),
        ]
      );
      return;
    }

    case 'retencionesFiscales':
    case 'retenciones_tributarias': {
      const numComp = toStr(doc.numeroComprobante ?? doc.comprobanteNumero, sid);
      const fecha = toTimestamp(doc.fecha, true)!;
      await ex.query(
        `INSERT INTO public.retenciones_fiscales
          (source_id, numero_comprobante, fecha, periodo, tipo, documento_referencia, proveedor_cliente, ruc_cedula, base_imponible, tipo_retencion, porcentaje, monto_retenido, concepto, notas, estado)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (numero_comprobante) DO UPDATE SET
          source_id = COALESCE(EXCLUDED.source_id, public.retenciones_fiscales.source_id),
          fecha = EXCLUDED.fecha,
          periodo = EXCLUDED.periodo,
          tipo = EXCLUDED.tipo,
          documento_referencia = EXCLUDED.documento_referencia,
          proveedor_cliente = EXCLUDED.proveedor_cliente,
          ruc_cedula = EXCLUDED.ruc_cedula,
          base_imponible = EXCLUDED.base_imponible,
          tipo_retencion = EXCLUDED.tipo_retencion,
          porcentaje = EXCLUDED.porcentaje,
          monto_retenido = EXCLUDED.monto_retenido,
          notas = EXCLUDED.notas,
          estado = EXCLUDED.estado`,
        [
          sid,
          numComp,
          fecha,
          toStr(doc.periodo, fecha.slice(0, 7)),
          toStr(doc.tipo ?? doc.tipoRetencion, 'COMPRA'),
          toNullableStr(doc.documentoReferencia ?? doc.compraNumero ?? doc.ventaNumero),
          toStr(doc.proveedorCliente ?? doc.proveedorNombre ?? doc.clienteNombre, 'Sujeto Retenido'),
          toNullableStr(doc.rucCedula ?? doc.proveedorRuc ?? doc.clienteRuc),
          toNum(doc.baseImponible ?? doc.subtotalBase, 0),
          toStr(doc.tipoRetencion, 'IR_2'),
          toNum(doc.porcentaje ?? (doc.alicuotaIr ? Number(doc.alicuotaIr) * 100 : 0), 0),
          toNum(doc.montoRetenido ?? doc.totalRetenido, 0),
          toNullableStr(doc.concepto),
          toNullableStr(doc.notas),
          toStr(doc.estado, 'EMITIDO'),
        ]
      );
      return;
    }

    case 'periodos_contables': {
      const periodo = toStr(doc.periodo);
      if (!/^\d{4}-\d{2}$/.test(periodo)) return;
      const [anio, mes] = periodo.split('-').map(Number);
      const rawSnapshot = doc.snapshotCierre ?? doc.snapshot_cierre ?? null;
      const snapshotJson =
        rawSnapshot && typeof rawSnapshot === 'object'
          ? JSON.stringify(rawSnapshot)
          : typeof rawSnapshot === 'string' && rawSnapshot.trim()
          ? rawSnapshot
          : null;
      await ex.query(
        `INSERT INTO public.periodos_contables
          (periodo, mes, anio, estado, fecha_cierre, cerrado_por, notas, creado_por, reabierto_por, motivo_reapertura, snapshot_cierre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
         ON CONFLICT (periodo) DO UPDATE SET
          estado = EXCLUDED.estado,
          fecha_cierre = COALESCE(EXCLUDED.fecha_cierre, public.periodos_contables.fecha_cierre),
          cerrado_por = COALESCE(EXCLUDED.cerrado_por, public.periodos_contables.cerrado_por),
          notas = COALESCE(EXCLUDED.notas, public.periodos_contables.notas),
          reabierto_por = COALESCE(EXCLUDED.reabierto_por, public.periodos_contables.reabierto_por),
          motivo_reapertura = COALESCE(EXCLUDED.motivo_reapertura, public.periodos_contables.motivo_reapertura),
          snapshot_cierre = COALESCE(EXCLUDED.snapshot_cierre, public.periodos_contables.snapshot_cierre)`,
        [
          periodo,
          mes,
          anio,
          toStr(doc.estado, 'ABIERTO').toUpperCase() === 'CERRADO' ? 'CERRADO' : 'ABIERTO',
          toTimestamp(doc.fechaCierre, false),
          toNullableStr(doc.cerradoPor),
          toNullableStr(doc.notas),
          toNullableStr(doc.creadoPor),
          toNullableStr(doc.reabiertoPor),
          toNullableStr(doc.motivoReapertura),
          snapshotJson,
        ]
      );
      return;
    }

    case 'logsAuditoria':
    case 'auditoria': {
      await ex.query(
        `INSERT INTO public.logs_auditoria
          (source_id, fecha, usuario, rol, accion, modulo, tabla, registro_id, detalle_json, ip_origen, prev_hash, hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)
         ON CONFLICT (source_id) DO NOTHING`,
        [
          sid,
          toTimestamp(doc.fecha, true),
          toStr(doc.usuario, 'SISTEMA'),
          toNullableStr(doc.rol),
          toStr(doc.accion, 'EVENTO'),
          toStr(doc.modulo, 'SISTEMA'),
          toStr(doc.tabla ?? doc.entidad, 'general'),
          toNullableStr(doc.registroId),
          toJsonSafe(doc.detalleJson ?? doc.detalle ?? doc),
          toStr(doc.ipOrigen, '127.0.0.1'),
          toNullableStr(doc.prevHash),
          toNullableStr(doc.hash),
        ]
      );
      return;
    }

    case 'parametros_generales':
    case 'configuracion':
    case 'pos_settings':
    case 'sistema_meta':
    case 'fcm_tokens':
    case 'push_history': {
      const clave = `${collection}:${sid}`;
      await ex.query(
        `INSERT INTO public.parametros_sistema
          (clave, categoria, valor_json, actualizado_por, updated_at)
         VALUES ($1,$2,$3::jsonb,$4,NOW())
         ON CONFLICT (clave) DO UPDATE SET
          categoria = EXCLUDED.categoria,
          valor_json = EXCLUDED.valor_json,
          actualizado_por = EXCLUDED.actualizado_por,
          updated_at = NOW()`,
        [
          clave,
          collection,
          toJsonSafe(doc) || '{}',
          toNullableStr(doc.actualizadoPor ?? doc._syncedBy),
        ]
      );
      return;
    }

    case 'respaldos_automaticos': {
      const rawJson = toJsonSafe(doc) || '{}';
      await ex.query(
        `INSERT INTO public.respaldos_automaticos
          (source_id, fecha, tipo, creado_por, tamano_bytes, contenido_json)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (source_id) DO UPDATE SET
          contenido_json = EXCLUDED.contenido_json,
          tamano_bytes = EXCLUDED.tamano_bytes`,
        [
          sid,
          toTimestamp(doc.createdAt ?? doc.fecha, true),
          toStr(doc.tipo ?? doc.trigger, 'AUTOMATICO'),
          toNullableStr(doc.createdBy ?? doc.creadoPor),
          Buffer.byteLength(rawJson, 'utf8'),
          rawJson,
        ]
      );
      return;
    }

    case 'siro_collections': {
      await ex.query(
        `INSERT INTO public.siro_collections
          (source_id, name, slug, description, cover_image, category, display_order, is_active, product_ids_json, visual_config_json, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          name = EXCLUDED.name,
          slug = EXCLUDED.slug,
          description = EXCLUDED.description,
          cover_image = EXCLUDED.cover_image,
          category = EXCLUDED.category,
          display_order = EXCLUDED.display_order,
          is_active = EXCLUDED.is_active,
          product_ids_json = EXCLUDED.product_ids_json,
          visual_config_json = EXCLUDED.visual_config_json,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.name, 'Colección'),
          toStr(doc.slug, sid),
          toStr(doc.description, ''),
          toNullableStr(doc.coverImage),
          toNullableStr(doc.category),
          toInt(doc.displayOrder, 0),
          doc.isActive === undefined ? true : Boolean(doc.isActive),
          JSON.stringify(Array.isArray(doc.productIds) ? doc.productIds : []),
          toJsonSafe(doc.visualConfig || {}),
        ]
      );
      return;
    }

    case 'siro_attributes': {
      await ex.query(
        `INSERT INTO public.siro_attributes
          (source_id, name, key, field_type, required, options_json, display_order, is_active, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          name = EXCLUDED.name,
          key = EXCLUDED.key,
          field_type = EXCLUDED.field_type,
          required = EXCLUDED.required,
          options_json = EXCLUDED.options_json,
          display_order = EXCLUDED.display_order,
          is_active = EXCLUDED.is_active,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.name, 'Atributo'),
          toStr(doc.key, sid),
          toStr(doc.fieldType, 'texto'),
          Boolean(doc.required),
          JSON.stringify(Array.isArray(doc.options) ? doc.options : []),
          toInt(doc.displayOrder, 0),
          doc.isActive === undefined ? true : Boolean(doc.isActive),
        ]
      );
      return;
    }

    case 'siro_categories': {
      await ex.query(
        `INSERT INTO public.siro_categories
          (source_id, name, slug, description, display_order, is_active, parent_id, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          name = EXCLUDED.name,
          slug = EXCLUDED.slug,
          description = EXCLUDED.description,
          display_order = EXCLUDED.display_order,
          is_active = EXCLUDED.is_active,
          parent_id = EXCLUDED.parent_id,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.name, 'Categoría'),
          toStr(doc.slug, sid),
          toNullableStr(doc.description),
          toInt(doc.displayOrder, 0),
          doc.isActive === undefined ? true : Boolean(doc.isActive),
          toNullableStr(doc.parentId),
        ]
      );
      return;
    }

    case 'siro_club_prizes': {
      await ex.query(
        `INSERT INTO public.siro_club_prizes
          (source_id, name, description, prize_type, discount_percent, image_or_icon, probability, available_qty, claimed_qty, status, starts_at, ends_at, display_order, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
         ON CONFLICT (source_id) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          prize_type = EXCLUDED.prize_type,
          discount_percent = EXCLUDED.discount_percent,
          image_or_icon = EXCLUDED.image_or_icon,
          probability = EXCLUDED.probability,
          available_qty = EXCLUDED.available_qty,
          claimed_qty = EXCLUDED.claimed_qty,
          status = EXCLUDED.status,
          starts_at = EXCLUDED.starts_at,
          ends_at = EXCLUDED.ends_at,
          display_order = EXCLUDED.display_order,
          updated_at = NOW()`,
        [
          sid,
          toStr(doc.name, 'Premio'),
          toNullableStr(doc.description),
          toStr(doc.prizeType, 'descuento_porcentaje'),
          toNum(doc.discountPercent, 0),
          toNullableStr(doc.imageOrIcon),
          toNum(doc.probability, 0),
          toInt(doc.availableQty, 0),
          toInt(doc.claimedQty, 0),
          toStr(doc.status, 'ACTIVO'),
          toTimestamp(doc.startsAt, false),
          toTimestamp(doc.endsAt, false),
          toInt(doc.displayOrder, 0),
        ]
      );
      return;
    }

    case 'siro_club_codes': {
      await ex.query(
        `INSERT INTO public.siro_club_codes
          (source_id, code, status, batch_id, prize_id, prize_name, prize_type, discount_percent, discount_amount, issued_at, expires_at, claimed_at, redeemed_at, order_ref, channel, notes, created_by, history_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
         ON CONFLICT (source_id) DO UPDATE SET
          code = EXCLUDED.code,
          status = EXCLUDED.status,
          batch_id = EXCLUDED.batch_id,
          prize_id = EXCLUDED.prize_id,
          prize_name = EXCLUDED.prize_name,
          prize_type = EXCLUDED.prize_type,
          discount_percent = EXCLUDED.discount_percent,
          discount_amount = EXCLUDED.discount_amount,
          expires_at = EXCLUDED.expires_at,
          claimed_at = EXCLUDED.claimed_at,
          redeemed_at = EXCLUDED.redeemed_at,
          order_ref = EXCLUDED.order_ref,
          channel = EXCLUDED.channel,
          notes = EXCLUDED.notes,
          history_json = EXCLUDED.history_json`,
        [
          sid,
          toStr(doc.code, sid),
          toStr(doc.status, 'DISPONIBLE'),
          toNullableStr(doc.batchId),
          toNullableStr(doc.prizeId),
          toNullableStr(doc.prizeName),
          toNullableStr(doc.prizeType),
          toNum(doc.discountPercent, 0),
          toNum(doc.discountAmount, 0),
          toTimestamp(doc.issuedAt, true),
          toTimestamp(doc.expiresAt, false),
          toTimestamp(doc.claimedAt, false),
          toTimestamp(doc.redeemedAt, false),
          toNullableStr(doc.orderRef),
          toNullableStr(doc.channel),
          toNullableStr(doc.notes),
          toNullableStr(doc.createdBy),
          JSON.stringify(Array.isArray(doc.history) ? doc.history : []),
        ]
      );
      return;
    }

    case 'siro_club_probability_versions': {
      await ex.query(
        `INSERT INTO public.siro_club_probability_versions
          (source_id, version_number, label, total_probability, snapshot_json, created_by, notes, created_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)
         ON CONFLICT (source_id) DO UPDATE SET
          version_number = EXCLUDED.version_number,
          label = EXCLUDED.label,
          total_probability = EXCLUDED.total_probability,
          snapshot_json = EXCLUDED.snapshot_json,
          notes = EXCLUDED.notes`,
        [
          sid,
          toInt(doc.versionNumber, 1),
          toStr(doc.label, 'Versión'),
          toNum(doc.totalProbability, 100),
          JSON.stringify(Array.isArray(doc.snapshot) ? doc.snapshot : []),
          toStr(doc.createdBy, 'SISTEMA'),
          toNullableStr(doc.notes),
          toTimestamp(doc.createdAt, true),
        ]
      );
      return;
    }

    case 'siro_club_activations': {
      await ex.query(
        `INSERT INTO public.siro_club_activations
          (source_id, code_id, code, action, prize_id, prize_name, discount_percent, order_ref, ip_address, actor, details, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (source_id) DO NOTHING`,
        [
          sid,
          toStr(doc.codeId, sid),
          toStr(doc.code, ''),
          toStr(doc.action, 'VALIDADO'),
          toNullableStr(doc.prizeId),
          toNullableStr(doc.prizeName),
          doc.discountPercent !== undefined ? toNum(doc.discountPercent, 0) : null,
          toNullableStr(doc.orderRef),
          toNullableStr(doc.ipAddress),
          toNullableStr(doc.actor),
          toNullableStr(doc.details),
          toTimestamp(doc.createdAt, true),
        ]
      );
      return;
    }

    default:
      return;
  }
}

const COLLECTION_DELETE_TABLE: Record<string, { table: string; column: string; keyPrefix?: string; hasNumericId?: boolean }> = {
  clientes: { table: 'clientes', column: 'source_id', hasNumericId: true },
  proveedores: { table: 'proveedores', column: 'source_id', hasNumericId: true },
  bodegas: { table: 'bodegas', column: 'source_id', hasNumericId: true },
  productos: { table: 'productos', column: 'source_id', hasNumericId: true },
  items: { table: 'productos', column: 'source_id', hasNumericId: true },
  movimientos_inventario: { table: 'movimientos_inventario', column: 'source_id', hasNumericId: true },
  inventario_movimientos: { table: 'movimientos_inventario', column: 'source_id', hasNumericId: true },
  kardex_movimientos: { table: 'movimientos_inventario', column: 'source_id', hasNumericId: true },
  ajustes_inventario: { table: 'ajustes_inventario', column: 'source_id', hasNumericId: true },
  inventario_ajustes: { table: 'ajustes_inventario', column: 'source_id', hasNumericId: true },
  ventas: { table: 'ventas', column: 'source_id', hasNumericId: true },
  compras: { table: 'compras', column: 'source_id', hasNumericId: true },
  ordenes_compra: { table: 'ordenes_compra', column: 'source_id', hasNumericId: true },
  notas_credito_debito: { table: 'notas_credito_debito', column: 'source_id', hasNumericId: true },
  gastos: { table: 'gastos', column: 'source_id', hasNumericId: true },
  centros_costos: { table: 'centros_costos', column: 'source_id', hasNumericId: true },
  categorias_gastos: { table: 'categorias_gastos', column: 'source_id', hasNumericId: true },
  tipos_documento_gastos: { table: 'tipos_documento_gastos', column: 'source_id', hasNumericId: true },
  cuentas_por_cobrar: { table: 'cuentas_por_cobrar', column: 'source_id', hasNumericId: true },
  pagos_cxc: { table: 'pagos_cxc', column: 'source_id', hasNumericId: true },
  cuentas_por_pagar: { table: 'cuentas_por_pagar', column: 'source_id', hasNumericId: true },
  pagos_cxp: { table: 'pagos_cxp', column: 'source_id', hasNumericId: true },
  cajas: { table: 'cajas', column: 'source_id', hasNumericId: true },
  movimientosCaja: { table: 'movimientos_caja', column: 'source_id', hasNumericId: true },
  movimientos_caja: { table: 'movimientos_caja', column: 'source_id', hasNumericId: true },
  arqueos_caja: { table: 'arqueos_caja', column: 'source_id', hasNumericId: true },
  cuentasBancarias: { table: 'cuentas_bancarias', column: 'source_id', hasNumericId: true },
  movimientosBancos: { table: 'movimientos_banco', column: 'source_id', hasNumericId: true },
  categorias_financieras: { table: 'categorias_financieras', column: 'id' },
  movimientos_financieros: { table: 'movimientos_financieros', column: 'id' },
  transacciones_financieras: { table: 'movimientos_financieros', column: 'id' },
  departamentos: { table: 'departamentos', column: 'source_id', hasNumericId: true },
  puestos: { table: 'puestos', column: 'source_id', hasNumericId: true },
  personal: { table: 'personal', column: 'source_id', hasNumericId: true },
  planillas: { table: 'planillas', column: 'source_id', hasNumericId: true },
  asistencia: { table: 'asistencia', column: 'source_id', hasNumericId: true },
  vacaciones: { table: 'vacaciones', column: 'source_id', hasNumericId: true },
  liquidaciones: { table: 'liquidaciones', column: 'source_id', hasNumericId: true },
  aguinaldo: { table: 'aguinaldos', column: 'source_id', hasNumericId: true },
  retencionesFiscales: { table: 'retenciones_fiscales', column: 'source_id', hasNumericId: true },
  retenciones_tributarias: { table: 'retenciones_fiscales', column: 'source_id', hasNumericId: true },
  periodos_contables: { table: 'periodos_contables', column: 'periodo', hasNumericId: true },
  logsAuditoria: { table: 'logs_auditoria', column: 'source_id', hasNumericId: true },
  auditoria: { table: 'logs_auditoria', column: 'source_id', hasNumericId: true },
  respaldos_automaticos: { table: 'respaldos_automaticos', column: 'source_id', hasNumericId: true },
  parametros_generales: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'parametros_generales:' },
  configuracion: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'configuracion:' },
  pos_settings: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'pos_settings:' },
  sistema_meta: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'sistema_meta:' },
  fcm_tokens: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'fcm_tokens:' },
  push_history: { table: 'parametros_sistema', column: 'clave', keyPrefix: 'push_history:' },
  siro_collections: { table: 'siro_collections', column: 'source_id', hasNumericId: true },
  siro_attributes: { table: 'siro_attributes', column: 'source_id', hasNumericId: true },
  siro_categories: { table: 'siro_categories', column: 'source_id', hasNumericId: true },
  siro_club_prizes: { table: 'siro_club_prizes', column: 'source_id', hasNumericId: true },
  siro_club_codes: { table: 'siro_club_codes', column: 'source_id', hasNumericId: true },
  siro_club_probability_versions: { table: 'siro_club_probability_versions', column: 'source_id', hasNumericId: true },
  siro_club_activations: { table: 'siro_club_activations', column: 'source_id', hasNumericId: true },
};

export async function deleteDocumentFromRelationalTable(
  ex: PgExecutorLike,
  collection: string,
  docId: string
): Promise<void> {
  const mapping = COLLECTION_DELETE_TABLE[collection];
  if (!mapping) return;
  const cleanId = String(docId || '').trim();
  const key = mapping.keyPrefix ? `${mapping.keyPrefix}${cleanId}` : cleanId;
  if (collection === 'productos' || collection === 'items') {
    const deleteProductSql = `DELETE FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1`;
    try {
      await ex.query(deleteProductSql, [key]);
      return;
    } catch (err: any) {
      if (String(err?.code || '') !== '23503') {
        throw err;
      }
      // Si alguna BD legada no definió ON DELETE SET NULL en las FK de producto_id,
      // desvincular las referencias numéricas preservando producto_codigo/producto_nombre y reintentar.
      const idRes = await ex.query(
        `SELECT id FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1`,
        [key]
      );
      const numericIds = (idRes.rows || [])
        .map((r: any) => Number(r.id))
        .filter((n: number) => Number.isFinite(n));
      if (numericIds.length > 0) {
        const refTables = [
          'movimientos_inventario',
          'ajustes_inventario',
          'detalle_ventas',
          'detalle_compras',
        ];
        for (const refTable of refTables) {
          try {
            await ex.query(
              `UPDATE public.${refTable} SET producto_id = NULL WHERE producto_id = ANY($1::int[])`,
              [numericIds]
            );
          } catch {
            // Ignorar si la tabla o columna no existe en un esquema antiguo
          }
        }
      }
      await ex.query(deleteProductSql, [key]);
      return;
    }
  }
  if (mapping.hasNumericId) {
    if (collection === 'periodos_contables') {
      const periodoCode = cleanId.replace(/^per_/, '');
      await ex.query(
        `DELETE FROM public.periodos_contables WHERE periodo = $1 OR periodo = $2 OR id::text = $1`,
        [cleanId, periodoCode]
      );
    } else {
      await ex.query(
        `DELETE FROM public.${mapping.table} WHERE ${mapping.column} = $1 OR id::text = $1`,
        [key]
      );
    }
  } else {
    await ex.query(`DELETE FROM public.${mapping.table} WHERE ${mapping.column} = $1`, [key]);
  }
  if (collection === 'ventas') {
    await ex.query(`DELETE FROM public.cuentas_por_cobrar WHERE source_id = $1`, [`cxc_venta_${cleanId}`]);
  } else if (collection === 'compras') {
    await ex.query(`DELETE FROM public.cuentas_por_pagar WHERE source_id = $1`, [`cxp_compra_${cleanId}`]);
  }
}

/**
 * Orden topológico para poblar primero tablas padre (catálogos) y luego movimientos/transacciones.
 */
const BACKFILL_ORDER = [
  'parametros_generales',
  'configuracion',
  'pos_settings',
  'periodos_contables',
  'categorias_financieras',
  'bodegas',
  'departamentos',
  'puestos',
  'centros_costos',
  'categorias_gastos',
  'tipos_documento_gastos',
  'clientes',
  'proveedores',
  'productos',
  'items',
  'cajas',
  'cuentasBancarias',
  'personal',
  'ordenes_compra',
  'ventas',
  'compras',
  'notas_credito_debito',
  'gastos',
  'cuentas_por_cobrar',
  'pagos_cxc',
  'cuentas_por_pagar',
  'pagos_cxp',
  'movimientos_inventario',
  'inventario_movimientos',
  'kardex_movimientos',
  'ajustes_inventario',
  'inventario_ajustes',
  'movimientosCaja',
  'movimientos_caja',
  'arqueos_caja',
  'movimientosBancos',
  'movimientos_financieros',
  'transacciones_financieras',
  'planillas',
  'asistencia',
  'vacaciones',
  'liquidaciones',
  'aguinaldo',
  'retencionesFiscales',
  'retenciones_tributarias',
  'respaldos_automaticos',
  'logsAuditoria',
  'siro_categories',
  'siro_attributes',
  'siro_collections',
  'siro_club_prizes',
  'siro_club_probability_versions',
  'siro_club_codes',
  'siro_club_activations',
];

/**
 * Migra todos los registros existentes en `app_documents` hacia sus tablas relacionales
 * individuales de forma 100% segura (cada fila corre en su propio SAVEPOINT).
 */
export async function backfillAllDocumentsToRelationalTables(ex: PgExecutorLike): Promise<{
  synced: number;
  skipped: number;
}> {
  try {
    const existsRes = await ex.query(`SELECT to_regclass('public.app_documents') AS reg`);
    if (!existsRes.rows?.[0]?.reg) {
      return { synced: 0, skipped: 0 };
    }
  } catch {
    return { synced: 0, skipped: 0 };
  }

  const { rows } = await ex.query(
    `SELECT collection, doc_id, data
     FROM public.app_documents
     ORDER BY updated_at ASC, doc_id ASC`
  );

  if (!rows || rows.length === 0) {
    return { synced: 0, skipped: 0 };
  }

  const orderIndex = new Map<string, number>();
  BACKFILL_ORDER.forEach((col, i) => orderIndex.set(col, i));

  const sorted = [...rows].sort((a: any, b: any) => {
    const ia = orderIndex.has(a.collection) ? orderIndex.get(a.collection)! : 999;
    const ib = orderIndex.has(b.collection) ? orderIndex.get(b.collection)! : 999;
    return ia - ib;
  });

  let synced = 0;
  let skipped = 0;

  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const spName = `sp_backfill_${i}`;
    try {
      const payload = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      await ex.query(`SAVEPOINT ${spName}`);
      await syncDocumentToRelationalTable(ex, String(row.collection), String(row.doc_id), payload);
      await ex.query(`RELEASE SAVEPOINT ${spName}`);
      synced++;
    } catch (err: any) {
      await ex.query(`ROLLBACK TO SAVEPOINT ${spName}`).catch(() => {});
      await ex.query(`RELEASE SAVEPOINT ${spName}`).catch(() => {});
      skipped++;
      console.warn(
        `[RelationalSync Backfill] Omitido ${row.collection}/${row.doc_id}:`,
        err?.message || err
      );
    }
  }

  return { synced, skipped };
}
