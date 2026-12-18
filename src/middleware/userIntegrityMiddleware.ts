import type { Request, Response, NextFunction } from 'express';
import type { AuthRequest } from './auth';
import {
  createUserPayloadSchema,
  updateUserPayloadSchema,
  validatePayload
} from '../lib/validationSchemas';
import { sanitizePlainText } from '../utils/sanitizeExport';
import {
  hydrateUserRepository,
  loadUsersFromDisk,
  getUserById,
  validateStrongPassword,
  validateSecurePin,
  findUserWithPin,
  generateUniqueUserId,
  type SystemUserRecord
} from '../services/userService';

/**
 * Campos internos/inmutables que JAMÁS pueden ser inyectados por el cliente
 * al crear o modificar usuarios (evita sobrescritura de hashes, salts o IDs).
 */
const FORBIDDEN_INTERNAL_FIELDS = [
  'salt',
  'passwordHash',
  'password_hash',
  'pinSalt',
  'pin_salt',
  'pinHash',
  'pin_hash',
  'createdAt',
  'created_at',
  'lastLogin',
  'last_login',
] as const;

const FORBIDDEN_CREATE_IDENTITY_FIELDS = ['id', 'uid'] as const;

export interface ValidatedUserCreatePayload {
  generatedId: string;
  cleanUsername: string;
  cleanName: string;
  cleanEmail: string;
  cleanPhone: string;
  role: string;
  status: 'Activo' | 'Inactivo';
  password: string;
  pin?: string;
  modulePermissions?: Record<string, boolean>;
  functionPermissions?: Record<string, boolean>;
}

export interface ValidatedUserUpdatePayload {
  existing: SystemUserRecord;
  cleanUsername: string;
  cleanName: string;
  cleanEmail: string;
  cleanPhone: string;
  role?: string;
  status?: 'Activo' | 'Inactivo';
  nextPassword?: string;
  nextPin?: string;
  modulePermissions?: Record<string, boolean>;
  functionPermissions?: Record<string, boolean>;
}

function findForbiddenKeys(body: unknown, forbiddenList: readonly string[]): string[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const obj = body as Record<string, unknown>;
  return forbiddenList.filter(key => Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined);
}

/**
 * Capa de validación para POST /api/auth/setup-initial-admin:
 * - Rechaza inyección de IDs o hashes internos en el cuerpo.
 * - Fuerza re-hidratación del repositorio antes de verificar si ya existe un administrador.
 */
export async function validateInitialAdminSetupIntegrity(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const forbidden = findForbiddenKeys(req.body, [
      ...FORBIDDEN_CREATE_IDENTITY_FIELDS,
      ...FORBIDDEN_INTERNAL_FIELDS,
    ]);
    if (forbidden.length > 0) {
      return res.status(400).json({
        code: 'FORBIDDEN_CREDENTIAL_FIELDS',
        error: `Campos protegidos no permitidos en la configuración inicial: ${forbidden.join(', ')}.`,
      });
    }

    await hydrateUserRepository(true);
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Capa de validación de integridad para POST /api/users:
 * 1. Rechaza cualquier intento del cliente de enviar ID o hashes/salts internos (impide sobrescribir admin u otro usuario).
 * 2. Valida estructura, contraseña segura (>= 12 caracteres) y PIN fijo de 4 dígitos no predecible.
 * 3. Sincroniza el repositorio de usuarios y garantiza unicidad global de username, email y PIN de 4 dígitos.
 * 4. Asigna un ID único generado exclusivamente por el servidor (`usr_<uuid>`).
 */
export async function validateUserCreateIntegrity(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        code: 'INVALID_PAYLOAD',
        error: 'Cuerpo de solicitud inválido para creación de usuario.',
      });
    }

    const forbidden = findForbiddenKeys(req.body, [
      ...FORBIDDEN_CREATE_IDENTITY_FIELDS,
      ...FORBIDDEN_INTERNAL_FIELDS,
    ]);
    if (forbidden.length > 0) {
      return res.status(400).json({
        code: 'FORBIDDEN_CREDENTIAL_FIELDS',
        error: `No se permite especificar campos internos o de identidad al crear un usuario (${forbidden.join(', ')}). Cada cuenta recibe su propio ID y credenciales aisladas del servidor.`,
      });
    }

    const check = validatePayload(createUserPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', error: check.error });
    }

    const {
      username,
      name,
      email,
      phone,
      role,
      status,
      password,
      pin,
      modulePermissions,
      functionPermissions,
    } = check.data;

    const cleanPassword = password.trim();
    const passwordPolicy = validateStrongPassword(cleanPassword);
    if (!passwordPolicy.valid) {
      return res.status(400).json({ code: 'WEAK_PASSWORD', error: passwordPolicy.error });
    }

    const trimmedPin = pin ? String(pin).trim() : '';
    if (trimmedPin.length > 0) {
      const pinPolicy = validateSecurePin(trimmedPin);
      if (!pinPolicy.valid) {
        return res.status(400).json({ code: 'INVALID_PIN', error: pinPolicy.error });
      }
    }

    // Asegurar lectura actualizada (PostgreSQL / multi-instancia) antes de comprobar colisiones
    await hydrateUserRepository();
    const existingUsers = loadUsersFromDisk();

    const cleanUsername = sanitizePlainText(username, 60).trim().toLowerCase();
    const cleanName = sanitizePlainText(name, 120).trim();
    const cleanEmail = sanitizePlainText(email || `${cleanUsername}@sigmaerp.local`, 160).trim().toLowerCase();
    const cleanPhone = sanitizePlainText(phone || '', 40).trim();

    if (existingUsers.some(u => u.username.toLowerCase() === cleanUsername)) {
      return res.status(409).json({
        code: 'USER_USERNAME_CONFLICT',
        error: `Ya existe un usuario con el nombre "${cleanUsername}". Ninguna cuenta existente fue modificada.`,
      });
    }

    if (existingUsers.some(u => u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({
        code: 'USER_EMAIL_CONFLICT',
        error: `Ya existe un usuario registrado con el correo "${cleanEmail}". Ninguna cuenta existente fue modificada.`,
      });
    }

    if (trimmedPin.length > 0) {
      const pinConflict = findUserWithPin(trimmedPin);
      if (pinConflict) {
        return res.status(409).json({
          code: 'USER_PIN_CONFLICT',
          error: 'Este PIN de 4 dígitos ya está asignado a otro usuario. Cada cuenta debe tener un PIN único.',
        });
      }
    }

    const validated: ValidatedUserCreatePayload = {
      generatedId: generateUniqueUserId('usr'),
      cleanUsername,
      cleanName,
      cleanEmail,
      cleanPhone,
      role,
      status: status === 'Inactivo' ? 'Inactivo' : 'Activo',
      password: cleanPassword,
      ...(trimmedPin.length > 0 ? { pin: trimmedPin } : {}),
      modulePermissions,
      functionPermissions,
    };

    res.locals.validatedUserCreate = validated;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Capa de validación de integridad para PUT /api/users/:id:
 * 1. Rechaza inyección de hashes/salts o intento de reasignar el ID del registro objetivo.
 * 2. Verifica la existencia real del usuario objetivo por su ID inmutable.
 * 3. Valida formato de contraseña/PIN solo si fueron provistos (preservando intactos los previos si se omiten).
 * 4. Garantiza que username, email y PIN de 4 dígitos no colisionen con NINGÚN otro usuario (incluido admin).
 */
export async function validateUserUpdateIntegrity(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const targetId = String(req.params.id || '').trim();
    if (!targetId) {
      return res.status(400).json({ code: 'INVALID_USER_ID', error: 'Identificador de usuario inválido.' });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        code: 'INVALID_PAYLOAD',
        error: 'Cuerpo de solicitud inválido para actualización de usuario.',
      });
    }

    const forbidden = findForbiddenKeys(req.body, FORBIDDEN_INTERNAL_FIELDS);
    if (forbidden.length > 0) {
      return res.status(400).json({
        code: 'FORBIDDEN_CREDENTIAL_FIELDS',
        error: `No se permite modificar campos internos de credenciales directamente (${forbidden.join(', ')}).`,
      });
    }

    const rawBody = req.body as Record<string, unknown>;
    if (
      (rawBody.id !== undefined && String(rawBody.id) !== targetId) ||
      (rawBody.uid !== undefined && String(rawBody.uid) !== targetId)
    ) {
      return res.status(400).json({
        code: 'IMMUTABLE_USER_ID',
        error: 'El identificador único (ID) de un usuario es inmutable y no puede reasignarse.',
      });
    }

    await hydrateUserRepository();
    const existing = getUserById(targetId);
    if (!existing) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', error: 'Usuario no encontrado.' });
    }

    const callerIsAdmin = (req.user?.role || '').toUpperCase() === 'ADMINISTRADOR';
    if (!callerIsAdmin && existing.role.toUpperCase() === 'ADMINISTRADOR') {
      return res.status(403).json({
        code: 'ADMIN_ACCOUNT_PROTECTED',
        error: 'Acceso denegado: No puede modificar cuentas de Administrador.',
      });
    }

    const check = validatePayload(updateUserPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', error: check.error });
    }

    const {
      username,
      name,
      email,
      phone,
      role,
      status,
      password,
      pin,
      modulePermissions,
      functionPermissions,
    } = check.data;

    const cleanUsername = username ? sanitizePlainText(username, 60).trim().toLowerCase() : existing.username;
    const cleanEmail = email ? sanitizePlainText(email, 160).trim().toLowerCase() : existing.email;
    const cleanName = name ? sanitizePlainText(name, 120).trim() : existing.name;
    const cleanPhone = phone !== undefined ? sanitizePlainText(phone, 40).trim() : existing.phone || '';

    const allUsers = loadUsersFromDisk();
    if (allUsers.some(u => u.id !== existing.id && u.username.toLowerCase() === cleanUsername)) {
      return res.status(409).json({
        code: 'USER_USERNAME_CONFLICT',
        error: `El nombre de usuario "${cleanUsername}" ya pertenece a otra cuenta.`,
      });
    }
    if (allUsers.some(u => u.id !== existing.id && u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({
        code: 'USER_EMAIL_CONFLICT',
        error: `El correo electrónico "${cleanEmail}" ya pertenece a otra cuenta.`,
      });
    }

    const nextPassword = typeof password === 'string' && password.trim().length > 0 ? password.trim() : undefined;
    if (nextPassword) {
      const passwordPolicy = validateStrongPassword(nextPassword);
      if (!passwordPolicy.valid) {
        return res.status(400).json({ code: 'WEAK_PASSWORD', error: passwordPolicy.error });
      }
    }

    const nextPin = typeof pin === 'string' && pin.trim().length > 0 ? pin.trim() : undefined;
    if (nextPin) {
      const pinPolicy = validateSecurePin(nextPin);
      if (!pinPolicy.valid) {
        return res.status(400).json({ code: 'INVALID_PIN', error: pinPolicy.error });
      }
      const pinConflict = findUserWithPin(nextPin, existing.id);
      if (pinConflict) {
        return res.status(409).json({
          code: 'USER_PIN_CONFLICT',
          error: 'Este PIN de 4 dígitos ya está asignado a otro usuario. Cada cuenta debe tener un PIN único.',
        });
      }
    }

    const validated: ValidatedUserUpdatePayload = {
      existing,
      cleanUsername,
      cleanName,
      cleanEmail,
      cleanPhone,
      role,
      status,
      nextPassword,
      nextPin,
      modulePermissions,
      functionPermissions,
    };

    res.locals.validatedUserUpdate = validated;
    next();
  } catch (err) {
    next(err);
  }
}
