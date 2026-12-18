import type { SystemUserRecord, UserRepository } from './userRepository';

export interface PgQueryResult<T = any> {
  rows: T[];
  rowCount?: number | null;
}

export interface PgClientLike {
  query<T = any>(sql: string, params?: any[]): Promise<PgQueryResult<T>>;
  release(): void;
}

export interface PgPoolLike {
  query<T = any>(sql: string, params?: any[]): Promise<PgQueryResult<T>>;
  connect?(): Promise<PgClientLike>;
}

const VALID_ROLES = new Set<SystemUserRecord['role']>([
  'ADMINISTRADOR',
  'CONTADOR',
  'CAJERO',
  'AUDITOR',
  'RRHH',
  'BODEGA',
]);

function normalizeJsonObject(val: any): Record<string, boolean> | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return typeof val === 'object' ? { ...val } : undefined;
}

function rowToUserRecord(row: any): SystemUserRecord {
  const rawRole = String(row.role || 'CAJERO').toUpperCase() as SystemUserRecord['role'];
  const role: SystemUserRecord['role'] = VALID_ROLES.has(rawRole) ? rawRole : 'CAJERO';
  const status: SystemUserRecord['status'] = row.status === 'Inactivo' ? 'Inactivo' : 'Activo';
  const createdAt =
    row.created_at instanceof Date
      ? row.created_at.toISOString()
      : String(row.created_at || new Date().toISOString());
  const lastLogin = row.last_login
    ? row.last_login instanceof Date
      ? row.last_login.toISOString()
      : String(row.last_login)
    : undefined;

  return {
    id: String(row.id),
    username: String(row.username).trim().toLowerCase(),
    name: String(row.name || 'Usuario ERP'),
    email: String(row.email).trim().toLowerCase(),
    phone: String(row.phone || ''),
    role,
    status,
    salt: String(row.salt || 'bcrypt'),
    passwordHash: String(row.password_hash || ''),
    ...(row.pin_salt ? { pinSalt: String(row.pin_salt) } : {}),
    ...(row.pin_hash ? { pinHash: String(row.pin_hash) } : {}),
    createdAt,
    ...(lastLogin ? { lastLogin } : {}),
    permissions: normalizeJsonObject(row.permissions) || {},
    ...(row.module_permissions ? { modulePermissions: normalizeJsonObject(row.module_permissions) } : {}),
    ...(row.function_permissions ? { functionPermissions: normalizeJsonObject(row.function_permissions) } : {}),
  };
}

/**
 * Repositorio oficial de usuarios respaldado por PostgreSQL (`system_users`, Fase 2).
 * Compatible con servidores tradicionales y funciones serverless (Vercel + Supabase):
 * - `hydrate()` sincroniza el espejo en memoria desde PostgreSQL.
 * - `saveAll()` / `updateLastLogin()` encolan escrituras atómicas en PostgreSQL.
 * - `flushPendingWrites()` espera la confirmación en PostgreSQL antes de responder HTTP.
 */
export class PostgresUserRepository implements UserRepository {
  private readonly pool: PgPoolLike;
  private readonly cacheTtlMs: number;
  private cache: SystemUserRecord[] = [];
  private hydrated = false;
  private lastHydratedAt = 0;
  private pendingWrite: Promise<void> = Promise.resolve();
  private lastWriteError: Error | null = null;

  constructor(pool: PgPoolLike, options?: { cacheTtlMs?: number }) {
    this.pool = pool;
    this.cacheTtlMs = options?.cacheTtlMs ?? 3000;
  }

  async hydrate(force = false): Promise<void> {
    // Asegurar que no haya escrituras pendientes antes de refrescar desde BD
    await this.flushPendingWrites();

    const now = Date.now();
    if (!force && this.hydrated && now - this.lastHydratedAt < this.cacheTtlMs) {
      return;
    }

    const { rows } = await this.pool.query(
      `SELECT id, username, name, email, phone, role, status, salt, password_hash,
              pin_salt, pin_hash, created_at, last_login,
              permissions, module_permissions, function_permissions
       FROM system_users
       ORDER BY created_at ASC, id ASC`
    );

    this.cache = (rows || []).map(rowToUserRecord);
    this.hydrated = true;
    this.lastHydratedAt = Date.now();
  }

  findAll(): SystemUserRecord[] {
    return this.cache;
  }

  findById(id: string): SystemUserRecord | null {
    return this.cache.find(u => u.id === id) || null;
  }

  findByEmailOrUsername(identifier: string): SystemUserRecord | null {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      this.cache.find(
        u => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean
      ) || null
    );
  }

  hasAdminUser(): boolean {
    return this.cache.some(u => u.role === 'ADMINISTRADOR' && u.status === 'Activo');
  }

  insertUser(user: SystemUserRecord): void {
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      this.cache.some(
        u =>
          u.id === user.id ||
          u.email.toLowerCase() === cleanEmail ||
          u.username.toLowerCase() === cleanUsername
      )
    ) {
      throw new Error('Ya existe un usuario con ese identificador, nombre de usuario o correo electrónico.');
    }

    const record: SystemUserRecord = {
      ...user,
      username: cleanUsername,
      email: cleanEmail,
    };
    const prevCache = this.cache;
    this.cache = [...this.cache, record];
    this.hydrated = true;
    this.lastHydratedAt = Date.now();

    // Strict INSERT without ON CONFLICT DO UPDATE: PostgreSQL UNIQUE constraints
    // on id/username/email enforce at DB level that creating a user can NEVER overwrite admin.
    this.enqueueWrite(async () => {
      try {
        await this.pool.query(
          `INSERT INTO system_users (
            id, username, name, email, phone, role, status,
            salt, password_hash, pin_salt, pin_hash,
            created_at, last_login,
            permissions, module_permissions, function_permissions
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb)`,
          [
            record.id,
            record.username,
            record.name,
            record.email,
            record.phone || '',
            record.role,
            record.status,
            record.salt,
            record.passwordHash,
            record.pinSalt || null,
            record.pinHash || null,
            record.createdAt || new Date().toISOString(),
            record.lastLogin || null,
            JSON.stringify(record.permissions || {}),
            record.modulePermissions ? JSON.stringify(record.modulePermissions) : null,
            record.functionPermissions ? JSON.stringify(record.functionPermissions) : null,
          ]
        );
      } catch (err) {
        this.cache = prevCache;
        throw err;
      }
    });
  }

  updateUser(user: SystemUserRecord): void {
    const idx = this.cache.findIndex(u => u.id === user.id);
    if (idx < 0) {
      throw new Error('Usuario no encontrado para actualizar.');
    }
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      this.cache.some(
        u =>
          u.id !== user.id &&
          (u.email.toLowerCase() === cleanEmail || u.username.toLowerCase() === cleanUsername)
      )
    ) {
      throw new Error('El nombre de usuario o correo electrónico ya pertenece a otra cuenta.');
    }

    const record: SystemUserRecord = {
      ...user,
      username: cleanUsername,
      email: cleanEmail,
    };
    const prevCache = this.cache;
    const nextCache = [...this.cache];
    nextCache[idx] = record;
    this.cache = nextCache;
    this.hydrated = true;
    this.lastHydratedAt = Date.now();

    // Scoped UPDATE touching ONLY WHERE id = $1 so no other account's credentials can ever be modified.
    this.enqueueWrite(async () => {
      try {
        await this.pool.query(
          `UPDATE system_users SET
            username = $2,
            name = $3,
            email = $4,
            phone = $5,
            role = $6,
            status = $7,
            salt = $8,
            password_hash = $9,
            pin_salt = $10,
            pin_hash = $11,
            last_login = $12,
            permissions = $13::jsonb,
            module_permissions = $14::jsonb,
            function_permissions = $15::jsonb
          WHERE id = $1`,
          [
            record.id,
            record.username,
            record.name,
            record.email,
            record.phone || '',
            record.role,
            record.status,
            record.salt,
            record.passwordHash,
            record.pinSalt || null,
            record.pinHash || null,
            record.lastLogin || null,
            JSON.stringify(record.permissions || {}),
            record.modulePermissions ? JSON.stringify(record.modulePermissions) : null,
            record.functionPermissions ? JSON.stringify(record.functionPermissions) : null,
          ]
        );
      } catch (err) {
        this.cache = prevCache;
        throw err;
      }
    });
  }

  deleteUser(id: string): boolean {
    const idx = this.cache.findIndex(u => u.id === id);
    if (idx < 0) return false;

    const prevCache = this.cache;
    this.cache = this.cache.filter(u => u.id !== id);
    this.hydrated = true;
    this.lastHydratedAt = Date.now();

    this.enqueueWrite(async () => {
      try {
        await this.pool.query(`DELETE FROM system_users WHERE id = $1`, [id]);
      } catch (err) {
        this.cache = prevCache;
        throw err;
      }
    });
    return true;
  }

  saveAll(users: SystemUserRecord[]): void {
    const snapshot = users.map(u => ({ ...u }));
    this.cache = snapshot;
    this.hydrated = true;
    this.lastHydratedAt = Date.now();

    const op = async () => {
      if (typeof this.pool.connect === 'function') {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await this.syncUsersWithExecutor(client, snapshot);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      } else {
        await this.syncUsersWithExecutor(this.pool, snapshot);
      }
    };

    this.enqueueWrite(op);
  }

  updateLastLogin(userId: string, isoTimestamp: string): void {
    const idx = this.cache.findIndex(u => u.id === userId);
    if (idx >= 0) {
      const copy = [...this.cache];
      copy[idx] = { ...copy[idx], lastLogin: isoTimestamp };
      this.cache = copy;
    }

    this.enqueueWrite(async () => {
      await this.pool.query(
        `UPDATE system_users SET last_login = $2 WHERE id = $1`,
        [userId, isoTimestamp]
      );
    });
  }

  async flushPendingWrites(): Promise<void> {
    await this.pendingWrite;
    if (this.lastWriteError) {
      const err = this.lastWriteError;
      this.lastWriteError = null;
      throw err;
    }
  }

  resetCache(): void {
    this.hydrated = false;
    this.lastHydratedAt = 0;
  }

  private enqueueWrite(op: () => Promise<void>): void {
    this.lastWriteError = null;
    this.pendingWrite = this.pendingWrite
      .catch(() => {})
      .then(async () => {
        try {
          await op();
        } catch (err: any) {
          this.lastWriteError = err instanceof Error ? err : new Error(String(err));
          console.error('[PostgresUserRepository] Error persistiendo en PostgreSQL:', this.lastWriteError.message);
        }
      });
  }

  private async syncUsersWithExecutor(
    executor: { query<T = any>(sql: string, params?: any[]): Promise<PgQueryResult<T>> },
    users: SystemUserRecord[]
  ): Promise<void> {
    const ids = users.map(u => u.id);

    for (const u of users) {
      await executor.query(
        `INSERT INTO system_users (
          id, username, name, email, phone, role, status,
          salt, password_hash, pin_salt, pin_hash,
          created_at, last_login,
          permissions, module_permissions, function_permissions
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb)
        ON CONFLICT (id) DO UPDATE SET
          username = EXCLUDED.username,
          name = EXCLUDED.name,
          email = EXCLUDED.email,
          phone = EXCLUDED.phone,
          role = EXCLUDED.role,
          status = EXCLUDED.status,
          salt = EXCLUDED.salt,
          password_hash = EXCLUDED.password_hash,
          pin_salt = EXCLUDED.pin_salt,
          pin_hash = EXCLUDED.pin_hash,
          last_login = EXCLUDED.last_login,
          permissions = EXCLUDED.permissions,
          module_permissions = EXCLUDED.module_permissions,
          function_permissions = EXCLUDED.function_permissions`,
        [
          u.id,
          u.username.trim().toLowerCase(),
          u.name,
          u.email.trim().toLowerCase(),
          u.phone || '',
          u.role,
          u.status,
          u.salt,
          u.passwordHash,
          u.pinSalt || null,
          u.pinHash || null,
          u.createdAt || new Date().toISOString(),
          u.lastLogin || null,
          JSON.stringify(u.permissions || {}),
          u.modulePermissions ? JSON.stringify(u.modulePermissions) : null,
          u.functionPermissions ? JSON.stringify(u.functionPermissions) : null,
        ]
      );
    }

    if (ids.length === 0) {
      await executor.query(`DELETE FROM system_users`);
    } else {
      await executor.query(`DELETE FROM system_users WHERE NOT (id = ANY($1::text[]))`, [ids]);
    }
  }
}
