import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import type { Pool } from 'pg';
import {
  requireAuth,
  requireRoleOrFunction,
  type AuthRequest,
} from '../middleware/auth';
import {
  pickAllowedFields,
  PRODUCT_ALLOWED_KEYS,
  PRODUCT_SHEET_ALLOWED_KEYS,
  safeServerErrorMessage,
  sanitizeInputValueDeep,
} from '../lib/serverSanitizers';
import { sanitizePlainText } from '../utils/sanitizeExport';
import {
  broadcastSiroEvent,
  getRealtimeStats,
  type SiroRealtimeDomain,
} from '../services/realtimeHub';
import {
  detectAllowedPngOrJpegMime,
  isValidSiroMediaId,
  loadSiroBinaryMedia,
  saveSiroBinaryMedia,
  SIRO_MEDIA_MAX_BYTES,
} from '../services/siroMediaService';
import {
  computeEffectiveCodeStatus,
  computeSiroClubStats,
  deleteClubCodeBatch,
  executeAtomicRedeem,
  executeAtomicSpin,
  exportCodesToCsv,
  generateClubCodes,
  issueClubCodeForSale,
  normalizeSiroCode,
  restoreProbabilityVersion,
  validateAndSaveProbabilities,
  validateClubCode,
  type SiroClubStoreAdapter,
} from '../services/siroClubService';
import {
  cancelWebOrder,
  confirmWebOrder,
  createAtomicWebOrder,
  listWebOrders,
  previewWebOrder,
} from '../services/siroOrderService';
import { sendWebOrderPushAlert } from '../services/fcmPushService';
import type {
  Bodega,
  Invoice,
  InventoryAdjustment,
  InventoryMovement,
  Product,
  SiroAttribute,
  SiroCategory,
  SiroClubCode,
  SiroClubPrize,
  SiroCollection,
} from '../types';

export interface SiroRouterDeps {
  getCollectionData: (colName: string) => Promise<any[]>;
  setDocResilient: (colName: string, docId: string, data: any, merge?: boolean) => Promise<any>;
  deleteDocResilient: (colName: string, docId: string) => Promise<void>;
  getDocResilient: (colName: string, docId: string) => Promise<any | null>;
  getPool: () => Pool | null;
  recordAudit: (evt: {
    usuario: string;
    rol?: string;
    accion: string;
    modulo: string;
    tabla: string;
    registroId?: string;
    detalle?: Record<string, any>;
    ip?: string;
  }) => Promise<void>;
}

const VALID_ATTR_TYPES = new Set([
  'texto',
  'numero',
  'precio',
  'imagen',
  'seleccion_unica',
  'seleccion_multiple',
  'fecha',
  'descripcion',
]);

// Local inventory lock to prevent negative-stock races in non-Postgres dev mode
let localInvMutex: Promise<void> = Promise.resolve();
function withInventoryLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = localInvMutex;
  let release!: () => void;
  localInvMutex = new Promise<void>((res) => {
    release = res;
  });
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}

function slugify(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function checkCatalogApiKey(req: Request, res: Response): boolean {
  const configuredKey = String(process.env.SIRO_CATALOG_API_KEY || '').trim();
  if (!configuredKey) return true; // Public catalog mode if no API key configured
  const headerKey = String(
    req.headers['x-api-key'] ||
      (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7)
        : '')
  ).trim();
  if (!headerKey) {
    res.status(401).json({ error: 'Falta cabecera X-API-Key para acceder a la API del Catálogo Digital SIRO.' });
    return false;
  }
  const a = Buffer.from(configuredKey, 'utf8');
  const b = Buffer.from(headerKey, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'API Key del Catálogo Digital inválida.' });
    return false;
  }
  return true;
}

function emitRealtime(domain: SiroRealtimeDomain, action: string, id?: string, actor?: string, summary?: string): void {
  broadcastSiroEvent({ domain, action, id, actor, summary });
}

function resolveEffectiveCatalogStatus(p: Product): 'borrador' | 'publicado' | 'archivado' {
  const rawCat = String(p.catalogStatus || '').trim().toLowerCase();
  if (rawCat === 'borrador' || rawCat === 'publicado' || rawCat === 'archivado') {
    return rawCat;
  }
  const rawProd = String(p.productStatus || '').trim().toLowerCase();
  if (rawProd === 'borrador') return 'borrador';
  if (rawProd === 'archivado') return 'archivado';
  return 'publicado';
}

function sanitizeStringList(input: unknown, maxItems = 30, maxLen = 80): string[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
    ? input.split(',')
    : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const cleaned = sanitizePlainText(String(raw || ''), maxLen).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function parseSizeMl(size?: string, sizeMl?: unknown): number | undefined {
  if (sizeMl !== undefined && sizeMl !== null && sizeMl !== '') {
    const n = Number(sizeMl);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  if (typeof size === 'string') {
    const m = /(\d+(?:\.\d+)?)\s*(?:ml|cc|onz|oz)?/i.exec(size);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return Math.round(n);
    }
  }
  return undefined;
}

function normalizeProductStatusLower(status?: string): string {
  return String(status || '').trim().toLowerCase();
}

function collectionMatchesProduct(p: Product, col: SiroCollection): boolean {
  const pidLower = String(p.id || '').trim().toLowerCase();
  const codeLower = String(p.code || '').trim().toLowerCase();
  const colIdLower = String(col.id || '').trim().toLowerCase();
  const colNameLower = String(col.name || '').trim().toLowerCase();
  const colSlugLower = String(col.slug || '').trim().toLowerCase();

  if (Array.isArray(col.productIds)) {
    return col.productIds.some((raw) => {
      const token = String(raw || '').trim().toLowerCase();
      return Boolean(token && (token === pidLower || (codeLower && token === codeLower)));
    });
  }
  return false;
}

function resolveProductCollections(
  p: Product,
  collectionsList: SiroCollection[]
): { collectionIds: string[]; collectionNames: string[] } {
  const idSet = new Set<string>();
  const nameSet = new Set<string>();

  for (const col of collectionsList) {
    if (collectionMatchesProduct(p, col)) {
      idSet.add(col.id);
      nameSet.add(col.name);
    }
  }

  return {
    collectionIds: Array.from(idSet),
    collectionNames: Array.from(nameSet),
  };
}

function formatCatalogPublicProduct(p: Product, collectionsList: SiroCollection[]) {
  const resolved = resolveProductCollections(p, collectionsList);
  const categories = sanitizeStringList(
    [p.category, ...(Array.isArray(p.categories) ? p.categories : [])],
    12,
    80
  );
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    brand: p.brand || 'SIRO',
    description: p.description || '',
    price: Number(p.price || 0),
    stock: Math.max(0, Number(p.stock || 0)),
    available: Number(p.stock || 0) > 0,
    category: p.category,
    categories,
    collection: resolved.collectionNames[0] || null,
    collections: resolved.collectionNames,
    collectionIds: resolved.collectionIds,
    gender: p.gender || null,
    concentration: p.concentration || null,
    size: p.size || (p.sizeMl ? `${p.sizeMl} ml` : null),
    sizeMl: parseSizeMl(p.size, p.sizeMl) ?? null,
    olfactoryFamily: p.olfactoryFamily || null,
    topNotes: p.topNotes || null,
    heartNotes: p.heartNotes || null,
    baseNotes: p.baseNotes || null,
    mainAccords: Array.isArray(p.mainAccords) ? p.mainAccords : [],
    recommendedSeason: Array.isArray(p.recommendedSeason) ? p.recommendedSeason : [],
    usageOccasion: Array.isArray(p.usageOccasion) ? p.usageOccasion : [],
    tags: Array.isArray(p.tags) ? p.tags : [],
    mainImage: p.mainImage || null,
    galleryImages: Array.isArray(p.galleryImages) ? p.galleryImages : [],
    catalogStatus: resolveEffectiveCatalogStatus(p),
    customAttributes: p.customAttributes || {},
  };
}

export function createSiroRouter(deps: SiroRouterDeps): Router {
  const router = Router();
  const storeAdapter: SiroClubStoreAdapter = {
    getCollection: deps.getCollectionData,
    setDoc: deps.setDocResilient,
    getDoc: deps.getDocResilient,
    deleteDoc: deps.deleteDocResilient,
    getPool: deps.getPool,
  };

  // ===========================================================================
  // 1. REALTIME STATUS
  // ===========================================================================
  router.get('/siro/realtime/status', requireAuth, (_req: AuthRequest, res) => {
    res.json({
      wsPath: '/ws',
      ...getRealtimeStats(),
    });
  });

  // ===========================================================================
  // 2. PRODUCTOS PERFUMERÍA (CRUD + DUPLICAR + ARCHIVAR + IMÁGENES)
  // ===========================================================================
  const syncProductCollections = async (
    productId: string,
    cleanBody: Record<string, any>,
    allowed: Record<string, any>,
    existingCollections: SiroCollection[],
    nowIso: string,
    productCode?: string
  ): Promise<{ collectionIds: string[]; collectionNames: string[]; changed: boolean }> => {
    const requestedColRefs: string[] = Array.isArray(cleanBody.collectionIds)
      ? cleanBody.collectionIds.map((x: any) => String(x || '').trim()).filter(Boolean)
      : Array.isArray(allowed.collections)
      ? allowed.collections.map((x: any) => String(x || '').trim()).filter(Boolean)
      : [];

    const refLowerSet = new Set(requestedColRefs.map((r) => r.toLowerCase()));
    if (typeof allowed.collection === 'string' && allowed.collection.trim()) {
      refLowerSet.add(allowed.collection.trim().toLowerCase());
    }

    const pidLower = String(productId || '').trim().toLowerCase();
    const codeLower = String(productCode || '').trim().toLowerCase();
    const isProductToken = (raw: string): boolean => {
      const t = String(raw || '').trim().toLowerCase();
      return Boolean(t && (t === pidLower || (codeLower && t === codeLower)));
    };

    const matchedColIds = new Set<string>();
    const syncedCollectionIds: string[] = [];
    const syncedCollectionNames: string[] = [];
    let changed = false;

    for (const col of existingCollections) {
      const matches =
        refLowerSet.has(col.id.toLowerCase()) ||
        refLowerSet.has(col.name.trim().toLowerCase()) ||
        refLowerSet.has(String(col.slug || '').trim().toLowerCase());
      const prevIds = Array.isArray(col.productIds)
        ? col.productIds.map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const currentlyMember = prevIds.some((pid) => isProductToken(pid));
      const hasCanonicalExact = prevIds.includes(productId);

      if (matches) {
        matchedColIds.add(col.id);
        syncedCollectionIds.push(col.id);
        syncedCollectionNames.push(col.name);
        if (!currentlyMember || !hasCanonicalExact) {
          const nextIds = Array.from(
            new Set([...prevIds.filter((pid) => !isProductToken(pid)), productId])
          );
          changed = true;
          await deps.setDocResilient(
            'siro_collections',
            col.id,
            { ...col, productIds: nextIds, updatedAt: nowIso },
            false
          );
        }
      } else if (currentlyMember) {
        changed = true;
        await deps.setDocResilient(
          'siro_collections',
          col.id,
          { ...col, productIds: prevIds.filter((pid) => !isProductToken(pid)), updatedAt: nowIso },
          false
        );
      }
    }

    for (const rawRef of requestedColRefs) {
      const matched = existingCollections.find(
        (c) =>
          c.id.toLowerCase() === rawRef.toLowerCase() ||
          c.name.trim().toLowerCase() === rawRef.toLowerCase() ||
          String(c.slug || '').trim().toLowerCase() === rawRef.toLowerCase()
      );
      if (!matched && !matchedColIds.has(rawRef)) {
        const cleanName = sanitizePlainText(rawRef, 120);
        if (cleanName && !syncedCollectionNames.some((n) => n.toLowerCase() === cleanName.toLowerCase())) {
          syncedCollectionNames.push(cleanName);
        }
      }
    }

    return { collectionIds: syncedCollectionIds, collectionNames: syncedCollectionNames, changed };
  };

  router.get(
    '/siro/products',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['inventario.ver', 'productos.ver', 'fichas_productos.ver', 'ventas.ver', 'dashboard.ver']
    ),
    async (req: AuthRequest, res) => {
      try {
        const [rawItems, collections] = await Promise.all([
          deps.getCollectionData('productos') as Promise<Product[]>,
          deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
        ]);
        let items = rawItems.map((p) => {
          const resolvedCols = resolveProductCollections(p, collections);
          return {
            ...p,
            catalogStatus: resolveEffectiveCatalogStatus(p),
            sizeMl: parseSizeMl(p.size, p.sizeMl),
            collectionIds: resolvedCols.collectionIds,
            collections: resolvedCols.collectionNames,
            categories: sanitizeStringList(
              [p.category, ...(Array.isArray(p.categories) ? p.categories : [])],
              12,
              80
            ),
            mainAccords: Array.isArray(p.mainAccords) ? p.mainAccords : [],
            recommendedSeason: Array.isArray(p.recommendedSeason) ? p.recommendedSeason : [],
            usageOccasion: Array.isArray(p.usageOccasion) ? p.usageOccasion : [],
            tags: Array.isArray(p.tags) ? p.tags : [],
            galleryImages: Array.isArray(p.galleryImages) ? p.galleryImages : [],
          };
        });
        const q = String(req.query.q || '').trim().toLowerCase();
        const brand = String(req.query.brand || '').trim().toLowerCase();
        const category = String(req.query.category || '').trim().toLowerCase();
        const collection = String(req.query.collection || '').trim().toLowerCase();
        const status = String(req.query.status || '').trim().toLowerCase();
        const includeArchived = req.query.includeArchived === 'true';

        if (!includeArchived && !status) {
          items = items.filter((p) => normalizeProductStatusLower(p.productStatus || 'activo') !== 'archivado');
        }
        if (q) {
          items = items.filter((p) =>
            [
              p.name,
              p.code,
              p.brand,
              p.category,
              p.collection,
              ...(p.collections || []),
              ...(p.tags || []),
              p.olfactoryFamily,
              p.topNotes,
              p.heartNotes,
              p.baseNotes,
              p.description,
            ]
              .filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(q))
          );
        }
        if (brand) items = items.filter((p) => String(p.brand || '').toLowerCase() === brand);
        if (category) {
          items = items.filter(
            (p) =>
              String(p.category || '').toLowerCase() === category ||
              (p.categories || []).some((c) => c.toLowerCase() === category)
          );
        }
        if (collection) {
          const colSlugById = new Map(
            collections.map((c) => [c.id.toLowerCase(), String(c.slug || '').trim().toLowerCase()])
          );
          items = items.filter(
            (p) =>
              (p.collections || []).some((c) => c.toLowerCase() === collection) ||
              (p.collectionIds || []).some(
                (cid) =>
                  cid.toLowerCase() === collection ||
                  colSlugById.get(cid.toLowerCase()) === collection
              )
          );
        }
        if (status) items = items.filter((p) => String(p.productStatus || 'activo').toLowerCase() === status);

        res.json({ products: items, total: items.length });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error listando productos') });
      }
    }
  );

  router.post(
    '/siro/products/upload-image',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'productos.crear', 'productos.editar']),
    async (req: AuthRequest, res) => {
      try {
        const dataUrl = String(req.body?.dataUrl || '').trim();
        const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
        if (!m) {
          return res.status(400).json({ error: 'Formato de imagen inválido. Solo se admite PNG o JPG/JPEG.' });
        }
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length === 0 || buf.length > SIRO_MEDIA_MAX_BYTES) {
          return res.status(400).json({ error: 'La imagen debe pesar entre 1 byte y 2 MB.' });
        }
        const realMime = detectAllowedPngOrJpegMime(buf);
        if (!realMime) {
          return res.status(400).json({ error: 'El archivo binario no corresponde a una imagen PNG o JPG/JPEG válida.' });
        }
        const stored = await saveSiroBinaryMedia(deps.getPool(), {
          data: buf,
          filename: typeof req.body?.filename === 'string' ? req.body.filename : null,
          uploadedBy: req.user?.email || req.user?.uid || req.user?.name || null,
        });
        res.json({
          ok: true,
          id: stored.id,
          imageUrl: stored.imageUrl,
          mime: stored.mimeType,
          bytes: stored.sizeBytes,
          sha256: stored.sha256,
          storage: stored.storage,
          deduplicated: stored.deduplicated,
        });
      } catch (e: any) {
        res.status(400).json({ error: safeServerErrorMessage(e, 'Error guardando la imagen en formato binario') });
      }
    }
  );

  const serveBinaryMedia = async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidSiroMediaId(id)) {
        return res.status(400).json({ error: 'Identificador de imagen inválido.' });
      }
      const media = await loadSiroBinaryMedia(deps.getPool(), id);
      if (!media) {
        return res.status(404).json({ error: 'Imagen no encontrada.' });
      }
      const etag = `"${media.sha256}"`;
      res.removeHeader('Pragma');
      res.setHeader('Content-Type', media.mimeType);
      res.setHeader('Content-Length', String(media.sizeBytes));
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('ETag', etag);

      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      return res.status(200).send(media.data);
    } catch (e: any) {
      return res.status(500).json({ error: safeServerErrorMessage(e, 'Error leyendo imagen binaria') });
    }
  };

  router.get('/catalog/v1/media/:id', serveBinaryMedia);
  router.get('/siro/media/:id', serveBinaryMedia);

  const buildProductFkDiagnostics = async (
    targetId: string,
    targetCode: string,
    fkErr?: any
  ) => {
    const cleanId = String(targetId || '').trim();
    const cleanCode = String(targetCode || '').trim();
    const codeLower = cleanCode.toLowerCase();
    const idLower = cleanId.toLowerCase();
    const pool = deps.getPool();

    const constraintName = String(
      fkErr?.constraint ||
        (typeof fkErr?.message === 'string'
          ? /constraint "([^"]+)"/i.exec(fkErr.message)?.[1] || ''
          : '')
    ).trim();
    const tableName = String(
      fkErr?.table ||
        (typeof fkErr?.message === 'string'
          ? /on table "([^"]+)"/i.exec(fkErr.message)?.[1] || ''
          : '')
    ).trim();

    let productNumericIds: number[] = [];
    let blockingMovements: Array<{
      id: string;
      sourceId?: string;
      type: string;
      quantity: number;
      concept: string;
      reference: string;
      bodega: string;
      date: string;
      productCode: string;
      productName: string;
      linkedByFk: boolean;
    }> = [];
    let totalBlockingMovements = 0;
    const blockingOtherCounts = { ajustes: 0, ventas: 0, compras: 0 };

    if (pool) {
      try {
        const prodMatch = await pool.query(
          `SELECT id, source_id, codigo FROM public.productos
           WHERE ($1 <> '' AND (TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1))
              OR ($2 <> '' AND LOWER(TRIM(codigo)) = LOWER($2))`,
          [cleanId, cleanCode]
        );
        productNumericIds = (prodMatch.rows || [])
          .map((r: any) => Number(r.id))
          .filter((n: number) => Number.isFinite(n));
      } catch {
        productNumericIds = [];
      }

      try {
        if (productNumericIds.length > 0 || cleanCode) {
          const movRes = await pool.query(
            `SELECT id, source_id, producto_id, producto_codigo, producto_nombre, tipo, cantidad, concepto, referencia, bodega_nombre, fecha
             FROM public.movimientos_inventario
             WHERE ($1::int[] IS NOT NULL AND cardinality($1::int[]) > 0 AND producto_id = ANY($1::int[]))
                OR ($2 <> '' AND LOWER(TRIM(COALESCE(producto_codigo, ''))) = LOWER($2))
             ORDER BY fecha DESC NULLS LAST, id DESC
             LIMIT 30`,
            [productNumericIds.length > 0 ? productNumericIds : null, cleanCode]
          );
          const countRes = await pool.query(
            `SELECT COUNT(*)::int AS cnt
             FROM public.movimientos_inventario
             WHERE ($1::int[] IS NOT NULL AND cardinality($1::int[]) > 0 AND producto_id = ANY($1::int[]))
                OR ($2 <> '' AND LOWER(TRIM(COALESCE(producto_codigo, ''))) = LOWER($2))`,
            [productNumericIds.length > 0 ? productNumericIds : null, cleanCode]
          );
          totalBlockingMovements = Number(countRes.rows?.[0]?.cnt || (movRes.rows || []).length);
          const idSet = new Set(productNumericIds);
          blockingMovements = (movRes.rows || []).map((r: any) => ({
            id: String(r.source_id || r.id),
            sourceId: r.source_id ? String(r.source_id) : undefined,
            type: String(r.tipo || 'movimiento'),
            quantity: Number(r.cantidad || 0),
            concept: String(r.concepto || ''),
            reference: String(r.referencia || ''),
            bodega: String(r.bodega_nombre || ''),
            date: r.fecha ? new Date(r.fecha).toISOString() : '',
            productCode: String(r.producto_codigo || ''),
            productName: String(r.producto_nombre || ''),
            linkedByFk: r.producto_id !== null && r.producto_id !== undefined && idSet.has(Number(r.producto_id)),
          }));
        }
      } catch {
        // Fallback a lectura por colección
      }

      if (productNumericIds.length > 0) {
        const countTable = async (table: string): Promise<number> => {
          try {
            const c = await pool.query(
              `SELECT COUNT(*)::int AS cnt FROM public.${table} WHERE producto_id = ANY($1::int[])`,
              [productNumericIds]
            );
            return Number(c.rows?.[0]?.cnt || 0);
          } catch {
            return 0;
          }
        };
        blockingOtherCounts.ajustes = await countTable('ajustes_inventario');
        blockingOtherCounts.ventas = await countTable('detalle_ventas');
        blockingOtherCounts.compras = await countTable('detalle_compras');
      }
    }

    if (blockingMovements.length === 0) {
      try {
        const allMovs = (await deps.getCollectionData('movimientos_inventario')) as InventoryMovement[];
        const matched = allMovs.filter((m) => {
          const mpId = String(m.productId || '').trim().toLowerCase();
          const mpCode = String(m.productCode || '').trim().toLowerCase();
          return (idLower && mpId === idLower) || (codeLower && mpCode === codeLower);
        });
        matched.sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''));
        totalBlockingMovements = matched.length;
        blockingMovements = matched.slice(0, 30).map((m) => ({
          id: String(m.id || ''),
          type: String(m.type || 'movimiento'),
          quantity: Number(m.quantity || 0),
          concept: String(m.concept || ''),
          reference: String(m.reference || ''),
          bodega: String((m as any).bodegaNombre || (m as any).bodega || m.bodegaId || ''),
          date: String(m.date || ''),
          productCode: String(m.productCode || ''),
          productName: String(m.productName || ''),
          linkedByFk: Boolean(idLower && String(m.productId || '').trim().toLowerCase() === idLower),
        }));
      } catch {
        // Ignore fallback error
      }
    }

    const otherParts: string[] = [];
    if (blockingOtherCounts.ajustes > 0) otherParts.push(`${blockingOtherCounts.ajustes} ajuste(s)`);
    if (blockingOtherCounts.ventas > 0) otherParts.push(`${blockingOtherCounts.ventas} línea(s) de venta`);
    if (blockingOtherCounts.compras > 0) otherParts.push(`${blockingOtherCounts.compras} línea(s) de compra`);

    const summary =
      totalBlockingMovements > 0
        ? `Conflicto de llave foránea${constraintName ? ` (${constraintName})` : ''}: hay ${totalBlockingMovements} movimiento(s) de inventario vinculados${otherParts.length > 0 ? ` y ${otherParts.join(', ')}` : ''}. Ajusta o desvincula esos movimientos antes de continuar.`
        : `Conflicto de llave foránea${constraintName ? ` (${constraintName})` : ''}${tableName ? ` en la tabla "${tableName}"` : ''}${otherParts.length > 0 ? `: registros vinculados (${otherParts.join(', ')})` : ''}. Revisa los movimientos o relaciones vinculadas a este producto.`;

    const resolutionGuide = [
      totalBlockingMovements > 0
        ? 'Revisa la lista de movimientos de inventario vinculados y ajusta o elimina únicamente los registros de prueba o duplicados.'
        : 'Verifica en Supabase qué fila externa referencia el id numérico de este producto.',
      'Para conservar el historial sin bloqueos al editar o eliminar perfumes, aplica ON DELETE SET NULL en movimientos_inventario, ajustes_inventario, detalle_ventas y detalle_compras.',
      'Si el producto solo debe ocultarse del catálogo sin tocar el kardex, usa la opción "Archivar".',
    ];

    return {
      error: summary,
      code: 'FK_CONSTRAINT_CONFLICT',
      constraint: constraintName || undefined,
      table: tableName || undefined,
      productId: cleanId,
      productCode: cleanCode,
      productNumericIds,
      totalBlockingMovements,
      blockingMovements,
      blockingOtherCounts,
      resolutionGuide,
    };
  };

  router.get(
    '/siro/products/:id/fk-diagnostics',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['inventario.ver', 'productos.ver', 'productos.editar', 'productos.eliminar', 'inventario.crear']
    ),
    async (req: AuthRequest, res) => {
      try {
        const rawParam = String(req.params.id || '').trim();
        let id = rawParam;
        try {
          id = decodeURIComponent(rawParam).trim();
        } catch {
          id = rawParam;
        }
        const queryCode = String(req.query?.code || '').trim();
        let existingProd: Product | null = null;
        if (id && /^[a-zA-Z0-9._-]+$/.test(id) && !id.includes('..')) {
          existingProd = (await deps.getDocResilient('productos', id)) as Product | null;
        }
        if (!existingProd && id) {
          const allProds = (await deps.getCollectionData('productos')) as Product[];
          existingProd =
            allProds.find((p) => String(p.id || '').trim().toLowerCase() === id.toLowerCase()) ||
            allProds.find((p) => String(p.code || '').trim().toLowerCase() === id.toLowerCase()) ||
            null;
        }
        const diag = await buildProductFkDiagnostics(
          String(existingProd?.id || id),
          String(existingProd?.code || queryCode)
        );
        res.json(diag);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error analizando referencias de llave foránea') });
      }
    }
  );

  // Anti-duplicación y lock idempotente para creación de productos (evita crear varios SIRO-XXXX si se pulsa Guardar varias veces)
  const recentCreateProducts = new Map<string, { product: Product; expiresAt: number }>();
  const inFlightCreateProducts = new Map<string, Promise<Product>>();
  let createProductQueue: Promise<unknown> = Promise.resolve();

  function runCreateProductSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = createProductQueue.then(fn, fn);
    createProductQueue = next.catch(() => {});
    return next;
  }

  function computeNextSiroCode(existingList: Product[]): string {
    let maxNum = 0;
    const used = new Set<string>();
    for (const p of existingList) {
      const c = String(p.code || '').trim();
      if (!c) continue;
      used.add(c.toLowerCase());
      const m = /^SIRO-(\d+)$/i.exec(c);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    let nextNum = Math.max(maxNum + 1, existingList.length + 1);
    while (used.has(`siro-${String(nextNum).padStart(4, '0')}`)) {
      nextNum += 1;
    }
    return `SIRO-${String(nextNum).padStart(4, '0')}`;
  }

  function pruneRecentCreateProducts() {
    const now = Date.now();
    for (const [k, v] of recentCreateProducts.entries()) {
      if (v.expiresAt <= now) recentCreateProducts.delete(k);
    }
    if (recentCreateProducts.size > 500) {
      const firstKey = recentCreateProducts.keys().next().value;
      if (firstKey) recentCreateProducts.delete(firstKey);
    }
  }

  router.post(
    '/siro/products',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'productos.crear']),
    async (req: AuthRequest, res) => {
      try {
        pruneRecentCreateProducts();
        const rawReqBody = req.body || {};
        const rawClientReqId = sanitizePlainText(String(rawReqBody.clientRequestId || ''), 120);
        const idempotencyKey = rawClientReqId ? `${String(req.user?.uid || req.user?.email || 'anon')}:${rawClientReqId}` : '';

        if (idempotencyKey) {
          const cached = recentCreateProducts.get(idempotencyKey);
          if (cached && cached.expiresAt > Date.now()) {
            return res.status(200).json(cached.product);
          }
          const inFlight = inFlightCreateProducts.get(idempotencyKey);
          if (inFlight) {
            const existingResult = await inFlight;
            return res.status(200).json(existingResult);
          }
        }

        const cleanBody = sanitizeInputValueDeep(rawReqBody);
        const allowed = pickAllowedFields<Record<string, any>>(cleanBody, PRODUCT_ALLOWED_KEYS);
        const name = sanitizePlainText(allowed.name || cleanBody.nombre || '', 200);
        if (!name) return res.status(400).json({ error: 'El nombre del producto es obligatorio.' });

        const requestedCode = sanitizePlainText(allowed.code || '', 64);
        const executeCreate = () =>
          runCreateProductSerialized(async (): Promise<Product> => {
            const existing = (await deps.getCollectionData('productos')) as Product[];
            const id = String(allowed.id || `prod_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
            const code = requestedCode || computeNextSiroCode(existing);
            const dupCode = existing.find(
              (p) => p.id !== id && String(p.code || '').trim().toLowerCase() === code.toLowerCase()
            );
            if (dupCode) {
              const dupErr: any = new Error(
                `Ya existe un producto con el código ${code} (${dupCode.name}). Usa un código distinto o déjalo vacío para generar uno automático.`
              );
              dupErr.statusCode = 409;
              throw dupErr;
            }

            const price = Math.max(0, Number(allowed.price ?? 0));
            const cost = Math.max(0, Number(allowed.cost ?? 0));
            const stock = Math.max(0, Number(allowed.stock ?? 0));
            const minStock = Math.max(0, Number(allowed.minStock ?? 5));
            const nowIso = new Date().toISOString();

            // Los productos nuevos NO se agregan automáticamente a ninguna colección.
            // La asignación a colecciones es manual desde el módulo de Colecciones (siro_collections).

            const nextCategories = sanitizeStringList(
              [
                allowed.category || 'Perfumería',
                ...(Array.isArray(allowed.categories) ? allowed.categories : []),
              ],
              12,
              80
            );
            const primaryCategory = sanitizePlainText(allowed.category || nextCategories[0] || 'Perfumería', 120);
            const sizeMlVal = parseSizeMl(allowed.size, allowed.sizeMl);
            const sizeLabel =
              (allowed.size ? sanitizePlainText(String(allowed.size), 60) : '') ||
              (sizeMlVal ? `${sizeMlVal} ml` : undefined);
            const gallery = Array.from(
              new Set(
                (Array.isArray(allowed.galleryImages) ? allowed.galleryImages : [])
                  .filter((u: any) => typeof u === 'string' && u.trim())
                  .map((u: string) => u.trim())
              )
            ).slice(0, 12);

            const productDoc: Product = {
              id,
              code,
              name,
              brand: sanitizePlainText(allowed.brand || 'SIRO', 120),
              description: sanitizePlainText(allowed.description || '', 2500),
              category: primaryCategory,
              categories: nextCategories,
              subcategory: allowed.subcategory ? sanitizePlainText(allowed.subcategory, 120) : undefined,
              collection: '',
              collections: [],
              collectionIds: [],
              gender: allowed.gender ? sanitizePlainText(allowed.gender, 60) : undefined,
              concentration: allowed.concentration ? sanitizePlainText(String(allowed.concentration), 80) : undefined,
              olfactoryFamily: allowed.olfactoryFamily ? sanitizePlainText(allowed.olfactoryFamily, 120) : undefined,
              topNotes: allowed.topNotes ? sanitizePlainText(allowed.topNotes, 400) : undefined,
              heartNotes: allowed.heartNotes ? sanitizePlainText(allowed.heartNotes, 400) : undefined,
              baseNotes: allowed.baseNotes ? sanitizePlainText(allowed.baseNotes, 400) : undefined,
              mainAccords: sanitizeStringList(allowed.mainAccords, 16, 60),
              recommendedSeason: sanitizeStringList(allowed.recommendedSeason, 10, 60),
              usageOccasion: sanitizeStringList(allowed.usageOccasion, 12, 60),
              tags: sanitizeStringList(allowed.tags, 20, 50),
              size: sizeLabel,
              mainImage: typeof allowed.mainImage === 'string' && allowed.mainImage.trim() ? allowed.mainImage.trim() : undefined,
              galleryImages: gallery,
              productStatus: ['activo', 'borrador', 'archivado', 'agotado'].includes(normalizeProductStatusLower(allowed.productStatus))
                ? (normalizeProductStatusLower(allowed.productStatus) as Product['productStatus'])
                : stock <= 0
                ? 'agotado'
                : 'activo',
              catalogStatus: ['borrador', 'publicado', 'archivado'].includes(normalizeProductStatusLower(allowed.catalogStatus))
                ? (normalizeProductStatusLower(allowed.catalogStatus) as Product['catalogStatus'])
                : normalizeProductStatusLower(allowed.productStatus) === 'borrador'
                ? 'borrador'
                : normalizeProductStatusLower(allowed.productStatus) === 'archivado'
                ? 'archivado'
                : 'publicado',
              sizeMl: sizeMlVal,
              customAttributes:
                allowed.customAttributes && typeof allowed.customAttributes === 'object'
                  ? allowed.customAttributes
                  : {},
              unit: sanitizePlainText(allowed.unit || 'UND', 24),
              bodega: sanitizePlainText(allowed.bodega || 'Bodega Principal', 120),
              price,
              wholesalePrice: allowed.wholesalePrice !== undefined ? Number(allowed.wholesalePrice) : undefined,
              creditPrice: allowed.creditPrice !== undefined ? Number(allowed.creditPrice) : undefined,
              cost,
              taxType: (allowed.taxType as any) || 'sin_iva',
              taxRate: Number(allowed.taxRate ?? 0),
              stock,
              minStock,
              updatedAt: nowIso,
            };

            await deps.setDocResilient('productos', id, productDoc, false);

            if (stock > 0) {
              const movId = `mov_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
              await deps.setDocResilient('movimientos_inventario', movId, {
                id: movId,
                productId: id,
                productCode: code,
                productName: name,
                type: 'entrada',
                quantity: stock,
                previousStock: 0,
                newStock: stock,
                unitCost: cost,
                totalValue: Number((stock * cost).toFixed(2)),
                concept: 'Registro inicial de producto',
                reference: code,
                bodega: productDoc.bodega,
                user: req.user?.email || 'ADMIN',
                date: nowIso,
              });
            }

            await deps.recordAudit({
              usuario: req.user?.email || 'ADMIN',
              rol: req.user?.role,
              accion: 'CREAR_PRODUCTO',
              modulo: 'PRODUCTOS',
              tabla: 'productos',
              registroId: id,
              detalle: { code, name, price, stock },
            });
            emitRealtime('products', 'created', id, req.user?.email, name);
            return productDoc;
          });

        const promise = executeCreate();
        if (idempotencyKey) inFlightCreateProducts.set(idempotencyKey, promise);
        let created: Product;
        try {
          created = await promise;
          if (idempotencyKey) {
            recentCreateProducts.set(idempotencyKey, { product: created, expiresAt: Date.now() + 60_000 });
          }
        } finally {
          if (idempotencyKey) inFlightCreateProducts.delete(idempotencyKey);
        }
        return res.status(201).json(created);
      } catch (e: any) {
        if (e?.statusCode === 409) {
          return res.status(409).json({ error: e.message });
        }
        const pgCode = String(e?.code || '');
        if (pgCode === '23503') {
          const reqBody = req.body || {};
          const diag = await buildProductFkDiagnostics(
            String(reqBody.id || ''),
            String(reqBody.code || reqBody.codigo || ''),
            e
          );
          return res.status(409).json(diag);
        }
        console.error('[SIRO][POST /siro/products]', pgCode, e?.message);
        if (pgCode === '42703') {
          return res.status(500).json({
            error:
              'Faltan columnas unificadas en la tabla public.productos de Supabase. Ejecuta supabase_siro_catalog_public.sql (o supabase_schema.sql) en el SQL Editor de Supabase y reintenta.',
          });
        }
        if (pgCode === '42P01') {
          return res.status(500).json({
            error:
              'Falta una tabla requerida en Supabase. Ejecuta supabase_schema.sql en el SQL Editor de Supabase.',
          });
        }
        if (pgCode === '23505') {
          return res.status(409).json({
            error: 'Ya existe un producto registrado con ese código/SKU. Cambia el código o deja el campo vacío para generarlo automáticamente.',
          });
        }
        if (pgCode === '23502') {
          return res.status(400).json({
            error: `Falta un campo obligatorio en la base de datos${e?.column ? ` (${e.column})` : ''}.`,
          });
        }
        if (pgCode === '22P02') {
          return res.status(400).json({
            error: 'Uno de los campos numéricos, de fecha o de formato JSON tiene un valor inválido.',
          });
        }
        if (pgCode === '57014') {
          return res.status(504).json({
            error: 'Tiempo de espera agotado al guardar en Supabase. Intenta nuevamente.',
          });
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando producto') });
      }
    }
  );

  router.put(
    '/siro/products/:id',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['inventario.crear', 'productos.editar', 'productos.publicar', 'fichas_productos.editar', 'fichas_productos.publicar', 'inventario.costos']
    ),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('productos', id)) as Product | null;
        if (!existing) return res.status(404).json({ error: 'Producto no encontrado.' });

        const cleanBody = sanitizeInputValueDeep(req.body || {});
        const allowed = pickAllowedFields<Record<string, any>>(cleanBody, PRODUCT_ALLOWED_KEYS);
        if (allowed.code !== undefined) {
          const nextCode = sanitizePlainText(String(allowed.code || ''), 64);
          if (nextCode) {
            const allExisting = (await deps.getCollectionData('productos')) as Product[];
            const dup = allExisting.find(
              (p) => p.id !== id && String(p.code || '').trim().toLowerCase() === nextCode.toLowerCase()
            );
            if (dup) {
              return res.status(409).json({
                error: `Ya existe otro producto con el código ${nextCode} (${dup.name}).`,
              });
            }
            allowed.code = nextCode;
          } else {
            allowed.code = existing.code;
          }
        }
        const nextStock =
          allowed.stock !== undefined ? Math.max(0, Number(allowed.stock)) : Number(existing.stock ?? 0);
        const nextStatus =
          allowed.productStatus ||
          (existing.productStatus === 'archivado'
            ? 'archivado'
            : nextStock <= 0
            ? 'agotado'
            : existing.productStatus === 'agotado' && nextStock > 0
            ? 'activo'
            : existing.productStatus || 'activo');

        const nowIso = new Date().toISOString();
        // La membresía de colecciones se administra manualmente desde el módulo de Colecciones.
        // Editar un producto desde Inventario no modifica ni agrega colecciones automáticamente.

        const nextSizeMl =
          allowed.sizeMl !== undefined || allowed.size !== undefined
            ? parseSizeMl(
                typeof allowed.size === 'string' ? allowed.size : existing.size,
                allowed.sizeMl !== undefined ? allowed.sizeMl : existing.sizeMl
              )
            : existing.sizeMl;
        const nextSizeLabel =
          allowed.size !== undefined
            ? sanitizePlainText(String(allowed.size || ''), 60)
            : nextSizeMl
            ? `${nextSizeMl} ml`
            : existing.size;

        const nextCategories =
          allowed.categories !== undefined || allowed.category !== undefined
            ? sanitizeStringList(
                [
                  allowed.category ?? existing.category,
                  ...(Array.isArray(allowed.categories) ? allowed.categories : existing.categories || []),
                ],
                12,
                80
              )
            : sanitizeStringList(
                [existing.category, ...(existing.categories || [])],
                12,
                80
              );
        const primaryCategory =
          (allowed.category ? sanitizePlainText(String(allowed.category), 120) : '') ||
          nextCategories[0] ||
          existing.category ||
          'Perfumería';

        const updated: Product = {
          ...existing,
          ...allowed,
          id,
          stock: nextStock,
          price: allowed.price !== undefined ? Math.max(0, Number(allowed.price)) : Number(existing.price),
          cost: allowed.cost !== undefined ? Math.max(0, Number(allowed.cost)) : Number(existing.cost),
          minStock: allowed.minStock !== undefined ? Math.max(0, Number(allowed.minStock)) : Number(existing.minStock),
          size: nextSizeLabel,
          sizeMl: nextSizeMl,
          concentration:
            allowed.concentration !== undefined
              ? sanitizePlainText(String(allowed.concentration), 80)
              : existing.concentration,
          mainAccords:
            allowed.mainAccords !== undefined
              ? sanitizeStringList(allowed.mainAccords, 16, 60)
              : existing.mainAccords || [],
          recommendedSeason:
            allowed.recommendedSeason !== undefined
              ? sanitizeStringList(allowed.recommendedSeason, 10, 60)
              : existing.recommendedSeason || [],
          usageOccasion:
            allowed.usageOccasion !== undefined
              ? sanitizeStringList(allowed.usageOccasion, 12, 60)
              : existing.usageOccasion || [],
          tags:
            allowed.tags !== undefined
              ? sanitizeStringList(allowed.tags, 20, 50)
              : existing.tags || [],
          category: primaryCategory,
          categories: nextCategories,
          collection: existing.collection || '',
          collections: Array.isArray(existing.collections) ? existing.collections : [],
          collectionIds: Array.isArray(existing.collectionIds) ? existing.collectionIds : [],
          productStatus: ['activo', 'borrador', 'archivado', 'agotado'].includes(normalizeProductStatusLower(nextStatus))
            ? normalizeProductStatusLower(nextStatus)
            : nextStatus,
          catalogStatus:
            allowed.catalogStatus && ['borrador', 'publicado', 'archivado'].includes(normalizeProductStatusLower(allowed.catalogStatus))
              ? normalizeProductStatusLower(allowed.catalogStatus)
              : allowed.productStatus !== undefined && normalizeProductStatusLower(allowed.productStatus) === 'borrador'
              ? 'borrador'
              : allowed.productStatus !== undefined && normalizeProductStatusLower(allowed.productStatus) === 'archivado'
              ? 'archivado'
              : allowed.productStatus !== undefined &&
                (normalizeProductStatusLower(allowed.productStatus) === 'activo' ||
                  normalizeProductStatusLower(allowed.productStatus) === 'agotado')
              ? 'publicado'
              : normalizeProductStatusLower(nextStatus) === 'borrador'
              ? 'borrador'
              : normalizeProductStatusLower(nextStatus) === 'archivado'
              ? 'archivado'
              : existing.catalogStatus || 'publicado',
          updatedAt: nowIso,
        };

        await deps.setDocResilient('productos', id, updated, false);
        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'ACTUALIZAR_PRODUCTO',
          modulo: 'PRODUCTOS',
          tabla: 'productos',
          registroId: id,
          detalle: { name: updated.name, price: updated.price, stock: updated.stock },
        });
        emitRealtime('products', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        const pgCode = String(e?.code || '');
        if (pgCode === '23503') {
          const reqId = String(req.params.id || '').trim();
          const reqCode = String(req.body?.code || req.body?.codigo || '').trim();
          const diag = await buildProductFkDiagnostics(reqId, reqCode, e);
          return res.status(409).json(diag);
        }
        console.error('[SIRO][PUT /siro/products/:id]', pgCode, e?.message);
        if (pgCode === '42703') {
          return res.status(500).json({
            error:
              'Faltan columnas unificadas en la tabla public.productos de Supabase. Ejecuta supabase_siro_catalog_public.sql (o supabase_schema.sql) en el SQL Editor de Supabase y reintenta.',
          });
        }
        if (pgCode === '23505') {
          return res.status(409).json({
            error: 'Ya existe otro producto registrado con ese código/SKU.',
          });
        }
        if (pgCode === '22P02') {
          return res.status(400).json({
            error: 'Uno de los campos numéricos, de fecha o de formato JSON tiene un valor inválido.',
          });
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando producto') });
      }
    }
  );

  router.post(
    '/siro/products/:id/duplicate',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'productos.crear']),
    async (req: AuthRequest, res) => {
      try {
        const source = (await deps.getDocResilient('productos', String(req.params.id))) as Product | null;
        if (!source) return res.status(404).json({ error: 'Producto origen no encontrado.' });
        const allExisting = (await deps.getCollectionData('productos')) as Product[];
        const usedCodes = new Set(allExisting.map((p) => String(p.code || '').trim().toLowerCase()).filter(Boolean));
        const newId = `prod_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
        let newCode = `${source.code}-COP-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        let guard = 0;
        while (usedCodes.has(newCode.toLowerCase()) && guard < 20) {
          newCode = `${source.code}-COP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          guard += 1;
        }
        const duplicate: Product = {
          ...source,
          id: newId,
          code: newCode,
          name: `${source.name} (Copia)`,
          stock: 0,
          collection: '',
          collections: [],
          collectionIds: [],
          productStatus: 'borrador',
          catalogStatus: 'borrador',
          archivedAt: undefined,
          updatedAt: new Date().toISOString(),
        };
        await deps.setDocResilient('productos', newId, duplicate, false);
        emitRealtime('products', 'created', newId, req.user?.email, duplicate.name);
        res.status(201).json(duplicate);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error duplicando producto') });
      }
    }
  );

  router.patch(
    '/siro/products/:id/archive',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'productos.editar']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const source = (await deps.getDocResilient('productos', id)) as Product | null;
        if (!source) return res.status(404).json({ error: 'Producto no encontrado.' });
        const archive = req.body?.archived !== false;
        const updated: Product = {
          ...source,
          productStatus: archive ? 'archivado' : Number(source.stock || 0) > 0 ? 'activo' : 'agotado',
          catalogStatus: archive ? 'archivado' : 'publicado',
          archivedAt: archive ? new Date().toISOString() : undefined,
          updatedAt: new Date().toISOString(),
        };
        await deps.setDocResilient('productos', id, updated, false);
        emitRealtime('products', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error archivando producto') });
      }
    }
  );

  router.delete(
    '/siro/products/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'productos.eliminar']),
    async (req: AuthRequest, res) => {
      try {
        const rawParam = String(req.params.id || '').trim();
        let id = rawParam;
        try {
          id = decodeURIComponent(rawParam).trim();
        } catch {
          id = rawParam;
        }
        if (!id) {
          return res.status(400).json({ error: 'Identificador de producto inválido.' });
        }

        const safeDocIdRegex = /^[a-zA-Z0-9._-]+$/;
        const isSafeDocId =
          id.length <= 128 &&
          id !== '.' &&
          id !== '..' &&
          !id.includes('..') &&
          !id.includes('/') &&
          !id.includes('\\') &&
          safeDocIdRegex.test(id);

        let existingProd: Product | null = null;
        if (isSafeDocId) {
          existingProd = (await deps.getDocResilient('productos', id)) as Product | null;
        }
        if (!existingProd) {
          const allProds = (await deps.getCollectionData('productos')) as Product[];
          const idLower = id.toLowerCase();
          existingProd =
            allProds.find((p) => String(p.id || '').trim().toLowerCase() === idLower) ||
            allProds.find((p) => String(p.code || '').trim().toLowerCase() === idLower) ||
            null;
        }

        const canonicalId = String(existingProd?.id || id).trim();
        const canonicalIsSafe =
          canonicalId.length > 0 &&
          canonicalId.length <= 128 &&
          canonicalId !== '.' &&
          canonicalId !== '..' &&
          !canonicalId.includes('..') &&
          !canonicalId.includes('/') &&
          !canonicalId.includes('\\') &&
          safeDocIdRegex.test(canonicalId);

        if (canonicalIsSafe) {
          await deps.deleteDocResilient('productos', canonicalId);
        } else {
          const pool = deps.getPool();
          if (!pool) {
            return res.status(400).json({
              error: 'Identificador de producto con caracteres no válidos para eliminación local.',
            });
          }
          const deleteSql = `DELETE FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1`;
          try {
            await pool.query(deleteSql, [canonicalId]);
          } catch (fkErr: any) {
            if (String(fkErr?.code || '') !== '23503') throw fkErr;
            const idRes = await pool.query(
              `SELECT id FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1`,
              [canonicalId]
            );
            const numericIds = (idRes.rows || [])
              .map((r: any) => Number(r.id))
              .filter((n: number) => Number.isFinite(n));
            if (numericIds.length > 0) {
              for (const refTable of [
                'movimientos_inventario',
                'ajustes_inventario',
                'detalle_ventas',
                'detalle_compras',
              ]) {
                try {
                  await pool.query(
                    `UPDATE public.${refTable} SET producto_id = NULL WHERE producto_id = ANY($1::int[])`,
                    [numericIds]
                  );
                } catch {
                  // Ignorar si no existe en un esquema antiguo
                }
              }
            }
            await pool.query(deleteSql, [canonicalId]);
          }
        }

        // Limpiar referencias del producto eliminado en siro_collections sin fallar el DELETE ya realizado
        let colsChanged = false;
        try {
          const idTokens = new Set<string>(
            [id, canonicalId, String(existingProd?.code || '')]
              .map((v) => v.trim().toLowerCase())
              .filter(Boolean)
          );
          const allCollections = (await deps.getCollectionData('siro_collections')) as SiroCollection[];
          const nowIso = new Date().toISOString();
          for (const col of allCollections) {
            const prevIds = Array.isArray(col.productIds) ? col.productIds : [];
            const nextIds = prevIds.filter((raw) => !idTokens.has(String(raw || '').trim().toLowerCase()));
            if (nextIds.length !== prevIds.length) {
              colsChanged = true;
              await deps.setDocResilient(
                'siro_collections',
                col.id,
                { ...col, productIds: nextIds, updatedAt: nowIso },
                false
              );
            }
          }
        } catch (cleanupErr: any) {
          console.warn(
            '[SIRO Delete] No se pudieron limpiar colecciones tras eliminar producto:',
            cleanupErr?.message || cleanupErr
          );
        }

        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'ELIMINAR_PRODUCTO',
          modulo: 'PRODUCTOS',
          tabla: 'productos',
          registroId: canonicalId,
          detalle: { name: existingProd?.name || '', code: existingProd?.code || '' },
        });

        emitRealtime('products', 'deleted', canonicalId, req.user?.email, existingProd?.name);
        if (colsChanged) {
          emitRealtime('collections', 'updated', canonicalId, req.user?.email);
        }
        res.json({ ok: true, id: canonicalId });
      } catch (e: any) {
        if (String(e?.code || '') === '23503') {
          const reqId = String(req.params.id || '').trim();
          const diag = await buildProductFkDiagnostics(reqId, '', e);
          return res.status(409).json(diag);
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando producto') });
      }
    }
  );

  // ===========================================================================
  // 2B. GESTOR DE FICHAS DE PRODUCTOS (DATOS DESCRIPTIVOS, OLFATIVOS Y CATÁLOGO)
  //     Separa estrictamente la ficha visual/catálogo de precios, costos y stock ERP.
  // ===========================================================================
  router.get(
    '/siro/product-sheets',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['fichas_productos.ver', 'productos.ver', 'inventario.ver', 'colecciones.ver']
    ),
    async (_req: AuthRequest, res) => {
      try {
        const [products, collections, categories, attributes] = await Promise.all([
          deps.getCollectionData('productos') as Promise<Product[]>,
          deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
          deps.getCollectionData('siro_categories') as Promise<SiroCategory[]>,
          deps.getCollectionData('siro_attributes') as Promise<SiroAttribute[]>,
        ]);

        const sortedCollections = [...collections].sort(
          (a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)
        );
        const sortedCategories = [...categories]
          .filter((c) => c.isActive !== false)
          .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
        const sortedAttributes = [...attributes]
          .filter((a) => a.isActive !== false)
          .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));

        const sheets = products.map((p) => {
          const resolvedCols = resolveProductCollections(p, sortedCollections);
          const catalogStatus = resolveEffectiveCatalogStatus(p);
          return {
            ...p,
            catalogStatus,
            sizeMl: parseSizeMl(p.size, p.sizeMl),
            collectionIds: resolvedCols.collectionIds,
            collections: resolvedCols.collectionNames,
            categories: sanitizeStringList(
              [p.category, ...(Array.isArray(p.categories) ? p.categories : [])],
              12,
              80
            ),
            mainAccords: Array.isArray(p.mainAccords) ? p.mainAccords : [],
            recommendedSeason: Array.isArray(p.recommendedSeason) ? p.recommendedSeason : [],
            usageOccasion: Array.isArray(p.usageOccasion) ? p.usageOccasion : [],
            tags: Array.isArray(p.tags) ? p.tags : [],
            galleryImages: Array.isArray(p.galleryImages) ? p.galleryImages : [],
          };
        });

        const addUnique = (set: Set<string>, val?: string) => {
          const v = String(val || '').trim();
          if (v) set.add(v);
        };
        const addCsv = (set: Set<string>, val?: string | string[]) => {
          if (Array.isArray(val)) {
            val.forEach((x) => addUnique(set, x));
          } else if (typeof val === 'string') {
            val.split(',').forEach((x) => addUnique(set, x));
          }
        };

        const brandSet = new Set<string>(['SIRO']);
        const familySet = new Set<string>([
          'Amaderada',
          'Ámbar / Oriental',
          'Floral',
          'Cítrica',
          'Gourmand',
          'Aromática Fougère',
          'Especiada',
          'Almizclada',
          'Acuática',
        ]);
        const noteSet = new Set<string>([
          'Bergamota', 'Pomelo', 'Pimienta Rosa', 'Cardamomo', 'Azafrán',
          'Rosa Damascena', 'Jazmín', 'Lavanda', 'Iris', 'Canela',
          'Oud', 'Ámbar', 'Vainilla', 'Sándalo', 'Almizcle', 'Cedro', 'Pachulí', 'Cuero',
        ]);
        const accordSet = new Set<string>([
          'Amaderado', 'Ámbar', 'Vainilla', 'Especiado Cálido', 'Floral Blanco',
          'Cítrico', 'Dulce', 'Aromático', 'Atalcado', 'Cuero', 'Oud',
        ]);
        const seasonSet = new Set<string>(['Primavera', 'Verano', 'Otoño', 'Invierno', 'Todo el año']);
        const occasionSet = new Set<string>([
          'Uso Diario', 'Oficina', 'Noche / Fiesta', 'Cita Romántica', 'Evento Formal', 'Clima Cálido',
        ]);
        const concSet = new Set<string>(['Extrait de Parfum', 'Eau de Parfum (EDP)', 'Eau de Toilette (EDT)', 'Eau de Cologne', 'Elixir', 'Body Mist']);
        const tagSet = new Set<string>(['Best Seller', 'Nuevo Lanzamiento', 'Edición Limitada', 'Larga Duración', 'Nicho', 'Árabe', 'Unisex']);
        const catSet = new Set<string>();
        sortedCategories.forEach((c) => addUnique(catSet, c.name));

        for (const p of sheets) {
          addUnique(brandSet, p.brand);
          addUnique(familySet, p.olfactoryFamily);
          addCsv(noteSet, p.topNotes);
          addCsv(noteSet, p.heartNotes);
          addCsv(noteSet, p.baseNotes);
          addCsv(accordSet, p.mainAccords);
          addCsv(seasonSet, p.recommendedSeason);
          addCsv(occasionSet, p.usageOccasion);
          addUnique(concSet, p.concentration);
          addCsv(tagSet, p.tags);
          addUnique(catSet, p.category);
          addCsv(catSet, p.categories);
        }

        res.json({
          sheets,
          collections: sortedCollections,
          categories: sortedCategories,
          attributes: sortedAttributes,
          suggestions: {
            brands: Array.from(brandSet).sort(),
            olfactoryFamilies: Array.from(familySet).sort(),
            notes: Array.from(noteSet).sort(),
            mainAccords: Array.from(accordSet).sort(),
            recommendedSeasons: Array.from(seasonSet),
            usageOccasions: Array.from(occasionSet),
            concentrations: Array.from(concSet),
            tags: Array.from(tagSet).sort(),
            categories: Array.from(catSet).sort(),
          },
        });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando fichas de productos') });
      }
    }
  );

  router.put(
    '/siro/product-sheets/:id',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['fichas_productos.editar', 'productos.editar', 'inventario.crear']
    ),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('productos', id)) as Product | null;
        if (!existing) return res.status(404).json({ error: 'Producto no encontrado.' });

        const cleanBody = sanitizeInputValueDeep(req.body || {});
        // IMPORTANTE: picked excluye estrictamente price, wholesalePrice, creditPrice, cost, stock, minStock, code, taxRate, taxType
        const allowed = pickAllowedFields<Record<string, any>>(cleanBody, PRODUCT_SHEET_ALLOWED_KEYS);
        const nowIso = new Date().toISOString();

        // Sincronizar colecciones seleccionadas (por IDs o nombres) sin duplicar el producto
        const allCollections = (await deps.getCollectionData('siro_collections')) as SiroCollection[];
        const requestedColRefs: string[] = Array.isArray(cleanBody.collectionIds)
          ? cleanBody.collectionIds.map((x: any) => String(x || '').trim()).filter(Boolean)
          : Array.isArray(allowed.collections)
          ? allowed.collections.map((x: any) => String(x || '').trim()).filter(Boolean)
          : [];
        const hasCollectionUpdate =
          cleanBody.collectionIds !== undefined || allowed.collections !== undefined || allowed.collection !== undefined;

        let syncedCollectionIds: string[] = [];
        let syncedCollectionNames: string[] = [];

        if (hasCollectionUpdate) {
          const colSync = await syncProductCollections(
            id,
            cleanBody,
            allowed,
            allCollections,
            nowIso,
            existing.code
          );
          syncedCollectionIds = colSync.collectionIds;
          syncedCollectionNames = colSync.collectionNames;
        } else {
          const resolved = resolveProductCollections(existing, allCollections);
          syncedCollectionIds = resolved.collectionIds;
          syncedCollectionNames = resolved.collectionNames;
        }

        const nextCatalogStatusRaw = String(
          allowed.catalogStatus ?? resolveEffectiveCatalogStatus(existing)
        )
          .trim()
          .toLowerCase();
        const nextCatalogStatus: 'borrador' | 'publicado' | 'archivado' =
          nextCatalogStatusRaw === 'borrador' || nextCatalogStatusRaw === 'archivado'
            ? nextCatalogStatusRaw
            : 'publicado';

        const nextProductStatus =
          nextCatalogStatus === 'archivado'
            ? 'archivado'
            : nextCatalogStatus === 'borrador'
            ? 'borrador'
            : Number(existing.stock || 0) > 0
            ? 'activo'
            : 'agotado';

        const nextSizeMl =
          allowed.sizeMl !== undefined || allowed.size !== undefined
            ? parseSizeMl(
                typeof allowed.size === 'string' ? allowed.size : existing.size,
                allowed.sizeMl !== undefined ? allowed.sizeMl : existing.sizeMl
              )
            : existing.sizeMl;
        const nextSizeLabel =
          allowed.size !== undefined
            ? sanitizePlainText(String(allowed.size || ''), 60)
            : nextSizeMl
            ? `${nextSizeMl} ml`
            : existing.size;

        const nextCategories =
          allowed.categories !== undefined || allowed.category !== undefined
            ? sanitizeStringList(
                [
                  allowed.category ?? existing.category,
                  ...(Array.isArray(allowed.categories) ? allowed.categories : existing.categories || []),
                ],
                12,
                80
              )
            : sanitizeStringList(
                [existing.category, ...(existing.categories || [])],
                12,
                80
              );
        const primaryCategory =
          (allowed.category ? sanitizePlainText(String(allowed.category), 120) : '') ||
          nextCategories[0] ||
          existing.category ||
          'Perfumería';

        const gallery =
          allowed.galleryImages !== undefined
            ? Array.from(
                new Set(
                  (Array.isArray(allowed.galleryImages) ? allowed.galleryImages : [])
                    .filter((u: any) => typeof u === 'string' && u.trim())
                    .map((u: string) => u.trim())
                )
              ).slice(0, 12)
            : Array.isArray(existing.galleryImages)
            ? existing.galleryImages
            : [];

        const nextMainImage =
          allowed.mainImage !== undefined
            ? typeof allowed.mainImage === 'string'
              ? allowed.mainImage.trim()
              : ''
            : existing.mainImage || gallery[0] || '';

        const updated: Product = {
          ...existing,
          name:
            allowed.name !== undefined
              ? sanitizePlainText(String(allowed.name), 200) || existing.name
              : existing.name,
          brand:
            allowed.brand !== undefined
              ? sanitizePlainText(String(allowed.brand), 120) || 'SIRO'
              : existing.brand,
          gender:
            allowed.gender !== undefined
              ? sanitizePlainText(String(allowed.gender), 60)
              : existing.gender,
          concentration:
            allowed.concentration !== undefined
              ? sanitizePlainText(String(allowed.concentration), 80)
              : existing.concentration,
          size: nextSizeLabel,
          sizeMl: nextSizeMl,
          description:
            allowed.description !== undefined
              ? sanitizePlainText(String(allowed.description), 2500)
              : existing.description,
          olfactoryFamily:
            allowed.olfactoryFamily !== undefined
              ? sanitizePlainText(String(allowed.olfactoryFamily), 120)
              : existing.olfactoryFamily,
          topNotes:
            allowed.topNotes !== undefined
              ? sanitizePlainText(String(allowed.topNotes), 400)
              : existing.topNotes,
          heartNotes:
            allowed.heartNotes !== undefined
              ? sanitizePlainText(String(allowed.heartNotes), 400)
              : existing.heartNotes,
          baseNotes:
            allowed.baseNotes !== undefined
              ? sanitizePlainText(String(allowed.baseNotes), 400)
              : existing.baseNotes,
          mainAccords:
            allowed.mainAccords !== undefined
              ? sanitizeStringList(allowed.mainAccords, 16, 60)
              : existing.mainAccords || [],
          recommendedSeason:
            allowed.recommendedSeason !== undefined
              ? sanitizeStringList(allowed.recommendedSeason, 10, 60)
              : existing.recommendedSeason || [],
          usageOccasion:
            allowed.usageOccasion !== undefined
              ? sanitizeStringList(allowed.usageOccasion, 12, 60)
              : existing.usageOccasion || [],
          category: primaryCategory,
          categories: nextCategories,
          collection: syncedCollectionNames[0] || '',
          collections: syncedCollectionNames,
          collectionIds: syncedCollectionIds,
          tags:
            allowed.tags !== undefined
              ? sanitizeStringList(allowed.tags, 20, 50)
              : existing.tags || [],
          mainImage: nextMainImage || undefined,
          galleryImages: gallery,
          catalogStatus: nextCatalogStatus,
          productStatus: nextProductStatus,
          archivedAt:
            nextCatalogStatus === 'archivado' ? existing.archivedAt || nowIso : undefined,
          customAttributes:
            allowed.customAttributes && typeof allowed.customAttributes === 'object'
              ? allowed.customAttributes
              : existing.customAttributes || {},
          // Campos ERP preservados intactos (sin modificación posible desde la ficha)
          id,
          code: existing.code,
          price: Number(existing.price || 0),
          wholesalePrice: existing.wholesalePrice,
          creditPrice: existing.creditPrice,
          cost: Number(existing.cost || 0),
          stock: Number(existing.stock || 0),
          minStock: Number(existing.minStock || 0),
          taxRate: existing.taxRate,
          taxType: existing.taxType,
          bodega: existing.bodega,
          stockPorBodega: existing.stockPorBodega,
          updatedAt: nowIso,
        };

        await deps.setDocResilient('productos', id, updated, false);
        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'ACTUALIZAR_FICHA_PRODUCTO',
          modulo: 'FICHAS_PRODUCTOS',
          tabla: 'productos',
          registroId: id,
          detalle: {
            name: updated.name,
            catalogStatus: nextCatalogStatus,
            collections: syncedCollectionNames,
          },
        });
        emitRealtime('products', 'updated', id, req.user?.email, updated.name);
        if (hasCollectionUpdate) {
          emitRealtime('collections', 'updated', id, req.user?.email, updated.name);
        }
        res.json({
          ...updated,
          collectionIds: syncedCollectionIds,
        });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando ficha de producto') });
      }
    }
  );

  router.patch(
    '/siro/product-sheets/:id/status',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['productos.publicar', 'fichas_productos.publicar', 'fichas_productos.editar', 'productos.editar', 'inventario.crear']
    ),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('productos', id)) as Product | null;
        if (!existing) return res.status(404).json({ error: 'Producto no encontrado.' });

        const rawStatus = String(req.body?.catalogStatus || '').trim().toLowerCase();
        if (!['borrador', 'publicado', 'archivado'].includes(rawStatus)) {
          return res.status(400).json({ error: 'Estado de publicación inválido. Use borrador, publicado o archivado.' });
        }
        const catalogStatus = rawStatus as 'borrador' | 'publicado' | 'archivado';
        const nowIso = new Date().toISOString();
        const productStatus =
          catalogStatus === 'archivado'
            ? 'archivado'
            : catalogStatus === 'borrador'
            ? 'borrador'
            : Number(existing.stock || 0) > 0
            ? 'activo'
            : 'agotado';

        const updated: Product = {
          ...existing,
          catalogStatus,
          productStatus,
          archivedAt: catalogStatus === 'archivado' ? existing.archivedAt || nowIso : undefined,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('productos', id, updated, false);
        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'CAMBIAR_ESTADO_PUBLICACION_FICHA',
          modulo: 'FICHAS_PRODUCTOS',
          tabla: 'productos',
          registroId: id,
          detalle: { name: updated.name, catalogStatus },
        });
        emitRealtime('products', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cambiando estado de publicación') });
      }
    }
  );

  // ===========================================================================
  // 3. ESPACIOS DE ALMACENAMIENTO E INVENTARIO TRANSACCIONAL
  // ===========================================================================
  router.get(
    '/siro/spaces',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ver', 'productos.ver', 'ventas.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const spaces = (await deps.getCollectionData('bodegas')) as Bodega[];
        res.json({ spaces });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo espacios de almacenamiento') });
      }
    }
  );

  router.post(
    '/siro/spaces',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'inventario.ajustes']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const name = sanitizePlainText(b.name || b.nombre || '', 120);
        if (!name) return res.status(400).json({ error: 'El nombre del espacio es obligatorio.' });
        const id = String(b.id || `bod_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
        const space: Bodega = {
          id,
          code: sanitizePlainText(b.code || b.codigo || `ESP-${String(Date.now()).slice(-4)}`, 40),
          name,
          description: sanitizePlainText(b.description || b.descripcion || '', 400),
          location: sanitizePlainText(b.location || b.ubicacion || '', 200),
          manager: sanitizePlainText(b.manager || '', 120),
          capacity: Math.max(0, Number(b.capacity ?? 0)),
          isDefault: Boolean(b.isDefault),
          status: ['Activa', 'Inactiva', 'Mantenimiento'].includes(String(b.status))
            ? (b.status as Bodega['status'])
            : 'Activa',
        };
        await deps.setDocResilient('bodegas', id, space, false);
        emitRealtime('spaces', 'created', id, req.user?.email, space.name);
        res.status(201).json(space);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando espacio') });
      }
    }
  );

  router.put(
    '/siro/spaces/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'inventario.ajustes']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('bodegas', id)) as Bodega | null;
        if (!existing) return res.status(404).json({ error: 'Espacio de almacenamiento no encontrado.' });
        const b = sanitizeInputValueDeep(req.body || {});
        const updated: Bodega = {
          ...existing,
          code: b.code !== undefined ? sanitizePlainText(b.code, 40) : existing.code,
          name: b.name !== undefined ? sanitizePlainText(b.name, 120) : existing.name,
          description: b.description !== undefined ? sanitizePlainText(b.description, 400) : existing.description,
          location: b.location !== undefined ? sanitizePlainText(b.location, 200) : existing.location,
          manager: b.manager !== undefined ? sanitizePlainText(b.manager, 120) : existing.manager,
          capacity: b.capacity !== undefined ? Math.max(0, Number(b.capacity)) : existing.capacity,
          status: ['Activa', 'Inactiva', 'Mantenimiento'].includes(String(b.status))
            ? (b.status as Bodega['status'])
            : existing.status,
          isDefault: b.isDefault !== undefined ? Boolean(b.isDefault) : existing.isDefault,
        };
        await deps.setDocResilient('bodegas', id, updated, false);
        emitRealtime('spaces', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando espacio') });
      }
    }
  );

  router.delete(
    '/siro/spaces/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'inventario.ajustes']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        await deps.deleteDocResilient('bodegas', id);
        emitRealtime('spaces', 'deleted', id, req.user?.email);
        res.json({ ok: true, id });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando espacio') });
      }
    }
  );

  /**
   * Transactional inventory movement: entrada, salida, ajuste, danado_perdida, traslado.
   * Never allows stock to drop below 0.
   */
  router.post(
    '/siro/inventory/adjust',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ajustes', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const productId = String(b.productId || '').trim();
        const type = String(b.type || 'ajuste').trim().toLowerCase();
        const quantity = Number(b.quantity);
        const reason = sanitizePlainText(b.reason || 'Ajuste operativo', 120);
        const notes = sanitizePlainText(b.notes || '', 300);
        const targetSpace = b.targetSpace ? sanitizePlainText(b.targetSpace, 120) : undefined;

        if (!productId) return res.status(400).json({ error: 'Debe seleccionar un producto.' });
        if (!Number.isFinite(quantity) || quantity <= 0) {
          return res.status(400).json({ error: 'La cantidad debe ser estrictamente mayor a 0.' });
        }
        if (!['entrada', 'salida', 'ajuste_positivo', 'ajuste_negativo', 'danado', 'perdida', 'traslado'].includes(type)) {
          return res.status(400).json({ error: 'Tipo de movimiento de inventario inválido.' });
        }

        const result = await withInventoryLock(async () => {
          const pool = deps.getPool();
          const nowIso = new Date().toISOString();
          const actor = req.user?.email || 'ADMIN';
          let product = (await deps.getDocResilient('productos', productId)) as Product | null;
          if (!product) {
            throw new Error('Producto no encontrado en inventario.');
          }

          const currentStock = Number(product.stock || 0);
          const isDecrement = type === 'salida' || type === 'ajuste_negativo' || type === 'danado' || type === 'perdida';
          let nextStock = currentStock;

          if (type === 'entrada' || type === 'ajuste_positivo') {
            nextStock = Number((currentStock + quantity).toFixed(2));
          } else if (isDecrement) {
            if (currentStock < quantity) {
              throw new Error(
                `Stock insuficiente para ${product.name}. Disponible: ${currentStock}, solicitado: ${quantity}.`
              );
            }
            nextStock = Number((currentStock - quantity).toFixed(2));
          } else if (type === 'traslado') {
            if (!targetSpace) throw new Error('Debe especificar el espacio de destino para trasladar.');
            nextStock = currentStock; // Total stock stays equal while space changes
          }

          if (pool) {
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              const rowRes = await client.query(
                `SELECT id, stock_actual FROM public.productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR id::text = $1 OR ($2 <> '' AND LOWER(TRIM(codigo)) = LOWER($2)) FOR UPDATE LIMIT 1`,
                [String(productId).trim(), String(product.code || '').trim()]
              );
              if (rowRes.rows?.[0]) {
                const dbStock = Number(rowRes.rows[0].stock_actual || 0);
                if (isDecrement && dbStock < quantity) {
                  throw new Error(`Stock insuficiente en base de datos (${dbStock}).`);
                }
                const dbNext =
                  type === 'entrada' || type === 'ajuste_positivo'
                    ? Number((dbStock + quantity).toFixed(2))
                    : isDecrement
                    ? Number((dbStock - quantity).toFixed(2))
                    : dbStock;
                const resolvedBodega = targetSpace || product.bodega || 'Bodega Principal';
                await client.query(
                  `UPDATE public.productos
                   SET
                     stock_actual = $1,
                     bodega = $2,
                     estado_producto = CASE
                       WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                         THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                       WHEN $1::numeric <= 0
                         THEN 'agotado'
                       ELSE 'activo'
                     END,
                     updated_at = NOW(),
                     extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                       'stock', $1::numeric,
                       'bodega', $2::text,
                       'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                       'productStatus', CASE
                         WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                           THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                         WHEN $1::numeric <= 0
                           THEN 'agotado'
                         ELSE 'activo'
                       END
                     )
                   WHERE id = $3`,
                  [dbNext, resolvedBodega, rowRes.rows[0].id]
                );
                nextStock = dbNext;
              }
              await client.query('COMMIT');
            } catch (err) {
              await client.query('ROLLBACK').catch(() => {});
              throw err;
            } finally {
              client.release();
            }
          }

          const updatedProduct: Product = {
            ...product,
            stock: nextStock,
            bodega: targetSpace || product.bodega,
            productStatus:
              product.productStatus === 'archivado'
                ? 'archivado'
                : nextStock <= 0
                ? 'agotado'
                : 'activo',
            updatedAt: nowIso,
          };
          await deps.setDocResilient('productos', product.id, updatedProduct, false);

          const movType: InventoryMovement['type'] =
            type === 'entrada' || type === 'ajuste_positivo'
              ? 'entrada'
              : type === 'traslado'
              ? 'ajuste_entrada'
              : 'salida';
          const movId = `mov_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
          const unitCost = Number(product.cost || 0);
          const movDoc: InventoryMovement = {
            id: movId,
            productId: product.id,
            productCode: product.code,
            productName: product.name,
            type: movType,
            quantity,
            previousStock: currentStock,
            newStock: nextStock,
            unitCost,
            totalValue: Number((quantity * unitCost).toFixed(2)),
            concept:
              type === 'traslado'
                ? `Traslado hacia ${targetSpace}${notes ? ` · ${notes}` : ''}`
                : `${reason}${notes ? ` · ${notes}` : ''}`,
            reference: `INV-${String(Date.now()).slice(-6)}`,
            user: actor,
            date: nowIso,
            bodegaNombre: targetSpace || product.bodega,
          };
          await deps.setDocResilient('movimientos_inventario', movId, movDoc, false);

          if (type !== 'entrada') {
            const adjId = `adj_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
            const adjDoc: InventoryAdjustment = {
              id: adjId,
              code: `AJ-${String(Date.now()).slice(-6)}`,
              date: nowIso,
              productId: product.id,
              productCode: product.code,
              productName: product.name,
              type: type === 'ajuste_positivo' ? 'entrada' : 'salida',
              reason: (type === 'danado' ? 'dañado' : type === 'perdida' ? 'perdida' : 'otro') as InventoryAdjustment['reason'],
              quantity,
              unitCost,
              totalCost: Number((quantity * unitCost).toFixed(2)),
              notes: `${reason}${notes ? ` · ${notes}` : ''}`,
              user: actor,
            };
            await deps.setDocResilient('ajustes_inventario', adjId, adjDoc, false);
          }

          return { product: updatedProduct, movement: movDoc };
        });

        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: `INVENTARIO_${type.toUpperCase()}`,
          modulo: 'INVENTARIO',
          tabla: 'productos',
          registroId: productId,
          detalle: { quantity, reason, newStock: result.product.stock },
        });
        emitRealtime('inventory', 'adjusted', productId, req.user?.email, result.product.name);
        emitRealtime('products', 'updated', productId, req.user?.email, result.product.name);
        res.json(result);
      } catch (e: any) {
        const msg = e?.message || 'Error ajustando inventario';
        const status = /insuficiente|no encontrado|inválido|especificar/i.test(msg) ? 400 : 500;
        res.status(status).json({ error: status === 400 ? msg : safeServerErrorMessage(e, msg) });
      }
    }
  );

  // ===========================================================================
  // 4. COLECCIONES VISUALES
  // ===========================================================================
  router.get(
    '/siro/collections',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['colecciones.ver', 'inventario.ver', 'productos.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const [rawCollections, allProducts] = await Promise.all([
          deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
          deps.getCollectionData('productos') as Promise<Product[]>,
        ]);
        const prodById = new Map(allProducts.map((p) => [String(p.id || '').trim().toLowerCase(), p]));
        const prodByCode = new Map(
          allProducts
            .filter((p) => p.code)
            .map((p) => [String(p.code || '').trim().toLowerCase(), p])
        );

        const collections = rawCollections
          .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0))
          .map((c) => {
            const orderedIds: string[] = [];
            const seen = new Set<string>();
            const pushUnique = (pid?: string) => {
              const clean = String(pid || '').trim();
              if (!clean) return;
              const key = clean.toLowerCase();
              if (seen.has(key)) return;
              seen.add(key);
              orderedIds.push(clean);
            };
            // 1. Mantener el orden manual de c.productIds resolviendo id o SKU a id canónico
            for (const rawPid of Array.isArray(c.productIds) ? c.productIds : []) {
              const token = String(rawPid || '').trim().toLowerCase();
              if (!token) continue;
              const matched = prodById.get(token) || prodByCode.get(token);
              if (matched) pushUnique(matched.id);
              else pushUnique(rawPid);
            }
            // Solo se incluyen productos agregados manualmente en siro_collections.productIds
            return {
              ...c,
              isActive: c.isActive !== false,
              productIds: orderedIds,
            };
          });
        res.json({ collections });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando colecciones') });
      }
    }
  );

  const syncCollectionMembersToProducts = async (
    targetColId: string,
    targetColDoc: SiroCollection | null,
    prevProductIds: string[],
    nowIso: string,
    prevColMeta?: { name?: string; slug?: string }
  ): Promise<boolean> => {
    const [allCollections, allProducts] = await Promise.all([
      deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
      deps.getCollectionData('productos') as Promise<Product[]>,
    ]);
    const nextCollections = targetColDoc
      ? [...allCollections.filter((c) => c.id !== targetColId), targetColDoc]
      : allCollections.filter((c) => c.id !== targetColId);

    const affectedSet = new Set<string>(
      [
        ...prevProductIds,
        ...(targetColDoc?.productIds || []),
      ]
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const matchTokens = new Set<string>(
      [
        targetColId,
        targetColDoc?.name,
        targetColDoc?.slug,
        prevColMeta?.name,
        prevColMeta?.slug,
      ]
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean)
    );

    let updatedAny = false;
    for (const p of allProducts) {
      const pidLower = String(p.id || '').trim().toLowerCase();
      const codeLower = String(p.code || '').trim().toLowerCase();
      const matchesTarget =
        affectedSet.has(pidLower) ||
        (codeLower && affectedSet.has(codeLower)) ||
        (Array.isArray(p.collectionIds) &&
          p.collectionIds.some((id) => matchTokens.has(String(id || '').trim().toLowerCase()))) ||
        (Array.isArray(p.collections) &&
          p.collections.some((name) => matchTokens.has(String(name || '').trim().toLowerCase()))) ||
        Boolean(p.collection && matchTokens.has(String(p.collection).trim().toLowerCase()));

      if (!matchesTarget) continue;

      const resolved = resolveProductCollections(
        {
          ...p,
          collectionIds: Array.isArray(p.collectionIds)
            ? p.collectionIds.filter((cid) => !matchTokens.has(String(cid || '').trim().toLowerCase()))
            : [],
          collections: Array.isArray(p.collections)
            ? p.collections.filter((cn) => !matchTokens.has(String(cn || '').trim().toLowerCase()))
            : [],
          collection:
            p.collection && matchTokens.has(String(p.collection).trim().toLowerCase())
              ? ''
              : p.collection,
        },
        nextCollections
      );

      const prevIds = Array.isArray(p.collectionIds) ? p.collectionIds : [];
      const prevNames = Array.isArray(p.collections) ? p.collections : p.collection ? [p.collection] : [];
      const idsChanged =
        prevIds.length !== resolved.collectionIds.length ||
        prevIds.some((x, i) => x !== resolved.collectionIds[i]);
      const namesChanged =
        prevNames.length !== resolved.collectionNames.length ||
        prevNames.some((x, i) => x !== resolved.collectionNames[i]);
      const primaryChanged = (p.collection || '') !== (resolved.collectionNames[0] || '');

      if (idsChanged || namesChanged || primaryChanged) {
        updatedAny = true;
        await deps.setDocResilient(
          'productos',
          p.id,
          {
            ...p,
            collection: resolved.collectionNames[0] || '',
            collections: resolved.collectionNames,
            collectionIds: resolved.collectionIds,
            updatedAt: nowIso,
          },
          false
        );
      }
    }
    return updatedAny;
  };

  router.post(
    '/siro/collections',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['colecciones.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const name = sanitizePlainText(b.name || '', 140);
        if (!name) return res.status(400).json({ error: 'El nombre de la colección es obligatorio.' });

        const existing = (await deps.getCollectionData('siro_collections')) as SiroCollection[];
        const id = String(b.id || `scol_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
        const nowIso = new Date().toISOString();
        const colDoc: SiroCollection = {
          id,
          name,
          slug: slugify(b.slug || name) || id,
          description: sanitizePlainText(b.description || '', 1000),
          coverImage: typeof b.coverImage === 'string' ? b.coverImage : '',
          category: b.category ? sanitizePlainText(b.category, 100) : '',
          displayOrder:
            b.displayOrder !== undefined ? Number(b.displayOrder) : existing.length,
          isActive: b.isActive === undefined ? true : Boolean(b.isActive),
          productIds: Array.isArray(b.productIds)
            ? Array.from(new Set(b.productIds.map((x: any) => String(x))))
            : [],
          visualConfig: b.visualConfig && typeof b.visualConfig === 'object' ? b.visualConfig : {},
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('siro_collections', id, colDoc, false);
        const productsChanged = await syncCollectionMembersToProducts(id, colDoc, [], nowIso);
        emitRealtime('collections', 'created', id, req.user?.email, colDoc.name);
        if (productsChanged) {
          emitRealtime('products', 'updated', id, req.user?.email, colDoc.name);
        }
        res.status(201).json(colDoc);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando colección') });
      }
    }
  );

  router.put(
    '/siro/collections/reorder',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['colecciones.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const orderedIds: string[] = Array.isArray(req.body?.orderedIds)
          ? req.body.orderedIds.map((x: any) => String(x))
          : [];
        const existing = (await deps.getCollectionData('siro_collections')) as SiroCollection[];
        const map = new Map(existing.map((c) => [c.id, c]));
        const nowIso = new Date().toISOString();

        for (let i = 0; i < orderedIds.length; i++) {
          const item = map.get(orderedIds[i]);
          if (item) {
            await deps.setDocResilient(
              'siro_collections',
              item.id,
              { ...item, displayOrder: i, updatedAt: nowIso },
              false
            );
          }
        }
        emitRealtime('collections', 'reordered', undefined, req.user?.email);
        const updated = ((await deps.getCollectionData('siro_collections')) as SiroCollection[]).sort(
          (a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)
        );
        res.json({ collections: updated });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error reordenando colecciones') });
      }
    }
  );

  router.put(
    '/siro/collections/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['colecciones.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_collections', id)) as SiroCollection | null;
        if (!existing) return res.status(404).json({ error: 'Colección no encontrada.' });
        const b = sanitizeInputValueDeep(req.body || {});
        const nowIso = new Date().toISOString();
        const prevProductIds = Array.isArray(existing.productIds) ? [...existing.productIds] : [];
        const updated: SiroCollection = {
          ...existing,
          name: b.name !== undefined ? sanitizePlainText(b.name, 140) : existing.name,
          slug: b.slug !== undefined ? slugify(b.slug) : existing.slug,
          description: b.description !== undefined ? sanitizePlainText(b.description, 1000) : existing.description,
          coverImage: b.coverImage !== undefined ? String(b.coverImage || '') : existing.coverImage,
          category: b.category !== undefined ? sanitizePlainText(b.category, 100) : existing.category,
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.displayOrder,
          isActive: b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
          productIds: Array.isArray(b.productIds)
            ? Array.from(new Set(b.productIds.map((x: any) => String(x))))
            : existing.productIds,
          visualConfig:
            b.visualConfig && typeof b.visualConfig === 'object' ? b.visualConfig : existing.visualConfig,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('siro_collections', id, updated, false);
        const productsChanged = await syncCollectionMembersToProducts(
          id,
          updated,
          prevProductIds,
          nowIso,
          { name: existing.name, slug: existing.slug }
        );
        emitRealtime('collections', 'updated', id, req.user?.email, updated.name);
        if (productsChanged) {
          emitRealtime('products', 'updated', id, req.user?.email, updated.name);
        }
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando colección') });
      }
    }
  );

  router.delete(
    '/siro/collections/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['colecciones.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_collections', id)) as SiroCollection | null;
        await deps.deleteDocResilient('siro_collections', id);
        const productsChanged = await syncCollectionMembersToProducts(
          id,
          null,
          Array.isArray(existing?.productIds) ? existing.productIds : [],
          new Date().toISOString(),
          existing ? { name: existing.name, slug: existing.slug } : undefined
        );
        emitRealtime('collections', 'deleted', id, req.user?.email);
        if (productsChanged) {
          emitRealtime('products', 'updated', id, req.user?.email);
        }
        res.json({ ok: true, id });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando colección') });
      }
    }
  );

  // ===========================================================================
  // 5. ATRIBUTOS DINÁMICOS Y CATEGORÍAS
  // ===========================================================================
  router.get(
    '/siro/attributes',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.ver', 'inventario.ver', 'productos.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const attributes = ((await deps.getCollectionData('siro_attributes')) as SiroAttribute[]).sort(
          (a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)
        );
        res.json({ attributes });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando atributos') });
      }
    }
  );

  router.post(
    '/siro/attributes',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const name = sanitizePlainText(b.name || '', 120);
        if (!name) return res.status(400).json({ error: 'El nombre del atributo es obligatorio.' });
        const fieldType = String(b.fieldType || 'texto').trim();
        if (!VALID_ATTR_TYPES.has(fieldType)) {
          return res.status(400).json({ error: 'Tipo de atributo inválido.' });
        }

        const existing = (await deps.getCollectionData('siro_attributes')) as SiroAttribute[];
        const id = String(b.id || `sattr_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
        const key = slugify(b.key || name).replace(/-/g, '_') || id;
        const nowIso = new Date().toISOString();
        const attrDoc: SiroAttribute = {
          id,
          name,
          key,
          fieldType: fieldType as SiroAttribute['fieldType'],
          required: Boolean(b.required),
          options: Array.isArray(b.options)
            ? b.options.map((o: any) => sanitizePlainText(String(o), 100)).filter(Boolean)
            : [],
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.length,
          isActive: b.isActive === undefined ? true : Boolean(b.isActive),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('siro_attributes', id, attrDoc, false);
        emitRealtime('attributes', 'created', id, req.user?.email, attrDoc.name);
        res.status(201).json(attrDoc);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando atributo') });
      }
    }
  );

  router.put(
    '/siro/attributes/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_attributes', id)) as SiroAttribute | null;
        if (!existing) return res.status(404).json({ error: 'Atributo no encontrado.' });
        const b = sanitizeInputValueDeep(req.body || {});
        const nextType = b.fieldType !== undefined ? String(b.fieldType) : existing.fieldType;
        if (!VALID_ATTR_TYPES.has(nextType)) {
          return res.status(400).json({ error: 'Tipo de atributo inválido.' });
        }
        const updated: SiroAttribute = {
          ...existing,
          name: b.name !== undefined ? sanitizePlainText(b.name, 120) : existing.name,
          key: b.key !== undefined ? slugify(b.key).replace(/-/g, '_') : existing.key,
          fieldType: nextType as SiroAttribute['fieldType'],
          required: b.required !== undefined ? Boolean(b.required) : existing.required,
          options: Array.isArray(b.options)
            ? b.options.map((o: any) => sanitizePlainText(String(o), 100)).filter(Boolean)
            : existing.options,
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.displayOrder,
          isActive: b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
          updatedAt: new Date().toISOString(),
        };
        await deps.setDocResilient('siro_attributes', id, updated, false);
        emitRealtime('attributes', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando atributo') });
      }
    }
  );

  router.delete(
    '/siro/attributes/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        await deps.deleteDocResilient('siro_attributes', id);
        emitRealtime('attributes', 'deleted', id, req.user?.email);
        res.json({ ok: true, id });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando atributo') });
      }
    }
  );

  router.get(
    '/siro/categories',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.ver', 'inventario.ver', 'productos.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const categories = ((await deps.getCollectionData('siro_categories')) as SiroCategory[]).sort(
          (a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)
        );
        res.json({ categories });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando categorías') });
      }
    }
  );

  router.post(
    '/siro/categories',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const name = sanitizePlainText(b.name || '', 120);
        if (!name) return res.status(400).json({ error: 'El nombre de la categoría es obligatorio.' });
        const existing = (await deps.getCollectionData('siro_categories')) as SiroCategory[];
        const id = String(b.id || `scat_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
        const nowIso = new Date().toISOString();
        const catDoc: SiroCategory = {
          id,
          name,
          slug: slugify(b.slug || name) || id,
          description: b.description ? sanitizePlainText(b.description, 400) : '',
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.length,
          isActive: b.isActive === undefined ? true : Boolean(b.isActive),
          parentId: b.parentId ? String(b.parentId) : undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('siro_categories', id, catDoc, false);
        emitRealtime('categories', 'created', id, req.user?.email, catDoc.name);
        res.status(201).json(catDoc);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando categoría') });
      }
    }
  );

  router.put(
    '/siro/categories/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_categories', id)) as SiroCategory | null;
        if (!existing) return res.status(404).json({ error: 'Categoría no encontrada.' });
        const b = sanitizeInputValueDeep(req.body || {});
        const updated: SiroCategory = {
          ...existing,
          name: b.name !== undefined ? sanitizePlainText(b.name, 120) : existing.name,
          slug: b.slug !== undefined ? slugify(b.slug) : existing.slug,
          description: b.description !== undefined ? sanitizePlainText(b.description, 400) : existing.description,
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.displayOrder,
          isActive: b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
          updatedAt: new Date().toISOString(),
        };
        await deps.setDocResilient('siro_categories', id, updated, false);
        emitRealtime('categories', 'updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando categoría') });
      }
    }
  );

  router.delete(
    '/siro/categories/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['atributos.editar', 'inventario.crear']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        await deps.deleteDocResilient('siro_categories', id);
        emitRealtime('categories', 'deleted', id, req.user?.email);
        res.json({ ok: true, id });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando categoría') });
      }
    }
  );

  // ===========================================================================
  // 6. SIRO CLUB (CÓDIGOS, PREMIOS, PROBABILIDADES, ESTADÍSTICAS, CANJE ATÓMICO)
  // ===========================================================================
  router.get(
    '/siro/club/codes',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'ventas.ver']),
    async (req: AuthRequest, res) => {
      try {
        let codes = (await deps.getCollectionData('siro_club_codes')) as SiroClubCode[];
        const statusFilter = String(req.query.status || '').trim().toUpperCase();
        const q = String(req.query.q || '').trim().toUpperCase();
        codes = codes.map((c) => ({ ...c, status: computeEffectiveCodeStatus(c) }));
        if (statusFilter && statusFilter !== 'TODOS') {
          codes = codes.filter((c) => c.status === statusFilter);
        }
        if (q) {
          codes = codes.filter(
            (c) =>
              c.code.toUpperCase().includes(q) ||
              String(c.prizeName || '').toUpperCase().includes(q) ||
              String(c.batchId || '').toUpperCase().includes(q) ||
              String(c.orderRef || '').toUpperCase().includes(q)
          );
        }
        codes.sort((a, b) => Date.parse(b.issuedAt || '') - Date.parse(a.issuedAt || ''));
        res.json({ codes, total: codes.length });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error listando códigos SIRO CLUB') });
      }
    }
  );

  router.post(
    '/siro/club/codes/generate',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.codigos', 'siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const quantity = Number(b.quantity ?? 1);
        const result = await generateClubCodes(storeAdapter, {
          quantity,
          expiresAt: b.expiresAt ? String(b.expiresAt) : undefined,
          channel: b.channel ? String(b.channel) : 'TIENDA_FISICA',
          notes: b.notes ? String(b.notes) : undefined,
          actor: req.user?.email || 'ADMIN',
        });
        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'GENERAR_CODIGOS_SIRO_CLUB',
          modulo: 'SIRO_CLUB',
          tabla: 'siro_club_codes',
          registroId: result.batchId,
          detalle: { quantity: result.codes.length, batchId: result.batchId },
        });
        emitRealtime('siro_club', 'codes_generated', result.batchId, req.user?.email);
        res.status(201).json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'Error generando códigos SIRO CLUB' });
      }
    }
  );

  router.delete(
    '/siro/club/batches/:batchId',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.codigos', 'siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const batchId = decodeURIComponent(String(req.params.batchId || '')).trim();
        const includeRedeemed =
          String(req.query.includeRedeemed || '').toLowerCase() === 'true' ||
          Boolean(req.body?.includeRedeemed);

        const result = await deleteClubCodeBatch(storeAdapter, {
          batchId,
          includeRedeemed,
          actor: req.user?.email || 'ADMIN',
        });

        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'ELIMINAR_LOTE_CODIGOS_SIRO_CLUB',
          modulo: 'SIRO_CLUB',
          tabla: 'siro_club_codes',
          registroId: result.batchId,
          detalle: {
            batchId: result.batchId,
            deletedCount: result.deletedCount,
            skippedRedeemedCount: result.skippedRedeemedCount,
            totalInBatch: result.totalInBatch,
            includeRedeemed,
          },
        });
        emitRealtime('siro_club', 'batch_deleted', result.batchId, req.user?.email, `Lote ${result.batchId} (${result.deletedCount})`);
        res.json({
          ok: true,
          batchId: result.batchId,
          totalInBatch: result.totalInBatch,
          deletedCount: result.deletedCount,
          skippedRedeemedCount: result.skippedRedeemedCount,
        });
      } catch (e: any) {
        const code = Number(e?.statusCode);
        if (code === 400 || code === 404 || code === 409) {
          return res.status(code).json({ error: e?.message });
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando lote de códigos SIRO CLUB') });
      }
    }
  );

  router.post(
    '/siro/club/codes/issue-for-sale',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.crear', 'siro_club.codigos', 'siro_club.canjear']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const orderRef = sanitizePlainText(b.orderRef || 'VENTA', 80).trim();
        const enabled = await issueClubCodeForSale(storeAdapter, {
          orderRef,
          code: b.code ? String(b.code) : undefined,
          clientName: b.clientName ? String(b.clientName) : undefined,
          validityDays: b.validityDays !== undefined ? Number(b.validityDays) : undefined,
          channel: b.channel ? String(b.channel) : 'VENTA_POS',
          notes: b.notes ? String(b.notes) : undefined,
          actor: req.user?.email || 'VENTAS',
        });
        await deps.recordAudit({
          usuario: req.user?.email || 'VENTAS',
          rol: req.user?.role,
          accion: 'HABILITAR_CODIGO_SIRO_CLUB_VENTA',
          modulo: 'SIRO_CLUB',
          tabla: 'siro_club_codes',
          registroId: enabled.id,
          detalle: { code: enabled.code, status: enabled.status, orderRef },
        });
        emitRealtime('siro_club', 'code_enabled_for_sale', enabled.id, req.user?.email, `${enabled.code} · ${orderRef}`);
        res.status(200).json({ code: enabled });
      } catch (e: any) {
        const status = Number(e?.statusCode) === 409 ? 409 : 400;
        res.status(status).json({ error: e?.message || 'Error habilitando código SIRO CLUB para la venta' });
      }
    }
  );

  router.patch(
    '/siro/club/codes/:id/deactivate',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.codigos']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_club_codes', id)) as SiroClubCode | null;
        if (!existing) return res.status(404).json({ error: 'Código no encontrado.' });
        if (existing.status === 'UTILIZADO') {
          return res.status(400).json({ error: 'No se puede desactivar un código ya canjeado.' });
        }
        const nowIso = new Date().toISOString();
        const updated: SiroClubCode = {
          ...existing,
          status: 'DESACTIVADO',
          history: [
            ...(Array.isArray(existing.history) ? existing.history : []),
            {
              at: nowIso,
              action: 'DESACTIVADO',
              actor: req.user?.email || 'ADMIN',
              details: sanitizePlainText(req.body?.reason || 'Desactivado manualmente', 160),
            },
          ],
        };
        await deps.setDocResilient('siro_club_codes', id, updated, false);
        emitRealtime('siro_club', 'code_deactivated', id, req.user?.email, updated.code);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error desactivando código') });
      }
    }
  );

  router.get(
    '/siro/club/codes/export.csv',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'reportes.exportar']),
    async (_req: AuthRequest, res) => {
      try {
        const codes = (await deps.getCollectionData('siro_club_codes')) as SiroClubCode[];
        const csv = exportCodesToCsv(codes);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="siro-club-codigos.csv"');
        res.send('\uFEFF' + csv);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error exportando códigos CSV') });
      }
    }
  );

  router.get(
    '/siro/club/prizes',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'ventas.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const prizes = ((await deps.getCollectionData('siro_club_prizes')) as SiroClubPrize[]).sort(
          (a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0)
        );
        res.json({ prizes });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error listando premios SIRO CLUB') });
      }
    }
  );

  router.post(
    '/siro/club/prizes',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const name = sanitizePlainText(b.name || '', 120);
        if (!name) return res.status(400).json({ error: 'El nombre del premio es obligatorio.' });

        const existing = (await deps.getCollectionData('siro_club_prizes')) as SiroClubPrize[];
        const id = String(b.id || `sprize_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`);
        const nowIso = new Date().toISOString();
        const prize: SiroClubPrize = {
          id,
          name,
          description: sanitizePlainText(b.description || '', 400),
          prizeType: [
            'descuento_porcentaje',
            'descuento_fijo',
            'producto_gratis',
            'muestra_gratis',
            'envio_gratis',
            'regalo_especial',
            'sin_premio',
            'otro',
          ].includes(String(b.prizeType))
            ? (b.prizeType as SiroClubPrize['prizeType'])
            : 'descuento_porcentaje',
          discountPercent: Math.max(0, Math.min(100, Number(b.discountPercent ?? 0))),
          imageOrIcon: sanitizePlainText(b.imageOrIcon || 'gift', 300),
          probability: Math.max(0, Math.min(100, Number(b.probability ?? 0))),
          availableQty: Math.max(0, Math.floor(Number(b.availableQty ?? 100))),
          claimedQty: Math.max(0, Math.floor(Number(b.claimedQty ?? 0))),
          status: b.status === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO',
          startsAt: b.startsAt ? String(b.startsAt) : undefined,
          endsAt: b.endsAt ? String(b.endsAt) : undefined,
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.length,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await deps.setDocResilient('siro_club_prizes', id, prize, false);
        emitRealtime('siro_club', 'prize_created', id, req.user?.email, prize.name);
        res.status(201).json(prize);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando premio') });
      }
    }
  );

  router.put(
    '/siro/club/prizes/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        const existing = (await deps.getDocResilient('siro_club_prizes', id)) as SiroClubPrize | null;
        if (!existing) return res.status(404).json({ error: 'Premio no encontrado.' });
        const b = sanitizeInputValueDeep(req.body || {});
        const updated: SiroClubPrize = {
          ...existing,
          name: b.name !== undefined ? sanitizePlainText(b.name, 120) : existing.name,
          description: b.description !== undefined ? sanitizePlainText(b.description, 400) : existing.description,
          prizeType: b.prizeType !== undefined ? b.prizeType : existing.prizeType,
          discountPercent:
            b.discountPercent !== undefined
              ? Math.max(0, Math.min(100, Number(b.discountPercent)))
              : existing.discountPercent,
          imageOrIcon: b.imageOrIcon !== undefined ? String(b.imageOrIcon || '') : existing.imageOrIcon,
          probability:
            b.probability !== undefined
              ? Math.max(0, Math.min(100, Number(b.probability)))
              : existing.probability,
          availableQty:
            b.availableQty !== undefined ? Math.max(0, Math.floor(Number(b.availableQty))) : existing.availableQty,
          status: b.status === 'INACTIVO' ? 'INACTIVO' : b.status === 'ACTIVO' ? 'ACTIVO' : existing.status,
          startsAt: b.startsAt !== undefined ? (b.startsAt ? String(b.startsAt) : undefined) : existing.startsAt,
          endsAt: b.endsAt !== undefined ? (b.endsAt ? String(b.endsAt) : undefined) : existing.endsAt,
          updatedAt: new Date().toISOString(),
        };
        await deps.setDocResilient('siro_club_prizes', id, updated, false);
        emitRealtime('siro_club', 'prize_updated', id, req.user?.email, updated.name);
        res.json(updated);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando premio') });
      }
    }
  );

  router.delete(
    '/siro/club/prizes/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const id = String(req.params.id);
        await deps.deleteDocResilient('siro_club_prizes', id);
        emitRealtime('siro_club', 'prize_deleted', id, req.user?.email);
        res.json({ ok: true, id });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando premio') });
      }
    }
  );

  router.post(
    '/siro/club/probabilities/save',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.probabilidades', 'siro_club.premios']),
    async (req: AuthRequest, res) => {
      try {
        const allocations = Array.isArray(req.body?.allocations) ? req.body.allocations : [];
        const result = await validateAndSaveProbabilities(storeAdapter, {
          allocations,
          label: req.body?.label,
          notes: req.body?.notes,
          actor: req.user?.email || 'ADMIN',
        });
        await deps.recordAudit({
          usuario: req.user?.email || 'ADMIN',
          rol: req.user?.role,
          accion: 'ACTUALIZAR_PROBABILIDADES_SIRO_CLUB',
          modulo: 'SIRO_CLUB',
          tabla: 'siro_club_probability_versions',
          registroId: result.version.id,
          detalle: { versionNumber: result.version.versionNumber },
        });
        emitRealtime('siro_club', 'probabilities_saved', result.version.id, req.user?.email);
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'Error guardando probabilidades' });
      }
    }
  );

  router.get(
    '/siro/club/probabilities/versions',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'siro_club.probabilidades']),
    async (_req: AuthRequest, res) => {
      try {
        const versions = (await deps.getCollectionData('siro_club_probability_versions')).sort(
          (a: any, b: any) => Number(b.versionNumber || 0) - Number(a.versionNumber || 0)
        );
        res.json({ versions });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error listando versiones de probabilidad') });
      }
    }
  );

  router.post(
    '/siro/club/probabilities/restore/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.probabilidades']),
    async (req: AuthRequest, res) => {
      try {
        const result = await restoreProbabilityVersion(
          storeAdapter,
          String(req.params.id),
          req.user?.email || 'ADMIN'
        );
        emitRealtime('siro_club', 'probabilities_restored', result.version.id, req.user?.email);
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'Error restaurando versión de probabilidad' });
      }
    }
  );

  router.get(
    '/siro/club/stats',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'reportes.ver']),
    async (_req: AuthRequest, res) => {
      try {
        const [codes, prizes, activations] = await Promise.all([
          deps.getCollectionData('siro_club_codes'),
          deps.getCollectionData('siro_club_prizes'),
          deps.getCollectionData('siro_club_activations'),
        ]);
        const stats = computeSiroClubStats(codes as SiroClubCode[], prizes as SiroClubPrize[]);
        res.json({
          stats,
          recentActivations: activations
            .sort((a: any, b: any) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
            .slice(0, 50),
        });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error calculando estadísticas SIRO CLUB') });
      }
    }
  );

  router.post(
    '/siro/club/validate',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.ver', 'siro_club.canjear', 'ventas.crear']),
    async (req: AuthRequest, res) => {
      try {
        const result = await validateClubCode(storeAdapter, String(req.body?.code || ''), {
          ipAddress: req.ip,
          actor: req.user?.email || 'ADMIN',
        });
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'Error validando código' });
      }
    }
  );

  router.post(
    '/siro/club/spin',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.canjear', 'siro_club.codigos']),
    async (req: AuthRequest, res) => {
      try {
        const result = await executeAtomicSpin(storeAdapter, String(req.body?.code || ''), {
          ipAddress: req.ip,
          actor: req.user?.email || 'ADMIN',
        });
        if (result.code.id !== 'master_dev') {
          emitRealtime('siro_club', 'spun', result.code.id, req.user?.email, result.code.code);
        }
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'No se pudo girar la ruleta con este código' });
      }
    }
  );

  router.post(
    '/siro/club/redeem',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['siro_club.canjear', 'ventas.crear']),
    async (req: AuthRequest, res) => {
      try {
        const result = await executeAtomicRedeem(storeAdapter, {
          code: String(req.body?.code || ''),
          orderRef: req.body?.orderRef ? String(req.body.orderRef) : undefined,
          saleSubtotal: req.body?.saleSubtotal !== undefined ? Number(req.body.saleSubtotal) : undefined,
          actor: req.user?.email || 'ADMIN',
          ipAddress: req.ip,
        });
        if (result.code.id !== 'master_dev') {
          emitRealtime('siro_club', 'redeemed', result.code.id, req.user?.email, result.code.code);
        }
        res.json(result);
      } catch (e: any) {
        res.status(400).json({ error: e?.message || 'No se pudo canjear el código' });
      }
    }
  );

  // ===========================================================================
  // 7. DEVOLUCIONES CON REGLA DE ESTADO DE PRODUCTO + VENTAS SIRO
  // ===========================================================================
  router.post(
    '/siro/returns',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.notas', 'ventas.anular', 'inventario.ajustes']),
    async (req: AuthRequest, res) => {
      try {
        const b = sanitizeInputValueDeep(req.body || {});
        const invoiceId = String(b.invoiceId || '').trim();
        const condition = String(b.condition || 'sellable').toLowerCase(); // 'sellable' | 'damaged'
        const reason = sanitizePlainText(b.reason || 'Devolución de cliente', 240);
        const items: Array<{ productId: string; quantity: number; price?: number }> = Array.isArray(b.items)
          ? b.items
          : [];
        if (!invoiceId) return res.status(400).json({ error: 'Debe especificar la venta o factura origen.' });
        if (items.length === 0) return res.status(400).json({ error: 'Debe indicar al menos un producto devuelto.' });

        const invoice = (await deps.getDocResilient('ventas', invoiceId)) as Invoice | null;
        if (!invoice) return res.status(404).json({ error: 'Venta origen no encontrada.' });

        const nowIso = new Date().toISOString();
        const actor = req.user?.email || 'ADMIN';
        let totalRefund = 0;

        for (const it of items) {
          const qty = Math.max(0, Number(it.quantity || 0));
          if (qty <= 0) continue;
          const prod = (await deps.getDocResilient('productos', String(it.productId))) as Product | null;
          if (!prod) continue;
          const unitPrice = Number(it.price ?? prod.price ?? 0);
          totalRefund += qty * unitPrice;

          if (condition === 'sellable') {
            const nextStock = Number((Number(prod.stock || 0) + qty).toFixed(2));
            await deps.setDocResilient(
              'productos',
              prod.id,
              {
                ...prod,
                stock: nextStock,
                productStatus: prod.productStatus === 'archivado' ? 'archivado' : 'activo',
                updatedAt: nowIso,
              },
              false
            );
            const movId = `mov_ret_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
            await deps.setDocResilient('movimientos_inventario', movId, {
              id: movId,
              productId: prod.id,
              productCode: prod.code,
              productName: prod.name,
              type: 'entrada',
              quantity: qty,
              previousStock: Number(prod.stock || 0),
              newStock: nextStock,
              unitCost: Number(prod.cost || 0),
              totalValue: Number((qty * Number(prod.cost || 0)).toFixed(2)),
              concept: `Devolución vendible (${invoice.number || invoice.id}): ${reason}`,
              reference: invoice.number || invoice.id,
              user: actor,
              date: nowIso,
            });
          } else {
            // Damaged return: do not restock sellable shelf, record loss/damaged adjustment
            const adjId = `adj_ret_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
            await deps.setDocResilient('ajustes_inventario', adjId, {
              id: adjId,
              code: `DEV-DAN-${String(Date.now()).slice(-5)}`,
              date: nowIso,
              productId: prod.id,
              productCode: prod.code,
              productName: prod.name,
              type: 'salida',
              reason: 'dañado',
              quantity: qty,
              unitCost: Number(prod.cost || 0),
              totalCost: Number((qty * Number(prod.cost || 0)).toFixed(2)),
              notes: `Devolución por producto dañado (${invoice.number || invoice.id}): ${reason}`,
              user: actor,
            });
          }
        }

        const noteId = `nc_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
        const noteDoc = {
          id: noteId,
          number: `NC-${String(Date.now()).slice(-6)}`,
          type: 'credito',
          date: nowIso,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number || invoice.id,
          client: invoice.client || { id: 'cli-generic', name: 'Consumidor Final', ruc: 'CF' },
          reason,
          items,
          subtotal: Number(totalRefund.toFixed(2)),
          taxTotal: 0,
          total: Number(totalRefund.toFixed(2)),
          restockInventory: condition === 'sellable',
          condition,
          status: 'activa',
        };
        await deps.setDocResilient('notas_credito_debito', noteId, noteDoc, false);

        emitRealtime('returns', 'created', noteId, actor);
        emitRealtime('inventory', 'updated', undefined, actor);
        emitRealtime('products', 'updated', undefined, actor);
        res.status(201).json(noteDoc);
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando devolución') });
      }
    }
  );

  // ===========================================================================
  // 8. DASHBOARD & REPORTES EN TIEMPO REAL DESDE BASE DE DATOS
  // ===========================================================================
  router.get(
    '/siro/dashboard/summary',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['dashboard.ver', 'reportes.ver', 'ventas.ver']),
    async (req: AuthRequest, res) => {
      try {
        const [products, invoices, movements, clubCodes, clubPrizes] = await Promise.all([
          deps.getCollectionData('productos') as Promise<Product[]>,
          deps.getCollectionData('ventas') as Promise<Invoice[]>,
          deps.getCollectionData('movimientos_inventario') as Promise<InventoryMovement[]>,
          deps.getCollectionData('siro_club_codes') as Promise<SiroClubCode[]>,
          deps.getCollectionData('siro_club_prizes') as Promise<SiroClubPrize[]>,
        ]);

        const fromMs = req.query.from ? Date.parse(String(req.query.from)) : NaN;
        const toMs = req.query.to ? Date.parse(String(req.query.to) + 'T23:59:59.999Z') : NaN;

        const now = new Date();
        const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const startOfWeek = startOfDay - 6 * 86400000;
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

        const validSales = invoices.filter(
          (inv) => inv.status !== 'anulada' && inv.status !== 'temporal' && inv.documentType !== 'proforma'
        );

        const filteredSales = validSales.filter((inv) => {
          const ts = Date.parse(inv.date || '');
          if (!Number.isFinite(ts)) return true;
          if (Number.isFinite(fromMs) && ts < fromMs) return false;
          if (Number.isFinite(toMs) && ts > toMs) return false;
          return true;
        });

        let dailySales = 0;
        let weeklySales = 0;
        let monthlySales = 0;
        let totalRevenue = 0;
        let totalCost = 0;

        const productSalesMap = new Map<string, { productId: string; name: string; quantity: number; revenue: number }>();

        for (const inv of validSales) {
          const ts = Date.parse(inv.date || '');
          const amt = Number(inv.total || 0);
          if (Number.isFinite(ts)) {
            if (ts >= startOfDay) dailySales += amt;
            if (ts >= startOfWeek) weeklySales += amt;
            if (ts >= startOfMonth) monthlySales += amt;
          }
        }

        for (const inv of filteredSales) {
          totalRevenue += Number(inv.total || 0);
          let invCost = Number(inv.costoTotalVenta || 0);
          if (Array.isArray(inv.items)) {
            for (const it of inv.items) {
              const pid = String(it.productId || it.code || it.name || 'item');
              const cur = productSalesMap.get(pid) || {
                productId: pid,
                name: String(it.name || 'Producto'),
                quantity: 0,
                revenue: 0,
              };
              const qty = Number(it.quantity || 0);
              const sub = Number(it.subtotal ?? qty * Number(it.price || 0));
              cur.quantity += qty;
              cur.revenue += sub;
              productSalesMap.set(pid, cur);
              if (invCost === 0) {
                const matchedProd = products.find((p) => p.id === it.productId || p.code === it.code);
                invCost += qty * Number(matchedProd?.cost || 0);
              }
            }
          }
          totalCost += invCost;
        }

        const activeProducts = products.filter((p) => (p.productStatus || 'activo') !== 'archivado');
        const outOfStockProducts = activeProducts.filter((p) => Number(p.stock || 0) <= 0);
        const lowStockProducts = activeProducts.filter(
          (p) => Number(p.stock || 0) > 0 && Number(p.stock || 0) <= Number(p.minStock || 5)
        );
        const availableProducts = activeProducts.filter((p) => Number(p.stock || 0) > 0);

        const topProducts = Array.from(productSalesMap.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 8);

        const recentMovements = [...movements]
          .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''))
          .slice(0, 12);

        const clubStats = computeSiroClubStats(clubCodes, clubPrizes);

        res.json({
          metrics: {
            dailySales: Number(dailySales.toFixed(2)),
            weeklySales: Number(weeklySales.toFixed(2)),
            monthlySales: Number(monthlySales.toFixed(2)),
            totalRevenue: Number(totalRevenue.toFixed(2)),
            totalProfit: Number((totalRevenue - totalCost).toFixed(2)),
            registeredProductsCount: activeProducts.length,
            availableProductsCount: availableProducts.length,
            lowStockCount: lowStockProducts.length,
            outOfStockCount: outOfStockProducts.length,
          },
          topProducts,
          recentMovements,
          clubStats,
        });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando resumen de panel SIRO') });
      }
    }
  );

  // Sincronización forzada de vistas públicas y limpieza de caché (PostgREST + extra_json + tiempo real)
  router.post(
    '/siro/catalog/sync-refresh',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR'],
      ['catalogo_api.ver', 'productos.ver', 'productos.editar', 'inventario.ajustes', 'colecciones.ver', 'siro_club.ver']
    ),
    async (req: AuthRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const pool = deps.getPool();
      const nowIso = new Date().toISOString();
      let postgrestReloaded = false;
      let reconciledProducts = 0;
      const warnings: string[] = [];

      interface ViewCheck {
        view: string;
        label: string;
        viewExists: boolean;
        baseCount: number;
        viewCount: number | null;
        inSync: boolean;
        error?: string;
      }

      const views: ViewCheck[] = [];

      try {
        if (pool) {
          // 1. Reconciliar columnas unificadas y extra_json en public.productos
          await pool.query(
            `UPDATE public.productos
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
               atributos_personalizados_json = CASE
                 WHEN (atributos_personalizados_json IS NULL OR atributos_personalizados_json = '{}'::jsonb) AND jsonb_typeof(extra_json->'customAttributes') = 'object'
                   THEN extra_json->'customAttributes'
                 ELSE COALESCE(atributos_personalizados_json, '{}'::jsonb)
               END
             WHERE extra_json IS NOT NULL`
          ).catch(() => {});

          const recRes = await pool.query(
            `UPDATE public.productos
             SET
               estado_producto = CASE
                 WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                   THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                 WHEN COALESCE(stock_actual, 0) <= 0
                   THEN 'agotado'
                 ELSE 'activo'
               END,
               updated_at = NOW(),
               extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                 'stock', COALESCE(stock_actual, 0),
                 'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                 'productStatus', CASE
                   WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                     THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                   WHEN COALESCE(stock_actual, 0) <= 0
                     THEN 'agotado'
                   ELSE 'activo'
                 END
               )
             WHERE
               extra_json IS NULL
               OR COALESCE(extra_json->>'stock', '') !~ '^-?[0-9]+(\\.[0-9]+)?$'
               OR (extra_json->>'stock')::numeric IS DISTINCT FROM COALESCE(stock_actual, 0)
               OR (
                 LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) NOT IN ('archivado', 'borrador')
                 AND (
                   (COALESCE(stock_actual, 0) <= 0 AND (LOWER(TRIM(COALESCE(extra_json->>'productStatus', ''))) <> 'agotado' OR LOWER(TRIM(COALESCE(estado_producto, ''))) <> 'agotado'))
                   OR (COALESCE(stock_actual, 0) > 0 AND (LOWER(TRIM(COALESCE(extra_json->>'productStatus', ''))) <> 'activo' OR LOWER(TRIM(COALESCE(estado_producto, ''))) <> 'activo'))
                 )
               )`
          );
          reconciledProducts = Number(recRes.rowCount || 0);

          // 2. Forzar recarga inmediata de caché de esquema en Supabase PostgREST
          try {
            await pool.query(`NOTIFY pgrst, 'reload schema'`);
            postgrestReloaded = true;
          } catch (notifyErr: any) {
            warnings.push(`No se pudo enviar NOTIFY pgrst: ${notifyErr?.message || 'sin permiso'}`);
          }

          // 3. Auditar conteo en vivo de las 5 vistas públicas vs sus tablas base
          const checks: Array<{ view: string; label: string; baseSql: string }> = [
            {
              view: 'catalogo_productos_siro',
              label: 'Productos publicados',
              baseSql: `SELECT COUNT(*)::int AS cnt FROM public.productos p
                        WHERE (CASE
                          WHEN LOWER(TRIM(COALESCE(p.estado_catalogo, ''))) IN ('borrador', 'publicado', 'archivado')
                            THEN LOWER(TRIM(p.estado_catalogo))
                          WHEN LOWER(TRIM(COALESCE(p.extra_json->>'catalogStatus', ''))) IN ('borrador', 'publicado', 'archivado')
                            THEN LOWER(TRIM(p.extra_json->>'catalogStatus'))
                          WHEN LOWER(TRIM(COALESCE(p.estado_producto, p.extra_json->>'productStatus', ''))) = 'borrador' THEN 'borrador'
                          WHEN LOWER(TRIM(COALESCE(p.estado_producto, p.extra_json->>'productStatus', ''))) = 'archivado' THEN 'archivado'
                          ELSE 'publicado'
                        END) = 'publicado'`,
            },
            {
              view: 'catalogo_colecciones_siro',
              label: 'Colecciones activas',
              baseSql: `SELECT COUNT(*)::int AS cnt FROM public.siro_collections WHERE COALESCE(is_active, TRUE) = TRUE`,
            },
            {
              view: 'catalogo_categorias_siro',
              label: 'Categorías activas',
              baseSql: `SELECT COUNT(*)::int AS cnt FROM public.siro_categories WHERE COALESCE(is_active, TRUE) = TRUE`,
            },
            {
              view: 'catalogo_atributos_siro',
              label: 'Atributos activos',
              baseSql: `SELECT COUNT(*)::int AS cnt FROM public.siro_attributes WHERE COALESCE(is_active, TRUE) = TRUE`,
            },
            {
              view: 'catalogo_siro_club_premios',
              label: 'Premios SIRO CLUB activos',
              baseSql: `SELECT COUNT(*)::int AS cnt FROM public.siro_club_prizes WHERE UPPER(TRIM(COALESCE(status, ''))) = 'ACTIVO'`,
            },
          ];

          for (const ch of checks) {
            let baseCount = 0;
            try {
              const bRes = await pool.query(ch.baseSql);
              baseCount = Number(bRes.rows?.[0]?.cnt || 0);
            } catch (bErr: any) {
              warnings.push(`Error contando tabla base para ${ch.view}: ${bErr?.message || 'desconocido'}`);
            }

            try {
              const vRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM public.${ch.view}`);
              const viewCount = Number(vRes.rows?.[0]?.cnt || 0);
              const inSync = viewCount === baseCount;
              if (!inSync) {
                warnings.push(`La vista ${ch.view} tiene ${viewCount} fila(s) y la tabla base tiene ${baseCount}.`);
              }
              views.push({
                view: ch.view,
                label: ch.label,
                viewExists: true,
                baseCount,
                viewCount,
                inSync,
              });
            } catch (vErr: any) {
              const errMsg = vErr?.message || 'Vista no disponible';
              warnings.push(`La vista public.${ch.view} no respondió: ejecuta supabase_siro_catalog_public.sql en Supabase.`);
              views.push({
                view: ch.view,
                label: ch.label,
                viewExists: false,
                baseCount,
                viewCount: null,
                inSync: false,
                error: errMsg,
              });
            }
          }
        } else {
          const [products, collections, categories, attributes, prizes] = await Promise.all([
            deps.getCollectionData('productos') as Promise<Product[]>,
            deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
            deps.getCollectionData('siro_categories') as Promise<SiroCategory[]>,
            deps.getCollectionData('siro_attributes') as Promise<SiroAttribute[]>,
            deps.getCollectionData('siro_club_prizes') as Promise<SiroClubPrize[]>,
          ]);
          const localPairs: Array<{ view: string; label: string; count: number }> = [
            {
              view: 'catalogo_productos_siro',
              label: 'Productos publicados',
              count: products.filter((p) => resolveEffectiveCatalogStatus(p) === 'publicado').length,
            },
            {
              view: 'catalogo_colecciones_siro',
              label: 'Colecciones activas',
              count: collections.filter((c) => c.isActive !== false).length,
            },
            {
              view: 'catalogo_categorias_siro',
              label: 'Categorías activas',
              count: categories.filter((c) => c.isActive !== false).length,
            },
            {
              view: 'catalogo_atributos_siro',
              label: 'Atributos activos',
              count: attributes.filter((a) => a.isActive !== false).length,
            },
            {
              view: 'catalogo_siro_club_premios',
              label: 'Premios SIRO CLUB activos',
              count: prizes.filter((pr) => String(pr.status || '').toUpperCase() === 'ACTIVO').length,
            },
          ];
          for (const lp of localPairs) {
            views.push({
              view: lp.view,
              label: lp.label,
              viewExists: true,
              baseCount: lp.count,
              viewCount: lp.count,
              inSync: true,
            });
          }
        }

        // 4. Notificar en tiempo real a todos los clientes conectados para refrescar sus datos
        const actor = req.user?.email || 'system';
        const domains: SiroRealtimeDomain[] = [
          'products',
          'inventory',
          'collections',
          'categories',
          'attributes',
          'siro_club',
        ];
        for (const domain of domains) {
          emitRealtime(domain, 'cache_cleared', undefined, actor, 'Limpieza de caché y verificación de vistas');
        }

        const allInSync = views.every((v) => v.inSync);
        res.json({
          ok: true,
          mode: pool ? 'postgres' : 'local',
          allInSync,
          postgrestReloaded,
          reconciledProducts,
          views,
          warnings,
          checkedAt: nowIso,
        });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error verificando vistas públicas y limpiando caché') });
      }
    }
  );

  // ===========================================================================
  // 9. API EXTERNA PARA CATÁLOGO DIGITAL SIRO (/api/catalog/v1/*)
  //    Nunca expone precios de costo internos ni información privada contable.
  // ===========================================================================
  router.use('/catalog/v1', (req: Request, res: Response, next) => {
    if (!req.path.startsWith('/media/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  router.get('/catalog/v1/products', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const [products, collections] = await Promise.all([
        deps.getCollectionData('productos') as Promise<Product[]>,
        deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
      ]);
      const activeCollections = collections.filter((c) => c.isActive !== false);
      const colSlugById = new Map(activeCollections.map((c) => [c.id.toLowerCase(), String(c.slug || '').toLowerCase()]));
      const categoryFilter = String(req.query.category || '').trim().toLowerCase();
      const collectionFilter = String(req.query.collection || '').trim().toLowerCase();
      const tagFilter = String(req.query.tag || '').trim().toLowerCase();
      const published = products
        .filter((p) => resolveEffectiveCatalogStatus(p) === 'publicado')
        .map((p) => formatCatalogPublicProduct(p, activeCollections))
        .filter((p) =>
          !categoryFilter
            ? true
            : p.categories.some((c) => c.toLowerCase() === categoryFilter)
        )
        .filter((p) =>
          !collectionFilter
            ? true
            : (p.collection && p.collection.toLowerCase() === collectionFilter) ||
              p.collections.some((c) => c.toLowerCase() === collectionFilter) ||
              p.collectionIds.some(
                (cid) =>
                  cid.toLowerCase() === collectionFilter ||
                  colSlugById.get(cid.toLowerCase()) === collectionFilter
              )
        )
        .filter((p) =>
          !tagFilter ? true : p.tags.some((t) => t.toLowerCase() === tagFilter)
        );
      res.json({ products: published, count: published.length });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error exponiendo catálogo de perfumes') });
    }
  });

  router.get('/catalog/v1/products/:id', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const id = String(req.params.id);
      const [product, collections] = await Promise.all([
        deps.getDocResilient('productos', id) as Promise<Product | null>,
        deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
      ]);
      if (!product || resolveEffectiveCatalogStatus(product) !== 'publicado') {
        return res.status(404).json({ error: 'Producto no disponible en el catálogo público.' });
      }
      const activeCollections = collections.filter((c) => c.isActive !== false);
      res.json({ product: formatCatalogPublicProduct(product, activeCollections) });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo detalle de perfume') });
    }
  });

  router.get('/catalog/v1/collections', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const [collections, products] = await Promise.all([
        deps.getCollectionData('siro_collections') as Promise<SiroCollection[]>,
        deps.getCollectionData('productos') as Promise<Product[]>,
      ]);
      const activeCollections = collections
        .filter((c) => c.isActive !== false)
        .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
      const publishedProducts = products.filter((p) => resolveEffectiveCatalogStatus(p) === 'publicado');
      const prodById = new Map(publishedProducts.map((p) => [String(p.id || '').trim().toLowerCase(), p]));
      const prodByCode = new Map(
        publishedProducts
          .filter((p) => p.code)
          .map((p) => [String(p.code || '').trim().toLowerCase(), p])
      );

      const active = activeCollections.map((c) => {
        const ordered: Product[] = [];
        const seenIds = new Set<string>();
        const pushUnique = (p?: Product) => {
          if (!p) return;
          const key = String(p.id || '');
          if (!key || seenIds.has(key)) return;
          seenIds.add(key);
          ordered.push(p);
        };

        // 1. Mantener el orden manual definido en c.productIds (soporta id o código)
        for (const rawPid of c.productIds || []) {
          const token = String(rawPid || '').trim().toLowerCase();
          if (!token) continue;
          pushUnique(prodById.get(token) || prodByCode.get(token));
        }

        // Solo se incluyen productos agregados manualmente en siro_collections.productIds

        return {
          id: c.id,
          name: c.name,
          slug: c.slug,
          description: c.description,
          coverImage: c.coverImage || null,
          category: c.category || null,
          displayOrder: c.displayOrder,
          visualConfig: c.visualConfig || {},
          products: ordered.map((p) => formatCatalogPublicProduct(p, activeCollections)),
        };
      });
      res.json({ collections: active, count: active.length });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo colecciones públicas') });
    }
  });

  router.get('/catalog/v1/categories', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const categories = ((await deps.getCollectionData('siro_categories')) as SiroCategory[])
        .filter((c) => c.isActive !== false)
        .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
      res.json({ categories });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo categorías públicas') });
    }
  });

  router.get('/catalog/v1/attributes', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const attributes = ((await deps.getCollectionData('siro_attributes')) as SiroAttribute[])
        .filter((a) => a.isActive !== false)
        .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
      res.json({ attributes });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo atributos públicos') });
    }
  });

  const CLUB_WHEEL_COLORS = ['#941B38', '#F3EFE6', '#17464A', '#C6DAE7', '#111111', '#F3EFE6'];

  const maskSiroClubCode = (rawCode: string): string => {
    const parts = normalizeSiroCode(rawCode).split('-');
    if (parts.length === 3 && parts[0] === 'SIRO') {
      return `SIRO-****-${parts[2]}`;
    }
    return normalizeSiroCode(rawCode);
  };

  const buildClubCardCompat = (codeObj: SiroClubCode, effectiveStatus?: string) => {
    const st = String(effectiveStatus || codeObj.status || 'DISPONIBLE').toUpperCase();
    const estado =
      st === 'UTILIZADO'
        ? 'UTILIZADA'
        : st === 'VENCIDO'
        ? 'VENCIDA'
        : st === 'DESACTIVADO'
        ? 'BLOQUEADA'
        : 'ACTIVA';
    const expMs = codeObj.expiresAt ? Date.parse(codeObj.expiresAt) : NaN;
    const diasRestantes = Number.isFinite(expMs)
      ? Math.max(0, Math.ceil((expMs - Date.now()) / 86_400_000))
      : null;
    const hasSpun = st === 'RECLAMADO' || st === 'UTILIZADO';
    const canSpin = st === 'DISPONIBLE' || st === 'HABILITADO';
    return {
      codigoEnmascarado: maskSiroClubCode(codeObj.code),
      estado,
      clienteId: null,
      clienteNombre: 'Cliente SIRO CLUB',
      fechaActivacion: codeObj.claimedAt || codeObj.issuedAt || null,
      fechaVencimiento: codeObj.expiresAt || null,
      diasRestantes,
      porcentajeDescuento: hasSpun ? Number(codeObj.discountPercent || 0) : null,
      premioLabel: hasSpun ? codeObj.prizeName || null : null,
      giroRealizado: hasSpun,
      puedeReclamar: false,
      puedeGirar: canSpin,
      puedeCanjear: st === 'RECLAMADO',
    };
  };

  const loadClubWheelSegments = async () => {
    try {
      const prizes = ((await deps.getCollectionData('siro_club_prizes')) as SiroClubPrize[])
        .filter((p) => p.status === 'ACTIVO')
        .sort((a, b) => Number(a.displayOrder || 0) - Number(b.displayOrder || 0));
      if (prizes.length < 2) return undefined;
      return prizes.map((p, idx) => ({
        id: p.id,
        label: p.name,
        porcentaje: Number(p.discountPercent || 0),
        color: CLUB_WHEEL_COLORS[idx % CLUB_WHEEL_COLORS.length],
        orden: Number(p.displayOrder || idx + 1),
      }));
    } catch {
      return undefined;
    }
  };

  router.post('/catalog/v1/club/validate', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const rawInput = String(req.body?.code || req.body?.codigo || '');
      const [result, segmentosDisponibles] = await Promise.all([
        validateClubCode(storeAdapter, normalizeSiroCode(rawInput), {
          ipAddress: req.ip,
          actor: 'CATALOGO_DIGITAL',
        }),
        loadClubWheelSegments(),
      ]);
      const tarjeta = result.code
        ? buildClubCardCompat(result.code, result.effectiveStatus || result.code.status)
        : null;
      res.json({
        valid: result.valid,
        reason: result.reason,
        ...(!result.valid && result.reason ? { error: result.reason } : {}),
        status: result.effectiveStatus,
        code: result.code
          ? {
              code: result.code.code,
              status: result.code.status,
              prizeName: result.code.prizeName,
              prizeType: result.code.prizeType,
              discountPercent: result.code.discountPercent,
              expiresAt: result.code.expiresAt,
            }
          : null,
        tarjeta,
        ...(segmentosDisponibles ? { segmentosDisponibles } : {}),
      });
    } catch (e: any) {
      res.status(400).json({ error: e?.message || 'Código inválido' });
    }
  });

  router.post('/catalog/v1/club/spin', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const rawInput = String(req.body?.code || req.body?.codigo || '');
      const result = await executeAtomicSpin(storeAdapter, rawInput, {
        ipAddress: req.ip,
        actor: 'CATALOGO_DIGITAL',
      });
      const segmentosDisponibles = await loadClubWheelSegments();
      if (result.code.id !== 'master_dev') {
        emitRealtime('siro_club', 'spun', result.code.id, 'CATALOGO_DIGITAL', result.code.code);
      }
      res.json({
        ok: true,
        code: result.code.code,
        status: result.code.status,
        prize: {
          id: result.prize.id,
          name: result.prize.name,
          description: result.prize.description,
          prizeType: result.prize.prizeType,
          discountPercent: result.prize.discountPercent,
          imageOrIcon: result.prize.imageOrIcon,
        },
        premio: {
          id: result.prize.id,
          label: result.prize.name,
          porcentaje: Number(result.prize.discountPercent || 0),
        },
        tarjeta: buildClubCardCompat(result.code, result.code.status),
        ...(segmentosDisponibles ? { segmentosDisponibles } : {}),
      });
    } catch (e: any) {
      res.status(400).json({ error: e?.message || 'No se pudo procesar el giro de ruleta' });
    }
  });

  router.post('/catalog/v1/club/redeem', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const rawInput = String(req.body?.code || req.body?.codigo || '');
      const result = await executeAtomicRedeem(storeAdapter, {
        code: rawInput,
        orderRef: req.body?.orderRef ? String(req.body.orderRef) : undefined,
        saleSubtotal: req.body?.saleSubtotal !== undefined ? Number(req.body.saleSubtotal) : undefined,
        actor: 'CATALOGO_DIGITAL',
        ipAddress: req.ip,
      });
      if (result.code.id !== 'master_dev') {
        emitRealtime('siro_club', 'redeemed', result.code.id, 'CATALOGO_DIGITAL', result.code.code);
      }
      res.json({
        ok: true,
        code: result.code.code,
        status: result.code.status,
        prizeName: result.code.prizeName,
        discountPercent: result.code.discountPercent,
        discountAmount: result.discountAmount,
        tarjeta: buildClubCardCompat(result.code, result.code.status),
      });
    } catch (e: any) {
      res.status(400).json({ error: e?.message || 'No se pudo canjear el código' });
    }
  });

  // Pedidos Web / WhatsApp (validación estricta de premios SIRO CLUB + stock atómico)
  router.get(
    '/siro/web-orders',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.ver', 'productos.ver', 'dashboard.ver']),
    async (req: AuthRequest, res: Response) => {
      try {
        const limit = req.query.limit ? Number(req.query.limit) : 100;
        const orders = await listWebOrders(storeAdapter, limit);
        res.json({ orders, count: orders.length });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error obteniendo pedidos web/WhatsApp') });
      }
    }
  );

  router.post(
    '/siro/web-orders/:id/confirm',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.crear', 'inventario.ajustar', 'inventario.crear']),
    async (req: AuthRequest, res: Response) => {
      try {
        const orderId = String(req.params.id || '').trim();
        const actor = req.user?.email || 'ADMIN';
        const order = await confirmWebOrder(storeAdapter, orderId, actor, req.ip);
        emitRealtime('products', 'updated', order.id, actor, order.orderNumber);
        emitRealtime('inventory', 'adjusted', order.id, actor, order.orderNumber);
        emitRealtime('siro_club', 'web_order_confirmed', order.id, actor, order.orderNumber);
        await deps.recordAudit({
          usuario: actor,
          rol: req.user?.role,
          accion: 'CONFIRMAR_PEDIDO_WEB',
          modulo: 'INVENTARIO',
          tabla: 'siro_web_orders',
          registroId: order.id,
          detalle: {
            orderNumber: order.orderNumber,
            channel: order.channel,
            customerName: order.customerName,
            total: order.total,
            stockUpdates: order.stockUpdates,
          },
        });
        res.json({ ok: true, order });
      } catch (e: any) {
        res.status(400).json({ ok: false, error: e?.message || 'No se pudo confirmar el pedido.' });
      }
    }
  );

  router.post(
    '/siro/web-orders/:id/cancel',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.crear', 'inventario.ajustar', 'inventario.crear']),
    async (req: AuthRequest, res: Response) => {
      try {
        const orderId = String(req.params.id || '').trim();
        const actor = req.user?.email || 'ADMIN';
        const order = await cancelWebOrder(storeAdapter, orderId);
        emitRealtime('siro_club', 'web_order_cancelled', order.id, actor, order.orderNumber);
        await deps.recordAudit({
          usuario: actor,
          rol: req.user?.role,
          accion: 'CANCELAR_PEDIDO_WEB',
          modulo: 'INVENTARIO',
          tabla: 'siro_web_orders',
          registroId: order.id,
          detalle: {
            orderNumber: order.orderNumber,
            channel: order.channel,
            customerName: order.customerName,
          },
        });
        res.json({ ok: true, order });
      } catch (e: any) {
        res.status(400).json({ ok: false, error: e?.message || 'No se pudo cancelar el pedido.' });
      }
    }
  );

  router.post('/catalog/v1/orders/preview', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const promoCode = req.body?.promoCode || req.body?.code || req.body?.codigo || null;
      const preview = await previewWebOrder(storeAdapter, {
        items: req.body?.items,
        promoCode: promoCode ? String(promoCode) : null,
      });
      res.status(preview.ok ? 200 : 400).json(preview);
    } catch (e: any) {
      res.status(400).json({
        ok: false,
        valido: false,
        porcentajeDescuento: 0,
        montoDescuentoEstimado: 0,
        diasRestantes: null,
        subtotal: 0,
        shipping: 0,
        total: 0,
        error: e?.message || 'No se pudo validar el pedido.',
      });
    }
  });

  router.post('/catalog/v1/orders', async (req: Request, res: Response) => {
    if (!checkCatalogApiKey(req, res)) return;
    try {
      const promoCode = req.body?.promoCode || req.body?.code || req.body?.codigo || null;
      const order = await createAtomicWebOrder(storeAdapter, {
        items: req.body?.items,
        customerName: req.body?.customerName,
        customerPhone: req.body?.customerPhone,
        customerNotes: req.body?.customerNotes,
        channel: req.body?.channel,
        promoCode: promoCode ? String(promoCode) : null,
        ipAddress: req.ip,
      });
      emitRealtime('siro_club', 'web_order_created', order.id, 'CATALOGO_WEB', order.orderNumber);
      void sendWebOrderPushAlert(
        {
          getCollection: deps.getCollectionData,
          setDoc: deps.setDocResilient,
          deleteDoc: deps.deleteDocResilient,
        },
        order
      ).catch(() => {});
      res.status(201).json({
        ok: true,
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        stockDeducted: false,
        message:
          'Pedido registrado como pendiente. El stock y el cupón solo se aplicarán al confirmar la venta manualmente.',
        subtotal: order.subtotal,
        shipping: order.shipping,
        discountPercent: order.discountPercent,
        discountAmount: order.discountAmount,
        total: order.total,
        maskedCode: order.maskedCode || null,
        prizeName: order.prizeName || null,
        stockUpdates: {},
        ...(order.tarjeta ? { tarjeta: order.tarjeta } : {}),
      });
    } catch (e: any) {
      res.status(400).json({
        ok: false,
        error: e?.message || 'No se pudo registrar el pedido.',
      });
    }
  });

  return router;
}
