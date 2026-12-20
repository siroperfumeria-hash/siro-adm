import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Pool } from 'pg';

export type AllowedSiroImageMime = 'image/png' | 'image/jpeg';

export const SIRO_MEDIA_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const MEDIA_ID_RE = /^img_[a-f0-9]{16,40}$/;

export interface StoredSiroMediaMeta {
  id: string;
  filename: string | null;
  mimeType: AllowedSiroImageMime;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string | null;
  createdAt: string;
}

export interface SaveSiroMediaResult {
  id: string;
  imageUrl: string;
  mimeType: AllowedSiroImageMime;
  sizeBytes: number;
  sha256: string;
  storage: 'postgres_bytea' | 'local_binary';
  deduplicated: boolean;
}

export interface LoadedSiroMedia {
  id: string;
  mimeType: AllowedSiroImageMime;
  sizeBytes: number;
  sha256: string;
  data: Buffer;
}

export function isValidSiroMediaId(id: string): boolean {
  return MEDIA_ID_RE.test(String(id || '').trim());
}

/**
 * Valida estrictamente por magic bytes binarios que el archivo sea PNG o JPG/JPEG real.
 */
export function detectAllowedPngOrJpegMime(buf: Buffer): AllowedSiroImageMime | null {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG/JPG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

function sanitizeFilename(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = path.basename(raw.trim()).replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_');
  if (!base) return null;
  return base.slice(0, 120);
}

function getLocalMediaDir(): string {
  const dataDir = process.env.SIGMA_DATA_DIR || path.join(process.cwd(), 'data');
  return path.resolve(dataDir, 'siro_media');
}

function ensureLocalMediaDir(): string {
  const dir = getLocalMediaDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Ruta de archivo de imagen fuera del directorio permitido.');
  }
  return resolvedTarget;
}

function readLocalIndex(dir: string): Record<string, StoredSiroMediaMeta> {
  const indexPath = resolveConfinedPath(dir, 'index.json');
  if (!fs.existsSync(indexPath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalIndex(dir: string, index: Record<string, StoredSiroMediaMeta>): void {
  const indexPath = resolveConfinedPath(dir, 'index.json');
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), { encoding: 'utf-8', mode: 0o600 });
}

/**
 * Guarda una imagen PNG o JPG/JPEG en formato binario real:
 * - PostgreSQL/Supabase: columna BYTEA (`binary_data`) en `public.siro_media`.
 * - Desarrollo local aislado (sin DATABASE_URL): archivo binario puro en `data/siro_media/`.
 * Deduplica automáticamente mediante SHA-256.
 */
export async function saveSiroBinaryMedia(
  pool: Pool | null,
  input: {
    data: Buffer;
    filename?: string | null;
    uploadedBy?: string | null;
  }
): Promise<SaveSiroMediaResult> {
  const buf = input.data;
  if (!Buffer.isBuffer(buf) || buf.length === 0 || buf.length > SIRO_MEDIA_MAX_BYTES) {
    throw new Error('La imagen debe pesar entre 1 byte y 2 MB.');
  }
  const realMime = detectAllowedPngOrJpegMime(buf);
  if (!realMime) {
    throw new Error('Solo se permiten imágenes reales en formato PNG o JPG/JPEG.');
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const safeName = sanitizeFilename(input.filename);
  const uploadedBy = typeof input.uploadedBy === 'string' && input.uploadedBy.trim()
    ? input.uploadedBy.trim().slice(0, 120)
    : null;

  if (pool) {
    const existing = await pool.query(
      `SELECT id, mime_type, size_bytes, sha256
       FROM public.siro_media
       WHERE sha256 = $1
       LIMIT 1`,
      [sha256]
    );
    if (existing.rows?.[0]?.id) {
      const row = existing.rows[0];
      const existingId = String(row.id);
      return {
        id: existingId,
        imageUrl: `/api/catalog/v1/media/${existingId}`,
        mimeType: row.mime_type === 'image/png' ? 'image/png' : 'image/jpeg',
        sizeBytes: Number(row.size_bytes || buf.length),
        sha256: String(row.sha256 || sha256),
        storage: 'postgres_bytea',
        deduplicated: true,
      };
    }

    const id = `img_${sha256.slice(0, 24)}`;
    const inserted = await pool.query(
      `INSERT INTO public.siro_media
         (id, filename, mime_type, size_bytes, sha256, binary_data, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (sha256) WHERE sha256 IS NOT NULL DO NOTHING
       RETURNING id, mime_type, size_bytes, sha256`,
      [id, safeName, realMime, buf.length, sha256, buf, uploadedBy]
    );
    if (inserted.rows?.[0]?.id) {
      const row = inserted.rows[0];
      const storedId = String(row.id);
      return {
        id: storedId,
        imageUrl: `/api/catalog/v1/media/${storedId}`,
        mimeType: row.mime_type === 'image/png' ? 'image/png' : 'image/jpeg',
        sizeBytes: Number(row.size_bytes || buf.length),
        sha256: String(row.sha256 || sha256),
        storage: 'postgres_bytea',
        deduplicated: false,
      };
    }

    const raced = await pool.query(
      `SELECT id, mime_type, size_bytes, sha256
       FROM public.siro_media
       WHERE sha256 = $1
       LIMIT 1`,
      [sha256]
    );
    const r = raced.rows[0];
    const fallbackId = String(r?.id || id);
    return {
      id: fallbackId,
      imageUrl: `/api/catalog/v1/media/${fallbackId}`,
      mimeType: r?.mime_type === 'image/png' ? 'image/png' : 'image/jpeg',
      sizeBytes: Number(r?.size_bytes || buf.length),
      sha256: String(r?.sha256 || sha256),
      storage: 'postgres_bytea',
      deduplicated: true,
    };
  }

  // Modo local aislado (sin PostgreSQL)
  const dir = ensureLocalMediaDir();
  const index = readLocalIndex(dir);
  const existingEntry = Object.values(index).find((m) => m.sha256 === sha256);
  const ext = realMime === 'image/png' ? 'png' : 'jpg';
  if (existingEntry && isValidSiroMediaId(existingEntry.id)) {
    const existingExt = existingEntry.mimeType === 'image/png' ? 'png' : 'jpg';
    const existingPath = resolveConfinedPath(dir, `${existingEntry.id}.${existingExt}`);
    if (fs.existsSync(existingPath)) {
      return {
        id: existingEntry.id,
        imageUrl: `/api/catalog/v1/media/${existingEntry.id}`,
        mimeType: existingEntry.mimeType,
        sizeBytes: existingEntry.sizeBytes,
        sha256: existingEntry.sha256,
        storage: 'local_binary',
        deduplicated: true,
      };
    }
  }

  const id = `img_${sha256.slice(0, 24)}`;
  const filePath = resolveConfinedPath(dir, `${id}.${ext}`);
  fs.writeFileSync(filePath, buf, { mode: 0o600 });
  index[id] = {
    id,
    filename: safeName,
    mimeType: realMime,
    sizeBytes: buf.length,
    sha256,
    uploadedBy,
    createdAt: new Date().toISOString(),
  };
  writeLocalIndex(dir, index);

  return {
    id,
    imageUrl: `/api/catalog/v1/media/${id}`,
    mimeType: realMime,
    sizeBytes: buf.length,
    sha256,
    storage: 'local_binary',
    deduplicated: false,
  };
}

/**
 * Carga los bytes binarios reales de una imagen SIRO por su ID.
 */
export async function loadSiroBinaryMedia(
  pool: Pool | null,
  id: string
): Promise<LoadedSiroMedia | null> {
  const cleanId = String(id || '').trim();
  if (!isValidSiroMediaId(cleanId)) return null;

  if (pool) {
    const res = await pool.query(
      `SELECT id, mime_type, size_bytes, sha256, binary_data
       FROM public.siro_media
       WHERE id = $1
       LIMIT 1`,
      [cleanId]
    );
    const row = res.rows?.[0];
    if (!row || !row.binary_data) return null;
    const mime: AllowedSiroImageMime = row.mime_type === 'image/png' ? 'image/png' : 'image/jpeg';
    const data = Buffer.isBuffer(row.binary_data) ? row.binary_data : Buffer.from(row.binary_data);
    return {
      id: String(row.id),
      mimeType: mime,
      sizeBytes: data.length,
      sha256: String(row.sha256 || crypto.createHash('sha256').update(data).digest('hex')),
      data,
    };
  }

  const dir = getLocalMediaDir();
  if (!fs.existsSync(dir)) return null;
  const index = readLocalIndex(dir);
  const meta = index[cleanId];
  if (!meta) return null;
  const ext = meta.mimeType === 'image/png' ? 'png' : 'jpg';
  const filePath = resolveConfinedPath(dir, `${cleanId}.${ext}`);
  if (!fs.existsSync(filePath)) return null;
  const data = fs.readFileSync(filePath);
  return {
    id: cleanId,
    mimeType: meta.mimeType,
    sizeBytes: data.length,
    sha256: meta.sha256 || crypto.createHash('sha256').update(data).digest('hex'),
    data,
  };
}
