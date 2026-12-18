import { generateSqlScript } from '../lib/sqliteExport';
import { sha256Hex } from '../lib/crypto';
import { authHeaders, hasActiveSession } from '../utils/safeFetch';

export interface LocalAutoBackupConfig {
  autoDownloadDuoEnabled: boolean; // Descarga automática de JSON + SQL a la PC del usuario
  frecuencia: 'diario_12am' | 'al_abrir' | 'cada_cambio';
  ultimoRespaldoDescargado: string | null;
  notificarEnPantalla: boolean;
}

const STORAGE_KEY_CONFIG = 'erp_auto_backup_local_config_v2';
const STORAGE_KEY_LAST_EXEC = 'erp_auto_backup_last_run_date';
const SENSITIVE_EXPORT_KEYS = new Set(['password', 'passwordHash', 'salt', 'pin', 'pinHash', 'pinSalt']);

function sanitizeExportTables(tablas: Record<string, any[]>): Record<string, any[]> {
  const sanitized: Record<string, any[]> = {};
  for (const [col, rows] of Object.entries(tablas || {})) {
    if (col === 'usuarios' || col === 'users') continue;
    if (!Array.isArray(rows)) continue;
    sanitized[col] = rows.map((row) => {
      if (!row || typeof row !== 'object') return row;
      const copy: Record<string, any> = {};
      for (const [k, v] of Object.entries(row)) {
        if (SENSITIVE_EXPORT_KEYS.has(k)) continue;
        copy[k] = v;
      }
      return copy;
    });
  }
  return sanitized;
}

class LocalAutoBackupService {
  private config: LocalAutoBackupConfig;
  private listeners: Set<(cfg: LocalAutoBackupConfig) => void> = new Set();
  private notificationListeners: Set<(msg: { title: string; desc: string; fecha: string }) => void> = new Set();

  constructor() {
    this.config = this.loadConfig();
  }

  private loadConfig(): LocalAutoBackupConfig {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return {
        autoDownloadDuoEnabled: false,
        frecuencia: 'diario_12am',
        ultimoRespaldoDescargado: null,
        notificarEnPantalla: false
      };
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CONFIG);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...parsed,
          autoDownloadDuoEnabled: false,
          notificarEnPantalla: false
        };
      }
    } catch {}

    let lastExec: string | null = null;
    try {
      lastExec = localStorage.getItem(STORAGE_KEY_LAST_EXEC) || null;
    } catch {}

    return {
      autoDownloadDuoEnabled: false,
      frecuencia: 'diario_12am',
      ultimoRespaldoDescargado: lastExec,
      notificarEnPantalla: false
    };
  }

  public getConfig(): LocalAutoBackupConfig {
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<LocalAutoBackupConfig>): void {
    this.config = { ...this.config, ...newConfig };
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(this.config));
      } catch {}
    }
    this.listeners.forEach(fn => fn(this.config));
  }

  public subscribeConfig(listener: (cfg: LocalAutoBackupConfig) => void): () => void {
    this.listeners.add(listener);
    listener(this.getConfig());
    return () => this.listeners.delete(listener);
  }

  public onNotification(listener: (msg: { title: string; desc: string; fecha: string }) => void): () => void {
    this.notificationListeners.add(listener);
    return () => this.notificationListeners.delete(listener);
  }

  /**
   * Descarga instantánea en Dúo: JSON (sellado con SHA-256) y SQL simultáneamente a la PC del usuario
   */
  public async downloadDuoBackup(customTablas?: Record<string, any[]>): Promise<{ success: boolean; files: string[] }> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { success: false, files: [] };
    }
    try {
      let rawTablas = customTablas;
      if (!rawTablas) {
        const res = await fetch('/api/respaldos/exportar', {
          credentials: 'same-origin',
          headers: authHeaders()
        });
        if (!res.ok) {
          return { success: false, files: [] };
        }
        const data = await res.json();
        rawTablas = data.tablas || {};
      }

      const tablas = sanitizeExportTables(rawTablas || {});
      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');
      const baseFilename = `RESPALDO_ERP_LOCAL_${dateStr}_${timeStr}`;

      const integridadSha256 = sha256Hex(JSON.stringify(tablas));

      // 1. Archivo JSON sellado con digest criptográfico SHA-256
      const jsonPayload = {
        sistema: 'ERP Contable & Facturación Profesional',
        tipoRespaldo: 'RESPALDO_LOCAL_AUTOMATICO_DUO',
        fechaGeneracion: now.toISOString(),
        integridadSha256,
        metadatos: {
          generadoEn: 'Cliente Autenticado Web/Electron',
          formato: 'JSON Estructurado + SQL Relacional',
          totalTablas: Object.keys(tablas).length,
          totalRegistros: Object.values(tablas).reduce((acc: number, cur: any) => acc + (Array.isArray(cur) ? cur.length : 0), 0)
        },
        tablas
      };

      const jsonBlob = new Blob([JSON.stringify(jsonPayload, null, 2)], { type: 'application/json' });
      const jsonUrl = URL.createObjectURL(jsonBlob);
      const jsonFilename = `${baseFilename}.json`;

      const aJson = document.createElement('a');
      aJson.href = jsonUrl;
      aJson.download = jsonFilename;
      document.body.appendChild(aJson);
      aJson.click();
      document.body.removeChild(aJson);
      setTimeout(() => URL.revokeObjectURL(jsonUrl), 1000);

      // 2. Archivo SQL Relacional
      const sqlText = `-- Integridad SHA-256: ${integridadSha256}\n${generateSqlScript(tablas)}`;
      const sqlBlob = new Blob([sqlText], { type: 'text/plain;charset=utf-8' });
      const sqlUrl = URL.createObjectURL(sqlBlob);
      const sqlFilename = `${baseFilename}.sql`;

      const aSql = document.createElement('a');
      aSql.href = sqlUrl;
      aSql.download = sqlFilename;
      document.body.appendChild(aSql);
      aSql.click();
      document.body.removeChild(aSql);
      setTimeout(() => URL.revokeObjectURL(sqlUrl), 1000);

      // Actualizar registro de ejecución
      const todayStr = now.toISOString().split('T')[0];
      this.updateConfig({ ultimoRespaldoDescargado: now.toISOString() });
      try {
        localStorage.setItem(STORAGE_KEY_LAST_EXEC, todayStr);
      } catch {}

      return { success: true, files: [jsonFilename, sqlFilename] };
    } catch (e: any) {
      console.error('Error al generar respaldo local en Dúo:', e);
      return { success: false, files: [] };
    }
  }

  /**
   * Verifica al iniciar el día o la sesión autenticada si corresponde ejecutar la descarga automática a la PC
   */
  public async checkDailyAutoDownload(force = false): Promise<boolean> {
    if (!force) return false;
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
    if (!hasActiveSession()) return false;

    const todayStr = new Date().toISOString().split('T')[0];

    const res = await this.downloadDuoBackup();
    if (res.success) {
      const now = new Date();
      this.notificationListeners.forEach(fn => {
        fn({
          title: 'Respaldo Local Automático Guardado',
          desc: `Se han descargado a tu computadora los archivos de respaldo en JSON y SQL (${todayStr}). Tus datos están 100% seguros.`,
          fecha: now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        });
      });
      return true;
    }

    return false;
  }
}

export const localAutoBackupEngine = new LocalAutoBackupService();
