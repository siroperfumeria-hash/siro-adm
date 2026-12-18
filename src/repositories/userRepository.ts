import fs from 'fs';
import path from 'path';

export interface SystemUserRecord {
  id: string;
  username: string;
  name: string;
  email: string;
  phone: string;
  role: 'ADMINISTRADOR' | 'CONTADOR' | 'CAJERO' | 'AUDITOR' | 'RRHH' | 'BODEGA';
  status: 'Activo' | 'Inactivo';
  salt: string;
  passwordHash: string;
  pinSalt?: string;
  pinHash?: string;
  createdAt: string;
  lastLogin?: string;
  permissions: Record<string, boolean>;
  modulePermissions?: Record<string, boolean>;
  functionPermissions?: Record<string, boolean>;
}

/**
 * Interfaz de repositorio de usuarios (Fase 1 -> Fase 2 PostgreSQL).
 * Desacopla la lógica de autenticación y RBAC del almacenamiento físico
 * para que la migración a PostgreSQL solo reemplace esta implementación.
 */
export interface UserRepository {
  findAll(): SystemUserRecord[];
  findById(id: string): SystemUserRecord | null;
  findByEmailOrUsername(identifier: string): SystemUserRecord | null;
  hasAdminUser(): boolean;
  insertUser(user: SystemUserRecord): void;
  updateUser(user: SystemUserRecord): void;
  deleteUser(id: string): boolean;
  saveAll(users: SystemUserRecord[]): void;
  updateLastLogin(userId: string, isoTimestamp: string): void;
  resetCache(): void;
  hydrate?(force?: boolean): Promise<void>;
  flushPendingWrites?(): Promise<void>;
}

let customUsersDataDir: string | null = null;

export function getUsersDataDir(): string {
  return customUsersDataDir || process.env.SIGMA_DATA_DIR || path.join(process.cwd(), 'data');
}

function writeAtomicJson(targetPath: string, data: SystemUserRecord[]): void {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Implementación temporal en archivo JSON (transición Fase 1 antes de PostgreSQL Fase 2).
 * Arranca SIEMPRE vacío si no existe archivo en disco (sin cuentas ni contraseñas predefinidas).
 */
export class FileUserRepository implements UserRepository {
  private cache: SystemUserRecord[] | null = null;

  private getUsersFilePath(): string {
    return path.join(getUsersDataDir(), 'usuarios.json');
  }

  private getUsersBackupFilePath(): string {
    return path.join(getUsersDataDir(), 'usuarios.backup.json');
  }

  findAll(): SystemUserRecord[] {
    if (this.cache) return this.cache;

    const usersFile = this.getUsersFilePath();
    const usersBackupFile = this.getUsersBackupFilePath();

    for (const candidate of [usersFile, usersBackupFile]) {
      if (fs.existsSync(candidate)) {
        try {
          const content = fs.readFileSync(candidate, 'utf-8');
          const parsed = JSON.parse(content);
          if (Array.isArray(parsed)) {
            this.cache = parsed;
            if (candidate === usersBackupFile && parsed.length > 0) {
              try {
                writeAtomicJson(usersFile, parsed);
              } catch {}
            }
            return this.cache;
          }
        } catch (e) {
          console.error(`[userRepository] Error leyendo ${path.basename(candidate)}:`, (e as any)?.message || e);
        }
      }
    }

    // Arranque limpio SIN usuarios hasta que se ejecute el asistente inicial o ADMIN_INITIAL_PASSWORD
    this.cache = [];
    return this.cache;
  }

  findById(id: string): SystemUserRecord | null {
    return this.findAll().find(u => u.id === id) || null;
  }

  findByEmailOrUsername(identifier: string): SystemUserRecord | null {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      this.findAll().find(
        u => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean
      ) || null
    );
  }

  hasAdminUser(): boolean {
    return this.findAll().some(
      u => u.role === 'ADMINISTRADOR' && u.status === 'Activo'
    );
  }

  insertUser(user: SystemUserRecord): void {
    const users = [...this.findAll()];
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      users.some(
        u =>
          u.id === user.id ||
          u.email.toLowerCase() === cleanEmail ||
          u.username.toLowerCase() === cleanUsername
      )
    ) {
      throw new Error('Ya existe un usuario con ese identificador, nombre de usuario o correo electrónico.');
    }
    users.push({ ...user, email: cleanEmail, username: cleanUsername });
    this.saveAll(users);
  }

  updateUser(user: SystemUserRecord): void {
    const users = [...this.findAll()];
    const idx = users.findIndex(u => u.id === user.id);
    if (idx < 0) {
      throw new Error('Usuario no encontrado para actualizar.');
    }
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      users.some(
        u =>
          u.id !== user.id &&
          (u.email.toLowerCase() === cleanEmail || u.username.toLowerCase() === cleanUsername)
      )
    ) {
      throw new Error('El nombre de usuario o correo electrónico ya pertenece a otra cuenta.');
    }
    users[idx] = { ...user, email: cleanEmail, username: cleanUsername };
    this.saveAll(users);
  }

  deleteUser(id: string): boolean {
    const users = [...this.findAll()];
    const filtered = users.filter(u => u.id !== id);
    if (filtered.length === users.length) return false;
    this.saveAll(filtered);
    return true;
  }

  saveAll(users: SystemUserRecord[]): void {
    this.cache = users;
    try {
      const dataDir = getUsersDataDir();
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      writeAtomicJson(this.getUsersFilePath(), users);
      writeAtomicJson(this.getUsersBackupFilePath(), users);
    } catch (e) {
      console.error('[userRepository] Error guardando usuarios:', (e as any)?.message || e);
    }
  }

  updateLastLogin(userId: string, isoTimestamp: string): void {
    const users = [...this.findAll()];
    const idx = users.findIndex(u => u.id === userId);
    if (idx >= 0) {
      users[idx] = { ...users[idx], lastLogin: isoTimestamp };
      this.saveAll(users);
    }
  }

  resetCache(): void {
    this.cache = null;
  }
}

/**
 * Implementación en memoria para pruebas aisladas sin tocar disco.
 */
export class InMemoryUserRepository implements UserRepository {
  private users: SystemUserRecord[];

  constructor(initialUsers: SystemUserRecord[] = []) {
    this.users = [...initialUsers];
  }

  findAll(): SystemUserRecord[] {
    return this.users;
  }

  findById(id: string): SystemUserRecord | null {
    return this.users.find(u => u.id === id) || null;
  }

  findByEmailOrUsername(identifier: string): SystemUserRecord | null {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return null;
    return (
      this.users.find(
        u => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean
      ) || null
    );
  }

  hasAdminUser(): boolean {
    return this.users.some(u => u.role === 'ADMINISTRADOR' && u.status === 'Activo');
  }

  insertUser(user: SystemUserRecord): void {
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      this.users.some(
        u =>
          u.id === user.id ||
          u.email.toLowerCase() === cleanEmail ||
          u.username.toLowerCase() === cleanUsername
      )
    ) {
      throw new Error('Ya existe un usuario con ese identificador, nombre de usuario o correo electrónico.');
    }
    this.users = [...this.users, { ...user, email: cleanEmail, username: cleanUsername }];
  }

  updateUser(user: SystemUserRecord): void {
    const idx = this.users.findIndex(u => u.id === user.id);
    if (idx < 0) {
      throw new Error('Usuario no encontrado para actualizar.');
    }
    const cleanEmail = user.email.trim().toLowerCase();
    const cleanUsername = user.username.trim().toLowerCase();
    if (
      this.users.some(
        u =>
          u.id !== user.id &&
          (u.email.toLowerCase() === cleanEmail || u.username.toLowerCase() === cleanUsername)
      )
    ) {
      throw new Error('El nombre de usuario o correo electrónico ya pertenece a otra cuenta.');
    }
    const copy = [...this.users];
    copy[idx] = { ...user, email: cleanEmail, username: cleanUsername };
    this.users = copy;
  }

  deleteUser(id: string): boolean {
    const next = this.users.filter(u => u.id !== id);
    if (next.length === this.users.length) return false;
    this.users = next;
    return true;
  }

  saveAll(users: SystemUserRecord[]): void {
    this.users = [...users];
  }

  updateLastLogin(userId: string, isoTimestamp: string): void {
    const idx = this.users.findIndex(u => u.id === userId);
    if (idx >= 0) {
      this.users[idx] = { ...this.users[idx], lastLogin: isoTimestamp };
    }
  }

  resetCache(): void {
    // In-memory store has no separate disk cache
  }
}

let activeRepository: UserRepository = new FileUserRepository();

export function getUserRepository(): UserRepository {
  return activeRepository;
}

export function setUserRepository(repo: UserRepository): void {
  activeRepository = repo;
}

export function setUsersDataDirInRepo(dir: string | null): void {
  customUsersDataDir = dir ? path.resolve(dir) : null;
  activeRepository.resetCache();
}
