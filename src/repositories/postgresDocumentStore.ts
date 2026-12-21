import crypto from 'crypto';
import type { PgPoolLike } from './postgresUserRepository';
import {
  isRelationalCollection,
  readRelationalCollection,
  readRelationalDoc,
  readRelationalProductByCode,
  writeRelationalDoc,
  deleteRelationalDoc,
  clearRelationalCollection,
  getLatestAuditHashFromRelationalTable,
} from './postgresRelationalStore';

/**
 * Almacén de Persistencia Relacional Directa sobre PostgreSQL / Supabase.
 *
 * Arquitectura Fuente Única de Verdad (100% Tablas Individuales):
 * - Cada módulo del ERP lee, inserta, actualiza y elimina DIRECTAMENTE en su
 *   propia tabla relacional individual (`movimientos_financieros`, `categorias_financieras`,
 *   `periodos_contables`, `clientes`, `proveedores`, `productos`, `ventas`, `compras`,
 *   `gastos`, `cajas`, `cuentas_bancarias`, `logs_auditoria`, `parametros_sistema`, etc.).
 * - Cualquier edición, inserción o eliminación realizada directamente en Supabase
 *   se refleja de inmediato en el ERP.
 * - Ya no se utiliza la tabla genérica `app_documents`.
 */
export class PostgresDocumentStore {
  private readonly pool: PgPoolLike;

  constructor(pool: PgPoolLike) {
    this.pool = pool;
  }

  async getCollection(collection: string): Promise<any[]> {
    if (isRelationalCollection(collection)) {
      return await readRelationalCollection(this.pool, collection);
    }
    return [];
  }

  async getDoc(collection: string, docId: string): Promise<any | null> {
    if (isRelationalCollection(collection)) {
      return await readRelationalDoc(this.pool, collection, docId);
    }
    return null;
  }

  async setDoc(collection: string, docId: string, data: Record<string, any>, merge = true): Promise<any> {
    const recordToSave: Record<string, any> = { ...data };

    // Garantizar encadenamiento criptográfico SHA-256 en logs de auditoría directamente desde public.logs_auditoria
    if ((collection === 'logsAuditoria' || collection === 'auditoria') && !recordToSave.hash) {
      const prevHash = await getLatestAuditHashFromRelationalTable(this.pool);
      const fecha = recordToSave.fecha || new Date().toISOString();
      recordToSave.fecha = fecha;
      const rawPayload = `${prevHash}|${docId}|${fecha}|${recordToSave.usuario || ''}|${recordToSave.accion || ''}|${recordToSave.modulo || ''}|${recordToSave.tabla || ''}|${recordToSave.registroId || ''}|${recordToSave.detalleJson || ''}`;
      recordToSave.prevHash = prevHash;
      recordToSave.hash = crypto.createHash('sha256').update(rawPayload).digest('hex');
    }

    let finalDoc: Record<string, any>;
    if (merge) {
      let existing = await this.getDoc(collection, docId);
      if (!existing && (collection === 'productos' || collection === 'items')) {
        const lookupCode = String(recordToSave.code ?? recordToSave.codigo ?? '').trim();
        if (lookupCode) {
          existing = await readRelationalProductByCode(this.pool, lookupCode);
        }
      }
      finalDoc = existing ? { ...existing, ...recordToSave, id: docId } : { ...recordToSave, id: docId };
      if (
        (collection === 'productos' || collection === 'items') &&
        recordToSave.stock !== undefined &&
        recordToSave.productStatus === undefined
      ) {
        const prevStatus = String(existing?.productStatus || '').trim().toLowerCase();
        if (prevStatus !== 'archivado' && prevStatus !== 'borrador') {
          const nextStockVal = Number(finalDoc.stock ?? finalDoc.stockActual ?? 0);
          finalDoc.productStatus = Number.isFinite(nextStockVal) && nextStockVal <= 0 ? 'agotado' : 'activo';
        }
      }
    } else {
      finalDoc = { ...recordToSave, id: docId };
    }

    if (isRelationalCollection(collection)) {
      await writeRelationalDoc(this.pool, collection, docId, finalDoc);
      return finalDoc;
    }

    return finalDoc;
  }

  async deleteDoc(collection: string, docId: string): Promise<void> {
    if (isRelationalCollection(collection)) {
      await deleteRelationalDoc(this.pool, collection, docId);
    }
  }

  async clearCollection(collection: string): Promise<void> {
    if (isRelationalCollection(collection)) {
      await clearRelationalCollection(this.pool, collection);
    }
  }
}
