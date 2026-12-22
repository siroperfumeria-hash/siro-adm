import type { Pool } from 'pg';
import type { Product, SiroClubCode, SiroClubPrizeType } from '../types';
import { sanitizePlainText } from '../utils/sanitizeExport';
import {
  computeEffectiveCodeStatus,
  generateSiroCodeSegment,
  isValidSiroCodeFormat,
  normalizeSiroCode,
  type SiroClubStoreAdapter,
} from './siroClubService';

export interface WebOrderItemInput {
  id: string;
  quantity: number;
}

export interface WebOrderResolvedItem {
  productId: string;
  code: string;
  name: string;
  brand: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  previousStock: number;
  newStock: number;
}

export interface SiroWebOrderRecord {
  id: string;
  orderNumber: string;
  channel: 'whatsapp' | 'web';
  status: 'pendiente' | 'confirmado' | 'cancelado';
  customerName: string;
  customerPhone?: string;
  customerNotes?: string;
  items: WebOrderResolvedItem[];
  subtotal: number;
  shipping: number;
  promoCode?: string;
  maskedCode?: string;
  prizeId?: string;
  prizeName?: string;
  discountPercent: number;
  discountAmount: number;
  total: number;
  stockUpdates: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

const FREE_SHIPPING_THRESHOLD = 150;
const FLAT_SHIPPING_COST = 15;

// Serialized mutex for non-Postgres local dev storage so stock + promo redemption are atomic
let localOrderMutex: Promise<void> = Promise.resolve();
function withOrderLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = localOrderMutex;
  let release!: () => void;
  localOrderMutex = new Promise<void>((res) => {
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

function roundMoney(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function computeShipping(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal > FREE_SHIPPING_THRESHOLD ? 0 : FLAT_SHIPPING_COST;
}

function isFreeShippingPrize(prizeType?: string | null, prizeName?: string | null): boolean {
  const raw = `${prizeType || ''} ${prizeName || ''}`.toLowerCase();
  return raw.includes('envio') || raw.includes('envío') || raw.includes('shipping');
}

function maskCode(rawCode: string): string {
  const parts = normalizeSiroCode(rawCode).split('-');
  if (parts.length === 3 && parts[0] === 'SIRO') {
    return `SIRO-****-${parts[2]}`;
  }
  return normalizeSiroCode(rawCode);
}

function resolveCatalogStatusFromRow(row: any): 'borrador' | 'publicado' | 'archivado' {
  const extra = row?.extra_json && typeof row.extra_json === 'object' ? row.extra_json : {};
  const rawCat = String(extra.catalogStatus || row?.catalogStatus || '').trim().toLowerCase();
  if (rawCat === 'borrador' || rawCat === 'publicado' || rawCat === 'archivado') return rawCat;
  const rawProd = String(extra.productStatus || row?.productStatus || '').trim().toLowerCase();
  if (rawProd === 'borrador') return 'borrador';
  if (rawProd === 'archivado') return 'archivado';
  return 'publicado';
}

function buildOrderCardCompat(codeObj: Partial<SiroClubCode> & { code: string }, effectiveStatus: string) {
  const st = String(effectiveStatus || 'DISPONIBLE').toUpperCase();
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
  return {
    codigoEnmascarado: maskCode(codeObj.code),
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
    puedeGirar: st === 'DISPONIBLE' || st === 'HABILITADO',
    puedeCanjear: st === 'RECLAMADO',
  };
}

function normalizeOrderItems(rawItems: unknown): WebOrderItemInput[] {
  if (!Array.isArray(rawItems)) return [];
  const merged = new Map<string, number>();
  for (const item of rawItems) {
    const id = String((item as any)?.id || (item as any)?.productId || '').trim();
    const qty = Math.floor(Number((item as any)?.quantity));
    if (!id || !Number.isFinite(qty) || qty <= 0) continue;
    if (qty > 99) {
      throw new Error('La cantidad máxima por producto es 99 unidades.');
    }
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  return Array.from(merged.entries()).map(([id, quantity]) => ({ id, quantity }));
}

function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `SIRO-WEB-${y}${m}${d}-${generateSiroCodeSegment(4)}`;
}

function mapPgClubCode(row: any): SiroClubCode {
  return {
    id: String(row.source_id || row.id),
    code: normalizeSiroCode(row.code),
    status: String(row.status || 'DISPONIBLE') as SiroClubCode['status'],
    batchId: row.batch_id || undefined,
    prizeId: row.prize_id || undefined,
    prizeName: row.prize_name || undefined,
    prizeType: (row.prize_type || undefined) as SiroClubPrizeType | undefined,
    discountPercent:
      row.discount_percent !== null && row.discount_percent !== undefined
        ? Number(row.discount_percent)
        : undefined,
    discountAmount:
      row.discount_amount !== null && row.discount_amount !== undefined
        ? Number(row.discount_amount)
        : undefined,
    issuedAt: row.issued_at ? new Date(row.issued_at).toISOString() : new Date().toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : undefined,
    claimedAt: row.claimed_at ? new Date(row.claimed_at).toISOString() : undefined,
    redeemedAt: row.redeemed_at ? new Date(row.redeemed_at).toISOString() : undefined,
    orderRef: row.order_ref || undefined,
    channel: row.channel || undefined,
    notes: row.notes || undefined,
    createdBy: row.created_by || undefined,
    history: Array.isArray(row.history_json) ? row.history_json : [],
  };
}

interface PromoCheckoutCheckResult {
  ok: boolean;
  effectiveStatus?: 'RECLAMADO';
  discountPercent?: number;
  discountAmount?: number;
  shipping?: number;
  total?: number;
  premioLabel?: string | null;
  maskedCode?: string;
  diasRestantes?: number | null;
  error?: string;
  status?: string;
  tarjeta: ReturnType<typeof buildOrderCardCompat> | null;
}

function validatePromoCodeForCheckout(
  found: SiroClubCode | null,
  normalizedCode: string,
  subtotal: number,
  baseShipping: number
): PromoCheckoutCheckResult {
  if (!isValidSiroCodeFormat(normalizedCode)) {
    return {
      ok: false,
      error: 'Formato de código inválido. Debe ser SIRO-XXXX-XXXX.',
      tarjeta: null,
    };
  }
  if (!found) {
    return {
      ok: false,
      error: 'Código SIRO CLUB no encontrado.',
      tarjeta: null,
    };
  }
  const effective = computeEffectiveCodeStatus(found);
  const tarjeta = buildOrderCardCompat(found, effective);

  if (effective === 'DESACTIVADO') {
    return { ok: false, status: effective, error: 'Este código SIRO CLUB ha sido desactivado.', tarjeta };
  }
  if (effective === 'VENCIDO') {
    return { ok: false, status: effective, error: 'Este código SIRO CLUB ha vencido.', tarjeta };
  }
  if (effective === 'UTILIZADO') {
    return {
      ok: false,
      status: effective,
      error: 'Este código SIRO CLUB ya fue utilizado en una compra anterior.',
      tarjeta,
    };
  }
  if (effective === 'DISPONIBLE' || effective === 'HABILITADO') {
    return {
      ok: false,
      status: effective,
      error:
        'Primero debes girar la ruleta en SIRO CLUB con este código para obtener tu premio antes de aplicarlo al pedido.',
      tarjeta,
    };
  }

  const discountPercent = Math.max(0, Math.min(100, Number(found.discountPercent || 0)));
  const freeShip = isFreeShippingPrize(found.prizeType, found.prizeName);
  const discountAmount = discountPercent > 0 ? roundMoney((subtotal * discountPercent) / 100) : 0;
  const shipping = freeShip ? 0 : baseShipping;
  const total = roundMoney(Math.max(0, subtotal - discountAmount) + shipping);

  return {
    ok: true,
    effectiveStatus: 'RECLAMADO',
    discountPercent,
    discountAmount,
    shipping,
    total,
    premioLabel: found.prizeName || null,
    maskedCode: maskCode(found.code),
    diasRestantes: tarjeta.diasRestantes,
    tarjeta,
  };
}

export async function previewWebOrder(
  store: SiroClubStoreAdapter,
  params: {
    items: unknown;
    promoCode?: string | null;
  }
) {
  const items = normalizeOrderItems(params.items);
  if (items.length === 0) {
    return {
      ok: false,
      valido: false,
      porcentajeDescuento: 0,
      montoDescuentoEstimado: 0,
      diasRestantes: null,
      subtotal: 0,
      shipping: 0,
      total: 0,
      error: 'Agrega al menos un producto válido al carrito.',
    };
  }

  const products = (await store.getCollection('productos')) as Product[];
  let subtotal = 0;
  const checkedItems: WebOrderResolvedItem[] = [];

  for (const reqItem of items) {
    const prod = products.find(
      (p) =>
        String(p.id) === reqItem.id ||
        String(p.code || '').toUpperCase() === reqItem.id.toUpperCase()
    );
    if (!prod) {
      return {
        ok: false,
        valido: false,
        porcentajeDescuento: 0,
        montoDescuentoEstimado: 0,
        diasRestantes: null,
        subtotal: 0,
        shipping: 0,
        total: 0,
        error: `Uno de los productos del carrito ya no está disponible.`,
      };
    }
    if (resolveCatalogStatusFromRow(prod) !== 'publicado') {
      return {
        ok: false,
        valido: false,
        porcentajeDescuento: 0,
        montoDescuentoEstimado: 0,
        diasRestantes: null,
        subtotal: 0,
        shipping: 0,
        total: 0,
        error: `El producto "${prod.name}" no está publicado actualmente.`,
      };
    }
    const availableStock = Math.max(0, Number(prod.stock || 0));
    if (reqItem.quantity > availableStock) {
      return {
        ok: false,
        valido: false,
        porcentajeDescuento: 0,
        montoDescuentoEstimado: 0,
        diasRestantes: null,
        subtotal: 0,
        shipping: 0,
        total: 0,
        error: `Stock insuficiente para "${prod.name}" (disponible: ${availableStock}).`,
      };
    }
    const unitPrice = roundMoney(Number(prod.price || 0));
    const lineTotal = roundMoney(unitPrice * reqItem.quantity);
    subtotal = roundMoney(subtotal + lineTotal);
    checkedItems.push({
      productId: String(prod.id),
      code: String(prod.code || ''),
      name: String(prod.name || ''),
      brand: String(prod.brand || 'SIRO'),
      quantity: reqItem.quantity,
      unitPrice,
      lineTotal,
      previousStock: availableStock,
      newStock: roundMoney(availableStock - reqItem.quantity),
    });
  }

  const baseShipping = computeShipping(subtotal);
  const rawPromo = String(params.promoCode || '').trim();
  if (!rawPromo) {
    return {
      ok: true,
      valido: false,
      porcentajeDescuento: 0,
      montoDescuentoEstimado: 0,
      diasRestantes: null,
      subtotal,
      shipping: baseShipping,
      total: roundMoney(subtotal + baseShipping),
      items: checkedItems,
    };
  }

  const normalizedCode = normalizeSiroCode(rawPromo);
  const codes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
  const found = codes.find((c) => normalizeSiroCode(c.code) === normalizedCode) || null;
  const check = validatePromoCodeForCheckout(found, normalizedCode, subtotal, baseShipping);

  if (!check.ok) {
    return {
      ok: false,
      valido: false,
      porcentajeDescuento: 0,
      montoDescuentoEstimado: 0,
      diasRestantes: check.tarjeta?.diasRestantes ?? null,
      subtotal,
      shipping: baseShipping,
      total: roundMoney(subtotal + baseShipping),
      error: check.error,
      status: check.status,
      tarjeta: check.tarjeta,
    };
  }

  return {
    ok: true,
    valido: true,
    porcentajeDescuento: check.discountPercent,
    montoDescuentoEstimado: check.discountAmount,
    diasRestantes: check.diasRestantes,
    subtotal,
    shipping: check.shipping,
    total: check.total,
    premioLabel: check.premioLabel,
    maskedCode: check.maskedCode,
    tarjeta: check.tarjeta,
    items: checkedItems,
  };
}

export async function createAtomicWebOrder(
  store: SiroClubStoreAdapter,
  params: {
    items: unknown;
    customerName?: string;
    customerPhone?: string;
    customerNotes?: string;
    channel?: string;
    promoCode?: string | null;
    ipAddress?: string;
  }
): Promise<SiroWebOrderRecord & { tarjeta?: ReturnType<typeof buildOrderCardCompat> }> {
  return withOrderLock(async () => {
    const items = normalizeOrderItems(params.items);
    if (items.length === 0) {
      throw new Error('El carrito debe contener al menos un producto válido.');
    }

    const customerName = sanitizePlainText(params.customerName || 'Cliente Web', 120).trim() || 'Cliente Web';
    const customerPhone = sanitizePlainText(params.customerPhone || '', 40).trim();
    const customerNotes = sanitizePlainText(params.customerNotes || '', 300).trim();
    const channel: 'whatsapp' | 'web' =
      String(params.channel || 'whatsapp').trim().toLowerCase() === 'web' ? 'web' : 'whatsapp';
    const rawPromo = String(params.promoCode || '').trim();
    const normalizedPromo = rawPromo ? normalizeSiroCode(rawPromo) : '';
    const orderId = `worder_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
    const orderNumber = generateOrderNumber();
    const nowIso = new Date().toISOString();

    const pool: Pool | null = store.getPool?.() || null;
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        let subtotal = 0;
        const resolvedItems: WebOrderResolvedItem[] = [];
        const stockUpdates: Record<string, number> = {};
        const lockedProducts: Array<{
          row: any;
          reqItem: WebOrderItemInput;
          prevStock: number;
          newStock: number;
          unitPrice: number;
          unitCost: number;
          lineTotal: number;
        }> = [];

        // 1) Read & lock products and compute exact subtotal WITHOUT mutating stock yet
        for (const reqItem of items) {
          const prodRes = await client.query(
            `SELECT id, source_id, codigo, nombre, marca, precio_venta, costo_unitario, stock_actual, bodega, extra_json
             FROM public.productos
             WHERE source_id = $1 OR id::TEXT = $1 OR UPPER(TRIM(codigo)) = UPPER(TRIM($1))
             LIMIT 1
             FOR UPDATE`,
            [reqItem.id]
          );
          if (!prodRes.rows || prodRes.rows.length === 0) {
            throw new Error('Uno de los productos del carrito ya no existe.');
          }
          const row = prodRes.rows[0];
          if (resolveCatalogStatusFromRow(row) !== 'publicado') {
            throw new Error(`El producto "${row.nombre}" no está publicado actualmente.`);
          }
          const prevStock = Math.max(0, Number(row.stock_actual || 0));
          if (reqItem.quantity > prevStock) {
            throw new Error(`Stock insuficiente para "${row.nombre}" (disponible: ${prevStock}).`);
          }
          const unitPrice = roundMoney(Number(row.precio_venta || 0));
          const unitCost = roundMoney(Number(row.costo_unitario || 0));
          const lineTotal = roundMoney(unitPrice * reqItem.quantity);
          const newStock = roundMoney(prevStock - reqItem.quantity);
          subtotal = roundMoney(subtotal + lineTotal);
          lockedProducts.push({ row, reqItem, prevStock, newStock, unitPrice, unitCost, lineTotal });
        }

        // 2) Validate & lock SIRO CLUB promo code BEFORE modifying any stock or inventory logs
        const baseShipping = computeShipping(subtotal);
        let shipping = baseShipping;
        let discountPercent = 0;
        let discountAmount = 0;
        let total = roundMoney(subtotal + shipping);
        let prizeId: string | undefined;
        let prizeName: string | undefined;
        let maskedCodeVal: string | undefined;
        let tarjeta: ReturnType<typeof buildOrderCardCompat> | undefined;
        let lockedCodeRow: any = null;
        let mappedCode: SiroClubCode | null = null;

        if (normalizedPromo) {
          if (!isValidSiroCodeFormat(normalizedPromo)) {
            throw new Error('Formato de código inválido. Debe ser SIRO-XXXX-XXXX.');
          }
          const codeRes = await client.query(
            `SELECT * FROM public.siro_club_codes WHERE UPPER(TRIM(code)) = $1 LIMIT 1 FOR UPDATE`,
            [normalizedPromo]
          );
          if (!codeRes.rows || codeRes.rows.length === 0) {
            throw new Error('Código SIRO CLUB no encontrado.');
          }
          lockedCodeRow = codeRes.rows[0];
          mappedCode = mapPgClubCode(lockedCodeRow);
          const check = validatePromoCodeForCheckout(mappedCode, normalizedPromo, subtotal, baseShipping);
          if (!check.ok) {
            if (check.status === 'VENCIDO' && lockedCodeRow.status !== 'VENCIDO') {
              await client.query(`UPDATE public.siro_club_codes SET status = 'VENCIDO' WHERE id = $1`, [
                lockedCodeRow.id,
              ]);
              await client.query('COMMIT');
              throw new Error(check.error);
            }
            throw new Error(check.error);
          }

          discountPercent = check.discountPercent;
          discountAmount = check.discountAmount;
          shipping = check.shipping;
          total = check.total;
          prizeId = mappedCode.prizeId;
          prizeName = mappedCode.prizeName;
          maskedCodeVal = check.maskedCode;
        }

        // 3) All validations passed — apply stock deductions & inventory movements atomically
        for (const item of lockedProducts) {
          const { row, reqItem, prevStock, newStock, unitPrice, unitCost, lineTotal } = item;
          await client.query(
            `UPDATE public.productos
             SET
               stock_actual = $1,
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
                 'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                 'productStatus', CASE
                   WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                     THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                   WHEN $1::numeric <= 0
                     THEN 'agotado'
                   ELSE 'activo'
                 END
               )
             WHERE id = $2`,
            [newStock, row.id]
          );

          const movId = `mov_web_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
          await client.query(
            `INSERT INTO public.movimientos_inventario
              (source_id, producto_id, producto_codigo, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, costo_unitario, total, concepto, referencia, bodega_nombre, usuario, fecha)
             VALUES ($1,$2,$3,$4,'SALIDA_WEB',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              movId,
              row.id,
              row.codigo || '',
              row.nombre || '',
              reqItem.quantity,
              prevStock,
              newStock,
              unitCost,
              roundMoney(unitCost * reqItem.quantity),
              `Pedido ${channel === 'whatsapp' ? 'WhatsApp' : 'Web'} (${customerName})`,
              orderNumber,
              row.bodega || null,
              'CATALOGO_WEB',
              nowIso,
            ]
          );

          const canonicalId = String(row.source_id || row.id);
          stockUpdates[reqItem.id] = newStock;
          stockUpdates[canonicalId] = newStock;

          resolvedItems.push({
            productId: canonicalId,
            code: String(row.codigo || ''),
            name: String(row.nombre || ''),
            brand: String(row.marca || (row.extra_json?.brand ?? 'SIRO')),
            quantity: reqItem.quantity,
            unitPrice,
            lineTotal,
            previousStock: prevStock,
            newStock,
          });
        }

        // 4) Redeem the validated SIRO CLUB code atomically
        if (lockedCodeRow && mappedCode) {
          const prevHistory = Array.isArray(lockedCodeRow.history_json) ? lockedCodeRow.history_json : [];
          const nextHistory = [
            ...prevHistory,
            {
              at: nowIso,
              action: 'UTILIZADO',
              actor: channel === 'whatsapp' ? 'PEDIDO_WHATSAPP' : 'PEDIDO_WEB',
              orderRef: orderNumber,
              details: `Canjeado en pedido ${orderNumber} (${customerName})`,
            },
          ];

          await client.query(
            `UPDATE public.siro_club_codes
             SET status = 'UTILIZADO',
                 discount_amount = $1,
                 redeemed_at = $2,
                 order_ref = $3,
                 history_json = $4::jsonb
             WHERE id = $5`,
            [discountAmount, nowIso, orderNumber, JSON.stringify(nextHistory), lockedCodeRow.id]
          );

          const actId = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
          await client.query(
            `INSERT INTO public.siro_club_activations
              (source_id, code_id, code, action, prize_id, prize_name, discount_percent, order_ref, ip_address, actor, details, created_at)
             VALUES ($1,$2,$3,'CANJEADO',$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              actId,
              mappedCode.id,
              normalizedPromo,
              prizeId || null,
              prizeName || null,
              discountPercent,
              orderNumber,
              params.ipAddress || null,
              channel === 'whatsapp' ? 'PEDIDO_WHATSAPP' : 'PEDIDO_WEB',
              `Descuento aplicado: ${discountAmount.toFixed(2)}`,
              nowIso,
            ]
          );

          tarjeta = buildOrderCardCompat(
            { ...mappedCode, status: 'UTILIZADO', discountAmount, redeemedAt: nowIso },
            'UTILIZADO'
          );
        }

        await client.query(
          `INSERT INTO public.siro_web_orders
            (source_id, order_number, channel, status, customer_name, customer_phone, customer_notes,
             items_json, subtotal, shipping, promo_code, masked_code, prize_id, prize_name,
             discount_percent, discount_amount, total, stock_updates_json, created_at, updated_at)
           VALUES ($1,$2,$3,'pendiente',$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$18)`,
          [
            orderId,
            orderNumber,
            channel,
            customerName,
            customerPhone || null,
            customerNotes || null,
            JSON.stringify(resolvedItems),
            subtotal,
            shipping,
            normalizedPromo || null,
            maskedCodeVal || null,
            prizeId || null,
            prizeName || null,
            discountPercent,
            discountAmount,
            total,
            JSON.stringify(stockUpdates),
            nowIso,
          ]
        );

        await client.query('COMMIT');
        return {
          id: orderId,
          orderNumber,
          channel,
          status: 'pendiente',
          customerName,
          customerPhone: customerPhone || undefined,
          customerNotes: customerNotes || undefined,
          items: resolvedItems,
          subtotal,
          shipping,
          promoCode: normalizedPromo || undefined,
          maskedCode: maskedCodeVal,
          prizeId,
          prizeName,
          discountPercent,
          discountAmount,
          total,
          stockUpdates,
          createdAt: nowIso,
          updatedAt: nowIso,
          ...(tarjeta ? { tarjeta } : {}),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // Local JSON dev fallback (serialized via localOrderMutex)
    const products = (await store.getCollection('productos')) as Product[];
    const codes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
    let subtotal = 0;
    const resolvedItems: WebOrderResolvedItem[] = [];
    const stockUpdates: Record<string, number> = {};
    const productUpdates: Product[] = [];

    for (const reqItem of items) {
      const prod = products.find(
        (p) =>
          String(p.id) === reqItem.id ||
          String(p.code || '').toUpperCase() === reqItem.id.toUpperCase()
      );
      if (!prod) {
        throw new Error('Uno de los productos del carrito ya no existe.');
      }
      if (resolveCatalogStatusFromRow(prod) !== 'publicado') {
        throw new Error(`El producto "${prod.name}" no está publicado actualmente.`);
      }
      const prevStock = Math.max(0, Number(prod.stock || 0));
      if (reqItem.quantity > prevStock) {
        throw new Error(`Stock insuficiente para "${prod.name}" (disponible: ${prevStock}).`);
      }
      const unitPrice = roundMoney(Number(prod.price || 0));
      const lineTotal = roundMoney(unitPrice * reqItem.quantity);
      const newStock = roundMoney(prevStock - reqItem.quantity);
      subtotal = roundMoney(subtotal + lineTotal);

      stockUpdates[reqItem.id] = newStock;
      stockUpdates[String(prod.id)] = newStock;
      productUpdates.push({ ...prod, stock: newStock, updatedAt: nowIso });
      resolvedItems.push({
        productId: String(prod.id),
        code: String(prod.code || ''),
        name: String(prod.name || ''),
        brand: String(prod.brand || 'SIRO'),
        quantity: reqItem.quantity,
        unitPrice,
        lineTotal,
        previousStock: prevStock,
        newStock,
      });
    }

    const baseShipping = computeShipping(subtotal);
    let shipping = baseShipping;
    let discountPercent = 0;
    let discountAmount = 0;
    let total = roundMoney(subtotal + shipping);
    let prizeId: string | undefined;
    let prizeName: string | undefined;
    let maskedCodeVal: string | undefined;
    let foundCode: SiroClubCode | null = null;
    let tarjeta: ReturnType<typeof buildOrderCardCompat> | undefined;

    if (normalizedPromo) {
      foundCode = codes.find((c) => normalizeSiroCode(c.code) === normalizedPromo) || null;
      const check = validatePromoCodeForCheckout(foundCode, normalizedPromo, subtotal, baseShipping);
      if (!check.ok) {
        if (foundCode && check.status === 'VENCIDO' && foundCode.status !== 'VENCIDO') {
          await store.setDoc('siro_club_codes', foundCode.id, { ...foundCode, status: 'VENCIDO' }, false);
        }
        throw new Error(check.error);
      }
      discountPercent = check.discountPercent;
      discountAmount = check.discountAmount;
      shipping = check.shipping;
      total = check.total;
      prizeId = foundCode!.prizeId;
      prizeName = foundCode!.prizeName;
      maskedCodeVal = check.maskedCode;
      tarjeta = buildOrderCardCompat(
        { ...foundCode!, status: 'UTILIZADO', discountAmount, redeemedAt: nowIso },
        'UTILIZADO'
      );
    }

    for (const updatedProd of productUpdates) {
      await store.setDoc('productos', updatedProd.id, updatedProd, false);
    }

    if (foundCode) {
      const updatedCode: SiroClubCode = {
        ...foundCode,
        status: 'UTILIZADO',
        discountAmount,
        redeemedAt: nowIso,
        orderRef: orderNumber,
        history: [
          ...(Array.isArray(foundCode.history) ? foundCode.history : []),
          {
            at: nowIso,
            action: 'UTILIZADO',
            actor: channel === 'whatsapp' ? 'PEDIDO_WHATSAPP' : 'PEDIDO_WEB',
            orderRef: orderNumber,
            details: `Canjeado en pedido ${orderNumber} (${customerName})`,
          },
        ],
      };
      await store.setDoc('siro_club_codes', foundCode.id, updatedCode, false);
      const actId = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
      await store.setDoc(
        'siro_club_activations',
        actId,
        {
          id: actId,
          codeId: foundCode.id,
          code: normalizedPromo,
          action: 'CANJEADO',
          prizeId,
          prizeName,
          discountPercent,
          orderRef: orderNumber,
          ipAddress: params.ipAddress,
          actor: channel === 'whatsapp' ? 'PEDIDO_WHATSAPP' : 'PEDIDO_WEB',
          details: `Descuento aplicado: ${discountAmount.toFixed(2)}`,
          createdAt: nowIso,
        },
        false
      );
    }

    const order: SiroWebOrderRecord = {
      id: orderId,
      orderNumber,
      channel,
      status: 'pendiente',
      customerName,
      customerPhone: customerPhone || undefined,
      customerNotes: customerNotes || undefined,
      items: resolvedItems,
      subtotal,
      shipping,
      promoCode: normalizedPromo || undefined,
      maskedCode: maskedCodeVal,
      prizeId,
      prizeName,
      discountPercent,
      discountAmount,
      total,
      stockUpdates,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await store.setDoc('siro_web_orders', orderId, order, false);
    return { ...order, ...(tarjeta ? { tarjeta } : {}) };
  });
}

export async function listWebOrders(
  store: SiroClubStoreAdapter,
  limit = 100
): Promise<SiroWebOrderRecord[]> {
  const safeLimit = Math.min(500, Math.max(1, Math.floor(Number(limit) || 100)));
  const pool: Pool | null = store.getPool?.() || null;
  if (pool) {
    const res = await pool.query(
      `SELECT * FROM public.siro_web_orders ORDER BY created_at DESC LIMIT $1`,
      [safeLimit]
    );
    return (res.rows || []).map((r: any) => ({
      id: String(r.source_id || r.id),
      orderNumber: String(r.order_number),
      channel: (r.channel === 'web' ? 'web' : 'whatsapp') as 'whatsapp' | 'web',
      status: (r.status || 'pendiente') as 'pendiente' | 'confirmado' | 'cancelado',
      customerName: String(r.customer_name || 'Cliente Web'),
      customerPhone: r.customer_phone || undefined,
      customerNotes: r.customer_notes || undefined,
      items: Array.isArray(r.items_json) ? r.items_json : [],
      subtotal: Number(r.subtotal || 0),
      shipping: Number(r.shipping || 0),
      promoCode: r.promo_code || undefined,
      maskedCode: r.masked_code || undefined,
      prizeId: r.prize_id || undefined,
      prizeName: r.prize_name || undefined,
      discountPercent: Number(r.discount_percent || 0),
      discountAmount: Number(r.discount_amount || 0),
      total: Number(r.total || 0),
      stockUpdates: r.stock_updates_json && typeof r.stock_updates_json === 'object' ? r.stock_updates_json : {},
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    }));
  }
  const local = (await store.getCollection('siro_web_orders')) as SiroWebOrderRecord[];
  return local
    .slice()
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
    .slice(0, safeLimit);
}
