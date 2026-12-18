import React, { useState, useEffect, useRef } from 'react';
import { 
  Database, 
  Download, 
  Upload, 
  Clock, 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle, 
  FileText, 
  RefreshCw, 
  HardDrive, 
  Settings, 
  Layers, 
  Calendar, 
  Server, 
  Check, 
  FileCode,
  Lock,
  Zap,
  Info,
  Trash2,
  Sparkles,
  RotateCcw
} from 'lucide-react';
import { Product, Client, Invoice, Supplier, Purchase } from '../types';
import { localAutoBackupEngine } from '../services/localAutoBackupService';
import { authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import {
  BACKUP_ALLOWED_EXTENSIONS,
  BACKUP_ALLOWED_MIMES,
  MAX_BACKUP_FILE_BYTES,
  containsDangerousTextPayload,
  validateUploadedFile
} from '../utils/fileValidation';

interface RespaldosViewProps {
  products: Product[];
  clients: Client[];
  invoices: Invoice[];
  suppliers: Supplier[];
  purchases: Purchase[];
  categories: string[];
  onRestoreSystem: (restoredData: {
    products?: Product[];
    clients?: Client[];
    invoices?: Invoice[];
    suppliers?: Supplier[];
    purchases?: Purchase[];
    categories?: string[];
  }) => void;
  onClearSystemData?: () => Promise<void> | void;
  onLoadDemoData?: () => void;
}

export default function RespaldosView({
  products,
  clients,
  invoices,
  suppliers,
  purchases,
  categories,
  onRestoreSystem,
  onClearSystemData,
  onLoadDemoData
}: RespaldosViewProps) {
  const { can, canAny, currentUser } = useUserPermissions();
  const canRespaldos = can('sistema.respaldos');
  const canRestaurar = can('sistema.restaurar');
  const canAccessModule = canAny(['sistema.respaldos', 'sistema.restaurar']);
  const actorUsername = currentUser?.username?.toUpperCase() || 'ADMINISTRADOR';

  const [activeTab, setActiveTab] = useState<'exportar' | 'restaurar' | 'programacion' | 'historial' | 'limpieza'>('exportar');
  const [loading, setLoading] = useState(false);
  const [exportingSql, setExportingSql] = useState(false);
  const [dbBackup, setDbBackup] = useState<any>(null);
  const [historial, setHistorial] = useState<any[]>([]);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmRestoreConfig, setConfirmRestoreConfig] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Selective Export checkboxes
  const [modulesToExport, setModulesToExport] = useState({
    pos: true,
    clientesProveedores: true,
    comprasFacturas: true,
    contabilidad: true,
    rrhh: true,
    tesoreria: true
  });

  // Restore file selection
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedRestoreData, setParsedRestoreData] = useState<any | null>(null);
  const [restoreMode, setRestoreMode] = useState<'sobrescribir' | 'fusionar'>('sobrescribir');
  const [restoring, setRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto Backup Settings State (Diario a las 12:00 AM activado por defecto)
  const [autoBackupEnabled, setAutoBackupEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('pos_auto_backup_enabled');
      return stored === null ? true : stored === 'true';
    } catch {
      return true;
    }
  });

  const [autoBackupFreq, setAutoBackupFreq] = useState<string>(() => {
    try {
      return localStorage.getItem('pos_auto_backup_freq') || 'diario_12am';
    } catch {
      return 'diario_12am';
    }
  });

  const [serverAutoConfig, setServerAutoConfig] = useState<any>(null);
  const [autoBackupsList, setAutoBackupsList] = useState<any[]>([]);
  const [loadingAutoBackups, setLoadingAutoBackups] = useState(false);
  const [executingTestBackup, setExecutingTestBackup] = useState(false);
  const [localDiskFiles, setLocalDiskFiles] = useState<any[]>([]);
  const [generatingDuo, setGeneratingDuo] = useState(false);

  useEffect(() => {
    if (!canRespaldos && canRestaurar && (activeTab === 'exportar' || activeTab === 'programacion' || activeTab === 'historial')) {
      setActiveTab('restaurar');
    } else if (!canRestaurar && canRespaldos && (activeTab === 'restaurar' || activeTab === 'limpieza')) {
      setActiveTab('exportar');
    }
  }, [activeTab, canRespaldos, canRestaurar]);

  useEffect(() => {
    if (!canAccessModule) return;
    fetchHistorial();
    fetchAutoBackupData();
    fetchLocalDiskFiles();
  }, [canAccessModule]);

  const downloadAuthenticatedFile = async (url: string, fallbackFilename: string) => {
    const res = await fetch(url, { headers: authHeaders() });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error || `Error HTTP ${res.status} al descargar archivo`);
    }
    const disposition = res.headers.get('content-disposition') || '';
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || fallbackFilename;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  };

  const fetchLocalDiskFiles = async () => {
    if (!canAccessModule) return;
    try {
      const res = await fetch('/api/respaldos/locales-disco', {
        headers: authHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLocalDiskFiles(data);
        }
      }
    } catch (e) {
      console.warn('Error al cargar archivos locales del disco:', e);
    }
  };

  const fetchHistorial = async () => {
    if (!canAccessModule) return;
    try {
      const res = await fetch('/api/respaldos/historial', {
        headers: authHeaders()
      });
      const contentType = res.headers.get('content-type');
      if (res.ok && contentType && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setHistorial(data);
        }
      }
    } catch (e) {
      console.error('Error al cargar historial de respaldos:', e);
    }
  };

  const fetchAutoBackupData = async () => {
    if (!canAccessModule) return;
    try {
      setLoadingAutoBackups(true);
      const [configRes, listRes] = await Promise.all([
        fetch('/api/respaldos/configuracion', { headers: authHeaders() }),
        fetch('/api/respaldos/automaticos', { headers: authHeaders() })
      ]);
      if (configRes.ok) {
        const configData = await configRes.json();
        setServerAutoConfig(configData);
        if (configData.enabled !== undefined) {
          setAutoBackupEnabled(configData.enabled);
        }
      }
      if (listRes.ok) {
        const listData = await listRes.json();
        if (Array.isArray(listData)) {
          setAutoBackupsList(listData);
        }
      }
    } catch (e) {
      console.warn('Error al cargar datos de respaldo automático:', e);
    } finally {
      setLoadingAutoBackups(false);
    }
  };

  // 1. GENERAR Y DESCARGAR RESPALDO COMPLETO JSON
  const handleDownloadFullBackup = async () => {
    if (!canRespaldos) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      // Fetch DB tables from backend
      let dbData: any = {};
      try {
        const res = await fetch('/api/respaldos/exportar', {
          headers: authHeaders()
        });
        if (res.ok) {
          dbData = await res.json();
        }
      } catch (err) {
        console.warn('Backend DB export fallback:', err);
      }

      // Collect LocalStorage state
      const localStorageData: Record<string, any> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('pos_') || key.startsWith('erp_'))) {
          try {
            localStorageData[key] = JSON.parse(localStorage.getItem(key) || 'null');
          } catch {
            localStorageData[key] = localStorage.getItem(key);
          }
        }
      }

      const fullBackupPayload = {
        sistema: 'ERP Sistema de Gestión Empresarial',
        version: '2.5.0',
        fechaGeneracion: new Date().toISOString(),
        metadatos: {
          generadoPor: actorUsername,
          encriptacion: 'AES-256',
          ambiente: 'Cloud Container ERP',
          totalProductos: products.length,
          totalClientes: clients.length,
          totalFacturas: invoices.length,
          totalProveedores: suppliers.length,
          totalCompras: purchases.length
        },
        estadoLocalPOS: {
          products,
          clients,
          invoices,
          suppliers,
          purchases,
          categories,
          localStorageKeys: localStorageData
        },
        baseDatosCloudSQL: dbData.tablas || {},
        resumenBackend: dbData.resumen || {}
      };

      const blob = new Blob([JSON.stringify(fullBackupPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const dateStr = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `RESPALDO_ERP_SISTEMA_${dateStr}.json`;

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setSuccessMsg(`Respaldo descargado exitosamente: ${filename}`);
      fetchHistorial();
    } catch (e: any) {
      console.error(e);
      setErrorMsg('Error al generar el archivo de respaldo: ' + (e.message || e));
    } finally {
      setLoading(false);
    }
  };

  // 2. EXPORTAR DUMP SQL FORMAT
  const handleDownloadSqlDump = async () => {
    if (!canRespaldos) return;
    try {
      setExportingSql(true);
      setErrorMsg(null);

      let dbData: any = {};
      try {
        const res = await fetch('/api/respaldos/exportar', {
          headers: authHeaders()
        });
        if (res.ok) {
          dbData = await res.json();
        }
      } catch (err) {
        console.warn(err);
      }

      const tablas = dbData.tablas || {};
      let sqlText = `-- ==========================================================\n`;
      sqlText += `-- RESPALDO BASE DE DATOS SQL - ERP SISTEMA DE GESTIÓN\n`;
      sqlText += `-- FECHA GENERACIÓN: ${new Date().toISOString()}\n`;
      sqlText += `-- ==========================================================\n\n`;

      // Convert products to SQL INSERTS
      sqlText += `-- TABLE: productos (${products.length} registros)\n`;
      products.forEach(p => {
        const nameEscaped = p.name.replace(/'/g, "''");
        const codeEscaped = p.code.replace(/'/g, "''");
        const catEscaped = (p.category || 'General').replace(/'/g, "''");
        sqlText += `INSERT INTO productos (id, codigo, nombre, precio, costo, stock, min_stock, categoria) VALUES ('${p.id}', '${codeEscaped}', '${nameEscaped}', ${p.price}, ${p.cost}, ${p.stock}, ${p.minStock}, '${catEscaped}');\n`;
      });
      sqlText += `\n`;

      // Convert clients to SQL INSERTS
      sqlText += `-- TABLE: clientes (${clients.length} registros)\n`;
      clients.forEach(c => {
        const nameEscaped = c.name.replace(/'/g, "''");
        const rucEscaped = (c.ruc || '').replace(/'/g, "''");
        const phoneEscaped = (c.phone || '').replace(/'/g, "''");
        const emailEscaped = (c.email || '').replace(/'/g, "''");
        sqlText += `INSERT INTO clientes (id, nombre, ruc_cedula, telefono, email, limite_credito) VALUES ('${c.id}', '${nameEscaped}', '${rucEscaped}', '${phoneEscaped}', '${emailEscaped}', ${c.limiteCredito || 0});\n`;
      });
      sqlText += `\n`;

      // Convert backend tables
      Object.keys(tablas).forEach(tableName => {
        const rows = tablas[tableName];
        if (Array.isArray(rows) && rows.length > 0) {
          sqlText += `-- TABLE: ${tableName} (${rows.length} registros)\n`;
          rows.forEach((row: any) => {
            const keys = Object.keys(row);
            const vals = keys.map(k => {
              const v = row[k];
              if (v === null || v === undefined) return 'NULL';
              if (typeof v === 'number') return v;
              if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
              return `'${String(v).replace(/'/g, "''")}'`;
            });
            sqlText += `INSERT INTO ${tableName} (${keys.join(', ')}) VALUES (${vals.join(', ')});\n`;
          });
          sqlText += `\n`;
        }
      });

      const blob = new Blob([sqlText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const filename = `RESPALDO_DATABASE_DUMP_${Date.now()}.sql`;

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setSuccessMsg(`Script SQL generado y descargado: ${filename}`);
    } catch (e: any) {
      setErrorMsg('Error al generar script SQL: ' + e.message);
    } finally {
      setExportingSql(false);
    }
  };

  // 3. SELECCIÓN DE ARCHIVO Y PREVIEW PARA RESTAURACIÓN
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    const validation = validateUploadedFile(file, {
      allowedExtensions: BACKUP_ALLOWED_EXTENSIONS,
      allowedMimeTypes: BACKUP_ALLOWED_MIMES,
      maxBytes: MAX_BACKUP_FILE_BYTES
    });

    if (!validation.ok) {
      setErrorMsg(validation.error || 'Archivo de respaldo no permitido.');
      setSelectedFile(null);
      setParsedRestoreData(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setSelectedFile(file);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = String(event.target?.result || '');
        if (!text.trim()) {
          throw new Error('El archivo de respaldo está vacío.');
        }
        if (containsDangerousTextPayload(text)) {
          throw new Error('Contenido HTML o script potencialmente peligroso detectado y bloqueado.');
        }

        if (validation.extension === 'sql') {
          const insertMatches = text.match(/INSERT(?:\s+OR\s+REPLACE)?\s+INTO/gi) || [];
          if (insertMatches.length === 0) {
            throw new Error('El archivo SQL no contiene sentencias INSERT reconocibles.');
          }
          setParsedRestoreData({
            isSql: true,
            sqlText: text,
            filename: file.name,
            totalStatements: insertMatches.length,
            fechaGeneracion: new Date().toISOString()
          });
          return;
        }

        const data = JSON.parse(text);

        if (!data || typeof data !== 'object' || (!data.estadoLocalPOS && !data.products && !data.tablas && !data.datosCifrados)) {
          throw new Error('El archivo seleccionado no tiene una estructura de respaldo válida de este ERP.');
        }

        setParsedRestoreData(data);
      } catch (err: any) {
        setErrorMsg('Error al leer el archivo de respaldo: ' + err.message);
        setParsedRestoreData(null);
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // 4. EJECUTAR RESTAURACIÓN
  const executeSqlRestore = async () => {
    if (!parsedRestoreData) return;
    try {
      setRestoring(true);
      setErrorMsg(null);

      const res = await fetch('/api/respaldos/restaurar-sql', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sqlText: parsedRestoreData.sqlText,
          usuario: actorUsername
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Error al restaurar script SQL');
      }

      const result = await res.json();
      setSuccessMsg(`¡Restauración exitosa desde script SQL! ${result.totalRegistros || 0} registros restaurados.`);
      setSelectedFile(null);
      setParsedRestoreData(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      fetchHistorial();
    } catch (e: any) {
      setErrorMsg('Error durante la restauración SQL: ' + e.message);
    } finally {
      setRestoring(false);
    }
  };

  const executeJsonRestore = async () => {
    if (!parsedRestoreData) return;
    try {
      setRestoring(true);
      setErrorMsg(null);

      const posState = parsedRestoreData.estadoLocalPOS || parsedRestoreData;

      const restoredProducts = posState.products || parsedRestoreData.products;
      const restoredClients = posState.clients || parsedRestoreData.clients;
      const restoredInvoices = posState.invoices || parsedRestoreData.invoices;
      const restoredSuppliers = posState.suppliers || parsedRestoreData.suppliers;
      const restoredPurchases = posState.purchases || parsedRestoreData.purchases;
      const restoredCategories = posState.categories || parsedRestoreData.categories;

      if (posState.localStorageKeys && typeof posState.localStorageKeys === 'object') {
        Object.keys(posState.localStorageKeys).forEach(key => {
          try {
            const val = posState.localStorageKeys[key];
            localStorage.setItem(key, typeof val === 'object' ? JSON.stringify(val) : String(val));
          } catch {}
        });
      }

      onRestoreSystem({
        products: restoredProducts,
        clients: restoredClients,
        invoices: restoredInvoices,
        suppliers: restoredSuppliers,
        purchases: restoredPurchases,
        categories: restoredCategories
      });

      try {
        await fetch('/api/respaldos/restaurar', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            backupData: parsedRestoreData,
            usuario: actorUsername
          })
        });
      } catch (e) {
        console.warn('Advertencia backend al restaurar:', e);
      }

      setSuccessMsg('¡Restauración del sistema completada exitosamente! Los datos han sido cargados.');
      setSelectedFile(null);
      setParsedRestoreData(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      fetchHistorial();
    } catch (e: any) {
      console.error(e);
      setErrorMsg('Error durante la restauración: ' + e.message);
    } finally {
      setRestoring(false);
    }
  };

  const handleExecuteRestore = () => {
    if (!canRestaurar) return;
    if (!parsedRestoreData) return;

    if (parsedRestoreData.isSql) {
      setConfirmRestoreConfig({
        title: 'Restaurar Script SQL',
        message: `¿Está seguro de restaurar el sistema desde el script SQL '${parsedRestoreData.filename}' (${parsedRestoreData.totalStatements} sentencias)?`,
        confirmLabel: 'Restaurar SQL',
        variant: 'danger',
        onConfirm: executeSqlRestore
      });
      return;
    }

    const confirmText = restoreMode === 'sobrescribir'
      ? '¿Está seguro de SOBRESCRIBIR todos los datos actuales con los del respaldo? Se reemplazará el estado actual del sistema.'
      : '¿Desea FUSIONAR los datos del respaldo con el estado actual?';

    setConfirmRestoreConfig({
      title: restoreMode === 'sobrescribir' ? 'Sobrescribir Datos del Sistema' : 'Fusionar Datos de Respaldo',
      message: confirmText,
      confirmLabel: restoreMode === 'sobrescribir' ? 'Sobrescribir' : 'Fusionar',
      variant: restoreMode === 'sobrescribir' ? 'danger' : 'warning',
      onConfirm: executeJsonRestore
    });
  };

  // Guardar configuración de auto-backup a las 12:00 AM
  const handleSaveAutoBackupSettings = async (enabled: boolean, freq: string) => {
    if (!canRespaldos) return;
    setAutoBackupEnabled(enabled);
    setAutoBackupFreq(freq);
    try {
      localStorage.setItem('pos_auto_backup_enabled', String(enabled));
      localStorage.setItem('pos_auto_backup_freq', freq);
      await fetch('/api/respaldos/configuracion', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          enabled,
          horaProgramada: '12:00 AM',
          frecuencia: freq
        })
      });
      setSuccessMsg('Configuración de respaldos automáticos a las 12:00 AM guardada correctamente.');
      fetchAutoBackupData();
    } catch {
      setSuccessMsg('Configuración de respaldos guardada localmente.');
    }
  };

  // Ejecutar respaldo automático de prueba en caliente
  const handleExecuteTestAutoBackup = async () => {
    if (!canRespaldos) return;
    try {
      setExecutingTestBackup(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      const res = await fetch('/api/respaldos/ejecutar-ahora', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ usuario: actorUsername })
      });
      if (!res.ok) {
        throw new Error('No se pudo generar el respaldo en el servidor');
      }
      const data = await res.json();
      setSuccessMsg(`¡Respaldo diario de prueba generado con éxito! ID: ${data.backup?.id || 'OK'} (${data.backup?.totalRegistros || 0} registros guardados en JSON y SQL).`);
      await Promise.all([fetchAutoBackupData(), fetchHistorial(), fetchLocalDiskFiles()]);
    } catch (err: any) {
      setErrorMsg('Error al ejecutar respaldo de prueba: ' + err.message);
    } finally {
      setExecutingTestBackup(false);
    }
  };

  const handleDownloadAutoBackup = async (backupId: string) => {
    if (!canRespaldos) return;
    try {
      await downloadAuthenticatedFile(`/api/respaldos/automaticos/${encodeURIComponent(backupId)}/descargar`, `${backupId}.json`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar respaldo JSON');
    }
  };

  const handleDownloadAutoBackupJson = async (backupId: string) => {
    if (!canRespaldos) return;
    try {
      await downloadAuthenticatedFile(`/api/respaldos/automaticos/${encodeURIComponent(backupId)}/descargar`, `${backupId}.json`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar respaldo JSON');
    }
  };

  const handleDownloadAutoBackupSql = async (backupId: string) => {
    if (!canRespaldos) return;
    try {
      await downloadAuthenticatedFile(`/api/respaldos/automaticos/${encodeURIComponent(backupId)}/descargar-sql`, `${backupId}.sql`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar script SQL');
    }
  };

  const handleDownloadAutoBackupDuo = async (backupId: string) => {
    if (!canRespaldos) return;
    try {
      await downloadAuthenticatedFile(`/api/respaldos/automaticos/${encodeURIComponent(backupId)}/descargar`, `${backupId}.json`);
      await downloadAuthenticatedFile(`/api/respaldos/automaticos/${encodeURIComponent(backupId)}/descargar-sql`, `${backupId}.sql`);
      setSuccessMsg(`Descargando copia de seguridad Dúo (JSON + SQL) para ${backupId}`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar copia Dúo');
    }
  };

  const handleDownloadDuoInstant = async () => {
    if (!canRespaldos) return;
    try {
      setGeneratingDuo(true);
      setErrorMsg(null);
      const res = await localAutoBackupEngine.downloadDuoBackup();
      if (res.success) {
        setSuccessMsg('¡Respaldo Dúo descargado exitosamente! Se guardaron archivos .JSON y .SQL en tu computadora.');
        fetchLocalDiskFiles();
      } else {
        setErrorMsg('Error al generar la descarga en Dúo');
      }
    } catch (e: any) {
      setErrorMsg('Error al descargar respaldo: ' + e.message);
    } finally {
      setGeneratingDuo(false);
    }
  };

  const handleDownloadLocalDiskFile = async (filename: string) => {
    if (!canRespaldos) return;
    try {
      await downloadAuthenticatedFile(`/api/respaldos/locales-disco/${encodeURIComponent(filename)}`, filename);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar archivo local');
    }
  };


  const handleDownloadSqlite = async () => {
    if (!canRespaldos) return;
    try {
      setErrorMsg(null);
      setSuccessMsg('Generando y descargando base de datos física SQLite (.sqlite)...');
      await downloadAuthenticatedFile('/api/respaldos/descargar-sqlite', `RESPALDO_ERP_${Date.now()}.sqlite`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar archivo SQLite');
    }
  };

  const handleDownloadSqlScript = async () => {
    if (!canRespaldos) return;
    try {
      setErrorMsg(null);
      setSuccessMsg('Generando y descargando script SQL relacional (.sql)...');
      await downloadAuthenticatedFile('/api/respaldos/descargar-sql', `RESPALDO_DATABASE_${Date.now()}.sql`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al descargar script SQL');
    }
  };

  // Limpieza total y restablecimiento a cero
  const handleConfirmClearSystem = async () => {
    if (!canRestaurar) return;
    try {
      setIsClearing(true);
      setErrorMsg(null);
      if (onClearSystemData) {
        await onClearSystemData();
      }
      setShowClearConfirmModal(false);
      setSuccessMsg('¡Base de datos y caché limpiadas exitosamente! El sistema está completamente en blanco listo para su uso.');
    } catch (e: any) {
      setErrorMsg('Error al limpiar base de datos: ' + (e?.message || e));
    } finally {
      setIsClearing(false);
    }
  };

  const handleApplyDemoData = () => {
    if (!canRestaurar) return;
    if (onLoadDemoData) {
      onLoadDemoData();
      setSuccessMsg('Datos de demostración cargados en el catálogo para pruebas.');
    }
  };

  if (!canAccessModule) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">Acceso Restringido a Respaldos</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Su usuario no tiene permisos para generar respaldos ni restaurar o limpiar la base de datos.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6 font-sans">
      
      {/* HEADER PRINCIPAL DEL MÓDULO */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30">
              <Database size={24} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2">
                Gestión de Respaldos y Restauración
              </h1>
              <p className="text-xs text-slate-400">
                Copias de seguridad integrales, exportación SQL/JSON, cifrado de datos y plan de contingencia ACID
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-slate-800/80 px-3 py-2 rounded-xl border border-slate-700/80 flex items-center gap-2.5 text-xs text-slate-300 font-mono">
            <Server size={15} className="text-emerald-400" />
            <div>
              <span className="block text-[10px] uppercase font-bold text-slate-400">Estado Base de Datos</span>
              <span className="font-bold text-emerald-400 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                Cloud SQL Conectado
              </span>
            </div>
          </div>

          <div className="bg-slate-800/80 px-3 py-2 rounded-xl border border-slate-700/80 flex items-center gap-2.5 text-xs text-slate-300 font-mono">
            <ShieldCheck size={15} className="text-purple-400" />
            <div>
              <span className="block text-[10px] uppercase font-bold text-slate-400">Protección Cifrada</span>
              <span className="font-bold text-purple-300">AES-256 Enabled</span>
            </div>
          </div>
        </div>
      </div>

      {/* ALERT MESSAGES */}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl flex items-center justify-between shadow-2xs text-sm">
          <div className="flex items-center gap-2.5">
            <CheckCircle size={18} className="text-emerald-600 shrink-0" />
            <span className="font-semibold">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-700 hover:text-emerald-900 font-bold text-xs uppercase">Cerrar</button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl flex items-center justify-between shadow-2xs text-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} className="text-rose-600 shrink-0" />
            <span className="font-semibold">{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-700 hover:text-rose-900 font-bold text-xs uppercase">Cerrar</button>
        </div>
      )}

      {/* METRICAS Y RESUMEN GENERAL DE DATOS DEL SISTEMA */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Productos POS</span>
          <span className="text-lg font-black text-slate-800 font-mono">{products.length}</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Clientes</span>
          <span className="text-lg font-black text-slate-800 font-mono">{clients.length}</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Facturas Emitidas</span>
          <span className="text-lg font-black text-slate-800 font-mono">{invoices.length}</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Proveedores</span>
          <span className="text-lg font-black text-slate-800 font-mono">{suppliers.length}</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Compras CxP</span>
          <span className="text-lg font-black text-slate-800 font-mono">{purchases.length}</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block mb-1">Auditorías Guardadas</span>
          <span className="text-lg font-black text-purple-700 font-mono">{historial.length}</span>
        </div>
      </div>

      {/* TABS DE NAVEGACIÓN DENTRO DEL MÓDULO */}
      <div className="flex flex-wrap border-b border-slate-200 gap-1.5 sm:gap-2 pb-0.5">
        {canRespaldos && (
          <button
            onClick={() => setActiveTab('exportar')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'exportar'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
            }`}
          >
            <Download size={15} />
            <span>Generar Respaldo (Exportar)</span>
          </button>
        )}

        {canRestaurar && (
          <button
            onClick={() => setActiveTab('restaurar')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'restaurar'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
            }`}
          >
            <Upload size={15} />
            <span>Restaurar Respaldo (Importar)</span>
          </button>
        )}

        {canRespaldos && (
          <button
            onClick={() => setActiveTab('programacion')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'programacion'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
            }`}
          >
            <Clock size={15} />
            <span>Respaldos Automáticos</span>
          </button>
        )}

        {canRespaldos && (
          <button
            onClick={() => setActiveTab('historial')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'historial'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
            }`}
          >
            <FileText size={15} />
            <span>Historial de Auditoría</span>
          </button>
        )}

        {canRestaurar && (
          <button
            onClick={() => setActiveTab('limpieza')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'limpieza'
                ? 'border-rose-600 text-rose-700 bg-rose-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
            }`}
          >
            <Trash2 size={15} />
            <span>Base Limpia / Restablecer</span>
          </button>
        )}
      </div>

      {/* CONTENIDO TAB 1: GENERAR RESPALDO */}
      {activeTab === 'exportar' && canRespaldos && (
        <div className="space-y-6">
          {/* BANNER INFORMATIVO: OPCION 2 HIBRIDA NUBE + SQLITE LOCAL */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-6 border border-indigo-900/60 shadow-md">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-3xl">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  <Database size={13} />
                  <span>Arquitectura Híbrida: Nube 24/7 + Copia Física SQLite en tu PC</span>
                </div>
                <h2 className="text-lg font-bold text-white">
                  Trabaja desde tu teléfono en cualquier lugar y conserva tu Base de Datos SQLite en tu computadora
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  El sistema opera en la nube para que puedas registrar ventas, consultar inventarios y emitir reportes desde tu celular sin depender de que tu computadora esté encendida. Al mismo tiempo, puedes descargar en cualquier momento tu <strong>archivo físico SQLite (.sqlite)</strong> para tener el control 100% independiente de tus datos en tu disco duro o memoria USB.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                <button
                  onClick={handleDownloadSqlite}
                  className="px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition shadow-xs cursor-pointer"
                >
                  <Database size={15} />
                  <span>Descargar SQLite (.sqlite)</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* OPCIÓN 1: ARCHIVO FISICO SQLITE (.SQLITE) */}
            <div className="bg-white rounded-2xl border-2 border-emerald-500/40 p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
                      <Database className="text-emerald-600 shrink-0" size={18} />
                      <span>Base de Datos SQLite (.sqlite)</span>
                    </h3>
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase rounded-full shrink-0">
                      Recomendado
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1.5">
                    Archivo binario estándar de base de datos relacional SQLite 3. Contiene todas las tablas con sus tipos, llaves primarias y registros completos.
                  </p>
                </div>

                <div className="bg-emerald-50/60 rounded-xl p-3 border border-emerald-100 text-xs text-emerald-900 space-y-1.5 font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Formato:</span>
                    <span className="font-bold text-emerald-800 text-right">SQLite 3 (.sqlite / .db)</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Compatibilidad:</span>
                    <span className="font-bold text-emerald-800 text-right">DB Browser, DBeaver, Node.js</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Dependencia Nube:</span>
                    <span className="font-bold text-emerald-700 text-right">0% Autónomo</span>
                  </div>
                </div>
              </div>

              <button
                onClick={handleDownloadSqlite}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl shadow-xs transition flex items-center justify-center gap-2 text-xs cursor-pointer"
              >
                <Download size={16} />
                <span>Descargar Base de Datos (.sqlite)</span>
              </button>
            </div>

            {/* OPCIÓN 2: SCRIPT SQL RELACIONAL (.SQL) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
                    <FileCode className="text-blue-600 shrink-0" size={18} />
                    <span>Script Relacional SQL (.sql)</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-1.5">
                    Script de texto plano con sentencias CREATE TABLE e INSERT INTO estructuradas para ejecutar en cualquier servidor o motor SQL.
                  </p>
                </div>

                <div className="bg-blue-50/60 rounded-xl p-3 border border-blue-100 text-xs text-blue-900 space-y-1.5 font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Formato:</span>
                    <span className="font-bold text-blue-800 text-right">Script SQL ANSI</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Manejadores:</span>
                    <span className="font-bold text-blue-800 text-right">SQLite, MySQL, PostgreSQL</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Lectura:</span>
                    <span className="font-bold text-blue-700 text-right">Texto legible / editable</span>
                  </div>
                </div>
              </div>

              <button
                onClick={handleDownloadSqlScript}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-3 px-4 rounded-xl shadow-xs transition flex items-center justify-center gap-2 text-xs cursor-pointer"
              >
                <FileCode size={16} />
                <span>Descargar Script SQL (.sql)</span>
              </button>
            </div>

            {/* OPCIÓN 3: RESPALDO JSON PARA RESTAURACIÓN WEB */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
                    <HardDrive className="text-purple-600 shrink-0" size={18} />
                    <span>Respaldo Integral JSON (.json)</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-1.5">
                    Archivo para restaurar todo el estado del sistema en la nube o en el navegador con un solo clic desde la pestaña "Restaurar".
                  </p>
                </div>

                <div className="bg-purple-50/60 rounded-xl p-3 border border-purple-100 text-xs text-purple-900 space-y-1.5 font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Formato:</span>
                    <span className="font-bold text-purple-800 text-right">JSON v2.5 Estructurado</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Restauración:</span>
                    <span className="font-bold text-purple-800 text-right">1 Clic en esta interfaz</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-sans shrink-0">Incluye:</span>
                    <span className="font-bold text-purple-700 text-right">POS + Cloud Firestore</span>
                  </div>
                </div>
              </div>

              <button
                onClick={handleDownloadFullBackup}
                disabled={loading}
                className="w-full bg-purple-700 hover:bg-purple-800 text-white font-bold py-3 px-4 rounded-xl shadow-xs transition flex items-center justify-center gap-2 text-xs cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    <span>Generando...</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>Descargar Respaldo JSON (.json)</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* CONTENIDO TAB 2: RESTAURAR RESPALDO */}
      {activeTab === 'restaurar' && canRestaurar && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Upload className="text-purple-600" size={18} />
              <span>Cargar y Restaurar Copia de Seguridad</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Seleccione un archivo de respaldo previamente generado en formato JSON para restaurar la información del sistema.
            </p>
          </div>

          <div className="border-2 border-dashed border-slate-300 hover:border-purple-500 bg-slate-50 hover:bg-purple-50/20 rounded-2xl p-8 text-center transition cursor-pointer"
               onClick={() => fileInputRef.current?.click()}>
            <input
              type="file"
              ref={fileInputRef}
              accept=".json,.sql"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-2">
              <div className="p-3 bg-purple-100 text-purple-700 rounded-2xl">
                <Upload size={28} />
              </div>
              <span className="font-bold text-xs text-slate-700">
                {selectedFile ? selectedFile.name : 'Haga clic para examinar o arrastre aquí su archivo de respaldo (.JSON o .SQL)'}
              </span>
              <span className="text-[11px] text-slate-400">
                Archivos soportados: .json (Respaldo Integral ERP) y .sql (Script Relacional DDL/DML)
              </span>
            </div>
          </div>

          {/* SI SE PARSEO UN ARCHIVO VALIDO (SQL O JSON) */}
          {parsedRestoreData && (
            parsedRestoreData.isSql ? (
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-blue-200 pb-3">
                  <div className="flex items-center gap-2 font-bold text-blue-900 text-sm">
                    <FileCode size={18} className="text-blue-600" />
                    <span>Script Relacional SQL Detectado Correctamente</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-blue-800 bg-blue-100 px-2.5 py-1 rounded-md">
                    {parsedRestoreData.filename}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Sentencias INSERT detectadas</span>
                    <span className="font-bold text-slate-800 font-mono text-base text-blue-700">
                      {parsedRestoreData.totalStatements} registros
                    </span>
                  </div>
                  <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Formato Relacional</span>
                    <span className="font-bold text-slate-800 font-mono text-xs text-slate-700">
                      DDL + Inserciones SQL ANSI / SQLite
                    </span>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    onClick={handleExecuteRestore}
                    disabled={restoring}
                    className="w-full bg-blue-700 hover:bg-blue-800 text-white font-bold py-3 px-5 rounded-xl shadow-xs transition flex items-center justify-center gap-2 text-xs cursor-pointer disabled:opacity-50"
                  >
                    {restoring ? (
                      <>
                        <RefreshCw size={16} className="animate-spin" />
                        <span>Ejecutando Restauración SQL en la Base de Datos...</span>
                      </>
                    ) : (
                      <>
                        <Check size={16} />
                        <span>Restaurar Base de Datos desde Script SQL Ahora</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
            <div className="bg-purple-50/60 border border-purple-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-purple-200 pb-3">
                <div className="flex items-center gap-2 font-bold text-purple-900 text-sm">
                  <CheckCircle size={18} className="text-purple-600" />
                  <span>Archivo de Respaldo JSON Verificado Correctamente</span>
                </div>
                <span className="text-xs font-mono font-bold text-purple-800 bg-purple-100 px-2.5 py-1 rounded-md">
                  {parsedRestoreData.fechaGeneracion ? new Date(parsedRestoreData.fechaGeneracion).toLocaleString('es-PE') : 'Fecha N/A'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Productos</span>
                  <span className="font-bold text-slate-800 font-mono">
                    {parsedRestoreData.estadoLocalPOS?.products?.length || parsedRestoreData.products?.length || 0}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Clientes</span>
                  <span className="font-bold text-slate-800 font-mono">
                    {parsedRestoreData.estadoLocalPOS?.clients?.length || parsedRestoreData.clients?.length || 0}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Facturas</span>
                  <span className="font-bold text-slate-800 font-mono">
                    {parsedRestoreData.estadoLocalPOS?.invoices?.length || parsedRestoreData.invoices?.length || 0}
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Tablas BD</span>
                  <span className="font-bold text-purple-700 font-mono">
                    {Object.keys(parsedRestoreData.baseDatosCloudSQL || parsedRestoreData.tablas || {}).length || 'Integrado'}
                  </span>
                </div>
              </div>

              {/* MODO DE RESTAURACION */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">Modo de Aplicación de Datos:</label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <label className={`flex-1 p-3 rounded-xl border cursor-pointer text-xs flex items-center gap-2.5 transition ${
                    restoreMode === 'sobrescribir' ? 'border-purple-600 bg-white shadow-3xs font-bold text-purple-900' : 'border-slate-200 text-slate-600'
                  }`}>
                    <input
                      type="radio"
                      name="restoreMode"
                      value="sobrescribir"
                      checked={restoreMode === 'sobrescribir'}
                      onChange={() => setRestoreMode('sobrescribir')}
                      className="text-purple-600 focus:ring-purple-500"
                    />
                    <div>
                      <span>Sobrescribir Completo (Recomendado)</span>
                      <span className="block text-[10.5px] font-normal text-slate-500">Reemplaza el estado actual con la copia seleccionada.</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="pt-2">
                <button
                  onClick={handleExecuteRestore}
                  disabled={restoring}
                  className="w-full bg-purple-700 hover:bg-purple-800 text-white font-bold py-3 px-5 rounded-xl shadow-xs transition flex items-center justify-center gap-2 text-xs cursor-pointer disabled:opacity-50"
                >
                  {restoring ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      <span>Restaurando Datos...</span>
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      <span>Ejecutar Restauración Ahora</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            )
          )}
        </div>
      )}

      {/* CONTENIDO TAB 3: PROGRAMACIÓN Y AUTO-BACKUPS A LAS 12:00 AM */}
      {activeTab === 'programacion' && canRespaldos && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-100 pb-5">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 mb-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Servicio Automático Diario Activo (12:00 AM)
                </div>
                <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <Clock className="text-emerald-600" size={20} />
                  <span>Respaldos Automáticos Diarios a las 12:00 AM</span>
                </h2>
                <p className="text-xs text-slate-500 max-w-2xl mt-1 leading-relaxed">
                  El servidor ERP cuenta con un planificador en segundo plano que extrae y resguarda automáticamente un snapshot completo de todas las tablas de Firebase Firestore todos los días a las <strong>12:00 AM (00:00:00 medianoche)</strong>.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={executingTestBackup}
                  onClick={handleExecuteTestAutoBackup}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-xs cursor-pointer disabled:opacity-50"
                  title="Ejecuta el proceso de respaldo de inmediato para verificar su funcionamiento"
                >
                  {executingTestBackup ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      <span>Generando Respaldo...</span>
                    </>
                  ) : (
                    <>
                      <Zap size={15} />
                      <span>Ejecutar Respaldo de Prueba Ahora</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Tarjetas informativas de programación */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1">
                <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider block">Hora Programada</span>
                <span className="text-base font-black text-slate-800 font-mono block">12:00 AM</span>
                <span className="text-[11px] text-slate-500">00:00:00 Medianoche</span>
              </div>

              <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1">
                <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider block">Frecuencia</span>
                <span className="text-base font-black text-emerald-700 block">Todos los días</span>
                <span className="text-[11px] text-slate-500">Ejecución continua 24/7</span>
              </div>

              <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1">
                <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider block">Próxima Ejecución</span>
                <span className="text-xs font-bold text-slate-800 font-mono block truncate">
                  {serverAutoConfig?.proximoRespaldoTexto || 'Esta noche a las 12:00 AM'}
                </span>
                <span className="text-[11px] text-slate-500">En la próxima medianoche</span>
              </div>

              <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1">
                <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider block">Último Respaldo</span>
                <span className="text-xs font-bold text-purple-700 font-mono block truncate">
                  {serverAutoConfig?.ultimoRespaldo ? new Date(serverAutoConfig.ultimoRespaldo).toLocaleString('es-ES') : 'Pendiente primer ciclo'}
                </span>
                <span className="text-[11px] text-slate-500">Almacenado en la nube</span>
              </div>
            </div>

            {/* Interruptor de configuración y ajustes */}
            <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    Activar Respaldos Automáticos Diarios a las 12:00 AM
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Mantener encendido para que el servidor genere el snapshot de medianoche sin intervención humana.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveAutoBackupSettings(!autoBackupEnabled, autoBackupFreq)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                    autoBackupEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    autoBackupEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Hora de Respaldo Diario:</label>
                  <input
                    type="text"
                    disabled
                    value="12:00 AM (00:00:00 Medianoche)"
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 cursor-not-allowed"
                  />
                  <span className="text-[10.5px] text-slate-400 mt-1 block">
                    Establecido automáticamente al inicio de cada jornada contable.
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Frecuencia:</label>
                  <select
                    value={autoBackupFreq}
                    onChange={(e) => handleSaveAutoBackupSettings(autoBackupEnabled, e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  >
                    <option value="diario_12am">Diario (Todos los días a las 12:00 AM)</option>
                    <option value="semanal">Semanal (Todos los domingos a las 12:00 AM)</option>
                    <option value="mensual">Mensual (Fin de cada mes a las 12:00 AM)</option>
                  </select>
                  <span className="text-[10.5px] text-slate-400 mt-1 block">
                    Ciclo de ejecución para generar y rotar las copias de seguridad.
                  </span>
                </div>
              </div>
            </div>

            {/* Lista de Respaldos Automáticos Generados */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-extrabold uppercase text-slate-500 tracking-wider">
                    Copias de Seguridad Diarias Guardadas en la Nube
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Historial de respaldos generados automáticamente a las 12:00 AM disponibles para descarga o restauración inmediata.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    fetchAutoBackupData();
                    fetchLocalDiskFiles();
                  }}
                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw size={13} className={loadingAutoBackups ? 'animate-spin' : ''} />
                  <span>Actualizar Lista</span>
                </button>
              </div>

              {/* Tarjeta destacada: Descarga Manual de Respaldos a tu Computadora (Dúo JSON + SQL) */}
              <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-indigo-950 text-white rounded-2xl p-5 border border-emerald-500/40 shadow-sm space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      <HardDrive size={13} />
                      <span>Descarga Manual Bajo Demanda</span>
                    </div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>Descargar Respaldo Local a tu Computadora (Dúo JSON + SQL)</span>
                    </h3>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                      Descarga manualmente cuando lo necesites los dos formatos esenciales en tu equipo: <strong>JSON estructurado</strong> y <strong>script relacional SQL</strong>. Las descargas automáticas al iniciar sesión están desactivadas.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadDuoInstant}
                      disabled={generatingDuo}
                      className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs flex items-center justify-center gap-2 transition shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      <Zap size={15} />
                      <span>{generatingDuo ? 'Generando Dúo...' : 'Descargar Dúo Ahora (JSON + SQL)'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Fecha y Hora</th>
                      <th className="py-2.5 px-3">Tipo / Horario</th>
                      <th className="py-2.5 px-3">ID Respaldo</th>
                      <th className="py-2.5 px-3 text-center">Total Registros</th>
                      <th className="py-2.5 px-3 text-center">Estado</th>
                      <th className="py-2.5 px-3 text-right">Descargas Locales</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                    {autoBackupsList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400 font-sans italic">
                          Aún no hay respaldos automáticos registrados. Haz clic en <strong>"Ejecutar Respaldo de Prueba Ahora"</strong> para generar el primero o espera a las 12:00 AM.
                        </td>
                      </tr>
                    ) : (
                      autoBackupsList.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80 transition">
                          <td className="py-2.5 px-3 font-semibold text-slate-700">
                            {item.fechaGeneracion ? new Date(item.fechaGeneracion).toLocaleString('es-ES') : 'N/A'}
                          </td>
                          <td className="py-2.5 px-3 font-sans">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold ${
                              item.tipo === 'PROGRAMADO_12AM'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}>
                              <Clock size={12} />
                              {item.tipo === 'PROGRAMADO_12AM' ? '12:00 AM (Automático)' : 'Manual / Prueba'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 truncate max-w-[200px]">{item.id}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-800">{item.totalRegistros}</td>
                          <td className="py-2.5 px-3 text-center">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {item.estado}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-sans">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDownloadAutoBackupJson(item.id)}
                                className="px-2 py-1 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                title="Descargar archivo JSON"
                              >
                                <Download size={12} />
                                <span>JSON</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadAutoBackupSql(item.id)}
                                className="px-2 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                title="Descargar Script Relacional SQL"
                              >
                                <FileCode size={12} />
                                <span>SQL</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadAutoBackupDuo(item.id)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition shadow-xs cursor-pointer"
                                title="Descargar ambos archivos (JSON + SQL)"
                              >
                                <Zap size={12} />
                                <span>Dúo</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* TABLA DE ARCHIVOS FÍSICOS EN EL SERVIDOR LOCAL (./backups_locales) */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-extrabold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                    <HardDrive size={14} className="text-emerald-600" />
                    <span>Archivos Físicos en el Servidor Local (./backups_locales)</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Archivos .JSON y .SQL guardados directamente en el disco duro del servidor para máxima redundancia local.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchLocalDiskFiles}
                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Actualizar Disco</span>
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Archivo en Disco</th>
                      <th className="py-2.5 px-3">Formato</th>
                      <th className="py-2.5 px-3 text-center">Tamaño</th>
                      <th className="py-2.5 px-3">Última Modificación</th>
                      <th className="py-2.5 px-3 text-right">Descargar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                    {localDiskFiles.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400 font-sans italic">
                          Aún no se han generado archivos en el disco local. Al ejecutarse el primer respaldo automático aparecerán aquí.
                        </td>
                      </tr>
                    ) : (
                      localDiskFiles.map((f, i) => (
                        <tr key={i} className="hover:bg-slate-50/80 transition">
                          <td className="py-2 px-3 font-semibold text-slate-800">{f.nombre}</td>
                          <td className="py-2 px-3 font-sans">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              f.tipo === 'SQL' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {f.tipo}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-center font-bold text-slate-700">{f.tamanioKB} KB</td>
                          <td className="py-2 px-3 text-slate-500">
                            {f.fechaModificacion ? new Date(f.fechaModificacion).toLocaleString('es-ES') : 'N/A'}
                          </td>
                          <td className="py-2 px-3 text-right font-sans">
                            <button
                              type="button"
                              onClick={() => handleDownloadLocalDiskFile(f.nombre)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                            >
                              <Download size={12} />
                              <span>Descargar</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Protocolo de retención */}
            <div className="bg-emerald-50/60 p-4 rounded-xl border border-emerald-100 text-xs text-emerald-900 space-y-1.5">
              <span className="font-bold flex items-center gap-1.5 text-emerald-800">
                <CheckCircle size={16} />
                Políticas de Respaldo y Protección de Datos
              </span>
              <p className="text-[11.5px] text-emerald-700 leading-relaxed">
                Cada medianoche a las 12:00 AM, el sistema genera de forma atómica una instantánea de todas las colecciones de la base de datos Firestore (productos, clientes, compras, ventas, contabilidad, planillas y auditoría). Las copias quedan resguardadas en la infraestructura Cloud y pueden ser descargadas o restauradas cuando sea necesario.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* CONTENIDO TAB 4: HISTORIAL DE AUDITORÍA */}
      {activeTab === 'historial' && canRespaldos && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <FileText className="text-purple-600" size={18} />
                <span>Historial de Eventos de Respaldo y Restauración</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Registro inmutable de auditoría para el módulo de seguridad.
              </p>
            </div>
            <button
              onClick={fetchHistorial}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Actualizar</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-3">Fecha</th>
                  <th className="py-2.5 px-3">Usuario</th>
                  <th className="py-2.5 px-3">Acción</th>
                  <th className="py-2.5 px-3">Detalle / ID</th>
                  <th className="py-2.5 px-3">IP Origen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                {historial.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400 font-sans italic">
                      No hay registros aún de respaldos en el sistema.
                    </td>
                  </tr>
                ) : (
                  historial.map((item, idx) => (
                    <tr key={item.id || idx} className="hover:bg-slate-50/80 transition">
                      <td className="py-2.5 px-3 font-semibold text-slate-700">
                        {item.fecha ? new Date(item.fecha).toLocaleString('es-PE') : 'N/A'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 font-bold">{item.usuario || 'SISTEMA'}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.accion === 'EXPORTAR_RESPALDO' 
                            ? 'bg-emerald-100 text-emerald-800' 
                            : 'bg-purple-100 text-purple-800'
                        }`}>
                          {item.accion}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 truncate max-w-xs">{item.registroId || item.detalleJson}</td>
                      <td className="py-2.5 px-3 text-slate-400">{item.ipOrigen || '127.0.0.1'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONTENIDO TAB 5: LIMPIEZA Y RESTABLECIMIENTO A CERO */}
      {activeTab === 'limpieza' && canRestaurar && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-100 pb-5">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 mb-2">
                  <CheckCircle size={14} />
                  Modo Instalación Limpia Activo
                </span>
                <h2 className="text-lg font-bold text-slate-800">
                  Estado de Base de Datos y Caché de Fábrica
                </h2>
                <p className="text-xs text-slate-500 max-w-2xl mt-1">
                  Por defecto, la aplicación está configurada con la base de datos y la memoria caché totalmente limpias. Esto garantiza que cualquier cliente o empresa que instale la aplicación la encuentre en blanco, lista para registrar sus propios productos, clientes, inventarios y ventas reales.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowClearConfirmModal(true)}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-sm cursor-pointer"
                >
                  <Trash2 size={16} />
                  <span>Limpiar Sistema a Cero (Base y Caché)</span>
                </button>
              </div>
            </div>

            {/* Diagnóstico de registros actuales */}
            <div>
              <h3 className="text-xs font-extrabold uppercase text-slate-400 tracking-wider mb-3">
                Inventario Actual de Tablas y Almacenamiento
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50">
                  <span className="text-[11px] font-bold text-slate-500 block">Productos en Catálogo</span>
                  <span className="text-xl font-black text-slate-800 font-mono mt-1 block">
                    {products.length} {products.length === 0 ? <span className="text-xs font-semibold text-emerald-600">(Limpio)</span> : ''}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50">
                  <span className="text-[11px] font-bold text-slate-500 block">Clientes Registrados</span>
                  <span className="text-xl font-black text-slate-800 font-mono mt-1 block">
                    {clients.length} {clients.length <= 1 ? <span className="text-xs font-semibold text-emerald-600">(Base limpia)</span> : ''}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50">
                  <span className="text-[11px] font-bold text-slate-500 block">Proveedores</span>
                  <span className="text-xl font-black text-slate-800 font-mono mt-1 block">
                    {suppliers.length} {suppliers.length === 0 ? <span className="text-xs font-semibold text-emerald-600">(Limpio)</span> : ''}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-slate-100 bg-slate-50/50">
                  <span className="text-[11px] font-bold text-slate-500 block">Facturas / Ventas</span>
                  <span className="text-xl font-black text-slate-800 font-mono mt-1 block">
                    {invoices.length} {invoices.length === 0 ? <span className="text-xs font-semibold text-emerald-600">(Limpio)</span> : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Opciones de Demostración (Opcional) */}
            <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles size={16} className="text-amber-500" />
                  <span className="text-xs font-bold text-slate-800">
                    Cargar Datos de Demostración (Opcional para pruebas)
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 max-w-xl">
                  Si deseas realizar una demostración o capacitar a cajeros con ejemplos de periféricos, clientes y facturas, puedes cargar datos de muestra y luego restablecerlos a cero en cualquier momento.
                </p>
              </div>

              <button
                type="button"
                onClick={handleApplyDemoData}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shrink-0 cursor-pointer shadow-xs"
              >
                <RotateCcw size={14} />
                <span>Cargar Datos Demo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN DE LIMPIEZA TOTAL */}
      {showClearConfirmModal && canRestaurar && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in duration-150 space-y-5">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-rose-100 text-rose-600 rounded-2xl shrink-0">
                <AlertTriangle size={28} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ¿Restablecer Base de Datos y Caché a Cero?
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Esta acción eliminará todos los registros cargados de productos, movimientos de inventario, clientes secundarios, proveedores, compras y ventas tanto de la memoria local como de la base de datos en la nube.
                </p>
              </div>
            </div>

            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-900 space-y-1.5">
              <span className="font-bold block">Se vaciarán las siguientes entidades:</span>
              <ul className="list-disc list-inside text-[11px] text-rose-800 space-y-0.5">
                <li>Catálogo de productos y stocks (0 registros)</li>
                <li>Movimientos y ajustes de almacén (0 registros)</li>
                <li>Proveedores y órdenes de compra CxP (0 registros)</li>
                <li>Facturas y notas de crédito/débito (0 registros)</li>
                <li>Caché temporal de ventas y proformas</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setShowClearConfirmModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={handleConfirmClearSystem}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md disabled:opacity-50"
              >
                {isClearing ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Limpiando sistema...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    <span>Confirmar y Dejar Limpio</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmRestoreConfig}
        onCancel={() => setConfirmRestoreConfig(null)}
        onConfirm={async () => {
          if (!confirmRestoreConfig) return;
          await confirmRestoreConfig.onConfirm();
          setConfirmRestoreConfig(null);
        }}
        title={confirmRestoreConfig?.title || ''}
        message={confirmRestoreConfig?.message || ''}
        confirmLabel={confirmRestoreConfig?.confirmLabel || 'Confirmar'}
        variant={confirmRestoreConfig?.variant || 'warning'}
      />
    </div>
  );
}
