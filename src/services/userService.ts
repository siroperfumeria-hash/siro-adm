import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDefaultFunctionPermissionsForRole } from '../lib/permissionsCatalog';
import {
  SystemUserRecord,
  UserRepository,
  getUserRepository,
  setUserRepository,
  setUsersDataDirInRepo
} from '../repositories/userRepository';

export type { SystemUserRecord, UserRepository };
export { getUserRepository, setUserRepository };

const BCRYPT_ROUNDS = 12;
const BCRYPT_HASH_PREFIX = /^\$2[aby]\$\d{2}\$/;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

const WEAK_PASSWORDS = new Set([
  'admin123',
  'admin1234',
  'admin123456',
  'admin12345678',
  'administrator',
  'administrador',
  'password',
  'password123',
  'password1234',
  'password123456',
  'contraseña',
  'contrasena',
  'contrasena123',
  'contraseña123',
  '12345678',
  '123456789',
  '1234567890',
  '123456789012',
  'qwertyui',
  'qwertyuiop',
  'qwertyuiop12',
  'qwerty123456',
  'conta123',
  'caja123',
  'sigmaerp',
  'sigmaerp123',
  'sigmaerp2025',
  'sigmaerp2026',
  'nicaragua123',
  'nicaragua2026',
  'letmein12345',
  'welcome12345',
  'changeme1234',
  'default12345',
  'abc123456789'
]);

/**
 * Valida política de contraseñas seguras (>= 12 caracteres, rechazo de contraseñas débiles/comunes).
 * Nunca devuelve ni registra la contraseña en texto plano.
 */
export function validateStrongPassword(password: string): { valid: boolean; error?: string } {
  if (typeof password !== 'string') {
    return { valid: false, error: 'La contraseña es requerida.' };
  }
  const trimmed = password.trim();
  if (trimmed.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
    };
  }
  if (trimmed.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `La contraseña no puede exceder ${MAX_PASSWORD_LENGTH} caracteres.`
    };
  }

  const normalized = trimmed.toLowerCase();
  if (WEAK_PASSWORDS.has(normalized)) {
    return {
      valid: false,
      error: 'La contraseña elegida figura en la lista de contraseñas débiles o predecibles. Elija una contraseña más robusta.'
    };
  }

  // Rechazar contraseñas triviales con todos los caracteres repetidos o baja variedad
  if (/^(.)\1+$/.test(trimmed) || new Set(normalized).size < 5) {
    return {
      valid: false,
      error: 'La contraseña tiene muy poca variedad de caracteres. Combine letras, números y símbolos.'
    };
  }

  return { valid: true };
}

export const PIN_EXACT_LENGTH = 4;

const WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '0123', '1234', '2345', '3456', '4567', '5678', '6789',
  '9876', '8765', '7654', '6543', '5432', '4321', '3210',
  '1212', '2121', '1010', '0101', '1122', '2211', '2580', '0852',
  '2024', '2025', '2026', '2000', '1004'
]);

/**
 * Valida PIN de seguridad fijo de exactamente 4 dígitos numéricos no triviales.
 * Rechaza patrones repetitivos o secuencias obvias (0000, 1234, 4321, etc.).
 */
export function validateSecurePin(pin: string): { valid: boolean; error?: string } {
  if (typeof pin !== 'string') {
    return { valid: false, error: 'El PIN es requerido.' };
  }
  const trimmed = pin.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    return {
      valid: false,
      error: 'El PIN debe contener exactamente 4 dígitos numéricos.'
    };
  }
  if (/^(\d)\1{3}$/.test(trimmed) || WEAK_PINS.has(trimmed)) {
    return {
      valid: false,
      error: 'El PIN elegido es demasiado predecible (ej. 0000, 1234, 1111). Elija un PIN de 4 dígitos más seguro.'
    };
  }
  return { valid: true };
}

// ============================================================================
// PROTECCIÓN CONTRA FUERZA BRUTA POR USUARIO + IP CON ESPERA CRECIENTE
// LIMITACIÓN CONOCIDA (FASE 1): Este estado vive en memoria del proceso Node.js
// y se reinicia al reiniciar el servidor. En la Fase 2 (PostgreSQL) deberá
// persistirse en una tabla dedicada para sobrevivir reinicios.
// ============================================================================
interface BruteForceEntry {
  attempts: number;
  lockUntil: number; // timestamp in ms
  lastAttemptAt: number;
}

const bruteForceMap = new Map<string, BruteForceEntry>();
const BRUTE_FORCE_STALE_MS = 60 * 60 * 1000; // 1 hora sin actividad

// Limpieza periódica de entradas expiradas en memoria
setInterval(() => {
  const now = Date.now();
  for (const [k, entry] of bruteForceMap.entries()) {
    if (entry.lockUntil <= now && now - entry.lastAttemptAt > BRUTE_FORCE_STALE_MS) {
      bruteForceMap.delete(k);
    }
  }
}, 5 * 60 * 1000).unref();

function buildCompositeKeys(identifier: string, ip?: string, scope: 'login' | 'pin' = 'login'): string[] {
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanIp = String(ip || '').trim().toLowerCase();
  const keys: string[] = [];
  if (cleanId && cleanIp) {
    keys.push(`${scope}:pair:${cleanId}|${cleanIp}`);
  }
  if (cleanId) {
    keys.push(`${scope}:user:${cleanId}`);
  }
  return keys;
}

function computeBackoffMs(attempts: number, scope: 'login' | 'pin'): number {
  if (scope === 'pin') {
    if (attempts >= 6) return 15 * 60 * 1000; // 15 min
    if (attempts >= 5) return 5 * 60 * 1000;  // 5 min
    if (attempts >= 4) return 60 * 1000;      // 1 min
    if (attempts >= 3) return 30 * 1000;      // 30 seg
    return 0;
  }

  // Espera creciente progresiva para intentos de login fallidos
  if (attempts >= 8) return 30 * 60 * 1000; // 30 min
  if (attempts >= 6) return 15 * 60 * 1000; // 15 min
  if (attempts >= 5) return 5 * 60 * 1000;  // 5 min
  if (attempts >= 4) return 60 * 1000;      // 1 min
  if (attempts >= 3) return 15 * 1000;      // 15 seg
  return 0;
}

function checkKeyLockout(key: string): { locked: boolean; remainingSeconds: number; attempts: number } {
  const entry = bruteForceMap.get(key);
  if (!entry) return { locked: false, remainingSeconds: 0, attempts: 0 };

  const now = Date.now();
  if (entry.lockUntil > now) {
    return {
      locked: true,
      remainingSeconds: Math.ceil((entry.lockUntil - now) / 1000),
      attempts: entry.attempts
    };
  }

  // Si ya expiró la ventana de inactividad completa, limpiar
  if (now - entry.lastAttemptAt > BRUTE_FORCE_STALE_MS) {
    bruteForceMap.delete(key);
    return { locked: false, remainingSeconds: 0, attempts: 0 };
  }

  return { locked: false, remainingSeconds: 0, attempts: entry.attempts };
}

export function checkBruteForceLockout(
  identifier: string,
  ip?: string,
  scope: 'login' | 'pin' = 'login'
): { locked: boolean; remainingSeconds: number } {
  const keys = buildCompositeKeys(identifier, ip, scope);
  let maxRemaining = 0;

  for (const key of keys) {
    const status = checkKeyLockout(key);
    if (status.locked && status.remainingSeconds > maxRemaining) {
      maxRemaining = status.remainingSeconds;
    }
  }

  return {
    locked: maxRemaining > 0,
    remainingSeconds: maxRemaining
  };
}

export function recordFailedAttempt(
  identifier: string,
  ip?: string,
  scope: 'login' | 'pin' = 'login'
): { locked: boolean; remainingSeconds: number; attempts: number } {
  const keys = buildCompositeKeys(identifier, ip, scope);
  const now = Date.now();
  let maxRemaining = 0;
  let maxAttempts = 0;

  for (const key of keys) {
    const existing = bruteForceMap.get(key);
    const entry: BruteForceEntry =
      existing && now - existing.lastAttemptAt <= BRUTE_FORCE_STALE_MS
        ? existing
        : { attempts: 0, lockUntil: 0, lastAttemptAt: now };

    entry.attempts += 1;
    entry.lastAttemptAt = now;
    const backoffMs = computeBackoffMs(entry.attempts, scope);
    if (backoffMs > 0) {
      entry.lockUntil = now + backoffMs;
      const remSec = Math.ceil(backoffMs / 1000);
      if (remSec > maxRemaining) maxRemaining = remSec;
    }
    if (entry.attempts > maxAttempts) maxAttempts = entry.attempts;
    bruteForceMap.set(key, entry);
  }

  return {
    locked: maxRemaining > 0,
    remainingSeconds: maxRemaining,
    attempts: maxAttempts
  };
}

export function resetFailedAttempts(
  identifier: string,
  ip?: string,
  scope: 'login' | 'pin' = 'login'
): void {
  const keys = buildCompositeKeys(identifier, ip, scope);
  for (const key of keys) {
    bruteForceMap.delete(key);
  }
}

export function clearAllBruteForceState(): void {
  bruteForceMap.clear();
}

// Hashing seguro de contraseñas y PINs con bcrypt (cost factor 12)
export function generateSalt(): string {
  return 'bcrypt';
}

export function isBcryptHash(storedHash?: string): boolean {
  return typeof storedHash === 'string' && BCRYPT_HASH_PREFIX.test(storedHash);
}

export function hashCredential(plain: string, _salt?: string): string {
  return bcrypt.hashSync(plain, BCRYPT_ROUNDS);
}

export function verifyCredential(plain: string, salt: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;

  // Formato estándar bcrypt ($2a$ / $2b$ / $2y$)
  if (isBcryptHash(storedHash)) {
    try {
      return bcrypt.compareSync(plain, storedHash);
    } catch {
      return false;
    }
  }

  // Compatibilidad temporal para migración automática de hashes PBKDF2 legados en disco
  if (!salt || !/^[0-9a-f]{64}$/i.test(storedHash)) return false;
  const computed = crypto.pbkdf2Sync(plain, salt, 100000, 32, 'sha256').toString('hex');
  const compBuf = Buffer.from(computed, 'hex');
  const storeBuf = Buffer.from(storedHash, 'hex');
  if (compBuf.length !== storeBuf.length) return false;
  return crypto.timingSafeEqual(compBuf, storeBuf);
}

export function setUsersDataDir(dir: string | null): void {
  setUsersDataDirInRepo(dir);
  bruteForceMap.clear();
}

let bootstrapAdminWarning: string | null = null;

export function getBootstrapAdminWarning(): string | null {
  return bootstrapAdminWarning;
}

/**
 * Bootstrap opcional ÚNICAMENTE si el operador definió explícitamente ADMIN_INITIAL_PASSWORD
 * en variables de entorno y la base de usuarios está vacía.
 * Sin ADMIN_INITIAL_PASSWORD, la aplicación arranca SIN usuarios hasta completar el asistente
 * con SETUP_TOKEN.
 */
export function ensureOptionalEnvBootstrapAdmin(): void {
  bootstrapAdminWarning = null;
  const envPass = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();
  if (!envPass) return;

  const repo = getUserRepository();
  const existingUsers = repo.findAll();
  const isProd = process.env.NODE_ENV === 'production';

  // Integridad permanente de credenciales:
  // NUNCA sobrescribir la contraseña de ningún usuario ni del administrador una vez que
  // exista al menos una cuenta en la base de datos (salvo que un operador en desarrollo
  // solicite explícitamente FORCE_RESET_BOOTSTRAP_ADMIN=true).
  if (repo.hasAdminUser() || existingUsers.length > 0) {
    if (isProd || process.env.FORCE_RESET_BOOTSTRAP_ADMIN !== 'true') {
      return;
    }
  }

  const policy = validateStrongPassword(envPass);
  if (!policy.valid) {
    if (isProd) {
      const message = `ADMIN_INITIAL_PASSWORD fue ignorada porque no cumple la política de contraseñas: ${policy.error}`;
      throw new Error(`[FATAL SECURITY] ${message}`);
    }
    if (envPass.length < 6) {
      const message = 'ADMIN_INITIAL_PASSWORD fue ignorada porque debe tener al menos 6 caracteres en desarrollo (y 12 caracteres en producción).';
      bootstrapAdminWarning = message;
      console.warn(`[SECURITY] ${message}`);
      return;
    }
    console.warn(
      '[SECURITY] Entorno no productivo: ADMIN_INITIAL_PASSWORD aceptada para bootstrap inicial. En producción se exigirán al menos 12 caracteres.'
    );
  }

  const email = (process.env.ADMIN_INITIAL_EMAIL || 'admin@sigmaerp.local').trim().toLowerCase();
  const username = (process.env.ADMIN_INITIAL_USERNAME || 'admin').trim().toLowerCase();
  const name = (process.env.ADMIN_INITIAL_NAME || 'Administrador Inicial').trim();

  if (existingUsers.length > 0) {
    const existingBootstrap = existingUsers.find(
      u =>
        u.role === 'ADMINISTRADOR' &&
        (u.email.toLowerCase() === email || u.username.toLowerCase() === username)
    );
    if (!existingBootstrap) return;

    const passwordMatches = verifyCredential(envPass, existingBootstrap.salt, existingBootstrap.passwordHash);
    if (passwordMatches) return;

    updateUserStrict(
      existingBootstrap.id,
      {
        username: existingBootstrap.username,
        name: existingBootstrap.name || name,
        email: existingBootstrap.email,
        role: 'ADMINISTRADOR',
        status: 'Activo',
      },
      envPass
    );
    return;
  }

  createUserStrict(
    {
      id: `usr_admin_${crypto.randomUUID()}`,
      username,
      name,
      email,
      role: 'ADMINISTRADOR',
      status: 'Activo',
      permissions: defaultServerPermissionsForRole('ADMINISTRADOR'),
      modulePermissions: defaultModulePermissionsForRole('ADMINISTRADOR'),
      functionPermissions: getDefaultFunctionPermissionsForRole('ADMINISTRADOR')
    },
    envPass
  );
}

export function loadUsersFromDisk(): SystemUserRecord[] {
  return getUserRepository().findAll();
}

export function hasAdminUser(): boolean {
  return getUserRepository().hasAdminUser();
}

export function resetUsersCache(): void {
  getUserRepository().resetCache();
}

export async function hydrateUserRepository(force = false): Promise<void> {
  const repo = getUserRepository();
  if (typeof repo.hydrate === 'function') {
    await repo.hydrate(force);
  }
}

export async function flushUserRepositoryWrites(): Promise<void> {
  const repo = getUserRepository();
  if (typeof repo.flushPendingWrites === 'function') {
    await repo.flushPendingWrites();
  }
}

export function saveUsersToDisk(users: SystemUserRecord[]): void {
  getUserRepository().saveAll(users);
}

export function updateUserLastLogin(userId: string, isoTimestamp: string): void {
  getUserRepository().updateLastLogin(userId, isoTimestamp);
}

export function getUserByEmail(email: string): SystemUserRecord | null {
  return getUserRepository().findByEmailOrUsername(email);
}

export function getUserById(id: string): SystemUserRecord | null {
  return getUserRepository().findById(id);
}

export function mapUiRoleToServerRole(role: string): SystemUserRecord['role'] {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'ADMINISTRADOR' || r === 'ADMIN') return 'ADMINISTRADOR';
  if (r === 'CONTADOR') return 'CONTADOR';
  if (r.includes('CAJERO') || r.includes('VENDEDOR')) return 'CAJERO';
  if (r.includes('INVENTARIO') || r.includes('BODEGA')) return 'BODEGA';
  if (r.includes('AUDITOR')) return 'AUDITOR';
  if (r.includes('RRHH')) return 'RRHH';
  return 'CAJERO';
}

export function mapServerRoleToUiRole(role: string): 'Administrador' | 'Vendedor / Cajero' | 'Contador' | 'Supervisor de Inventario' | 'Auditor' {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'ADMINISTRADOR') return 'Administrador';
  if (r === 'CONTADOR') return 'Contador';
  if (r === 'BODEGA' || r.includes('INVENTARIO')) return 'Supervisor de Inventario';
  if (r === 'AUDITOR') return 'Auditor';
  return 'Vendedor / Cajero';
}

export function defaultServerPermissionsForRole(role: SystemUserRecord['role']): Record<string, boolean> {
  if (role === 'ADMINISTRADOR') {
    return {
      anularDocumentos: true,
      cerrarPeriodos: true,
      reabrirPeriodos: true,
      aprobarDescuentos: true,
      asientosManuales: true,
      modificarPrecios: true,
      modificarTributos: true,
      modificarParametros: true,
      importarCuentas: true,
      limpiarCatalogo: true,
      restaurarRespaldos: true,
      borrarDatos: true
    };
  }
  if (role === 'CONTADOR') {
    return {
      anularDocumentos: false,
      cerrarPeriodos: true,
      reabrirPeriodos: false,
      aprobarDescuentos: false,
      asientosManuales: true,
      modificarPrecios: false,
      modificarTributos: true,
      modificarParametros: false,
      importarCuentas: true,
      limpiarCatalogo: false,
      restaurarRespaldos: false,
      borrarDatos: false
    };
  }
  return {
    anularDocumentos: false,
    cerrarPeriodos: false,
    reabrirPeriodos: false,
    aprobarDescuentos: false,
    asientosManuales: false,
    modificarPrecios: false,
    modificarTributos: false,
    modificarParametros: false,
    importarCuentas: false,
    limpiarCatalogo: false,
    restaurarRespaldos: false,
    borrarDatos: false
  };
}

export function defaultModulePermissionsForRole(role: SystemUserRecord['role']): Record<string, boolean> {
  if (role === 'ADMINISTRADOR') {
    return {
      ventas: true,
      compras: true,
      inventario: true,
      clientes: true,
      proveedores: true,
      finanzas: true,
      caja: true,
      reportes: true,
      sistema: true
    };
  }
  if (role === 'CONTADOR') {
    return {
      ventas: true,
      compras: true,
      inventario: true,
      clientes: true,
      proveedores: true,
      finanzas: true,
      caja: true,
      reportes: true,
      sistema: false
    };
  }
  if (role === 'BODEGA') {
    return {
      ventas: false,
      compras: true,
      inventario: true,
      clientes: false,
      proveedores: true,
      finanzas: false,
      caja: false,
      reportes: true,
      sistema: false
    };
  }
  if (role === 'AUDITOR') {
    return {
      ventas: true,
      compras: true,
      inventario: true,
      clientes: true,
      proveedores: true,
      finanzas: true,
      caja: true,
      reportes: true,
      sistema: false
    };
  }
  return {
    ventas: true,
    compras: false,
    inventario: true,
    clientes: true,
    proveedores: false,
    finanzas: false,
    caja: true,
    reportes: false,
    sistema: false
  };
}

export function sanitizeUserForClient(u: SystemUserRecord) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    email: u.email,
    phone: u.phone || '',
    role: u.role,
    uiRole: mapServerRoleToUiRole(u.role),
    status: u.status,
    createdAt: u.createdAt,
    lastLogin: u.lastLogin,
    hasPin: Boolean(u.pinHash),
    permissions: u.permissions || defaultServerPermissionsForRole(u.role),
    modulePermissions: u.modulePermissions || defaultModulePermissionsForRole(u.role),
    functionPermissions: u.functionPermissions || getDefaultFunctionPermissionsForRole(u.role)
  };
}

export function deleteUserById(id: string): boolean {
  const repo = getUserRepository();
  const users = repo.findAll();
  const target = users.find(u => u.id === id);
  if (!target) {
    return false;
  }
  // Evitar eliminar el último administrador activo del sistema
  if (target.role === 'ADMINISTRADOR' && target.status === 'Activo') {
    const otherActiveAdmins = users.filter(
      u => u.id !== id && u.role === 'ADMINISTRADOR' && u.status === 'Activo'
    );
    if (otherActiveAdmins.length === 0) {
      return false;
    }
  }
  return repo.deleteUser(id);
}

export class UserIntegrityConflictError extends Error {
  public readonly statusCode = 409;
  public readonly field: 'id' | 'username' | 'email' | 'pin';

  constructor(field: 'id' | 'username' | 'email' | 'pin', message: string) {
    super(message);
    this.name = 'UserIntegrityConflictError';
    this.field = field;
  }
}

/**
 * Genera un identificador único de usuario garantizando que no colisione con ningún registro existente.
 */
export function generateUniqueUserId(prefix = 'usr'): string {
  const repo = getUserRepository();
  const existingIds = new Set(repo.findAll().map(u => u.id));
  for (let i = 0; i < 10; i++) {
    const candidate = `${prefix}_${crypto.randomUUID()}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}_${crypto.randomUUID()}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Verifica si un PIN de 4 dígitos ya está asignado a otro usuario existente (incluyendo admin).
 * Permite garantizar que cada usuario posea su propio PIN único en todo el sistema.
 */
export function findUserWithPin(plainPin: string, excludeUserId?: string): SystemUserRecord | null {
  const cleanPin = String(plainPin || '').trim();
  if (!cleanPin) return null;
  const users = getUserRepository().findAll();
  for (const user of users) {
    if (excludeUserId && user.id === excludeUserId) continue;
    if (!user.pinHash) continue;
    if (verifyCredential(cleanPin, user.pinSalt || '', user.pinHash)) {
      return user;
    }
  }
  return null;
}

/**
 * Crea un usuario NUEVO de forma estrictamente aislada.
 * JAMÁS modifica ni sobrescribe cuentas existentes (como admin) si hay colisión de ID, usuario, correo o PIN.
 */
export function createUserStrict(
  userData: Partial<SystemUserRecord> & { email: string; role: SystemUserRecord['role'] },
  plainPassword: string,
  plainPin?: string
): SystemUserRecord {
  const repo = getUserRepository();
  const users = repo.findAll();
  const cleanEmail = userData.email.trim().toLowerCase();
  const cleanUsername = (userData.username ? userData.username.trim().toLowerCase() : cleanEmail.split('@')[0]).toLowerCase();
  const newId = userData.id ? String(userData.id).trim() : generateUniqueUserId('usr');

  if (!cleanUsername || !cleanEmail) {
    throw new Error('Nombre de usuario y correo electrónico son obligatorios.');
  }

  if (users.some(u => u.id === newId)) {
    throw new UserIntegrityConflictError(
      'id',
      'El identificador de usuario ya existe. Ninguna cuenta existente fue modificada.'
    );
  }
  if (users.some(u => u.username.toLowerCase() === cleanUsername)) {
    throw new UserIntegrityConflictError(
      'username',
      `Ya existe un usuario con el identificador "${cleanUsername}". Ninguna cuenta existente fue modificada.`
    );
  }
  if (users.some(u => u.email.toLowerCase() === cleanEmail)) {
    throw new UserIntegrityConflictError(
      'email',
      `Ya existe un usuario con el correo "${cleanEmail}". Ninguna cuenta existente fue modificada.`
    );
  }

  const pass = plainPassword && plainPassword.trim() ? plainPassword.trim() : '';
  if (!pass) {
    throw new Error('La contraseña inicial es obligatoria al crear un usuario.');
  }

  const trimmedPin = typeof plainPin === 'string' ? plainPin.trim() : '';
  const hasPin = trimmedPin.length > 0;
  if (hasPin) {
    const pinCheck = validateSecurePin(trimmedPin);
    if (!pinCheck.valid) {
      throw new Error(pinCheck.error || 'PIN de 4 dígitos inválido.');
    }
    const pinOwner = findUserWithPin(trimmedPin);
    if (pinOwner) {
      throw new UserIntegrityConflictError(
        'pin',
        'Este PIN de 4 dígitos ya está asignado a otro usuario. Cada cuenta debe tener un PIN único.'
      );
    }
  }

  const salt = generateSalt();
  const record: SystemUserRecord = {
    id: newId,
    username: cleanUsername,
    name: userData.name ? String(userData.name).trim() : 'Usuario ERP',
    email: cleanEmail,
    phone: userData.phone ? String(userData.phone).trim() : '',
    role: userData.role,
    status: userData.status === 'Inactivo' ? 'Inactivo' : 'Activo',
    salt,
    passwordHash: hashCredential(pass, salt),
    ...(hasPin
      ? {
          pinSalt: generateSalt(),
          pinHash: hashCredential(trimmedPin)
        }
      : {}),
    createdAt: new Date().toISOString(),
    permissions: userData.permissions || defaultServerPermissionsForRole(userData.role),
    modulePermissions: userData.modulePermissions || defaultModulePermissionsForRole(userData.role),
    functionPermissions: userData.functionPermissions || getDefaultFunctionPermissionsForRole(userData.role)
  };

  repo.insertUser(record);
  return record;
}

/**
 * Actualiza ÚNICAMENTE el usuario identificado por su ID inmutable `targetId`.
 * Preserva intactos `salt`, `passwordHash`, `pinSalt` y `pinHash` si no se envía
 * explícitamente una nueva contraseña o un nuevo PIN único para este usuario específico.
 */
export function updateUserStrict(
  targetId: string,
  userData: Partial<SystemUserRecord>,
  plainPassword?: string,
  plainPin?: string
): SystemUserRecord {
  const repo = getUserRepository();
  const users = repo.findAll();
  const current = users.find(u => u.id === targetId);
  if (!current) {
    throw new Error('Usuario no encontrado.');
  }

  const cleanEmail =
    userData.email !== undefined && userData.email.trim() !== ''
      ? userData.email.trim().toLowerCase()
      : current.email.toLowerCase();
  const cleanUsername =
    userData.username !== undefined && userData.username.trim() !== ''
      ? userData.username.trim().toLowerCase()
      : current.username.toLowerCase();

  if (users.some(u => u.id !== targetId && u.username.toLowerCase() === cleanUsername)) {
    throw new UserIntegrityConflictError(
      'username',
      `El nombre de usuario "${cleanUsername}" ya pertenece a otra cuenta.`
    );
  }
  if (users.some(u => u.id !== targetId && u.email.toLowerCase() === cleanEmail)) {
    throw new UserIntegrityConflictError(
      'email',
      `El correo electrónico "${cleanEmail}" ya pertenece a otra cuenta.`
    );
  }

  const trimmedPin = typeof plainPin === 'string' ? plainPin.trim() : '';
  if (trimmedPin.length > 0) {
    const pinCheck = validateSecurePin(trimmedPin);
    if (!pinCheck.valid) {
      throw new Error(pinCheck.error || 'PIN de 4 dígitos inválido.');
    }
    const pinOwner = findUserWithPin(trimmedPin, targetId);
    if (pinOwner) {
      throw new UserIntegrityConflictError(
        'pin',
        'Este PIN de 4 dígitos ya está asignado a otro usuario. Cada cuenta debe tener un PIN único.'
      );
    }
  }

  // Preservar explícitamente las credenciales existentes del usuario objetivo
  const record: SystemUserRecord = {
    ...current,
    id: current.id, // Inmutable
    createdAt: current.createdAt, // Inmutable
    salt: current.salt,
    passwordHash: current.passwordHash,
    ...(current.pinSalt ? { pinSalt: current.pinSalt } : {}),
    ...(current.pinHash ? { pinHash: current.pinHash } : {}),
    name: userData.name !== undefined ? String(userData.name).trim() : current.name,
    phone: userData.phone !== undefined ? String(userData.phone).trim() : current.phone,
    role: userData.role || current.role,
    status:
      userData.status === 'Inactivo'
        ? 'Inactivo'
        : userData.status === 'Activo'
        ? 'Activo'
        : current.status,
    permissions: userData.permissions || current.permissions,
    modulePermissions: userData.modulePermissions || current.modulePermissions,
    functionPermissions: userData.functionPermissions || current.functionPermissions,
    email: cleanEmail,
    username: cleanUsername
  };

  if (typeof plainPassword === 'string' && plainPassword.trim().length > 0) {
    record.salt = generateSalt();
    record.passwordHash = hashCredential(plainPassword.trim(), record.salt);
  }
  if (trimmedPin.length > 0) {
    record.pinSalt = generateSalt();
    record.pinHash = hashCredential(trimmedPin, record.pinSalt);
  }

  repo.updateUser(record);
  return record;
}

/**
 * Wrapper compatible para tests y scripts internos:
 * - Si viene `userData.id` existente, actualiza ÚNICAMENTE ese ID vía `updateUserStrict`.
 * - Si NO existe el ID pero sí email/username (sin `id`), actualiza solo ese registro exacto.
 * - Si no existe, inserta vía `createUserStrict` sin tocar ninguna otra cuenta.
 */
export function upsertUser(
  userData: Partial<SystemUserRecord> & { email: string; role: SystemUserRecord['role'] },
  plainPassword?: string,
  plainPin?: string
): SystemUserRecord {
  const repo = getUserRepository();
  const cleanEmail = userData.email.trim().toLowerCase();
  const cleanUsername = userData.username ? userData.username.trim().toLowerCase() : undefined;

  if (userData.id) {
    const existingById = repo.findById(userData.id);
    if (existingById) {
      return updateUserStrict(existingById.id, userData, plainPassword, plainPin);
    }
    return createUserStrict(
      userData,
      plainPassword && plainPassword.trim() ? plainPassword.trim() : crypto.randomBytes(24).toString('base64url'),
      plainPin
    );
  }

  const existingByIdentity =
    repo.findByEmailOrUsername(cleanEmail) || (cleanUsername ? repo.findByEmailOrUsername(cleanUsername) : null);
  if (existingByIdentity) {
    return updateUserStrict(existingByIdentity.id, userData, plainPassword, plainPin);
  }

  return createUserStrict(
    userData,
    plainPassword && plainPassword.trim() ? plainPassword.trim() : crypto.randomBytes(24).toString('base64url'),
    plainPin
  );
}

/**
 * Migra automáticamente un hash legado PBKDF2 a bcrypt ($2b$12$) al autenticar correctamente
 */
export function upgradeUserCredentialToBcrypt(
  userId: string,
  plainSecret: string,
  type: 'password' | 'pin'
): SystemUserRecord | null {
  if (!plainSecret) return null;
  const repo = getUserRepository();
  const found = repo.findById(userId);
  if (!found) return null;

  const current = { ...found };
  if (type === 'password' && !isBcryptHash(current.passwordHash)) {
    current.salt = 'bcrypt';
    current.passwordHash = hashCredential(plainSecret);
    repo.updateUser(current);
    return current;
  } else if (type === 'pin' && current.pinHash && !isBcryptHash(current.pinHash)) {
    current.pinSalt = 'bcrypt';
    current.pinHash = hashCredential(plainSecret);
    repo.updateUser(current);
    return current;
  }
  return found;
}

/**
 * Autentica credenciales contra el repositorio de usuarios con control de fuerza bruta usuario+IP.
 * Nota de seguridad: el tipo 'pin' solo debe usarse en desbloqueo de sesiones ya autenticadas,
 * nunca en el endpoint de login completo.
 */
export function authenticateUserCredentials(
  identifier: string,
  secret: string,
  type: 'password' | 'pin' = 'password',
  ip?: string
): SystemUserRecord | null {
  const scope = type === 'pin' ? 'pin' : 'login';
  const user = getUserByEmail(identifier);
  if (!user || user.status === 'Inactivo') {
    recordFailedAttempt(identifier, ip, scope);
    return null;
  }
  const lockCheck = checkBruteForceLockout(user.email, ip, scope);
  if (lockCheck.locked) return null;

  let isValid = false;
  if (type === 'password' && user.passwordHash) {
    isValid = verifyCredential(secret, user.salt, user.passwordHash);
  } else if (type === 'pin' && user.pinHash) {
    isValid = verifyCredential(secret, user.pinSalt || '', user.pinHash);
  }

  if (isValid) {
    resetFailedAttempts(user.email, ip, scope);
    return upgradeUserCredentialToBcrypt(user.id, secret, type) || user;
  } else {
    recordFailedAttempt(user.email, ip, scope);
    return null;
  }
}
