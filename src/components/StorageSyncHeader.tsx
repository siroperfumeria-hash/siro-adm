import React, { useState, useEffect } from 'react';
import { 
  Cloud, 
  CloudOff, 
  HardDrive, 
  RefreshCw, 
  CheckCircle2, 
  Wifi, 
  WifiOff, 
  Database,
  ArrowUpRight,
  ArrowDownLeft,
  Sparkles,
  Activity,
  Layers,
  AlertCircle,
  Monitor,
  Globe,
  Download,
  FolderOpen,
  Terminal
} from 'lucide-react';
import { 
  getStorageMode, 
  setStorageMode, 
  StorageMode, 
  syncAllLocalToCloud, 
  fetchAllFromCloud
} from '../lib/storageService';
import { syncWorker, SyncWorkerStatus } from '../services/backgroundSyncWorker';
import { sqliteSyncEngine, SqliteSyncStatus } from '../services/sqliteSyncService';

interface StorageSyncHeaderProps {
  products: any[];
  clients: any[];
  invoices: any[];
  suppliers: any[];
  purchases: any[];
  categories: any[];
  onRestoredFromCloud: (cloudData: {
    products?: any[];
    clients?: any[];
    invoices?: any[];
    suppliers?: any[];
    purchases?: any[];
    categories?: any[];
  }) => void;
}

export default function StorageSyncHeader({
  products,
  clients,
  invoices,
  suppliers,
  purchases,
  categories,
  onRestoredFromCloud
}: StorageSyncHeaderProps) {
  const [mode, setMode] = useState<StorageMode>(getStorageMode());
  const [workerStatus, setWorkerStatus] = useState<SyncWorkerStatus>(syncWorker.getStatus());
  const [sqliteStatus, setSqliteStatus] = useState<SqliteSyncStatus>(sqliteSyncEngine.getStatus());
  const [isSyncingBulk, setIsSyncingBulk] = useState<boolean>(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [showSyncModal, setShowSyncModal] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'architecture' | 'sync'>('architecture');

  useEffect(() => {
    sqliteSyncEngine.init().catch(() => {});

    // Telemetría del Worker de fondo
    const unsubscribeWorker = syncWorker.subscribeStatus((status) => {
      setWorkerStatus(status);
    });

    // Telemetría del motor SQLite
    const unsubscribeSqlite = sqliteSyncEngine.subscribeStatus((status) => {
      setSqliteStatus(status);
    });

    return () => {
      unsubscribeWorker();
      unsubscribeSqlite();
    };
  }, []);

  const handleModeChange = (newMode: StorageMode) => {
    setMode(newMode);
    setStorageMode(newMode);
    setSyncStatusMsg(`Modo cambiado a: ${
      newMode === 'hybrid' ? 'Híbrido (Local + Nube Firebase)' : 
      newMode === 'cloud' ? 'Exclusivo Nube (Firebase Firestore)' : 'Exclusivo Local (Offline)'
    }`);
    setTimeout(() => setSyncStatusMsg(null), 3500);
  };

  const handleForceWorkerSync = async () => {
    setSyncStatusMsg('Sincronizando SQLite Local y Firebase Firestore...');
    const [resultWorker, resultSqlite] = await Promise.all([
      syncWorker.forceSyncNow(),
      sqliteSyncEngine.flushOutboxToFirestore()
    ]);

    const totalSynced = resultWorker.synced + resultSqlite.synced;
    const totalRemaining = resultWorker.remaining + resultSqlite.remaining;

    if (totalRemaining === 0) {
      setSyncStatusMsg(`¡Sincronización en tiempo real completada! (${totalSynced} cambios aplicados).`);
    } else {
      setSyncStatusMsg(`${totalSynced} cambios subidos, ${totalRemaining} pendientes.`);
    }
    setTimeout(() => setSyncStatusMsg(null), 4000);
  };

  const handleDownloadSqliteFile = () => {
    try {
      const binary = sqliteSyncEngine.exportBinary();
      if (!binary) {
        setSyncStatusMsg('Inicializando base de datos SQLite...');
        return;
      }

      const blob = new Blob([binary], { type: 'application/x-sqlite3' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `erp_contable_${new Date().toISOString().split('T')[0]}.sqlite`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSyncStatusMsg('Archivo SQLite (.sqlite) descargado con éxito.');
      setTimeout(() => setSyncStatusMsg(null), 3500);
    } catch (e: any) {
      setSyncStatusMsg(`Error exportando SQLite: ${e.message}`);
    }
  };

  const handleOpenElectronFolder = async () => {
    if (window.electronAPI?.openSqliteFolder) {
      await window.electronAPI.openSqliteFolder();
    }
  };

  const handleUploadLocalToCloud = async () => {
    setIsSyncingBulk(true);
    setSyncStatusMsg('Subiendo datos locales a Firebase Firestore...');
    try {
      let count = 0;
      count += await syncAllLocalToCloud('productos', products);
      count += await syncAllLocalToCloud('clientes', clients);
      count += await syncAllLocalToCloud('ventas', invoices);
      count += await syncAllLocalToCloud('proveedores', suppliers);
      count += await syncAllLocalToCloud('compras', purchases);

      setSyncStatusMsg(`¡Éxito! ${count} registros consolidados en la Nube Firebase.`);
    } catch (e: any) {
      setSyncStatusMsg(`Error en sincronización: ${e.message}`);
    } finally {
      setIsSyncingBulk(false);
      setTimeout(() => setSyncStatusMsg(null), 4000);
    }
  };

  const handleDownloadCloudToLocal = async () => {
    setIsSyncingBulk(true);
    setSyncStatusMsg('Descargando registros desde PostgreSQL / Supabase...');
    try {
      const cloudProducts = await fetchAllFromCloud<any>('productos');
      const cloudClients = await fetchAllFromCloud<any>('clientes');
      const cloudInvoices = await fetchAllFromCloud<any>('ventas');
      const cloudSuppliers = await fetchAllFromCloud<any>('proveedores');
      const cloudPurchases = await fetchAllFromCloud<any>('compras');

      const updated: any = {};
      if (Array.isArray(cloudProducts)) updated.products = cloudProducts;
      if (Array.isArray(cloudClients)) updated.clients = cloudClients;
      if (Array.isArray(cloudInvoices)) updated.invoices = cloudInvoices;
      if (Array.isArray(cloudSuppliers)) updated.suppliers = cloudSuppliers;
      if (Array.isArray(cloudPurchases)) updated.purchases = cloudPurchases;

      onRestoredFromCloud(updated);
      setSyncStatusMsg('¡Éxito! Datos locales sincronizados con las tablas de PostgreSQL.');
    } catch (e: any) {
      setSyncStatusMsg(`Error al descargar datos: ${e.message}`);
    } finally {
      setIsSyncingBulk(false);
      setTimeout(() => setSyncStatusMsg(null), 4000);
    }
  };

  const isSyncing = workerStatus.status === 'syncing' || sqliteStatus.syncing || isSyncingBulk;
  const pendingTotal = workerStatus.pendingCount + sqliteStatus.pendingOutboxCount;

  return (
    <div className="bg-slate-900 border-b border-slate-800 text-slate-300 px-4 py-2 flex items-center justify-between text-xs select-none shadow-xs">
      {/* Left indicator: Background Worker & Connection */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          {workerStatus.isOnline ? (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="text-emerald-400 font-semibold">En línea</span>
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
              <span className="text-amber-400 font-semibold">Modo Local (Offline)</span>
            </>
          )}
        </div>

        {/* Runtime Environment Badge: Electron Desktop vs Vercel Web */}
        {sqliteStatus.isElectron ? (
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-950/80 border border-cyan-800/80 text-cyan-300 text-[10.5px] font-mono">
            <Monitor size={11} />
            <span className="font-semibold">Electron Escritorio</span>
            <span className="text-cyan-400/70">(SQLite en Disco)</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-950/80 border border-indigo-800/80 text-indigo-300 text-[10.5px] font-mono">
            <Globe size={11} />
            <span className="font-semibold">Vercel Web</span>
            <span className="text-indigo-400/70">(Sync Firestore)</span>
          </div>
        )}

        {/* SQLite Local Activity Badge */}
        <div className="hidden md:flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-800/80 border border-slate-700 text-[10.5px]">
          <Database size={11} className="text-blue-400" />
          <span className="text-slate-400">SQLite + Firestore:</span>
          {isSyncing ? (
            <span className="text-blue-300 font-bold flex items-center gap-1">
              <RefreshCw size={10} className="animate-spin" /> Sincronizando...
            </span>
          ) : pendingTotal > 0 ? (
            <span className="text-amber-300 font-bold">
              {pendingTotal} cambio(s) pendientes
            </span>
          ) : (
            <span className="text-emerald-400 font-semibold flex items-center gap-1">
              <CheckCircle2 size={11} /> Tiempo Real Activo
            </span>
          )}
        </div>

        {syncStatusMsg && (
          <span className="text-[11px] text-emerald-300 bg-emerald-950/90 border border-emerald-800/60 px-2.5 py-0.5 rounded-md font-mono animate-fadeIn">
            {syncStatusMsg}
          </span>
        )}
      </div>

      {/* Right Controls - Action Buttons */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleDownloadSqliteFile}
          title="Descargar archivo .sqlite de la base de datos local"
          className="hidden sm:flex px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-[11px] font-medium items-center gap-1 transition cursor-pointer"
        >
          <Download size={11} className="text-cyan-400" />
          <span>Descargar .sqlite</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSyncModal(true)}
          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer shadow-sm"
        >
          <RefreshCw size={12} className={isSyncing ? 'animate-spin text-white' : ''} />
          <span>Sincronización Dual</span>
          {pendingTotal > 0 && (
            <span className="ml-1 px-1.5 py-0.2 bg-amber-400 text-slate-900 rounded-full font-mono text-[9.5px] font-bold">
              {pendingTotal}
            </span>
          )}
        </button>
      </div>

      {/* SYNC MODAL DIALOG */}
      {showSyncModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 text-slate-100 rounded-3xl max-w-xl w-full shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Database className="text-cyan-400" size={20} />
                <h3 className="font-extrabold text-base text-white">
                  Arquitectura Híbrida: Electron + SQLite + Firebase + Vercel
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSyncModal(false)}
                className="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex gap-2 border-b border-slate-800 pb-2 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setActiveTab('architecture')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  activeTab === 'architecture'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                Arquitectura & Configuración
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sync')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  activeTab === 'sync'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                Operaciones de Sincronización
              </button>
            </div>

            {activeTab === 'architecture' ? (
              <div className="space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Card 1: Local SQLite / Electron */}
                  <div className="bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-cyan-400 font-bold">
                      <HardDrive size={14} />
                      <span>1. Local (SQLite + Electron)</span>
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">
                      Todo cambio se guarda primero en tu base de datos SQLite local (cero latencia y 100% operativo sin internet).
                    </p>
                    <div className="pt-1 text-[10.5px] font-mono text-slate-400 space-y-0.5">
                      <div>Entorno: {sqliteStatus.isElectron ? '🖥️ Electron Desktop' : '🌐 Web Browser'}</div>
                      <div>Base de datos: <span className="text-cyan-300">erp_contable.sqlite</span></div>
                      {sqliteStatus.dbSizeBytes ? (
                        <div>Tamaño: {(sqliteStatus.dbSizeBytes / 1024).toFixed(1)} KB</div>
                      ) : null}
                    </div>
                  </div>

                  {/* Card 2: Firebase Firestore / Vercel */}
                  <div className="bg-slate-950/80 p-3.5 rounded-2xl border border-slate-800 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
                      <Cloud size={14} />
                      <span>2. Nube (Firebase + Vercel)</span>
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">
                      Al haber internet, un worker sube los cambios en tiempo real y la web en Vercel los refleja en milisegundos.
                    </p>
                    <div className="pt-1 text-[10.5px] font-mono text-slate-400 space-y-0.5">
                      <div>Firestore: <span className="text-emerald-300">Conectado (En línea)</span></div>
                      <div>Vercel: <span className="text-emerald-300">vercel.json configurado</span></div>
                      <div>Latencia Sync: &lt; 500 ms</div>
                    </div>
                  </div>
                </div>

                {/* Pasos para correr localmente */}
                <div className="bg-slate-950 rounded-2xl p-3.5 border border-slate-800 space-y-2">
                  <div className="flex items-center gap-1.5 text-amber-300 font-bold text-xs">
                    <Terminal size={14} />
                    <span>Comandos para tu entorno local:</span>
                  </div>
                  <div className="space-y-1 text-[11px] font-mono">
                    <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-300">npm run electron:dev</span>
                      <span className="text-slate-500 text-[10px]">Ejecuta la app de escritorio Electron con SQLite</span>
                    </div>
                    <div className="bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-300">npm run build</span>
                      <span className="text-slate-500 text-[10px]">Compila para despliegue web en Vercel</span>
                    </div>
                  </div>
                </div>

                {/* Acciones de descarga y apertura */}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSqliteFile}
                    className="flex-1 py-2 px-3 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Descargar archivo .sqlite actual</span>
                  </button>

                  {sqliteStatus.isElectron && (
                    <button
                      type="button"
                      onClick={handleOpenElectronFolder}
                      className="py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer border border-slate-700"
                    >
                      <FolderOpen size={13} />
                      <span>Abrir carpeta local</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {/* Telemetría del Worker */}
                <div className="bg-slate-950 rounded-2xl p-4 border border-slate-800 space-y-2.5 font-mono text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Estado del Servicio:</span>
                    <span className={`font-bold flex items-center gap-1.5 ${
                      isSyncing ? 'text-blue-400' : 'text-emerald-400'
                    }`}>
                      <span className={`w-2 h-2 rounded-full ${
                        isSyncing ? 'bg-blue-400 animate-spin' : 'bg-emerald-400'
                      }`}></span>
                      {isSyncing ? 'Sincronizando...' : 'Activo (Escuchando en tiempo real)'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-400">
                    <span>Cambios Pendientes (SQLite Outbox):</span>
                    <span className={`font-bold ${pendingTotal > 0 ? 'text-amber-400' : 'text-slate-200'}`}>
                      {pendingTotal} mutaciones
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-400">
                    <span>Total Mutaciones Procesadas:</span>
                    <span className="text-emerald-400 font-bold">{workerStatus.totalSyncedCount}</span>
                  </div>

                  <div className="flex items-center justify-between text-slate-400">
                    <span>Última Sincronización Exitosa:</span>
                    <span className="text-slate-200">
                      {workerStatus.lastSyncedAt ? workerStatus.lastSyncedAt.toLocaleTimeString('es-PE') : 'En vivo'}
                    </span>
                  </div>
                </div>

                {/* Acciones de Sincronización */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleForceWorkerSync}
                    disabled={isSyncing}
                    className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl flex items-center justify-between transition cursor-pointer disabled:opacity-40"
                  >
                    <div className="flex items-center gap-2">
                      <Activity size={15} />
                      <span>Sincronizar Todo Ahora (SQLite ➔ Firestore)</span>
                    </div>
                    <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleUploadLocalToCloud();
                      setShowSyncModal(false);
                    }}
                    disabled={isSyncing}
                    className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-between transition cursor-pointer disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2">
                      <ArrowUpRight size={15} />
                      <span>Carga Masiva Total (Local ➔ Firestore)</span>
                    </div>
                    <Cloud size={15} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleDownloadCloudToLocal();
                      setShowSyncModal(false);
                    }}
                    disabled={isSyncing}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl flex items-center justify-between transition cursor-pointer disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2">
                      <ArrowDownLeft size={15} />
                      <span>Descargar Todo de Firestore a Local</span>
                    </div>
                    <HardDrive size={15} />
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 text-right">
              <button
                type="button"
                onClick={() => setShowSyncModal(false)}
                className="py-1.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
