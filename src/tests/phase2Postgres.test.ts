import crypto from 'crypto';
import http from 'http';
import { Client as PgClient } from 'pg';
import {
  isPostgresConfigured,
  resolvePgSslConfig,
  assertDatabaseConfigConfigured,
} from '../db/index';
import * as dbSchema from '../db/schema';
import { ALL_ERP_TABLES, OBSOLETE_ERP_TABLES, BUSINESS_UNIQUE_INDEX_SPECS } from '../db/initDb';
import {
  PostgresUserRepository,
  type PgPoolLike,
  type PgClientLike,
  type PgQueryResult,
} from '../repositories/postgresUserRepository';
import { PostgresDocumentStore } from '../repositories/postgresDocumentStore';
import {
  getUserRepository,
  setUserRepository,
  hydrateUserRepository,
  flushUserRepositoryWrites,
  hasAdminUser,
  upsertUser,
  createUserStrict,
  updateUserStrict,
  validateSecurePin,
  UserIntegrityConflictError,
  getUserByEmail,
  deleteUserById,
  authenticateUserCredentials,
  updateUserLastLogin,
  defaultServerPermissionsForRole,
  defaultModulePermissionsForRole,
  clearAllBruteForceState,
} from '../services/userService';
import { buildAllFunctionPermissions } from '../lib/permissionsCatalog';
import { accountingEngine } from '../services/accountingEngine';
import { createApp } from '../../server';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

/**
 * Simulador transaccional fiel en memoria de PostgreSQL para tablas `system_users` y `app_documents`.
 */
class InMemoryPgMockPool implements PgPoolLike {
  public systemUsers = new Map<string, any>();
  public appDocuments = new Map<string, { collection: string; doc_id: string; data: any; updated_at: Date }>();
  public parametrosSistema = new Map<string, any>();
  public logsAuditoria: any[] = [];
  public clientes: any[] = [];
  public ventas: any[] = [];
  public detalleVentas: any[] = [];
  public cuentasPorCobrar: any[] = [];
  public pagosCxc: any[] = [];
  public compras: any[] = [];
  public detalleCompras: any[] = [];
  public categoriasFinancieras = new Map<string, any>();
  public movimientosFinancieros = new Map<string, any>();
  public txCommits = 0;
  public txRollbacks = 0;
  private docSeq = 0;
  private autoIncId = 1;

  async connect(): Promise<PgClientLike> {
    const self = this;
    return {
      async query<T = any>(sql: string, params?: any[]): Promise<PgQueryResult<T>> {
        return self.query<T>(sql, params);
      },
      release() {},
    };
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<PgQueryResult<T>> {
    const q = sql.trim().replace(/\s+/g, ' ');

    if (/^BEGIN$/i.test(q)) return { rows: [] };
    if (/^COMMIT$/i.test(q)) {
      this.txCommits++;
      return { rows: [] };
    }
    if (/^ROLLBACK$/i.test(q)) {
      this.txRollbacks++;
      return { rows: [] };
    }

    // system_users SELECT
    if (/^SELECT .* FROM system_users/i.test(q)) {
      const rows = Array.from(this.systemUsers.values()).sort((a, b) =>
        String(a.created_at).localeCompare(String(b.created_at))
      );
      return { rows: rows as T[] };
    }

    // system_users INSERT / UPSERT
    if (/^INSERT INTO system_users/i.test(q)) {
      const [
        id,
        username,
        name,
        email,
        phone,
        role,
        status,
        salt,
        password_hash,
        pin_salt,
        pin_hash,
        created_at,
        last_login,
        permissions,
        module_permissions,
        function_permissions,
      ] = params;

      const isUpsert = /ON CONFLICT/i.test(q);
      if (!isUpsert) {
        const cleanU = String(username || '').toLowerCase();
        const cleanE = String(email || '').toLowerCase();
        for (const existing of this.systemUsers.values()) {
          if (
            existing.id === id ||
            String(existing.username).toLowerCase() === cleanU ||
            String(existing.email).toLowerCase() === cleanE
          ) {
            const dupErr: any = new Error('duplicate key value violates unique constraint');
            dupErr.code = '23505';
            throw dupErr;
          }
        }
      }

      this.systemUsers.set(id, {
        id,
        username,
        name,
        email,
        phone,
        role,
        status,
        salt,
        password_hash,
        pin_salt,
        pin_hash,
        created_at: new Date(created_at),
        last_login: last_login ? new Date(last_login) : null,
        permissions: typeof permissions === 'string' ? JSON.parse(permissions) : permissions,
        module_permissions: typeof module_permissions === 'string' ? JSON.parse(module_permissions) : module_permissions,
        function_permissions: typeof function_permissions === 'string' ? JSON.parse(function_permissions) : function_permissions,
      });
      return { rows: [], rowCount: 1 };
    }

    // system_users UPDATE full row scoped by id
    if (/^UPDATE system_users SET username = \$2/i.test(q)) {
      const [
        id,
        username,
        name,
        email,
        phone,
        role,
        status,
        salt,
        password_hash,
        pin_salt,
        pin_hash,
        last_login,
        permissions,
        module_permissions,
        function_permissions,
      ] = params;
      const existing = this.systemUsers.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 };
      }
      this.systemUsers.set(id, {
        ...existing,
        username,
        name,
        email,
        phone,
        role,
        status,
        salt,
        password_hash,
        pin_salt,
        pin_hash,
        last_login: last_login ? new Date(last_login) : null,
        permissions: typeof permissions === 'string' ? JSON.parse(permissions) : permissions,
        module_permissions: typeof module_permissions === 'string' ? JSON.parse(module_permissions) : module_permissions,
        function_permissions: typeof function_permissions === 'string' ? JSON.parse(function_permissions) : function_permissions,
      });
      return { rows: [], rowCount: 1 };
    }

    // system_users UPDATE last_login
    if (/^UPDATE system_users SET last_login = \$2 WHERE id = \$1/i.test(q)) {
      const [id, ts] = params;
      const existing = this.systemUsers.get(id);
      if (existing) {
        existing.last_login = new Date(ts);
      }
      return { rows: [], rowCount: existing ? 1 : 0 };
    }

    // system_users DELETE single row by id
    if (/^DELETE FROM system_users WHERE id = \$1$/i.test(q)) {
      const existed = this.systemUsers.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }

    // system_users DELETE batch
    if (/^DELETE FROM system_users WHERE NOT \(id = ANY\(\$1::text\[\]\)\)/i.test(q)) {
      const keep = new Set<string>(params[0] || []);
      for (const id of Array.from(this.systemUsers.keys())) {
        if (!keep.has(id)) this.systemUsers.delete(id);
      }
      return { rows: [] };
    }
    if (/^DELETE FROM system_users$/i.test(q)) {
      this.systemUsers.clear();
      return { rows: [] };
    }

    // app_documents SELECT latest logsAuditoria
    if (/^SELECT data FROM app_documents WHERE collection = 'logsAuditoria'/i.test(q)) {
      const list = Array.from(this.appDocuments.values())
        .filter(r => r.collection === 'logsAuditoria')
        .sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime() || b.doc_id.localeCompare(a.doc_id));
      return { rows: (list.length > 0 ? [{ data: list[0].data }] : []) as T[] };
    }

    // app_documents SELECT single doc
    if (/^SELECT doc_id, data FROM app_documents WHERE collection = \$1 AND doc_id = \$2/i.test(q)) {
      const key = `${params[0]}::${params[1]}`;
      const row = this.appDocuments.get(key);
      return { rows: (row ? [{ doc_id: row.doc_id, data: row.data }] : []) as T[] };
    }

    // app_documents SELECT collection
    if (/^SELECT doc_id, data FROM app_documents WHERE collection = \$1/i.test(q)) {
      const col = params[0];
      const rows = Array.from(this.appDocuments.values())
        .filter(r => r.collection === col)
        .sort((a, b) => a.updated_at.getTime() - b.updated_at.getTime() || a.doc_id.localeCompare(b.doc_id))
        .map(r => ({ doc_id: r.doc_id, data: r.data }));
      return { rows: rows as T[] };
    }

    // app_documents UPSERT
    if (/^INSERT INTO app_documents/i.test(q)) {
      const [collection, doc_id, rawData] = params;
      const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
      this.docSeq++;
      this.appDocuments.set(`${collection}::${doc_id}`, {
        collection,
        doc_id,
        data,
        updated_at: new Date(Date.now() + this.docSeq * 10),
      });
      return { rows: [], rowCount: 1 };
    }

    // app_documents DELETE single
    if (/^DELETE FROM app_documents WHERE collection = \$1 AND doc_id = \$2/i.test(q)) {
      this.appDocuments.delete(`${params[0]}::${params[1]}`);
      return { rows: [] };
    }

    // app_documents DELETE collection
    if (/^DELETE FROM app_documents WHERE collection = \$1$/i.test(q)) {
      for (const [k, v] of Array.from(this.appDocuments.entries())) {
        if (v.collection === params[0]) this.appDocuments.delete(k);
      }
      return { rows: [] };
    }

    // public.parametros_sistema
    if (/^INSERT INTO public\.parametros_sistema/i.test(q)) {
      const [clave, categoria, rawJson, actualizado_por] = params;
      this.docSeq++;
      this.parametrosSistema.set(clave, {
        clave,
        categoria,
        valor_json: typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson,
        actualizado_por,
        updated_at: new Date(Date.now() + this.docSeq * 10),
      });
      return { rows: [], rowCount: 1 };
    }
    if (/^SELECT \* FROM public\.parametros_sistema WHERE clave = \$1/i.test(q)) {
      const row = this.parametrosSistema.get(params[0]);
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.parametros_sistema WHERE categoria = \$1/i.test(q)) {
      const rows = Array.from(this.parametrosSistema.values())
        .filter(r => r.categoria === params[0])
        .sort((a, b) => a.updated_at.getTime() - b.updated_at.getTime() || String(a.clave).localeCompare(String(b.clave)));
      return { rows: rows as T[] };
    }
    if (/^DELETE FROM public\.parametros_sistema WHERE clave = \$1$/i.test(q)) {
      const existed = this.parametrosSistema.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }
    if (/^DELETE FROM public\.parametros_sistema WHERE categoria = \$1$/i.test(q)) {
      let deleted = 0;
      for (const [k, v] of Array.from(this.parametrosSistema.entries())) {
        if (v.categoria === params[0]) {
          this.parametrosSistema.delete(k);
          deleted++;
        }
      }
      return { rows: [], rowCount: deleted };
    }

    // public.logs_auditoria
    if (/^SELECT hash FROM public\.logs_auditoria/i.test(q)) {
      const sorted = [...this.logsAuditoria]
        .filter(r => r.hash)
        .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id);
      return { rows: (sorted.length > 0 ? [{ hash: sorted[0].hash }] : []) as T[] };
    }
    if (/^INSERT INTO public\.logs_auditoria/i.test(q)) {
      const [source_id, fecha, usuario, rol, accion, modulo, tabla, registro_id, detalle_json, ip_origen, prev_hash, hash] = params;
      if (!this.logsAuditoria.some(r => r.source_id === source_id)) {
        this.logsAuditoria.push({
          id: this.autoIncId++,
          source_id,
          fecha,
          usuario,
          rol,
          accion,
          modulo,
          tabla,
          registro_id,
          detalle_json: typeof detalle_json === 'string' ? JSON.parse(detalle_json) : detalle_json,
          ip_origen,
          prev_hash,
          hash,
          extra_json: null,
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE public\.logs_auditoria SET extra_json = \$2::jsonb WHERE source_id = \$1 OR id::text = \$1$/i.test(q)) {
      const row = this.logsAuditoria.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      if (row) row.extra_json = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^SELECT \* FROM public\.logs_auditoria WHERE source_id = \$1 OR id::text = \$1/i.test(q)) {
      const row = this.logsAuditoria.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.logs_auditoria ORDER BY/i.test(q)) {
      const sorted = [...this.logsAuditoria].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id);
      return { rows: sorted as T[] };
    }

    // public.clientes
    if (/^SELECT id FROM public\.clientes WHERE source_id = \$1/i.test(q)) {
      const sid = String(params[0]);
      const rucParam = params.length > 1 ? params[1] : null;
      const found = this.clientes.find(
        r =>
          r.source_id === sid ||
          (r.source_id == null && (String(r.id) === sid || (sid === 'cli-generic' && r.ruc_dni === '2222222222'))) ||
          (rucParam != null && r.ruc_dni && String(r.ruc_dni).trim().toLowerCase() === String(rucParam).trim().toLowerCase())
      );
      return { rows: (found ? [{ id: found.id }] : []) as T[] };
    }
    if (/^UPDATE public\.clientes SET source_id = \$1 WHERE id = \(/i.test(q)) {
      const [sid, rucVal] = params;
      if (!this.clientes.some(r => r.source_id === sid)) {
        const match = this.clientes.find(
          r =>
            r.ruc_dni &&
            String(r.ruc_dni).trim().toLowerCase() === String(rucVal || '').trim().toLowerCase() &&
            r.source_id !== sid
        );
        if (match) {
          match.source_id = sid;
          return { rows: [], rowCount: 1 };
        }
      }
      return { rows: [], rowCount: 0 };
    }
    if (/^UPDATE public\.clientes SET source_id = \$1, codigo = \$2/i.test(q)) {
      const [source_id, codigo, ruc_dni, razon_social, nombre_comercial, email, telefono, direccion, ciudad, tipo_cuenta, limite_credito, saldo_cxc, notas, estado, id] = params;
      const row = this.clientes.find(r => r.id === id);
      if (row) {
        Object.assign(row, {
          source_id,
          codigo,
          ruc_dni,
          razon_social,
          nombre_comercial,
          email,
          telefono,
          direccion,
          ciudad,
          tipo_cuenta,
          limite_credito,
          saldo_cxc,
          notas,
          estado,
        });
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^INSERT INTO public\.clientes/i.test(q)) {
      const [source_id, codigo, ruc_dni, razon_social, nombre_comercial, email, telefono, direccion, ciudad, tipo_cuenta, limite_credito, saldo_cxc, notas, estado] = params;
      const existing = this.clientes.find(r => r.source_id === source_id);
      if (existing) {
        Object.assign(existing, {
          codigo,
          ruc_dni,
          razon_social,
          nombre_comercial,
          email,
          telefono,
          direccion,
          ciudad,
          tipo_cuenta,
          limite_credito,
          saldo_cxc,
          notas,
          estado,
        });
      } else {
        this.clientes.push({
          id: this.autoIncId++,
          source_id,
          codigo,
          ruc_dni,
          razon_social,
          nombre_comercial,
          email,
          telefono,
          direccion,
          ciudad,
          tipo_cuenta,
          limite_credito,
          saldo_cxc,
          notas,
          estado,
          extra_json: null,
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE public\.clientes SET extra_json = \$2::jsonb WHERE source_id = \$1 OR id::text = \$1$/i.test(q)) {
      const row = this.clientes.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      if (row) row.extra_json = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^SELECT \* FROM public\.clientes WHERE source_id = \$1 OR ruc_dni = '2222222222'/i.test(q)) {
      const row = this.clientes.find(r => r.source_id === params[0] || r.ruc_dni === '2222222222');
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.clientes WHERE source_id = \$1 OR id::text = \$1/i.test(q)) {
      const row = this.clientes.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.clientes ORDER BY/i.test(q)) {
      const sorted = [...this.clientes].sort((a, b) => a.id - b.id);
      return { rows: sorted as T[] };
    }
    if (/^DELETE FROM public\.clientes WHERE source_id = \$1 OR id::text = \$1$/i.test(q)) {
      const before = this.clientes.length;
      this.clientes = this.clientes.filter(r => r.source_id !== params[0] && String(r.id) !== String(params[0]));
      return { rows: [], rowCount: before - this.clientes.length };
    }
    if (/^DELETE FROM public\.clientes$/i.test(q)) {
      const before = this.clientes.length;
      this.clientes = [];
      return { rows: [], rowCount: before };
    }

    // public.categorias_financieras
    if (/^INSERT INTO public\.categorias_financieras/i.test(q)) {
      const [id, nombre, tipo, descripcion, es_sistema, activa] = params;
      if (!this.categoriasFinancieras.has(id) || /DO UPDATE/i.test(q)) {
        this.categoriasFinancieras.set(id, {
          id,
          nombre,
          tipo,
          descripcion,
          es_sistema: Boolean(es_sistema),
          activa: activa === undefined ? true : Boolean(activa),
          extra_json: this.categoriasFinancieras.get(id)?.extra_json ?? null,
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE public\.categorias_financieras SET extra_json = \$2::jsonb WHERE id = \$1$/i.test(q)) {
      const row = this.categoriasFinancieras.get(params[0]);
      if (row) row.extra_json = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^SELECT id, nombre FROM public\.categorias_financieras WHERE id = \$1/i.test(q)) {
      const row = this.categoriasFinancieras.get(params[0]);
      return { rows: (row ? [{ id: row.id, nombre: row.nombre }] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.categorias_financieras WHERE id = \$1/i.test(q)) {
      const row = this.categoriasFinancieras.get(params[0]);
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.categorias_financieras ORDER BY/i.test(q)) {
      const rows = Array.from(this.categoriasFinancieras.values()).sort((a, b) =>
        String(a.tipo).localeCompare(String(b.tipo)) || String(a.nombre).localeCompare(String(b.nombre))
      );
      return { rows: rows as T[] };
    }
    if (/^DELETE FROM public\.categorias_financieras WHERE id = \$1$/i.test(q)) {
      const existed = this.categoriasFinancieras.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }

    // public.movimientos_financieros
    if (/^SELECT id FROM public\.movimientos_financieros WHERE UPPER\(TRIM\(modulo_origen\)\) = \$1/i.test(q)) {
      const [mod, ref] = params;
      const found = Array.from(this.movimientosFinancieros.values()).find(
        r =>
          String(r.modulo_origen || '').trim().toUpperCase() === String(mod || '').trim().toUpperCase() &&
          String(r.referencia_id || '').trim() === String(ref || '').trim() &&
          String(r.estado || 'ACTIVO').toUpperCase() === 'ACTIVO'
      );
      return { rows: (found ? [{ id: found.id }] : []) as T[] };
    }
    if (/^INSERT INTO public\.movimientos_financieros/i.test(q)) {
      const [
        id,
        numero,
        fecha,
        periodo,
        tipo,
        categoria_id,
        categoria_nombre,
        concepto,
        monto,
        moneda,
        medio_pago,
        cuenta_bancaria_id,
        cuenta_bancaria_nombre,
        tercero_nombre,
        tercero_ruc,
        modulo_origen,
        referencia_id,
        estado,
        motivo_anulacion,
        fecha_anulacion,
        anulado_por,
        usuario,
        notas,
        partidas_json,
        es_traslado_interno,
      ] = params;
      const existingMov = this.movimientosFinancieros.get(id);
      const parsedPartidas =
        partidas_json === null || partidas_json === undefined
          ? existingMov?.partidas_json ?? null
          : typeof partidas_json === 'string'
            ? JSON.parse(partidas_json)
            : partidas_json;
      this.movimientosFinancieros.set(id, {
        id,
        numero,
        fecha,
        periodo,
        tipo,
        categoria_id,
        categoria_nombre,
        concepto,
        monto,
        moneda,
        medio_pago,
        cuenta_bancaria_id,
        cuenta_bancaria_nombre,
        tercero_nombre,
        tercero_ruc,
        modulo_origen,
        referencia_id,
        estado,
        motivo_anulacion,
        fecha_anulacion,
        anulado_por,
        usuario,
        notas,
        partidas_json: parsedPartidas,
        es_traslado_interno: Boolean(es_traslado_interno),
        extra_json: existingMov?.extra_json ?? null,
      });
      return { rows: [], rowCount: 1 };
    }
    if (/^UPDATE public\.movimientos_financieros SET extra_json = \$2::jsonb WHERE id = \$1 OR \(UPPER\(TRIM\(modulo_origen\)\) = \$3/i.test(q)) {
      const [id, rawExtra, mod, ref] = params;
      const parsedExtra = typeof rawExtra === 'string' ? JSON.parse(rawExtra) : rawExtra;
      let updated = 0;
      for (const row of this.movimientosFinancieros.values()) {
        if (
          row.id === id ||
          (String(row.modulo_origen || '').trim().toUpperCase() === String(mod || '').trim().toUpperCase() &&
            String(row.referencia_id || '').trim() === String(ref || '').trim() &&
            String(row.estado || 'ACTIVO').toUpperCase() === 'ACTIVO')
        ) {
          row.extra_json = parsedExtra;
          updated++;
        }
      }
      return { rows: [], rowCount: updated };
    }
    if (/^UPDATE public\.movimientos_financieros SET extra_json = \$2::jsonb WHERE id = \$1$/i.test(q)) {
      const row = this.movimientosFinancieros.get(params[0]);
      if (row) row.extra_json = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^SELECT \* FROM public\.movimientos_financieros WHERE id = \$1/i.test(q)) {
      const row = this.movimientosFinancieros.get(params[0]);
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.movimientos_financieros ORDER BY/i.test(q)) {
      const rows = Array.from(this.movimientosFinancieros.values()).sort((a, b) =>
        String(a.fecha).localeCompare(String(b.fecha)) || String(a.id).localeCompare(String(b.id))
      );
      return { rows: rows as T[] };
    }
    if (/^DELETE FROM public\.movimientos_financieros WHERE id = \$1$/i.test(q)) {
      const existed = this.movimientosFinancieros.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }

    // public.clientes / public.productos lookup (resolveClienteId / resolveProductoId)
    if (/^SELECT id FROM public\.clientes WHERE/i.test(q)) {
      const found = this.clientes.find(r => r.source_id === params[0] || r.ruc_dni === params[0]);
      return { rows: (found ? [{ id: found.id }] : []) as T[] };
    }
    if (/^SELECT id FROM public\.productos WHERE/i.test(q)) {
      return { rows: [] as T[] };
    }

    // public.ventas, public.detalle_ventas, public.cuentas_por_cobrar, public.pagos_cxc
    if (/^SELECT id FROM public\.ventas WHERE source_id = \$1 OR LOWER\(TRIM\(numero_factura\)\)/i.test(q)) {
      const [sid, num] = params;
      const found = this.ventas.find(
        r => r.source_id === sid || String(r.numero_factura || '').trim().toLowerCase() === String(num || '').trim().toLowerCase()
      );
      return { rows: (found ? [{ id: found.id }] : []) as T[] };
    }
    if (/^INSERT INTO public\.ventas /i.test(q)) {
      const [
        source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento,
        subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago,
        estado_pago, metodo_pago, tipo_documento, vendedor, notas,
      ] = params;
      const existing = this.ventas.find(r => r.numero_factura === numero_factura || r.source_id === source_id);
      if (existing) {
        Object.assign(existing, {
          source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento,
          subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago,
          estado_pago, metodo_pago, tipo_documento, vendedor, notas,
        });
        return { rows: [{ id: existing.id }] as T[], rowCount: 1 };
      }
      const newRow = {
        id: this.autoIncId++,
        source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento,
        subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago,
        estado_pago, metodo_pago, tipo_documento, vendedor, notas,
        extra_json: null,
      };
      this.ventas.push(newRow);
      return { rows: [{ id: newRow.id }] as T[], rowCount: 1 };
    }
    if (/^UPDATE public\.ventas SET source_id = \$1,/i.test(q)) {
      const [
        source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento,
        subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago,
        estado_pago, metodo_pago, tipo_documento, vendedor, notas, id,
      ] = params;
      const row = this.ventas.find(r => r.id === Number(id));
      if (row) {
        Object.assign(row, {
          source_id, numero_factura, cliente_id, cliente_nombre, cliente_ruc, fecha, fecha_vencimiento,
          subtotal, igv, descuento_total, total, monto_pagado, costo_total_venta, termino_pago,
          estado_pago, metodo_pago, tipo_documento, vendedor, notas,
        });
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^UPDATE public\.ventas SET extra_json = \$2::jsonb WHERE source_id = \$1 OR id::text = \$1$/i.test(q)) {
      const row = this.ventas.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      if (row) row.extra_json = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (/^SELECT \* FROM public\.ventas WHERE source_id = \$1 OR id::text = \$1/i.test(q)) {
      const row = this.ventas.find(r => r.source_id === params[0] || String(r.id) === String(params[0]));
      return { rows: (row ? [row] : []) as T[] };
    }
    if (/^SELECT \* FROM public\.ventas ORDER BY/i.test(q)) {
      const sorted = [...this.ventas].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id);
      return { rows: sorted as T[] };
    }
    if (/^DELETE FROM public\.detalle_ventas WHERE venta_id = \$1$/i.test(q)) {
      this.detalleVentas = this.detalleVentas.filter(d => Number(d.venta_id) !== Number(params[0]));
      return { rows: [] };
    }
    if (/^INSERT INTO public\.detalle_ventas /i.test(q)) {
      const [venta_id, producto_id, producto_codigo, producto_nombre, unidad, cantidad, precio_unitario, descuento_pct, subtotal] = params;
      this.detalleVentas.push({
        id: this.autoIncId++,
        venta_id, producto_id, producto_codigo, producto_nombre, unidad, cantidad, precio_unitario, descuento_pct, subtotal,
      });
      return { rows: [], rowCount: 1 };
    }
    if (/^SELECT \* FROM public\.detalle_ventas WHERE venta_id = ANY\(\$1::int\[\]\)/i.test(q)) {
      const ids = new Set<number>((params[0] || []).map(Number));
      return { rows: this.detalleVentas.filter(d => ids.has(Number(d.venta_id))) as T[] };
    }
    if (/^INSERT INTO public\.cuentas_por_cobrar /i.test(q)) {
      const [
        source_id, numero_factura, venta_id, cliente_id, cliente_nombre, cliente_ruc,
        fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado,
      ] = params;
      const existing = this.cuentasPorCobrar.find(r => r.source_id === source_id);
      if (existing) {
        Object.assign(existing, {
          numero_factura, venta_id, cliente_id, cliente_nombre, cliente_ruc,
          fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado,
        });
        return { rows: [{ id: existing.id }] as T[], rowCount: 1 };
      }
      const newRow = {
        id: this.autoIncId++,
        source_id, numero_factura, venta_id, cliente_id, cliente_nombre, cliente_ruc,
        fecha_emision, fecha_vencimiento, monto_total, monto_pagado, saldo_pendiente, estado,
      };
      this.cuentasPorCobrar.push(newRow);
      return { rows: [{ id: newRow.id }] as T[], rowCount: 1 };
    }
    if (/^INSERT INTO public\.pagos_cxc /i.test(q)) {
      const [source_id, cxc_id, numero_factura, cliente_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre] = params;
      const existing = this.pagosCxc.find(r => r.source_id === source_id);
      if (existing) {
        Object.assign(existing, { cxc_id, numero_factura, cliente_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre });
      } else {
        this.pagosCxc.push({ id: this.autoIncId++, source_id, cxc_id, numero_factura, cliente_nombre, fecha, monto, tipo, metodo_pago, referencia, notas, cuenta_bancaria_id, cuenta_bancaria_nombre });
      }
      return { rows: [], rowCount: 1 };
    }

    // public.compras & public.detalle_compras
    if (/^SELECT \* FROM public\.compras ORDER BY/i.test(q)) {
      const sorted = [...this.compras].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id);
      return { rows: sorted as T[] };
    }
    if (/^SELECT \* FROM public\.detalle_compras WHERE compra_id = ANY\(\$1::int\[\]\)/i.test(q)) {
      const ids = new Set<number>((params[0] || []).map(Number));
      const rows = this.detalleCompras.filter(d => ids.has(Number(d.compra_id)));
      return { rows: rows as T[] };
    }

    throw new Error(`Consulta SQL no soportada en mock: ${q}`);
  }
}

async function runTests() {
  console.log('===================================================================');
  console.log('  FASE 2 - PRUEBAS POSTGRESQL, DRIZZLE & VERCEL SERVERLESS         ');
  console.log('===================================================================\n');

  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    PG_SSL: process.env.PG_SSL,
    PG_SSL_REJECT_UNAUTHORIZED: process.env.PG_SSL_REJECT_UNAUTHORIZED,
    PG_POOL_MAX: process.env.PG_POOL_MAX,
    VERCEL: process.env.VERCEL,
    SQL_HOST: process.env.SQL_HOST,
    SQL_USER: process.env.SQL_USER,
    SQL_PASSWORD: process.env.SQL_PASSWORD,
    SQL_DB_NAME: process.env.SQL_DB_NAME,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
    SETUP_TOKEN: process.env.SETUP_TOKEN,
  };
  const originalRepo = getUserRepository();

  try {
    // -----------------------------------------------------------------------
    // 1. Configuración de conexión PostgreSQL, Supabase Pooler SSL y Drizzle Schema
    // -----------------------------------------------------------------------
    console.log('--- 1. Configuración PostgreSQL, Supabase SSL y Esquema Drizzle ---');

    delete process.env.DATABASE_URL;
    delete process.env.SQL_HOST;
    delete process.env.SQL_USER;
    delete process.env.SQL_PASSWORD;
    delete process.env.SQL_DB_NAME;
    delete process.env.PG_SSL;
    delete process.env.PG_SSL_REJECT_UNAUTHORIZED;
    delete process.env.PG_POOL_MAX;
    delete process.env.VERCEL;

    assert(isPostgresConfigured() === false, 'isPostgresConfigured() es false sin DATABASE_URL ni SQL_*');

    const supabaseUrl = 'postgresql://postgres.projref:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres';
    const supaSsl = resolvePgSslConfig(supabaseUrl);
    assert(
      typeof supaSsl === 'object' && supaSsl !== null && (supaSsl as any).rejectUnauthorized === false,
      'resolvePgSslConfig() activa SSL con rejectUnauthorized=false automáticamente para Supabase Pooler'
    );

    process.env.PG_SSL_REJECT_UNAUTHORIZED = 'true';
    const supaSslStrict = resolvePgSslConfig(supabaseUrl);
    assert(
      typeof supaSslStrict === 'object' && supaSslStrict !== null && (supaSslStrict as any).rejectUnauthorized === true,
      'resolvePgSslConfig() respeta PG_SSL_REJECT_UNAUTHORIZED=true cuando se configura explícitamente'
    );

    process.env.PG_SSL = 'false';
    assert(resolvePgSslConfig('postgresql://user:pass@localhost:5432/sigma') === false, 'PG_SSL=false desactiva SSL para Postgres local');
    delete process.env.PG_SSL;
    delete process.env.PG_SSL_REJECT_UNAUTHORIZED;

    process.env.DATABASE_URL = `${supabaseUrl}?pgbouncer=true&sslmode=require`;
    process.env.VERCEL = '1';
    assert(isPostgresConfigured() === true, 'isPostgresConfigured() es true con DATABASE_URL');
    const vercelPoolCfg = assertDatabaseConfigConfigured();
    assert(vercelPoolCfg.max === 5, 'En Vercel Serverless (VERCEL=1) el pool PostgreSQL limita max=5 conexiones por instancia');
    const pgClientCheck = new PgClient(vercelPoolCfg) as unknown as { connectionParameters?: { ssl?: { rejectUnauthorized?: boolean } } };
    assert(
      typeof pgClientCheck.connectionParameters?.ssl === 'object' &&
        pgClientCheck.connectionParameters?.ssl !== null &&
        pgClientCheck.connectionParameters.ssl.rejectUnauthorized === false,
      'pg Client conserva rejectUnauthorized=false en Supabase/Vercel aunque DATABASE_URL tenga ?sslmode=require sin PG_SSL_REJECT_UNAUTHORIZED'
    );

    process.env.DATABASE_URL = `${supabaseUrl}?ssl=true`;
    const pgClientSslParamCheck = new PgClient(assertDatabaseConfigConfigured()) as unknown as { connectionParameters?: { ssl?: { rejectUnauthorized?: boolean } } };
    assert(
      typeof pgClientSslParamCheck.connectionParameters?.ssl === 'object' &&
        pgClientSslParamCheck.connectionParameters?.ssl !== null &&
        pgClientSslParamCheck.connectionParameters.ssl.rejectUnauthorized === false,
      'pg Client conserva rejectUnauthorized=false aunque DATABASE_URL tenga ?ssl=true'
    );

    delete process.env.VERCEL;
    const stdPoolCfg = assertDatabaseConfigConfigured();
    assert(stdPoolCfg.max === 15, 'En servidor dedicado el pool PostgreSQL usa max=15 conexiones por defecto');

    // Verificar esquema Drizzle depurado (50 tablas activas limpias, 13 tablas obsoletas descartadas)
    assert(Boolean(dbSchema.systemUsers), 'Esquema Drizzle exporta tabla systemUsers (system_users)');
    assert(Boolean(dbSchema.categoriasFinancieras), 'Esquema Drizzle exporta tabla categoriasFinancieras (categorias_financieras)');
    assert(Boolean(dbSchema.movimientosFinancieros), 'Esquema Drizzle exporta tabla movimientosFinancieros (movimientos_financieros)');
    assert(Boolean(dbSchema.periodosContables), 'Esquema Drizzle exporta tabla periodosContables (periodos_contables)');
    const schemaRecord = dbSchema as Record<string, unknown>;
    assert(
      !schemaRecord.users &&
        !schemaRecord.appDocuments &&
        !schemaRecord.cuentasContables &&
        !schemaRecord.secuenciasContables &&
        !schemaRecord.asientosContables &&
        !schemaRecord.lineasAsiento &&
        !schemaRecord.idempotencyKeys &&
        !schemaRecord.ventasTemporales &&
        !schemaRecord.presupuestos &&
        !schemaRecord.activosFijos &&
        !schemaRecord.depreciacionesActivos &&
        !schemaRecord.tributos &&
        !schemaRecord.borradoresTributarios,
      'Esquema Drizzle eliminó las 13 tablas obsoletas/descartadas'
    );
    assert(
      ALL_ERP_TABLES.length === 51 &&
        OBSOLETE_ERP_TABLES.length === 13 &&
        OBSOLETE_ERP_TABLES.every(t => !(ALL_ERP_TABLES as readonly string[]).includes(t)),
      'initDb define exactamente 51 tablas activas y 13 tablas obsoletas a depurar sin solapamiento'
    );
    const uniqueIndexNames = new Set(BUSINESS_UNIQUE_INDEX_SPECS.map(s => s.name));
    assert(
      BUSINESS_UNIQUE_INDEX_SPECS.length === 18 &&
        uniqueIndexNames.size === 18 &&
        BUSINESS_UNIQUE_INDEX_SPECS.every(s => (ALL_ERP_TABLES as readonly string[]).includes(s.table)),
      'initDb define 18 índices únicos parciales anti-duplicados sobre tablas activas válidas'
    );

    // -----------------------------------------------------------------------
    // 2. PostgresUserRepository: persistencia y simulación de cold-start Vercel
    // -----------------------------------------------------------------------
    console.log('\n--- 2. PostgresUserRepository: CRUD, Auth y Cold-Start Multi-Instancia ---');

    const mockPool = new InMemoryPgMockPool();
    const repoContainerA = new PostgresUserRepository(mockPool);
    setUserRepository(repoContainerA);
    clearAllBruteForceState();

    await hydrateUserRepository(true);
    assert(hasAdminUser() === false, 'Base PostgreSQL nueva arranca con 0 usuarios (hasAdminUser === false)');

    const adminPass = 'SupaVercel#2026!Nica';
    const createdAdmin = upsertUser(
      {
        id: 'usr_admin_pg_1',
        username: 'adminpg',
        name: 'Administrador PostgreSQL',
        email: 'admin.pg@empresa.com.ni',
        role: 'ADMINISTRADOR',
        status: 'Activo',
        permissions: defaultServerPermissionsForRole('ADMINISTRADOR'),
        modulePermissions: defaultModulePermissionsForRole('ADMINISTRADOR'),
        functionPermissions: buildAllFunctionPermissions(true),
      },
      adminPass,
      '7391'
    );
    await flushUserRepositoryWrites();

    assert(
      mockPool.systemUsers.size === 1 && mockPool.systemUsers.has('usr_admin_pg_1'),
      'upsertUser() + flushUserRepositoryWrites() persiste atómicamente en system_users'
    );
    assert(createdAdmin.passwordHash.startsWith('$2'), 'Contraseña guardada en system_users usa hash bcrypt (nunca texto plano)');

    // Simular un SEGUNDO contenedor serverless frío (sin caché local) leyendo desde el mismo PostgreSQL
    const repoContainerB = new PostgresUserRepository(mockPool);
    setUserRepository(repoContainerB);
    await hydrateUserRepository(true);

    assert(hasAdminUser() === true, 'Segundo contenedor serverless frío hidrata al Administrador desde PostgreSQL');
    const authOk = authenticateUserCredentials('adminpg', adminPass, 'password', '192.0.2.5');
    assert(authOk !== null && authOk.id === 'usr_admin_pg_1', 'Login contra contenedor frío autentica correctamente con bcrypt');

    const loginTs = '2026-11-20T12:30:00.000Z';
    updateUserLastLogin('usr_admin_pg_1', loginTs);
    await flushUserRepositoryWrites();
    assert(
      mockPool.systemUsers.get('usr_admin_pg_1')?.last_login?.toISOString() === loginTs,
      'updateUserLastLogin() actualiza columna last_login en PostgreSQL'
    );

    // Crear segundo usuario (CONTADOR) con createUserStrict y verificar que la contraseña y PIN de admin NO cambian
    const adminHashBefore = mockPool.systemUsers.get('usr_admin_pg_1')?.password_hash;
    const adminPinHashBefore = mockPool.systemUsers.get('usr_admin_pg_1')?.pin_hash;

    const contador = createUserStrict(
      {
        id: 'usr_conta_pg_2',
        username: 'contadora',
        name: 'Contadora General',
        email: 'contadora@empresa.com.ni',
        role: 'CONTADOR',
        status: 'Activo',
      },
      'Contador#Nica2026!',
      '5824'
    );
    await flushUserRepositoryWrites();
    assert(mockPool.systemUsers.size === 2 && getUserByEmail('contadora@empresa.com.ni')?.id === contador.id, 'Segundo usuario creado y persistido en system_users');
    assert(
      mockPool.systemUsers.get('usr_admin_pg_1')?.password_hash === adminHashBefore &&
        mockPool.systemUsers.get('usr_admin_pg_1')?.pin_hash === adminPinHashBefore,
      'Crear nuevo usuario con createUserStrict() deja intactos password_hash y pin_hash del administrador'
    );

    // Editar perfil de contadora SIN enviar contraseña ni PIN preserva sus credenciales intactas
    const contaHashBefore = mockPool.systemUsers.get('usr_conta_pg_2')?.password_hash;
    const contaPinBefore = mockPool.systemUsers.get('usr_conta_pg_2')?.pin_hash;
    updateUserStrict('usr_conta_pg_2', { name: 'Contadora Principal' });
    await flushUserRepositoryWrites();
    assert(
      mockPool.systemUsers.get('usr_conta_pg_2')?.password_hash === contaHashBefore &&
        mockPool.systemUsers.get('usr_conta_pg_2')?.pin_hash === contaPinBefore,
      'updateUserStrict() sin password/pin preserva permanentemente las credenciales existentes del usuario'
    );

    // Validar política estricta de PIN fijo de 4 dígitos y unicidad global entre usuarios
    assert(validateSecurePin('1234').valid === false, 'validateSecurePin() rechaza secuencia trivial 1234');
    assert(validateSecurePin('0000').valid === false, 'validateSecurePin() rechaza dígitos repetidos 0000');
    assert(validateSecurePin('12345').valid === false, 'validateSecurePin() rechaza PIN distinto de 4 dígitos');
    assert(validateSecurePin('4829').valid === true, 'validateSecurePin() acepta PIN seguro de 4 dígitos');

    let threwPinDupOnCreate = false;
    try {
      createUserStrict(
        {
          username: 'vendedor_dup_pin',
          name: 'Vendedor PIN Repetido',
          email: 'vendedor.duppin@empresa.com.ni',
          role: 'CAJERO',
          status: 'Activo',
        },
        'Vendedor#Nica2026!',
        '7391' // PIN ya usado por adminpg
      );
    } catch (err) {
      threwPinDupOnCreate = err instanceof UserIntegrityConflictError && err.field === 'pin';
    }
    assert(
      threwPinDupOnCreate && mockPool.systemUsers.get('usr_admin_pg_1')?.pin_hash === adminPinHashBefore,
      'createUserStrict() rechaza PIN duplicado con UserIntegrityConflictError sin alterar al administrador'
    );

    let threwPinDupOnUpdate = false;
    try {
      updateUserStrict('usr_conta_pg_2', {}, undefined, '7391');
    } catch (err) {
      threwPinDupOnUpdate = err instanceof UserIntegrityConflictError && err.field === 'pin';
    }
    assert(
      threwPinDupOnUpdate && mockPool.systemUsers.get('usr_conta_pg_2')?.pin_hash === contaPinBefore,
      'updateUserStrict() rechaza asignar PIN ya perteneciente a otro usuario preservando ambos PINs'
    );

    assert(deleteUserById('usr_admin_pg_1') === false, 'No permite eliminar al último Administrador activo');
    assert(deleteUserById(contador.id) === true, 'Elimina usuario no-admin correctamente');
    await flushUserRepositoryWrites();
    assert(mockPool.systemUsers.size === 1, 'Eliminación se refleja en PostgreSQL tras flush');

    // -----------------------------------------------------------------------
    // 3. PostgresDocumentStore Directo en Tablas Relacionales (Fuente Única)
    // -----------------------------------------------------------------------
    console.log('\n--- 3. PostgresDocumentStore Directo en Tablas Individuales (Sin app_documents) ---');

    const docStore = new PostgresDocumentStore(mockPool);
    await docStore.setDoc('parametros_generales', 'config_principal', { nombreEmpresa: 'Empresa Nica S.A.', monedaPrincipal: 'NIO' }, true);
    await docStore.setDoc('parametros_generales', 'config_principal', { ruc: 'J0310000123456' }, true);
    const mergedParam = await docStore.getDoc('parametros_generales', 'config_principal');
    assert(
      mergedParam?.nombreEmpresa === 'Empresa Nica S.A.' && mergedParam?.ruc === 'J0310000123456',
      'PostgresDocumentStore.setDoc(..., merge=true) combina campos directamente en public.parametros_sistema'
    );
    assert(
      mockPool.appDocuments.size === 0 && mockPool.parametrosSistema.size === 1,
      'parametros_generales persiste SOLO en public.parametros_sistema y NO duplica en app_documents'
    );

    const log1 = await docStore.setDoc('logsAuditoria', 'log_1', {
      fecha: '2026-11-20T10:00:00.000Z',
      usuario: 'admin.pg@empresa.com.ni',
      accion: 'CREAR_VENTA',
      modulo: 'VENTAS',
      tabla: 'ventas',
      registroId: 'v_1',
      detalleJson: '{"total":1150}',
    }, false);
    const log2 = await docStore.setDoc('logsAuditoria', 'log_2', {
      fecha: '2026-11-20T10:05:00.000Z',
      usuario: 'admin.pg@empresa.com.ni',
      accion: 'CREAR_ASIENTO',
      modulo: 'CONTABILIDAD',
      tabla: 'asientos',
      registroId: 'as_1',
      detalleJson: '{"debe":1150}',
    }, false);

    const expectedHash1 = crypto
      .createHash('sha256')
      .update(`GENESIS_SIGMA_ERP_AUDIT_TRAIL|log_1|2026-11-20T10:00:00.000Z|admin.pg@empresa.com.ni|CREAR_VENTA|VENTAS|ventas|v_1|{"total":1150}`)
      .digest('hex');
    assert(log1.prevHash === 'GENESIS_SIGMA_ERP_AUDIT_TRAIL' && log1.hash === expectedHash1, 'Primer log en PostgreSQL calcula hash SHA-256 desde génesis en public.logs_auditoria');
    assert(log2.prevHash === log1.hash && typeof log2.hash === 'string' && log2.hash.length === 64, 'Segundo log en PostgreSQL encadena prevHash al hash del log anterior desde public.logs_auditoria');
    assert(mockPool.logsAuditoria.length === 2 && mockPool.appDocuments.size === 0, 'logsAuditoria escribe directamente en public.logs_auditoria sin duplicar en app_documents');

    await docStore.deleteDoc('parametros_generales', 'config_principal');
    assert((await docStore.getDoc('parametros_generales', 'config_principal')) === null, 'deleteDoc() elimina documento directamente de public.parametros_sistema');

    // Prueba de Fuente Única de Verdad en public.clientes (edición y borrado directo en Supabase)
    mockPool.clientes.push({
      id: 1,
      source_id: null,
      codigo: null,
      ruc_dni: '2222222222',
      razon_social: 'Consumidor Final',
      nombre_comercial: null,
      email: null,
      telefono: null,
      direccion: 'Ventas de Mostrador',
      ciudad: null,
      tipo_cuenta: 'Contado',
      limite_credito: 0,
      saldo_cxc: 0,
      notas: null,
      estado: 'ACTIVO',
      extra_json: null,
    });
    await docStore.setDoc('clientes', 'cli_jairo', {
      code: 'CLI-004',
      name: 'JAIRO FAJARDO',
      razonSocial: 'JAIRO FAJARDO',
      ruc: 'CF-256500',
      phone: '87566223',
      address: 'JALAPA',
      tipoCuenta: 'Contado',
      persona: 'Natural',
    }, false);
    await docStore.setDoc('clientes', 'cli_jose', {
      code: 'CLI-002',
      name: 'JOSE DAVID',
      razonSocial: 'JOSE DAVID',
      ruc: 'CF-731238',
      phone: '87136508',
      address: 'SECTOR 9',
    }, false);
    assert(mockPool.appDocuments.size === 0 && mockPool.clientes.length === 3, 'clientes persiste SOLO en public.clientes (0 filas en app_documents)');

    // Simular borrado directo de JOSE DAVID en Supabase Table Editor y edición directa del teléfono de JAIRO
    mockPool.clientes = mockPool.clientes.filter(c => c.source_id !== 'cli_jose');
    const jairoRow = mockPool.clientes.find(c => c.source_id === 'cli_jairo');
    jairoRow.telefono = '88889999';
    jairoRow.razon_social = 'JAIRO FAJARDO EDITADO';

    const clientsAfterDirectDbChange = await docStore.getCollection('clientes');
    assert(
      clientsAfterDirectDbChange.length === 2 &&
        !clientsAfterDirectDbChange.some(c => c.id === 'cli_jose'),
      'Borrar una fila directamente en public.clientes la elimina de inmediato de getCollection("clientes")'
    );
    const jairoHydrated = clientsAfterDirectDbChange.find(c => c.id === 'cli_jairo');
    assert(
      jairoHydrated?.phone === '88889999' &&
        jairoHydrated?.name === 'JAIRO FAJARDO EDITADO' &&
        jairoHydrated?.persona === 'Natural',
      'Editar columnas directamente en Supabase prevalece sobre extra_json y conserva metadatos extendidos'
    );
    const cfHydrated = clientsAfterDirectDbChange.find(c => c.ruc === '2222222222');
    assert(
      cfHydrated?.id === 'cli-generic' && cfHydrated?.address === 'Ventas de Mostrador',
      'Fila sembrada en Supabase sin source_id (Consumidor Final) se hidrata correctamente como cli-generic sin duplicarse'
    );

    // Libro de Operaciones: categorias_financieras y movimientos_financieros directos en PostgreSQL
    await docStore.setDoc('categorias_financieras', 'cat_ing_ventas', {
      nombre: 'Ventas de Contado',
      tipo: 'INGRESO',
      descripcion: 'Ingresos por ventas directas',
      esSistema: true,
      activa: true,
    }, false);
    await docStore.setDoc('movimientos_financieros', 'mov_op_1', {
      numero: 'MOV-2026-00001',
      fecha: '2026-12-03',
      periodo: '2026-12',
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_ventas',
      categoriaNombre: 'Ventas de Contado',
      concepto: 'Venta POS Factura F-0001',
      monto: 2500,
      moneda: 'NIO',
      medioPago: 'CAJA',
      moduloOrigen: 'VENTAS',
      referenciaId: 'inv_1',
      estado: 'ACTIVO',
      usuario: 'adminpg',
      esTrasladoInterno: false,
      partidas: [
        { rubro: 'CAJA', debe: 2500, haber: 0 },
        { rubro: 'VENTAS', debe: 0, haber: 2500 },
      ],
    }, false);
    const catsFromDb = await docStore.getCollection('categorias_financieras');
    const movsFromDb = await docStore.getCollection('movimientos_financieros');
    assert(
      catsFromDb.length === 1 &&
        movsFromDb.length === 1 &&
        movsFromDb[0]?.concepto === 'Venta POS Factura F-0001' &&
        movsFromDb[0]?.monto === 2500 &&
        Array.isArray(movsFromDb[0]?.partidas) &&
        movsFromDb[0]?.partidas.length === 2 &&
        movsFromDb[0]?.esTrasladoInterno === false &&
        mockPool.appDocuments.size === 0,
      'Libro de Operaciones persiste categorias_financieras y movimientos_financieros (con partidas_json y es_traslado_interno) directo en sus tablas (0 filas en app_documents)'
    );

    // Validación anti-duplicados por clave de negocio (clientes por RUC real y movimientos por modulo_origen + referencia_id)
    await docStore.setDoc('clientes', 'cli_ruc_dup_retry', {
      code: 'CLI-004',
      name: 'JAIRO FAJARDO ACTUALIZADO',
      razonSocial: 'JAIRO FAJARDO ACTUALIZADO',
      ruc: 'cf-256500', // Mismo RUC con distinta capitalización y distinto source_id
      phone: '89990000',
      address: 'JALAPA CENTRO',
    }, false);
    const clientsAfterDedup = await docStore.getCollection('clientes');
    assert(
      clientsAfterDedup.length === 2 &&
        clientsAfterDedup.some(c => c.phone === '89990000' && c.name === 'JAIRO FAJARDO ACTUALIZADO'),
      'Re-enviar un cliente con el mismo RUC real bajo otro source_id actualiza el registro existente sin duplicar filas'
    );

    await docStore.setDoc('movimientos_financieros', 'mov_op_retry_dup', {
      numero: 'MOV-2026-00001',
      fecha: '2026-12-03',
      periodo: '2026-12',
      tipo: 'INGRESO',
      categoriaId: 'cat_ing_ventas',
      categoriaNombre: 'Ventas de Contado',
      concepto: 'Venta POS Factura F-0001 (Reintento)',
      monto: 2600,
      moneda: 'NIO',
      medioPago: 'CAJA',
      moduloOrigen: 'VENTAS',
      referenciaId: 'inv_1',
      estado: 'ACTIVO',
      usuario: 'adminpg',
    }, false);
    const movsAfterDedup = await docStore.getCollection('movimientos_financieros');
    assert(
      movsAfterDedup.length === 1 &&
        movsAfterDedup[0]?.monto === 2600 &&
        movsAfterDedup[0]?.concepto === 'Venta POS Factura F-0001 (Reintento)',
      'Re-enviar un movimiento activo con el mismo (modulo_origen, referencia_id) actualiza en sitio sin duplicar en el Libro de Operaciones'
    );

    // Regresión: Compras hidratadas directamente desde public.compras con extra_json = NULL
    mockPool.compras.push(
      {
        id: 101,
        source_id: 'pur_pg_1',
        numero_factura: 'COM-2026-0001',
        numero_orden: 'OC-0001',
        proveedor_id: 7,
        proveedor_nombre: 'Distribuidora Central S.A.',
        proveedor_ruc: 'J0310000999999',
        bodega: 'Bodega Principal',
        fecha: '2026-12-01T10:00:00.000Z',
        fecha_vencimiento: '2026-12-31T00:00:00.000Z',
        subtotal: 1000,
        igv: 150,
        descuento_total: 25,
        total_retenciones: 0,
        total: 1125,
        neto_a_pagar: 1125,
        estado_pago: 'PENDIENTE',
        metodo_pago: 'Crédito',
        notas: 'Factura directa de PostgreSQL',
        extra_json: null,
      },
      {
        id: 102,
        source_id: 'pur_pg_2',
        numero_factura: 'COM-2026-0002',
        numero_orden: null,
        proveedor_id: null,
        proveedor_nombre: 'Ferretería Norte',
        proveedor_ruc: null,
        bodega: 'Bodega Principal',
        fecha: '2026-12-02T14:00:00.000Z',
        fecha_vencimiento: null,
        subtotal: 500,
        igv: 0,
        descuento_total: 0,
        total_retenciones: 0,
        total: 500,
        neto_a_pagar: 500,
        estado_pago: 'PAGADO',
        metodo_pago: 'Efectivo',
        notas: null,
        extra_json: null,
      }
    );
    mockPool.detalleCompras.push({
      id: 1,
      compra_id: 101,
      producto_id: 55,
      producto_codigo: 'SKU-55',
      producto_nombre: 'Cemento Gris 42.5kg',
      unidad: 'BOLSA',
      cantidad: 10,
      precio_unitario: 100,
      subtotal: 1000,
    });

    const hydratedPurchases = await docStore.getCollection('compras');
    assert(hydratedPurchases.length === 2, 'getCollection("compras") hidrata todas las filas de public.compras');
    const pur1 = hydratedPurchases.find(p => p.id === 'pur_pg_1');
    const pur2 = hydratedPurchases.find(p => p.id === 'pur_pg_2');
    assert(
      pur1?.number === 'COM-2026-0001' &&
        pur1?.paymentStatus === 'pendiente' &&
        pur1?.supplier?.name === 'Distribuidora Central S.A.' &&
        pur1?.discountTotal === 25 &&
        Boolean(pur1?.expirationDate) &&
        Array.isArray(pur1?.items) &&
        pur1.items.length === 1 &&
        pur1.items[0].code === 'SKU-55' &&
        Array.isArray(pur1?.payments),
      'Compra con extra_json=NULL se hidrata con number, paymentStatus="pendiente", supplier, items de detalle_compras y payments'
    );
    assert(
      pur2?.number === 'COM-2026-0002' &&
        pur2?.paymentStatus === 'pagado' &&
        typeof pur2?.supplier?.ruc === 'string',
      'Compra pagada con extra_json=NULL se hidrata con number y paymentStatus="pagado" sin campos undefined'
    );

    // Regresión crítica (Vercel + Supabase): Venta a crédito de C$ 1,000 con abono CxC de C$ 500
    // NO debe duplicar amountPaid ni marcar la deuda como cancelada ni generar Prima Inicial fantasma
    const creditInvoiceId = 'inv-cred-1000';
    const creditInvoiceWithPartialAbono = {
      id: creditInvoiceId,
      number: 'FAC-00001',
      invoiceNumber: 'FAC-00001',
      date: '2026-12-04T12:00:00.000Z',
      expirationDate: '2027-01-03T12:00:00.000Z',
      client: { id: 'cli-jose', name: 'Jose David', ruc: '489-150203-1000T', phone: '', email: '', address: '' },
      items: [{ productId: 'p-cem', code: 'CEM-01', name: 'CEMENTO', unit: 'BOLSA', quantity: 2, price: 500, discountPercent: 0, subtotal: 1000 }],
      subtotal: 1000,
      taxTotal: 0,
      discountTotal: 0,
      total: 1000,
      amountPaid: 0, // Sin prima inicial
      paymentTerm: 'Crédito' as const,
      paymentStatus: 'pendiente' as const,
      status: 'completada' as const,
      paymentMethod: 'Efectivo',
      documentType: 'factura' as const,
      sellerName: 'LUIS MARIO',
      payments: [
        {
          id: 'pay-banpro-500',
          date: '2026-12-05T10:00:00.000Z',
          amount: 500,
          type: 'abono' as const,
          paymentMethod: 'Transferencia',
          reference: '001',
          notes: 'Abono parcial',
          bankAccountCodigo: 'cta-banpro-1',
          bankAccountName: 'Banpro — 360-362-20 (NIO)',
        },
      ],
    };

    await docStore.setDoc('ventas', creditInvoiceId, creditInvoiceWithPartialAbono, false);
    const hydratedCredit = await docStore.getDoc('ventas', creditInvoiceId);
    const cxcRow = mockPool.cuentasPorCobrar.find(r => r.source_id === `cxc_venta_${creditInvoiceId}`);
    const hydratedNetPaid =
      Number(hydratedCredit?.amountPaid || 0) +
      (hydratedCredit?.payments || []).reduce((s: number, p: any) => s + Number(p?.amount || 0), 0);
    const hydratedSaldo = Number(((hydratedCredit?.total || 0) - hydratedNetPaid).toFixed(2));

    assert(
      hydratedCredit?.amountPaid === 0 &&
        Array.isArray(hydratedCredit?.payments) &&
        hydratedCredit.payments.length === 1 &&
        hydratedCredit.payments[0].amount === 500 &&
        hydratedNetPaid === 500 &&
        hydratedSaldo === 500,
      'Venta a crédito C$ 1,000 + abono CxC C$ 500 hidrata con amountPaid=0, abonado=500 y saldo=500 (sin duplicar a 1,000)'
    );
    assert(
      cxcRow &&
        Number(cxcRow.monto_total) === 1000 &&
        Number(cxcRow.monto_pagado) === 500 &&
        Number(cxcRow.saldo_pendiente) === 500 &&
        cxcRow.estado === 'PARCIAL',
      'cuentas_por_cobrar guarda monto_pagado=500, saldo_pendiente=500 y estado="PARCIAL"'
    );

    // Verificar que Contabilidad NO crea asiento "(Prima Inicial)" y sí revierte uno fantasma si existía
    accountingEngine.clearAllData();
    accountingEngine.autoAccountReceivablePayment(hydratedCredit, hydratedCredit.payments[0]);
    accountingEngine.autoAccountInvoice(hydratedCredit);
    const movsAfterCreditHydration = accountingEngine.getMovimientos({ incluirAnulados: false });
    assert(
      movsAfterCreditHydration.length === 1 &&
        movsAfterCreditHydration[0].moduloOrigen === 'CXC' &&
        movsAfterCreditHydration[0].monto === 500,
      'Contabilidad registra SOLO el cobro CXC de C$ 500 y NO genera ingreso duplicado de Prima Inicial en VENTAS'
    );

    // Regresión: Venta a crédito CON prima inicial (C$ 200) + abono CxC (C$ 300) -> total pagado C$ 500, saldo C$ 500
    const creditWithPrimaId = 'inv-cred-prima-1000';
    await docStore.setDoc('ventas', creditWithPrimaId, {
      ...creditInvoiceWithPartialAbono,
      id: creditWithPrimaId,
      number: 'FAC-00002',
      invoiceNumber: 'FAC-00002',
      amountPaid: 200,
      payments: [
        {
          id: 'pay-banpro-300',
          date: '2026-12-05T11:00:00.000Z',
          amount: 300,
          type: 'abono',
          paymentMethod: 'Transferencia',
          reference: '002',
        },
      ],
    }, false);
    const hydratedWithPrima = await docStore.getDoc('ventas', creditWithPrimaId);
    const cxcRowPrima = mockPool.cuentasPorCobrar.find(r => r.source_id === `cxc_venta_${creditWithPrimaId}`);
    assert(
      hydratedWithPrima?.amountPaid === 200 &&
        hydratedWithPrima?.payments?.length === 1 &&
        hydratedWithPrima.payments[0].amount === 300 &&
        Number(cxcRowPrima?.monto_pagado) === 500 &&
        Number(cxcRowPrima?.saldo_pendiente) === 500 &&
        cxcRowPrima?.estado === 'PARCIAL',
      'Venta a crédito con prima inicial C$ 200 + abono CxC C$ 300 hidrata amountPaid=200 y acumula CxC en 500 pagado / 500 pendiente'
    );

    // -----------------------------------------------------------------------
    // 4. Modo Vercel Serverless (createApp({ serverless: true }))
    // -----------------------------------------------------------------------
    console.log('\n--- 4. Adaptador Serverless Express para Vercel ---');

    delete process.env.DATABASE_URL;
    delete process.env.SQL_HOST;
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    process.env.SETUP_TOKEN = crypto.randomBytes(24).toString('hex');

    const serverlessApp = await createApp({ serverless: true });
    const testServer = http.createServer(serverlessApp);
    await new Promise<void>(resolve => testServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = testServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      const healthBody = await healthRes.json();
      assert(
        healthRes.status === 200 && healthBody?.serverless === true && healthBody?.postgresConfigured === false,
        'createApp({ serverless: true }) responde /api/health con metadatos exactos de modo serverless'
      );
      assert(
        /no-store/i.test(String(healthRes.headers.get('cache-control') || '')),
        'Las rutas /api/* incluyen Cache-Control: no-store para garantizar lecturas frescas desde Supabase en Vercel'
      );

      const setupWithoutDbRes = await fetch(`http://127.0.0.1:${port}/api/auth/setup-status`);
      const setupWithoutDbBody = await setupWithoutDbRes.json();
      assert(
        setupWithoutDbRes.status === 503 && /DATABASE_URL/i.test(String(setupWithoutDbBody?.error || '')),
        'En Vercel Serverless sin DATABASE_URL, las rutas /api/* responden 503 claro en lugar de fallar silenciosamente'
      );
    } finally {
      testServer.closeAllConnections?.();
      await new Promise<void>(resolve => testServer.close(() => resolve()));
    }
  } finally {
    setUserRepository(originalRepo);
    clearAllBruteForceState();
    Object.entries(savedEnv).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }

  console.log('\n===================================================================');
  console.log(`  FASE 2 RESULTADO: ${passed} PASARON, ${failed} FALLARON`);
  console.log('===================================================================');

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Error fatal en suite de Fase 2:', err);
  process.exit(1);
});
