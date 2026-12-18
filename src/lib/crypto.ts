import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const ENC_PREFIX = 'enc:v1:';
let ephemeralTestKey: string | null = null;

function resolveSecretMaterial(): string {
  const isProd = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production';
  const envKey = typeof process !== 'undefined' && process.env ? process.env.ENCRYPTION_KEY?.trim() : '';

  if (isProd) {
    if (!envKey || envKey.length < 32) {
      throw new Error('[SECURITY] ENCRYPTION_KEY no configurada o menor a 32 caracteres en producción.');
    }
    return envKey;
  }

  if (envKey && envKey.length >= 16) {
    return envKey;
  }

  const runtimeKey = typeof process !== 'undefined' && process.env ? process.env.__SIGMA_RUNTIME_ENCRYPTION_KEY?.trim() : '';
  if (runtimeKey && runtimeKey.length >= 32) {
    return runtimeKey;
  }

  if (!ephemeralTestKey) {
    ephemeralTestKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralTestKey;
}

const getEncryptionKey = (): Buffer => {
  const secret = resolveSecretMaterial();
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
};

export function isEncryptedValue(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.startsWith(ENC_PREFIX)) return true;
  const parts = value.split(':');
  return parts.length === 3 && parts[0].length === 24 && parts[1].length === 32 && /^[0-9a-f]+$/i.test(parts[0] + parts[1] + parts[2]);
}

/**
 * Encrypts sensitive plain text using AES-256-GCM.
 * Format: enc:v1:ivHex:authTagHex:encryptedHex
 * Fails closed (ALWAYS throws on error; NEVER returns plaintext).
 */
export function encryptField(plainText: string | null | undefined): string {
  if (plainText === null || plainText === undefined || plainText === '') return '';
  if (isEncryptedValue(plainText)) return plainText;

  try {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12); // 96-bit IV for standard GCM
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    let encrypted = cipher.update(String(plainText), 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag().toString('hex');
    const ivHex = iv.toString('hex');

    return `${ENC_PREFIX}${ivHex}:${authTag}:${encrypted}`;
  } catch (err: any) {
    throw new Error(`[SECURITY] Error al cifrar campo sensible con AES-256-GCM: ${err?.message || 'fallo de cifrado'}`);
  }
}

/**
 * Decrypts a previously encrypted string (`enc:v1:iv:tag:cipher` or legacy `iv:tag:cipher`).
 * If string is unencrypted plaintext, returns it unchanged for backward compatibility.
 */
export function decryptField(cipherText: string | null | undefined): string {
  if (!cipherText) return '';

  const isPrefixed = cipherText.startsWith(ENC_PREFIX);
  const rawBody = isPrefixed ? cipherText.slice(ENC_PREFIX.length) : cipherText;
  if (!rawBody.includes(':')) return cipherText;

  const parts = rawBody.split(':');
  if (parts.length !== 3) return cipherText;

  const [ivHex, authTagHex, encryptedHex] = parts;
  if (ivHex.length !== 24 || authTagHex.length !== 32 || !/^[0-9a-f]+$/i.test(ivHex + authTagHex + encryptedHex)) {
    return cipherText;
  }

  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (error) {
    console.error('[SECURITY] Error desencriptando campo AES-256-GCM:', (error as any)?.message || error);
    return isPrefixed ? '' : cipherText;
  }
}

export interface EncryptedEnvelope {
  encrypted: true;
  alg: 'aes-256-gcm';
  version: 1;
  cipherText: string;
  sha256: string;
  encryptedAt: string;
}

export function encryptJsonPayload(data: unknown): EncryptedEnvelope {
  const serialized = JSON.stringify(data);
  const cipherText = encryptField(serialized);
  const sha256 = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
  return {
    encrypted: true,
    alg: 'aes-256-gcm',
    version: 1,
    cipherText,
    sha256,
    encryptedAt: new Date().toISOString()
  };
}

export function decryptJsonPayload<T = any>(input: unknown): T {
  if (!input || typeof input !== 'object') {
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (trimmed.startsWith('{') && trimmed.includes('"cipherText"')) {
        return decryptJsonPayload<T>(JSON.parse(trimmed));
      }
      if (isEncryptedValue(trimmed)) {
        return JSON.parse(decryptField(trimmed)) as T;
      }
      return JSON.parse(trimmed) as T;
    }
    return input as T;
  }

  const envelope = input as Partial<EncryptedEnvelope>;
  if (envelope.encrypted === true && envelope.alg === 'aes-256-gcm' && typeof envelope.cipherText === 'string') {
    const plain = decryptField(envelope.cipherText);
    if (!plain) {
      throw new Error('No se pudo descifrar el respaldo AES-256-GCM: clave incorrecta o datos alterados.');
    }
    if (envelope.sha256) {
      const actualHash = crypto.createHash('sha256').update(plain, 'utf8').digest('hex');
      if (actualHash !== envelope.sha256) {
        throw new Error('Integridad SHA-256 del respaldo cifrado fallida.');
      }
    }
    return JSON.parse(plain) as T;
  }

  return input as T;
}

export function encryptTextPayload(text: string): string {
  return JSON.stringify(encryptJsonPayload({ text }), null, 2);
}

export function decryptTextPayload(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.startsWith('{') && trimmed.includes('"encrypted":true') && trimmed.includes('"cipherText"')) {
    const decoded = decryptJsonPayload<{ text: string }>(JSON.parse(trimmed));
    return decoded?.text ?? '';
  }
  return raw;
}


/**
 * Standard FIPS 180-4 SHA-256 implementation.
 * Produces real 64-character lowercase hex digest in both Node.js and browser environments.
 */
export function sha256Hex(message: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof (crypto as any).createHash === 'function') {
      return (crypto as any).createHash('sha256').update(message, 'utf8').digest('hex');
    }
  } catch {}

  // Pure JavaScript standard FIPS 180-4 SHA-256 implementation
  function rotr(n: number, x: number) {
    return (x >>> n) | (x << (32 - n));
  }
  function ch(x: number, y: number, z: number) {
    return (x & y) ^ (~x & z);
  }
  function maj(x: number, y: number, z: number) {
    return (x & y) ^ (x & z) ^ (y & z);
  }
  function sigma0(x: number) {
    return rotr(2, x) ^ rotr(13, x) ^ rotr(22, x);
  }
  function sigma1(x: number) {
    return rotr(6, x) ^ rotr(11, x) ^ rotr(25, x);
  }
  function gamma0(x: number) {
    return rotr(7, x) ^ rotr(18, x) ^ (x >>> 3);
  }
  function gamma1(x: number) {
    return rotr(17, x) ^ rotr(19, x) ^ (x >>> 10);
  }

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  // Encode string as UTF-8 bytes
  const utf8: number[] = [];
  for (let i = 0; i < message.length; i++) {
    let charcode = message.charCodeAt(i);
    if (charcode < 0x80) utf8.push(charcode);
    else if (charcode < 0x800) {
      utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f));
    } else if (charcode < 0xd800 || charcode >= 0xe000) {
      utf8.push(0xe0 | (charcode >> 12), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f));
    } else {
      i++;
      charcode = 0x10000 + (((charcode & 0x3ff) << 10) | (message.charCodeAt(i) & 0x3ff));
      utf8.push(
        0xf0 | (charcode >> 18),
        0x80 | ((charcode >> 12) & 0x3f),
        0x80 | ((charcode >> 6) & 0x3f),
        0x80 | (charcode & 0x3f)
      );
    }
  }

  const bitLength = utf8.length * 8;
  utf8.push(0x80);
  while ((utf8.length % 64) !== 56) {
    utf8.push(0);
  }
  for (let i = 7; i >= 0; i--) {
    utf8.push((bitLength >>> (i * 8)) & 0xff);
  }

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  const w = new Array(64);
  for (let chunk = 0; chunk < utf8.length; chunk += 64) {
    for (let i = 0; i < 16; i++) {
      const idx = chunk + i * 4;
      w[i] = ((utf8[idx] << 24) | (utf8[idx + 1] << 16) | (utf8[idx + 2] << 8) | utf8[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      w[i] = ((gamma1(w[i - 2]) + w[i - 7] + gamma0(w[i - 15]) + w[i - 16]) >>> 0);
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;

    for (let i = 0; i < 64; i++) {
      const t1 = (h + sigma1(e) + ch(e, f, g) + K[i] + w[i]) >>> 0;
      const t2 = (sigma0(a) + maj(a, b, c)) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const toHex = (n: number) => ('00000000' + n.toString(16)).slice(-8);
  return `${toHex(h0)}${toHex(h1)}${toHex(h2)}${toHex(h3)}${toHex(h4)}${toHex(h5)}${toHex(h6)}${toHex(h7)}`;
}

