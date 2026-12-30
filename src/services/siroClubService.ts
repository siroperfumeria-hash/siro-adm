import crypto from 'crypto';
import type { Pool } from 'pg';
import type {
  SiroClubActivation,
  SiroClubCode,
  SiroClubCodeStatus,
  SiroClubPrize,
  SiroClubPrizeType,
  SiroClubProbabilityVersion,
  SiroClubStats,
} from '../types';
import { buildSafeCsvLine, sanitizePlainText } from '../utils/sanitizeExport';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface SiroClubStoreAdapter {
  getCollection: (name: string) => Promise<any[]>;
  setDoc: (name: string, id: string, data: any, merge?: boolean) => Promise<any>;
  getDoc: (name: string, id: string) => Promise<any | null>;
  deleteDoc: (name: string, id: string) => Promise<void>;
  getPool?: () => Pool | null;
}

// Serialized async mutex for non-Postgres local storage mode to guarantee atomic spin/redeem
let localClubMutex: Promise<void> = Promise.resolve();
function withClubLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = localClubMutex;
  let release!: () => void;
  localClubMutex = new Promise<void>((res) => {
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

export function normalizeSiroCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidSiroCodeFormat(code: string): boolean {
  return /^SIRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);
}

export const MASTER_DEV_MASKED_CODE = 'SIRO-****-DEV';

export function getMasterDevDiscountPercent(): number {
  const raw = Number(process.env.SIRO_CLUB_MASTER_DISCOUNT_PERCENT);
  if (!Number.isFinite(raw)) return 10;
  return Math.max(0, Math.min(100, raw));
}

export function isMasterDevCode(rawCode: string): boolean {
  const configured = normalizeSiroCode(process.env.SIRO_CLUB_MASTER_CODE || '');
  if (!configured || configured.length < 8) return false;
  const candidate = normalizeSiroCode(rawCode);
  if (!candidate || candidate.length < 8) return false;
  const expectedDigest = crypto.createHash('sha256').update(configured, 'utf8').digest();
  const actualDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

export function buildMasterDevCodeRecord(params?: {
  status?: SiroClubCodeStatus;
  prize?: SiroClubPrize | null;
  discountAmount?: number;
  orderRef?: string;
}): SiroClubCode {
  const nowIso = new Date().toISOString();
  const discountPercent = params?.prize
    ? Math.max(0, Math.min(100, Number(params.prize.discountPercent || 0)))
    : getMasterDevDiscountPercent();
  return {
    id: 'master_dev',
    code: MASTER_DEV_MASKED_CODE,
    status: params?.status || 'HABILITADO',
    channel: 'MASTER_DEV',
    prizeId: params?.prize?.id || 'master_dev_prize',
    prizeName: params?.prize?.name || `Prueba Maestro (${discountPercent}%)`,
    prizeType: params?.prize?.prizeType || 'descuento_porcentaje',
    discountPercent,
    discountAmount: params?.discountAmount ?? 0,
    issuedAt: nowIso,
    orderRef: params?.orderRef,
    notes: 'Código maestro ilimitado de pruebas (privado del servidor)',
    history: [],
  };
}

export function generateSiroCodeSegment(len = 4): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

export function generateUniqueSiroCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = `SIRO-${generateSiroCodeSegment(4)}-${generateSiroCodeSegment(4)}`;
    if (!existingCodes.has(candidate)) {
      existingCodes.add(candidate);
      return candidate;
    }
  }
  throw new Error('No se pudo generar un código SIRO único después de varios intentos.');
}

async function collectUsedInvoiceCodes(
  store: SiroClubStoreAdapter,
  excludeOrderRef?: string
): Promise<Set<string>> {
  const used = new Set<string>();
  try {
    const invoices = (await store.getCollection('ventas')) as Array<{
      number?: string;
      siroClubIssuedCode?: string;
      siroClubCode?: string;
    }>;
    const normExclude = excludeOrderRef ? excludeOrderRef.trim().toUpperCase() : '';
    for (const inv of invoices || []) {
      const invNum = String(inv?.number || '').trim().toUpperCase();
      if (normExclude && invNum && invNum === normExclude) continue;
      if (inv?.siroClubIssuedCode) {
        const norm = normalizeSiroCode(inv.siroClubIssuedCode);
        if (norm) used.add(norm);
      }
      if (inv?.siroClubCode) {
        const norm = normalizeSiroCode(inv.siroClubCode);
        if (norm) used.add(norm);
      }
    }
  } catch {
    // If ventas collection is unavailable in isolated unit tests, proceed safely
  }
  return used;
}

export function computeEffectiveCodeStatus(code: SiroClubCode, nowMs = Date.now()): SiroClubCodeStatus {
  if (code.status === 'DESACTIVADO' || code.status === 'UTILIZADO' || code.status === 'VENCIDO') {
    return code.status;
  }
  if (code.expiresAt) {
    const exp = Date.parse(code.expiresAt);
    if (Number.isFinite(exp) && exp <= nowMs) {
      return 'VENCIDO';
    }
  }
  // Treat legacy codes previously issued with an orderRef while still DISPONIBLE as HABILITADO
  // so they can never be reassigned to another voucher/sale.
  if (code.status === 'DISPONIBLE' && String(code.orderRef || '').trim().length > 0) {
    return 'HABILITADO';
  }
  return code.status;
}

export function isPrizeEligibleForDraw(prize: SiroClubPrize, nowMs = Date.now()): boolean {
  if (prize.status !== 'ACTIVO') return false;
  if (Number(prize.probability) <= 0) return false;
  if (Number(prize.availableQty) <= Number(prize.claimedQty || 0)) return false;
  if (prize.startsAt) {
    const start = Date.parse(prize.startsAt);
    if (Number.isFinite(start) && nowMs < start) return false;
  }
  if (prize.endsAt) {
    const end = Date.parse(prize.endsAt);
    if (Number.isFinite(end) && nowMs > end) return false;
  }
  return true;
}

/**
 * Selects a winning prize strictly on the backend using cryptographic randomness.
 */
export function drawWeightedPrize(prizes: SiroClubPrize[], nowMs = Date.now()): SiroClubPrize {
  const eligible = prizes.filter((p) => isPrizeEligibleForDraw(p, nowMs));
  if (eligible.length === 0) {
    throw new Error('No hay premios activos con probabilidad y stock disponibles en la ruleta SIRO CLUB.');
  }

  const totalWeight = eligible.reduce((acc, p) => acc + Math.max(0, Number(p.probability || 0)), 0);
  if (totalWeight <= 0) {
    throw new Error('La suma de probabilidades activas debe ser mayor a 0%.');
  }

  // Scale probabilities to basis points (0.01% precision -> 10,000 units per 100%)
  const scaled = eligible.map((p) => ({
    prize: p,
    weight: Math.max(1, Math.round((Number(p.probability) / totalWeight) * 10000)),
  }));
  const scaledSum = scaled.reduce((acc, s) => acc + s.weight, 0);
  const ticket = crypto.randomInt(0, scaledSum);

  let cumulative = 0;
  for (const entry of scaled) {
    cumulative += entry.weight;
    if (ticket < cumulative) {
      return entry.prize;
    }
  }
  return scaled[scaled.length - 1].prize;
}

export async function generateClubCodes(
  store: SiroClubStoreAdapter,
  params: {
    quantity: number;
    expiresAt?: string;
    channel?: string;
    notes?: string;
    actor: string;
  }
): Promise<{ codes: SiroClubCode[]; batchId: string }> {
  return withClubLock(async () => {
    const qty = Math.min(500, Math.max(1, Math.floor(Number(params.quantity) || 1)));
    const existing = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
    const usedInInvoices = await collectUsedInvoiceCodes(store);
    const existingSet = new Set<string>([
      ...existing.map((c) => normalizeSiroCode(c.code)),
      ...usedInInvoices,
    ]);
    const batchId = `BATCH-${Date.now()}-${generateSiroCodeSegment(4)}`;
    const nowIso = new Date().toISOString();

    const created: SiroClubCode[] = [];
    for (let i = 0; i < qty; i++) {
      const codeStr = generateUniqueSiroCode(existingSet);
      const id = `sc_${Date.now()}_${i}_${generateSiroCodeSegment(4).toLowerCase()}`;
      const doc: SiroClubCode = {
        id,
        code: codeStr,
        status: 'DISPONIBLE',
        batchId,
        issuedAt: nowIso,
        expiresAt: params.expiresAt ? new Date(params.expiresAt).toISOString() : undefined,
        channel: sanitizePlainText(params.channel || 'TIENDA_FISICA', 80),
        notes: params.notes ? sanitizePlainText(params.notes, 240) : undefined,
        createdBy: params.actor,
        history: [
          {
            at: nowIso,
            action: 'GENERADO',
            actor: params.actor,
            details: `Lote ${batchId}`,
          },
        ],
      };
      await store.setDoc('siro_club_codes', id, doc, false);
      created.push(doc);
    }

    return { codes: created, batchId };
  });
}

export interface DeleteClubCodeBatchResult {
  batchId: string;
  totalInBatch: number;
  deletedCount: number;
  skippedRedeemedCount: number;
  deletedCodes: string[];
}

export async function deleteClubCodeBatch(
  store: SiroClubStoreAdapter,
  params: {
    batchId: string;
    includeRedeemed?: boolean;
    actor: string;
  }
): Promise<DeleteClubCodeBatchResult> {
  const batchId = String(params.batchId || '').trim();
  if (!batchId || batchId.length > 160) {
    const err = new Error('Identificador de lote inválido.') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  const includeRedeemed = Boolean(params.includeRedeemed);

  return withClubLock(async () => {
    const pool = store.getPool?.();
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const foundRes = await client.query(
          `SELECT id, source_id, code, status
           FROM public.siro_club_codes
           WHERE batch_id = $1
           FOR UPDATE`,
          [batchId]
        );
        if (foundRes.rows.length === 0) {
          await client.query('ROLLBACK');
          const err = new Error(`No se encontraron códigos para el lote ${batchId}.`) as Error & { statusCode?: number };
          err.statusCode = 404;
          throw err;
        }

        const toDeleteRows = includeRedeemed
          ? foundRes.rows
          : foundRes.rows.filter((r) => String(r.status || '').toUpperCase() !== 'UTILIZADO');
        const skippedRedeemedCount = foundRes.rows.length - toDeleteRows.length;

        if (toDeleteRows.length === 0) {
          await client.query('ROLLBACK');
          const err = new Error(
            'Todos los códigos de este lote ya fueron canjeados. Marca la opción para incluir códigos canjeados si deseas eliminarlo.'
          ) as Error & { statusCode?: number };
          err.statusCode = 409;
          throw err;
        }

        const deleteIds = toDeleteRows.map((r) => Number(r.id));
        const deletedCodes = toDeleteRows.map((r) => normalizeSiroCode(r.code));

        await client.query(
          `DELETE FROM public.siro_club_activations
           WHERE code = ANY($1::text[])`,
          [deletedCodes]
        );
        await client.query(
          `DELETE FROM public.siro_club_codes
           WHERE id = ANY($1::int[])`,
          [deleteIds]
        );
        await client.query('COMMIT');

        return {
          batchId,
          totalInBatch: foundRes.rows.length,
          deletedCount: deletedCodes.length,
          skippedRedeemedCount,
          deletedCodes,
        };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    }

    const existing = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
    const inBatch = existing.filter((c) => String(c.batchId || '').trim() === batchId);
    if (inBatch.length === 0) {
      const err = new Error(`No se encontraron códigos para el lote ${batchId}.`) as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }

    const toDelete = includeRedeemed
      ? inBatch
      : inBatch.filter((c) => String(c.status || '').toUpperCase() !== 'UTILIZADO');
    const skippedRedeemedCount = inBatch.length - toDelete.length;

    if (toDelete.length === 0) {
      const err = new Error(
        'Todos los códigos de este lote ya fueron canjeados. Marca la opción para incluir códigos canjeados si deseas eliminarlo.'
      ) as Error & { statusCode?: number };
      err.statusCode = 409;
      throw err;
    }

    const deletedCodeSet = new Set(toDelete.map((c) => normalizeSiroCode(c.code)));
    for (const doc of toDelete) {
      await store.deleteDoc('siro_club_codes', doc.id);
    }

    const activations = (await store.getCollection('siro_club_activations')) as SiroClubActivation[];
    for (const act of activations || []) {
      if (deletedCodeSet.has(normalizeSiroCode(act.code))) {
        await store.deleteDoc('siro_club_activations', act.id);
      }
    }

    return {
      batchId,
      totalInBatch: inBatch.length,
      deletedCount: toDelete.length,
      skippedRedeemedCount,
      deletedCodes: Array.from(deletedCodeSet),
    };
  });
}

function mapPgRowToSiroClubCode(row: any, nowIso: string): SiroClubCode {
  return {
    id: String(row.source_id || row.id),
    code: normalizeSiroCode(row.code),
    status: String(row.status || 'DISPONIBLE') as SiroClubCodeStatus,
    batchId: row.batch_id || undefined,
    prizeId: row.prize_id || undefined,
    prizeName: row.prize_name || undefined,
    prizeType: (row.prize_type || undefined) as SiroClubPrizeType | undefined,
    discountPercent: row.discount_percent !== null && row.discount_percent !== undefined ? Number(row.discount_percent) : undefined,
    discountAmount: row.discount_amount !== null && row.discount_amount !== undefined ? Number(row.discount_amount) : undefined,
    issuedAt: row.issued_at ? new Date(row.issued_at).toISOString() : nowIso,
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

function createClubConflictError(message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

/**
 * Assigns and enables an EXISTING unused SIRO CLUB code for a sale/voucher.
 * Never invents new random codes, guarantees no repetition, and transitions DISPONIBLE -> HABILITADO.
 */
export async function issueClubCodeForSale(
  store: SiroClubStoreAdapter,
  params: {
    orderRef: string;
    code?: string;
    clientName?: string;
    validityDays?: number;
    channel?: string;
    notes?: string;
    actor: string;
  }
): Promise<SiroClubCode> {
  return withClubLock(async () => {
    const now = new Date();
    const nowIso = now.toISOString();
    const nowMs = now.getTime();
    const cleanRef = sanitizePlainText(params.orderRef || 'VENTA', 80).trim() || 'VENTA';
    const isSpecificRef = cleanRef.toUpperCase() !== 'VENTA';
    const cleanClient = sanitizePlainText(params.clientName || '', 120).trim();
    const requestedCode = params.code ? normalizeSiroCode(params.code) : '';
    const days = Number(params.validityDays);
    const computedExpiresAt =
      Number.isFinite(days) && days > 0
        ? new Date(nowMs + Math.min(3650, Math.round(days)) * 86_400_000).toISOString()
        : undefined;

    if (requestedCode && !isValidSiroCodeFormat(requestedCode)) {
      throw new Error('Formato de código inválido. Debe ser SIRO-XXXX-XXXX.');
    }

    const usedInOtherInvoices = await collectUsedInvoiceCodes(store, isSpecificRef ? cleanRef : undefined);
    const pool = store.getPool?.();

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Idempotency: if this exact invoice already has a code enabled (and caller didn't request a different code), reuse it.
        if (isSpecificRef) {
          const alreadyRes = await client.query(
            `SELECT * FROM public.siro_club_codes WHERE UPPER(TRIM(order_ref)) = UPPER(TRIM($1)) ORDER BY issued_at ASC, id ASC LIMIT 1 FOR UPDATE`,
            [cleanRef]
          );
          if (alreadyRes.rows && alreadyRes.rows.length > 0) {
            const existingForSale = mapPgRowToSiroClubCode(alreadyRes.rows[0], nowIso);
            if (!requestedCode || existingForSale.code === requestedCode) {
              const eff = computeEffectiveCodeStatus(existingForSale, nowMs);
              await client.query('COMMIT');
              return { ...existingForSale, status: eff };
            }
          }
        }

        let targetRow: any = null;
        if (requestedCode) {
          const exactRes = await client.query(
            `SELECT * FROM public.siro_club_codes WHERE UPPER(TRIM(code)) = $1 FOR UPDATE LIMIT 1`,
            [requestedCode]
          );
          if (!exactRes.rows || exactRes.rows.length === 0) {
            throw createClubConflictError(
              `El código ${requestedCode} no existe en SIRO CLUB. Genera el código primero o usa uno disponible.`
            );
          }
          targetRow = exactRes.rows[0];
          const mapped = mapPgRowToSiroClubCode(targetRow, nowIso);
          const eff = computeEffectiveCodeStatus(mapped, nowMs);
          if (mapped.orderRef && (!isSpecificRef || mapped.orderRef.toUpperCase() !== cleanRef.toUpperCase())) {
            throw createClubConflictError(
              `El código ${requestedCode} ya fue habilitado en el comprobante ${mapped.orderRef} y no se puede repetir.`
            );
          }
          if (usedInOtherInvoices.has(requestedCode)) {
            throw createClubConflictError(
              `El código ${requestedCode} ya aparece en otra factura y no se puede repetir.`
            );
          }
          if (eff === 'DESACTIVADO') {
            throw createClubConflictError(`El código ${requestedCode} está desactivado.`);
          }
          if (eff === 'VENCIDO') {
            throw createClubConflictError(`El código ${requestedCode} está vencido.`);
          }
          if (eff === 'UTILIZADO') {
            throw createClubConflictError(`El código ${requestedCode} ya fue utilizado y canjeado.`);
          }
          if (eff === 'RECLAMADO') {
            throw createClubConflictError(`El código ${requestedCode} ya giró la ruleta y no se puede reasignar.`);
          }
          if (eff === 'HABILITADO') {
            await client.query('COMMIT');
            return mapped;
          }
        } else {
          const candidatesRes = await client.query(
            `SELECT * FROM public.siro_club_codes
             WHERE status = 'DISPONIBLE'
               AND (order_ref IS NULL OR TRIM(order_ref) = '')
               AND (expires_at IS NULL OR expires_at > NOW())
             ORDER BY issued_at ASC, id ASC
             FOR UPDATE SKIP LOCKED
             LIMIT 100`
          );
          targetRow = (candidatesRes.rows || []).find(
            (r: any) => !usedInOtherInvoices.has(normalizeSiroCode(r.code))
          );
          if (!targetRow) {
            throw createClubConflictError(
              'No hay códigos SIRO CLUB disponibles para asignar. Genera nuevos códigos en el módulo SIRO CLUB antes de incluirlos en un comprobante.'
            );
          }
        }

        const existingCode = mapPgRowToSiroClubCode(targetRow, nowIso);
        const nextExpiresAt = existingCode.expiresAt || computedExpiresAt;
        const nextChannel = sanitizePlainText(params.channel || existingCode.channel || 'VENTA_POS', 80);
        const saleNote = params.notes
          ? sanitizePlainText(params.notes, 240)
          : cleanClient
          ? `Habilitado en venta ${cleanRef} · Cliente: ${cleanClient}`
          : `Habilitado en venta ${cleanRef}`;
        const nextNotes = existingCode.notes && !existingCode.notes.includes(cleanRef)
          ? sanitizePlainText(`${existingCode.notes} | ${saleNote}`, 240)
          : saleNote;
        const nextHistory = [
          ...(Array.isArray(existingCode.history) ? existingCode.history : []),
          {
            at: nowIso,
            action: 'HABILITADO',
            actor: params.actor,
            orderRef: cleanRef,
            details: cleanClient
              ? `Código habilitado en comprobante ${cleanRef} (${cleanClient})`
              : `Código habilitado en comprobante ${cleanRef}`,
          },
        ];

        await client.query(
          `UPDATE public.siro_club_codes
           SET status = 'HABILITADO',
               order_ref = $1,
               expires_at = $2,
               channel = $3,
               notes = $4,
               history_json = $5::jsonb
           WHERE id = $6`,
          [
            cleanRef,
            nextExpiresAt || null,
            nextChannel,
            nextNotes,
            JSON.stringify(nextHistory),
            targetRow.id,
          ]
        );

        const actId = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
        await client.query(
          `INSERT INTO public.siro_club_activations
            (source_id, code_id, code, action, order_ref, actor, details, created_at)
           VALUES ($1,$2,$3,'HABILITADO',$4,$5,$6,$7)`,
          [
            actId,
            existingCode.id,
            existingCode.code,
            cleanRef,
            params.actor,
            cleanClient
              ? `Habilitado en comprobante ${cleanRef} (${cleanClient})`
              : `Habilitado en comprobante ${cleanRef}`,
            nowIso,
          ]
        );

        await client.query('COMMIT');
        return {
          ...existingCode,
          status: 'HABILITADO',
          orderRef: cleanRef,
          expiresAt: nextExpiresAt,
          channel: nextChannel,
          notes: nextNotes,
          history: nextHistory,
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // Local Isolated Storage fallback with serialized async lock
    const allCodes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];

    if (isSpecificRef) {
      const existingForSale = allCodes.find(
        (c) => String(c.orderRef || '').trim().toUpperCase() === cleanRef.toUpperCase()
      );
      if (existingForSale && (!requestedCode || normalizeSiroCode(existingForSale.code) === requestedCode)) {
        return {
          ...existingForSale,
          status: computeEffectiveCodeStatus(existingForSale, nowMs),
        };
      }
    }

    let target: SiroClubCode | undefined;
    if (requestedCode) {
      target = allCodes.find((c) => normalizeSiroCode(c.code) === requestedCode);
      if (!target) {
        throw createClubConflictError(
          `El código ${requestedCode} no existe en SIRO CLUB. Genera el código primero o usa uno disponible.`
        );
      }
      const eff = computeEffectiveCodeStatus(target, nowMs);
      if (target.orderRef && (!isSpecificRef || target.orderRef.trim().toUpperCase() !== cleanRef.toUpperCase())) {
        throw createClubConflictError(
          `El código ${requestedCode} ya fue habilitado en el comprobante ${target.orderRef} y no se puede repetir.`
        );
      }
      if (usedInOtherInvoices.has(requestedCode)) {
        throw createClubConflictError(
          `El código ${requestedCode} ya aparece en otra factura y no se puede repetir.`
        );
      }
      if (eff === 'DESACTIVADO') {
        throw createClubConflictError(`El código ${requestedCode} está desactivado.`);
      }
      if (eff === 'VENCIDO') {
        throw createClubConflictError(`El código ${requestedCode} está vencido.`);
      }
      if (eff === 'UTILIZADO') {
        throw createClubConflictError(`El código ${requestedCode} ya fue utilizado y canjeado.`);
      }
      if (eff === 'RECLAMADO') {
        throw createClubConflictError(`El código ${requestedCode} ya giró la ruleta y no se puede reasignar.`);
      }
      if (eff === 'HABILITADO') {
        return { ...target, status: 'HABILITADO' };
      }
    } else {
      const available = allCodes
        .filter((c) => {
          const eff = computeEffectiveCodeStatus(c, nowMs);
          if (eff !== 'DISPONIBLE') return false;
          if (String(c.orderRef || '').trim().length > 0) return false;
          if (usedInOtherInvoices.has(normalizeSiroCode(c.code))) return false;
          return true;
        })
        .sort((a, b) => Date.parse(a.issuedAt || '') - Date.parse(b.issuedAt || ''));

      target = available[0];
      if (!target) {
        throw createClubConflictError(
          'No hay códigos SIRO CLUB disponibles para asignar. Genera nuevos códigos en el módulo SIRO CLUB antes de incluirlos en un comprobante.'
        );
      }
    }

    const nextExpiresAt = target.expiresAt || computedExpiresAt;
    const nextChannel = sanitizePlainText(params.channel || target.channel || 'VENTA_POS', 80);
    const saleNote = params.notes
      ? sanitizePlainText(params.notes, 240)
      : cleanClient
      ? `Habilitado en venta ${cleanRef} · Cliente: ${cleanClient}`
      : `Habilitado en venta ${cleanRef}`;
    const nextNotes = target.notes && !target.notes.includes(cleanRef)
      ? sanitizePlainText(`${target.notes} | ${saleNote}`, 240)
      : saleNote;

    const updated: SiroClubCode = {
      ...target,
      code: normalizeSiroCode(target.code),
      status: 'HABILITADO',
      orderRef: cleanRef,
      expiresAt: nextExpiresAt,
      channel: nextChannel,
      notes: nextNotes,
      history: [
        ...(Array.isArray(target.history) ? target.history : []),
        {
          at: nowIso,
          action: 'HABILITADO',
          actor: params.actor,
          orderRef: cleanRef,
          details: cleanClient
            ? `Código habilitado en comprobante ${cleanRef} (${cleanClient})`
            : `Código habilitado en comprobante ${cleanRef}`,
        },
      ],
    };

    await store.setDoc('siro_club_codes', target.id, updated, false);
    await recordActivation(store, {
      codeId: updated.id,
      code: updated.code,
      action: 'HABILITADO',
      orderRef: cleanRef,
      actor: params.actor,
      details: cleanClient
        ? `Habilitado en comprobante ${cleanRef} (${cleanClient})`
        : `Habilitado en comprobante ${cleanRef}`,
    });

    return updated;
  });
}

export async function validateAndSaveProbabilities(
  store: SiroClubStoreAdapter,
  params: {
    allocations: Array<{ prizeId: string; probability: number }>;
    label?: string;
    notes?: string;
    actor: string;
  }
): Promise<{ prizes: SiroClubPrize[]; version: SiroClubProbabilityVersion }> {
  const prizes = (await store.getCollection('siro_club_prizes')) as SiroClubPrize[];
  const allocMap = new Map(params.allocations.map((a) => [String(a.prizeId), Number(a.probability)]));

  const updatedPrizes = prizes.map((p) => {
    const nextProb = allocMap.has(p.id) ? allocMap.get(p.id)! : Number(p.probability || 0);
    if (!Number.isFinite(nextProb) || nextProb < 0 || nextProb > 100) {
      throw new Error(`Probabilidad inválida para "${p.name}". Debe estar entre 0% y 100%.`);
    }
    return {
      ...p,
      probability: Number(nextProb.toFixed(2)),
      updatedAt: new Date().toISOString(),
    };
  });

  const activeSum = Number(
    updatedPrizes
      .filter((p) => p.status === 'ACTIVO')
      .reduce((acc, p) => acc + Number(p.probability || 0), 0)
      .toFixed(2)
  );

  if (Math.abs(activeSum - 100) > 0.01) {
    throw new Error(
      `La suma de probabilidades de los premios activos debe ser exactamente 100.00% (actual: ${activeSum.toFixed(2)}%).`
    );
  }

  for (const p of updatedPrizes) {
    await store.setDoc('siro_club_prizes', p.id, p, false);
  }

  const versions = (await store.getCollection('siro_club_probability_versions')) as SiroClubProbabilityVersion[];
  const nextVerNum =
    versions.reduce((max, v) => Math.max(max, Number(v.versionNumber || 0)), 0) + 1;
  const verId = `sprob_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
  const version: SiroClubProbabilityVersion = {
    id: verId,
    versionNumber: nextVerNum,
    label: sanitizePlainText(params.label || `Versión #${nextVerNum}`, 120),
    totalProbability: activeSum,
    snapshot: updatedPrizes.map((p) => ({
      prizeId: p.id,
      name: p.name,
      probability: p.probability,
      status: p.status,
    })),
    createdBy: params.actor,
    notes: params.notes ? sanitizePlainText(params.notes, 300) : undefined,
    createdAt: new Date().toISOString(),
  };

  await store.setDoc('siro_club_probability_versions', verId, version, false);
  return { prizes: updatedPrizes, version };
}

export async function restoreProbabilityVersion(
  store: SiroClubStoreAdapter,
  versionId: string,
  actor: string
): Promise<{ prizes: SiroClubPrize[]; version: SiroClubProbabilityVersion }> {
  const target = (await store.getDoc('siro_club_probability_versions', versionId)) as SiroClubProbabilityVersion | null;
  if (!target || !Array.isArray(target.snapshot)) {
    throw new Error('La versión de probabilidades solicitada no existe.');
  }
  const prizes = (await store.getCollection('siro_club_prizes')) as SiroClubPrize[];
  const snapMap = new Map(target.snapshot.map((s) => [s.prizeId, s]));

  const updated: SiroClubPrize[] = [];
  for (const p of prizes) {
    const snap = snapMap.get(p.id);
    const nextPrize: SiroClubPrize = snap
      ? {
          ...p,
          probability: Number(snap.probability),
          status: (snap.status === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as SiroClubPrize['status'],
          updatedAt: new Date().toISOString(),
        }
      : p;
    await store.setDoc('siro_club_prizes', nextPrize.id, nextPrize, false);
    updated.push(nextPrize);
  }

  const activeSum = Number(
    updated
      .filter((p) => p.status === 'ACTIVO')
      .reduce((acc, p) => acc + Number(p.probability || 0), 0)
      .toFixed(2)
  );
  if (Math.abs(activeSum - 100) > 0.01) {
    throw new Error(
      `No se pudo restaurar la versión porque los premios activos actuales suman ${activeSum.toFixed(2)}% en lugar de 100%.`
    );
  }

  const versions = (await store.getCollection('siro_club_probability_versions')) as SiroClubProbabilityVersion[];
  const nextVerNum =
    versions.reduce((max, v) => Math.max(max, Number(v.versionNumber || 0)), 0) + 1;
  const verId = `sprob_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
  const restoredVersion: SiroClubProbabilityVersion = {
    id: verId,
    versionNumber: nextVerNum,
    label: `Restaurada desde v${target.versionNumber}`,
    totalProbability: activeSum,
    snapshot: updated.map((p) => ({
      prizeId: p.id,
      name: p.name,
      probability: p.probability,
      status: p.status,
    })),
    createdBy: actor,
    notes: `Restauración de ${target.label}`,
    createdAt: new Date().toISOString(),
  };
  await store.setDoc('siro_club_probability_versions', verId, restoredVersion, false);

  return { prizes: updated, version: restoredVersion };
}

async function recordActivation(
  store: SiroClubStoreAdapter,
  act: Omit<SiroClubActivation, 'id' | 'createdAt'>
): Promise<SiroClubActivation> {
  const id = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
  const full: SiroClubActivation = {
    ...act,
    id,
    createdAt: new Date().toISOString(),
  };
  await store.setDoc('siro_club_activations', id, full, false);
  return full;
}

export async function validateClubCode(
  store: SiroClubStoreAdapter,
  rawCode: string,
  meta?: { ipAddress?: string; actor?: string }
): Promise<{
  valid: boolean;
  reason?: string;
  code: SiroClubCode | null;
  effectiveStatus?: SiroClubCodeStatus;
}> {
  const normalized = normalizeSiroCode(rawCode);
  if (isMasterDevCode(normalized)) {
    return {
      valid: true,
      reason: 'Código maestro de pruebas activo (uso ilimitado).',
      code: buildMasterDevCodeRecord({ status: 'HABILITADO' }),
      effectiveStatus: 'HABILITADO',
    };
  }
  if (!isValidSiroCodeFormat(normalized)) {
    return {
      valid: false,
      reason: 'Formato de código inválido. Debe ser SIRO-XXXX-XXXX.',
      code: null,
    };
  }

  const codes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
  const found = codes.find((c) => normalizeSiroCode(c.code) === normalized) || null;
  if (!found) {
    await recordActivation(store, {
      codeId: 'UNKNOWN',
      code: normalized,
      action: 'RECHAZADO',
      ipAddress: meta?.ipAddress,
      actor: meta?.actor || 'API',
      details: 'Código inexistente',
    });
    return {
      valid: false,
      reason: 'Código SIRO CLUB no encontrado.',
      code: null,
    };
  }

  const effective = computeEffectiveCodeStatus(found);
  if (effective === 'VENCIDO' && found.status !== 'VENCIDO') {
    const updated: SiroClubCode = {
      ...found,
      status: 'VENCIDO',
      history: [
        ...(Array.isArray(found.history) ? found.history : []),
        {
          at: new Date().toISOString(),
          action: 'EXPIRADO',
          actor: 'SISTEMA',
          details: 'Vencimiento automático por fecha límite',
        },
      ],
    };
    await store.setDoc('siro_club_codes', found.id, updated, false);
    return {
      valid: false,
      reason: 'El código SIRO CLUB ha vencido.',
      code: updated,
      effectiveStatus: 'VENCIDO',
    };
  }

  if (effective === 'DESACTIVADO') {
    return { valid: false, reason: 'El código ha sido desactivado.', code: found, effectiveStatus: effective };
  }
  if (effective === 'UTILIZADO') {
    return { valid: false, reason: 'Este código ya fue utilizado y canjeado.', code: found, effectiveStatus: effective };
  }
  if (effective === 'VENCIDO') {
    return { valid: false, reason: 'El código SIRO CLUB ha vencido.', code: found, effectiveStatus: effective };
  }

  const normalizedFound: SiroClubCode = { ...found, status: effective };

  await recordActivation(store, {
    codeId: found.id,
    code: found.code,
    action: 'VALIDADO',
    prizeId: found.prizeId,
    prizeName: found.prizeName,
    discountPercent: found.discountPercent,
    orderRef: found.orderRef,
    ipAddress: meta?.ipAddress,
    actor: meta?.actor || 'API',
    details: `Estado actual: ${effective}`,
  });

  return {
    valid: true,
    reason:
      effective === 'HABILITADO'
        ? `Código habilitado${found.orderRef ? ` en ${found.orderRef}` : ''}, listo para girar la ruleta.`
        : effective === 'DISPONIBLE'
        ? 'Código disponible en pool, listo para habilitar o girar la ruleta.'
        : effective === 'RECLAMADO'
        ? `Premio reclamado: ${found.prizeName || 'Beneficio SIRO CLUB'}.`
        : undefined,
    code: normalizedFound,
    effectiveStatus: effective,
  };
}

/**
 * Atomically executes a roulette spin on a DISPONIBLE code, assigning a weighted prize on the backend
 * and transitioning the code to RECLAMADO. Prevents duplicate claims or concurrent race conditions.
 */
export async function executeAtomicSpin(
  store: SiroClubStoreAdapter,
  rawCode: string,
  meta?: { ipAddress?: string; actor?: string }
): Promise<{ code: SiroClubCode; prize: SiroClubPrize }> {
  return withClubLock(async () => {
    const normalized = normalizeSiroCode(rawCode);
    if (isMasterDevCode(normalized)) {
      const pool = store.getPool?.();
      let prizes: SiroClubPrize[] = [];
      if (pool) {
        const prizesRes = await pool.query(
          `SELECT * FROM public.siro_club_prizes ORDER BY display_order ASC, id ASC`
        );
        const nowIso = new Date().toISOString();
        prizes = (prizesRes.rows || []).map((r: any) => ({
          id: String(r.source_id || r.id),
          name: String(r.name),
          description: r.description || '',
          prizeType: (r.prize_type || 'descuento_porcentaje') as SiroClubPrizeType,
          discountPercent: Number(r.discount_percent || 0),
          imageOrIcon: r.image_or_icon || '',
          probability: Number(r.probability || 0),
          availableQty: Number(r.available_qty || 0),
          claimedQty: Number(r.claimed_qty || 0),
          status: (r.status || 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
          startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : undefined,
          endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : undefined,
          displayOrder: Number(r.display_order || 0),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : nowIso,
          updatedAt: nowIso,
        }));
      } else {
        prizes = (await store.getCollection('siro_club_prizes')) as SiroClubPrize[];
      }
      const winner = drawWeightedPrize(prizes);
      return {
        code: buildMasterDevCodeRecord({ status: 'RECLAMADO', prize: winner }),
        prize: winner,
      };
    }
    if (!isValidSiroCodeFormat(normalized)) {
      throw new Error('Formato de código inválido. Use SIRO-XXXX-XXXX.');
    }

    const pool = store.getPool?.();
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const codeRes = await client.query(
          `SELECT * FROM public.siro_club_codes WHERE UPPER(TRIM(code)) = $1 FOR UPDATE LIMIT 1`,
          [normalized]
        );
        if (!codeRes.rows || codeRes.rows.length === 0) {
          throw new Error('Código SIRO CLUB inexistente.');
        }
        const row = codeRes.rows[0];
        const codeId = String(row.source_id || row.id);
        const nowIso = new Date().toISOString();
        const currentStatus = String(row.status || 'DISPONIBLE') as SiroClubCodeStatus;
        const expiresAtIso = row.expires_at ? new Date(row.expires_at).toISOString() : undefined;

        if (expiresAtIso && Date.parse(expiresAtIso) <= Date.now()) {
          await client.query(`UPDATE public.siro_club_codes SET status = 'VENCIDO' WHERE id = $1`, [row.id]);
          await client.query('COMMIT');
          throw new Error('Este código SIRO CLUB ha vencido.');
        }
        if (currentStatus === 'DESACTIVADO') throw new Error('Este código fue desactivado.');
        if (currentStatus === 'UTILIZADO') throw new Error('Este código ya fue utilizado.');
        if (currentStatus === 'RECLAMADO') throw new Error('Este código ya giró la ruleta y tiene un premio reclamado.');
        if (currentStatus !== 'DISPONIBLE' && currentStatus !== 'HABILITADO') {
          throw new Error(`Estado inválido del código: ${currentStatus}`);
        }

        const prizesRes = await client.query(
          `SELECT * FROM public.siro_club_prizes ORDER BY display_order ASC, id ASC FOR UPDATE`
        );
        const prizes: SiroClubPrize[] = (prizesRes.rows || []).map((r: any) => ({
          id: String(r.source_id || r.id),
          name: String(r.name),
          description: r.description || '',
          prizeType: (r.prize_type || 'descuento_porcentaje') as SiroClubPrizeType,
          discountPercent: Number(r.discount_percent || 0),
          imageOrIcon: r.image_or_icon || '',
          probability: Number(r.probability || 0),
          availableQty: Number(r.available_qty || 0),
          claimedQty: Number(r.claimed_qty || 0),
          status: (r.status || 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
          startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : undefined,
          endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : undefined,
          displayOrder: Number(r.display_order || 0),
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : nowIso,
          updatedAt: nowIso,
        }));

        const winner = drawWeightedPrize(prizes);
        const nextClaimed = Number(winner.claimedQty || 0) + 1;
        await client.query(
          `UPDATE public.siro_club_prizes SET claimed_qty = $1, updated_at = NOW() WHERE source_id = $2 OR id::text = $2`,
          [nextClaimed, winner.id]
        );

        const prevHistory = Array.isArray(row.history_json) ? row.history_json : [];
        const nextHistory = [
          ...prevHistory,
          {
            at: nowIso,
            action: 'RECLAMADO',
            actor: meta?.actor || 'RULETA_SIRO_CLUB',
            details: `Premio asignado: ${winner.name}`,
          },
        ];

        await client.query(
          `UPDATE public.siro_club_codes
           SET status = 'RECLAMADO',
               prize_id = $1,
               prize_name = $2,
               prize_type = $3,
               discount_percent = $4,
               claimed_at = $5,
               history_json = $6::jsonb
           WHERE id = $7`,
          [
            winner.id,
            winner.name,
            winner.prizeType,
            Number(winner.discountPercent || 0),
            nowIso,
            JSON.stringify(nextHistory),
            row.id,
          ]
        );

        const actId = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
        await client.query(
          `INSERT INTO public.siro_club_activations
            (source_id, code_id, code, action, prize_id, prize_name, discount_percent, ip_address, actor, details, created_at)
           VALUES ($1,$2,$3,'RULETA_GIRADA',$4,$5,$6,$7,$8,$9,$10)`,
          [
            actId,
            codeId,
            normalized,
            winner.id,
            winner.name,
            Number(winner.discountPercent || 0),
            meta?.ipAddress || null,
            meta?.actor || 'API',
            `Premio ganado: ${winner.name}`,
            nowIso,
          ]
        );

        await client.query('COMMIT');
        const updatedCode: SiroClubCode = {
          id: codeId,
          code: normalized,
          status: 'RECLAMADO',
          batchId: row.batch_id || undefined,
          prizeId: winner.id,
          prizeName: winner.name,
          prizeType: winner.prizeType,
          discountPercent: Number(winner.discountPercent || 0),
          discountAmount: Number(row.discount_amount || 0),
          issuedAt: row.issued_at ? new Date(row.issued_at).toISOString() : nowIso,
          expiresAt: expiresAtIso,
          claimedAt: nowIso,
          channel: row.channel || undefined,
          notes: row.notes || undefined,
          createdBy: row.created_by || undefined,
          history: nextHistory,
        };
        return { code: updatedCode, prize: { ...winner, claimedQty: nextClaimed } };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // Local Isolated Storage fallback with serialized async lock
    const codes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
    const found = codes.find((c) => normalizeSiroCode(c.code) === normalized);
    if (!found) {
      throw new Error('Código SIRO CLUB inexistente.');
    }

    const effective = computeEffectiveCodeStatus(found);
    if (effective === 'VENCIDO') {
      if (found.status !== 'VENCIDO') {
        await store.setDoc('siro_club_codes', found.id, { ...found, status: 'VENCIDO' }, false);
      }
      throw new Error('Este código SIRO CLUB ha vencido.');
    }
    if (effective === 'DESACTIVADO') throw new Error('Este código fue desactivado.');
    if (effective === 'UTILIZADO') throw new Error('Este código ya fue utilizado.');
    if (effective === 'RECLAMADO') throw new Error('Este código ya fue reclamado en la ruleta SIRO CLUB.');

    const prizes = (await store.getCollection('siro_club_prizes')) as SiroClubPrize[];
    const winner = drawWeightedPrize(prizes);
    const nowIso = new Date().toISOString();

    const updatedPrize: SiroClubPrize = {
      ...winner,
      claimedQty: Number(winner.claimedQty || 0) + 1,
      updatedAt: nowIso,
    };
    await store.setDoc('siro_club_prizes', updatedPrize.id, updatedPrize, false);

    const updatedCode: SiroClubCode = {
      ...found,
      status: 'RECLAMADO',
      prizeId: winner.id,
      prizeName: winner.name,
      prizeType: winner.prizeType,
      discountPercent: Number(winner.discountPercent || 0),
      claimedAt: nowIso,
      history: [
        ...(Array.isArray(found.history) ? found.history : []),
        {
          at: nowIso,
          action: 'RECLAMADO',
          actor: meta?.actor || 'RULETA_SIRO_CLUB',
          details: `Premio asignado: ${winner.name}`,
        },
      ],
    };
    await store.setDoc('siro_club_codes', found.id, updatedCode, false);

    await recordActivation(store, {
      codeId: found.id,
      code: found.code,
      action: 'RECLAMADO',
      prizeId: winner.id,
      prizeName: winner.name,
      discountPercent: winner.discountPercent,
      ipAddress: meta?.ipAddress,
      actor: meta?.actor || 'API',
      details: `Premio ganado: ${winner.name}`,
    });

    return { code: updatedCode, prize: updatedPrize };
  });
}

/**
 * Atomically redeems a SIRO CLUB code (from DISPONIBLE or RECLAMADO -> UTILIZADO).
 * Prevents double redemption or reusing already redeemed codes.
 */
export async function executeAtomicRedeem(
  store: SiroClubStoreAdapter,
  params: {
    code: string;
    orderRef?: string;
    saleSubtotal?: number;
    actor?: string;
    ipAddress?: string;
  }
): Promise<{ code: SiroClubCode; discountAmount: number }> {
  return withClubLock(async () => {
    const normalized = normalizeSiroCode(params.code);
    if (isMasterDevCode(normalized)) {
      const discountPct = getMasterDevDiscountPercent();
      const computedDiscount =
        params.saleSubtotal && discountPct > 0
          ? Number(((params.saleSubtotal * discountPct) / 100).toFixed(2))
          : 0;
      return {
        code: buildMasterDevCodeRecord({
          status: 'UTILIZADO',
          discountAmount: computedDiscount,
          orderRef: params.orderRef,
        }),
        discountAmount: computedDiscount,
      };
    }
    if (!isValidSiroCodeFormat(normalized)) {
      throw new Error('Formato de código inválido. Use SIRO-XXXX-XXXX.');
    }

    const pool = store.getPool?.();
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const codeRes = await client.query(
          `SELECT * FROM public.siro_club_codes WHERE UPPER(TRIM(code)) = $1 FOR UPDATE LIMIT 1`,
          [normalized]
        );
        if (!codeRes.rows || codeRes.rows.length === 0) {
          throw new Error('Código SIRO CLUB inexistente.');
        }
        const row = codeRes.rows[0];
        const codeId = String(row.source_id || row.id);
        const nowIso = new Date().toISOString();
        const currentStatus = String(row.status || 'DISPONIBLE') as SiroClubCodeStatus;
        const expiresAtIso = row.expires_at ? new Date(row.expires_at).toISOString() : undefined;

        if (expiresAtIso && Date.parse(expiresAtIso) <= Date.now()) {
          await client.query(`UPDATE public.siro_club_codes SET status = 'VENCIDO' WHERE id = $1`, [row.id]);
          await client.query('COMMIT');
          throw new Error('Este código SIRO CLUB ha vencido.');
        }
        if (currentStatus === 'DESACTIVADO') throw new Error('Este código está desactivado.');
        if (currentStatus === 'UTILIZADO') throw new Error('Este código ya fue canjeado anteriormente.');

        const discountPct = Number(row.discount_percent || 0);
        const computedDiscount =
          params.saleSubtotal && discountPct > 0
            ? Number(((params.saleSubtotal * discountPct) / 100).toFixed(2))
            : Number(row.discount_amount || 0);

        const prevHistory = Array.isArray(row.history_json) ? row.history_json : [];
        const nextHistory = [
          ...prevHistory,
          {
            at: nowIso,
            action: 'UTILIZADO',
            actor: params.actor || 'POS',
            details: params.orderRef
              ? `Canjeado en transacción ${params.orderRef}`
              : 'Código canjeado',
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
          [
            computedDiscount,
            nowIso,
            params.orderRef || row.order_ref || null,
            JSON.stringify(nextHistory),
            row.id,
          ]
        );

        const actId = `sact_${Date.now()}_${generateSiroCodeSegment(4).toLowerCase()}`;
        await client.query(
          `INSERT INTO public.siro_club_activations
            (source_id, code_id, code, action, prize_id, prize_name, discount_percent, order_ref, ip_address, actor, details, created_at)
           VALUES ($1,$2,$3,'CANJEADO',$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            actId,
            codeId,
            normalized,
            row.prize_id || null,
            row.prize_name || null,
            discountPct,
            params.orderRef || null,
            params.ipAddress || null,
            params.actor || 'POS',
            `Descuento aplicado: ${computedDiscount.toFixed(2)}`,
            nowIso,
          ]
        );

        await client.query('COMMIT');
        const updatedCode: SiroClubCode = {
          id: codeId,
          code: normalized,
          status: 'UTILIZADO',
          batchId: row.batch_id || undefined,
          prizeId: row.prize_id || undefined,
          prizeName: row.prize_name || undefined,
          prizeType: (row.prize_type || undefined) as SiroClubPrizeType | undefined,
          discountPercent: discountPct,
          discountAmount: computedDiscount,
          issuedAt: row.issued_at ? new Date(row.issued_at).toISOString() : nowIso,
          expiresAt: expiresAtIso,
          claimedAt: row.claimed_at ? new Date(row.claimed_at).toISOString() : undefined,
          redeemedAt: nowIso,
          orderRef: params.orderRef || row.order_ref || undefined,
          channel: row.channel || undefined,
          notes: row.notes || undefined,
          createdBy: row.created_by || undefined,
          history: nextHistory,
        };
        return { code: updatedCode, discountAmount: computedDiscount };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // Local storage path
    const codes = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
    const found = codes.find((c) => normalizeSiroCode(c.code) === normalized);
    if (!found) {
      throw new Error('Código SIRO CLUB inexistente.');
    }

    const effective = computeEffectiveCodeStatus(found);
    if (effective === 'VENCIDO') {
      if (found.status !== 'VENCIDO') {
        await store.setDoc('siro_club_codes', found.id, { ...found, status: 'VENCIDO' }, false);
      }
      throw new Error('Este código SIRO CLUB ha vencido.');
    }
    if (effective === 'DESACTIVADO') throw new Error('Este código está desactivado.');
    if (effective === 'UTILIZADO') throw new Error('Este código ya fue canjeado anteriormente.');

    const discountPct = Number(found.discountPercent || 0);
    const computedDiscount =
      params.saleSubtotal && discountPct > 0
        ? Number(((params.saleSubtotal * discountPct) / 100).toFixed(2))
        : Number(found.discountAmount || 0);
    const nowIso = new Date().toISOString();

    const updatedCode: SiroClubCode = {
      ...found,
      status: 'UTILIZADO',
      discountAmount: computedDiscount,
      redeemedAt: nowIso,
      orderRef: params.orderRef || found.orderRef,
      history: [
        ...(Array.isArray(found.history) ? found.history : []),
        {
          at: nowIso,
          action: 'UTILIZADO',
          actor: params.actor || 'POS',
          details: params.orderRef ? `Canjeado en transacción ${params.orderRef}` : 'Código canjeado',
        },
      ],
    };
    await store.setDoc('siro_club_codes', found.id, updatedCode, false);

    await recordActivation(store, {
      codeId: found.id,
      code: found.code,
      action: 'CANJEADO',
      prizeId: found.prizeId,
      prizeName: found.prizeName,
      discountPercent: found.discountPercent,
      orderRef: params.orderRef,
      ipAddress: params.ipAddress,
      actor: params.actor || 'POS',
      details: `Descuento aplicado: ${computedDiscount.toFixed(2)}`,
    });

    return { code: updatedCode, discountAmount: computedDiscount };
  });
}

export function exportCodesToCsv(codes: SiroClubCode[]): string {
  const header = buildSafeCsvLine([
    'Código',
    'Estado',
    'Lote',
    'Premio',
    'Descuento (%)',
    'Monto Descuento',
    'Emitido',
    'Vence',
    'Reclamado',
    'Canjeado',
    'Referencia Venta',
    'Canal',
  ]);
  const rows = codes.map((c) =>
    buildSafeCsvLine([
      c.code,
      computeEffectiveCodeStatus(c),
      c.batchId || '',
      c.prizeName || '',
      c.discountPercent ?? 0,
      c.discountAmount ?? 0,
      c.issuedAt || '',
      c.expiresAt || '',
      c.claimedAt || '',
      c.redeemedAt || '',
      c.orderRef || '',
      c.channel || '',
    ])
  );
  return [header, ...rows].join('\r\n');
}

export function computeSiroClubStats(
  codes: SiroClubCode[],
  prizes: SiroClubPrize[]
): SiroClubStats {
  const nowMs = Date.now();
  let available = 0;
  let enabled = 0;
  let claimed = 0;
  let redeemed = 0;
  let expired = 0;
  let deactivated = 0;
  let totalDiscountDelivered = 0;
  const prizeTally = new Map<string, { prizeId: string; prizeName: string; count: number; redeemedCount: number }>();

  for (const c of codes) {
    const status = computeEffectiveCodeStatus(c, nowMs);
    if (status === 'DISPONIBLE') available++;
    else if (status === 'HABILITADO') enabled++;
    else if (status === 'RECLAMADO') claimed++;
    else if (status === 'UTILIZADO') redeemed++;
    else if (status === 'VENCIDO') expired++;
    else if (status === 'DESACTIVADO') deactivated++;

    if (status === 'UTILIZADO' || status === 'RECLAMADO') {
      totalDiscountDelivered += Number(c.discountAmount || 0);
      if (c.prizeId || c.prizeName) {
        const key = c.prizeId || c.prizeName || 'OTRO';
        const cur = prizeTally.get(key) || {
          prizeId: c.prizeId || key,
          prizeName: c.prizeName || key,
          count: 0,
          redeemedCount: 0,
        };
        cur.count++;
        if (status === 'UTILIZADO') cur.redeemedCount++;
        prizeTally.set(key, cur);
      }
    }
  }

  // Ensure prizes with claimedQty are represented if codes were purged or pre-seeded
  for (const p of prizes) {
    if (!prizeTally.has(p.id) && Number(p.claimedQty || 0) > 0) {
      prizeTally.set(p.id, {
        prizeId: p.id,
        prizeName: p.name,
        count: Number(p.claimedQty || 0),
        redeemedCount: 0,
      });
    }
  }

  const topPrizes = Array.from(prizeTally.values()).sort((a, b) => b.count - a.count).slice(0, 8);
  const totalGenerated = codes.length;
  const totalPrizesAwarded = claimed + redeemed;
  const claimRate = totalGenerated > 0 ? Number(((totalPrizesAwarded / totalGenerated) * 100).toFixed(1)) : 0;
  const redemptionRate = totalGenerated > 0 ? Number(((redeemed / totalGenerated) * 100).toFixed(1)) : 0;

  return {
    totalGenerated,
    available,
    enabled,
    claimed,
    redeemed,
    expired,
    deactivated,
    totalPrizesAwarded,
    totalDiscountDelivered: Number(totalDiscountDelivered.toFixed(2)),
    redemptionRate,
    claimRate,
    topPrizes,
  };
}
