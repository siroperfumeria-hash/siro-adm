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
  const qty = Math.min(500, Math.max(1, Math.floor(Number(params.quantity) || 1)));
  const existing = (await store.getCollection('siro_club_codes')) as SiroClubCode[];
  const existingSet = new Set(existing.map((c) => normalizeSiroCode(c.code)));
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
  if (effective !== found.status) {
    const updated: SiroClubCode = {
      ...found,
      status: effective,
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

  await recordActivation(store, {
    codeId: found.id,
    code: found.code,
    action: 'VALIDADO',
    prizeId: found.prizeId,
    prizeName: found.prizeName,
    discountPercent: found.discountPercent,
    ipAddress: meta?.ipAddress,
    actor: meta?.actor || 'API',
    details: `Estado actual: ${effective}`,
  });

  return {
    valid: true,
    code: found,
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
        if (currentStatus !== 'DISPONIBLE') throw new Error(`Estado inválido del código: ${currentStatus}`);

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
  let claimed = 0;
  let redeemed = 0;
  let expired = 0;
  let deactivated = 0;
  let totalDiscountDelivered = 0;
  const prizeTally = new Map<string, { prizeId: string; prizeName: string; count: number; redeemedCount: number }>();

  for (const c of codes) {
    const status = computeEffectiveCodeStatus(c, nowMs);
    if (status === 'DISPONIBLE') available++;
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
