import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  Search, 
  Activity, 
  User, 
  Clock, 
  Database, 
  Code, 
  KeyRound, 
  CheckCircle2, 
  AlertTriangle,
  Lock,
  RefreshCw,
  Hash
} from 'lucide-react';
import { LogAuditoria } from '../types';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';

export default function AuditoriaView() {
  const { can } = useUserPermissions();
  const canAuditoria = can('sistema.auditoria');
  const [logs, setLogs] = useState<LogAuditoria[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verificationResult, setVerificationResult] = useState<{
    valido: boolean;
    totalLogs: number;
    mensaje: string;
    genesisHash?: string;
    headHash?: string;
    fechaVerificacion?: string;
  } | null>(null);

  const fetchLogs = async () => {
    if (!canAuditoria) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await fetch('/api/auditoria/logs', {
        headers: authHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLogs(data);
        }
      } else {
        // Fallback endpoint
        const fallback = await safeFetchJson<LogAuditoria[]>('/api/auditoria');
        if (Array.isArray(fallback)) {
          setLogs(fallback);
        }
      }
    } catch (e) {
      console.error('Error fetching audit logs:', e);
    } finally {
      setLoading(false);
    }
  };

  const verificarCadenaCriptografica = async () => {
    if (!canAuditoria) return;
    try {
      setVerifying(true);
      const res = await fetch('/api/auditoria/verificar-cadena', {
        headers: authHeaders()
      });
      if (res.ok) {
        const result = await res.json();
        setVerificationResult(result);
      } else {
        setVerificationResult({
          valido: false,
          totalLogs: logs.length,
          mensaje: 'Error de comunicación al verificar la cadena con el servidor.'
        });
      }
    } catch (err: any) {
      setVerificationResult({
        valido: false,
        totalLogs: logs.length,
        mensaje: 'Excepción al conectar con el motor criptográfico: ' + err.message
      });
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    if (canAuditoria) {
      fetchLogs();
    } else {
      setLoading(false);
    }
  }, [canAuditoria]);

  const filteredLogs = logs.filter(
    (l) =>
      l.accion.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.modulo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.usuario.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.tabla.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.hash && l.hash.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  if (!canAuditoria) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">Acceso Restringido a Auditoría</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Su usuario no tiene permiso para consultar la bitácora inmutable ni verificar la cadena criptográfica SHA-256.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Auditoría y Bitácora Inmutable</h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
              <Lock className="w-3 h-3" /> Append-Only SHA-256
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Registro transaccional protegido contra manipulación con encadenamiento criptográfico FIPS 180-4.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={verificarCadenaCriptografica}
            disabled={verifying}
            className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {verifying ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            Verificar Integridad SHA-256
          </button>

          <button
            onClick={fetchLogs}
            className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-4 py-2 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Activity className="w-4 h-4" /> Actualizar Logs
          </button>
        </div>
      </div>

      {/* Verification Status Banner if checked */}
      {verificationResult && (
        <div className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
          verificationResult.valido 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          <div className="flex items-start gap-3">
            {verificationResult.valido ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-bold text-sm">
                {verificationResult.valido 
                  ? 'Cadena Criptográfica Íntegra y Verificada' 
                  : 'Alerta de Seguridad: Ruptura de Cadena Detectada'}
              </div>
              <div className="mt-0.5">{verificationResult.mensaje}</div>
              {verificationResult.headHash && (
                <div className="mt-1 font-mono text-[11px] text-slate-600">
                  Head Hash (Firma Raíz): <span className="font-semibold text-slate-800">{verificationResult.headHash}</span>
                </div>
              )}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-500 whitespace-nowrap self-end sm:self-center">
            Total Eventos: {verificationResult.totalLogs}
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
        <input
          type="text"
          placeholder="Buscar evento por acción, módulo, usuario, tabla afectada o hash SHA-256..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-500/20"
        />
      </div>

      {/* Audit Logs Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
              <tr>
                <th className="px-4 py-3.5">ID Log</th>
                <th className="px-4 py-3.5">Fecha y Hora</th>
                <th className="px-4 py-3.5">Usuario</th>
                <th className="px-4 py-3.5">Módulo</th>
                <th className="px-4 py-3.5">Acción</th>
                <th className="px-4 py-3.5">Tabla</th>
                <th className="px-4 py-3.5">Firma Criptográfica SHA-256</th>
                <th className="px-4 py-3.5">IP Origen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400">
                    Cargando registros de auditoría...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400">
                    No hay eventos de auditoría registrados.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3.5 font-mono font-bold text-slate-500">#{log.id}</td>
                    <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                      {new Date(log.fecha).toLocaleString('es-PE')}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-900">{log.usuario}</td>
                    <td className="px-4 py-3.5">
                      <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-slate-100 text-slate-700 uppercase">
                        {log.modulo}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-indigo-700">{log.accion}</td>
                    <td className="px-4 py-3.5 font-mono text-slate-600">{log.tabla}</td>
                    <td className="px-4 py-3.5">
                      {log.hash ? (
                        <div className="flex items-center gap-1 font-mono text-[10.5px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100 max-w-[190px] truncate" title={`Hash: ${log.hash}\nPrev: ${log.prevHash || 'Génesis'}`}>
                          <Hash className="w-3 h-3 shrink-0 text-emerald-500" />
                          <span className="truncate">{log.hash.slice(0, 16)}...</span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400 italic">Pre-cadena</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-slate-400">{log.ipOrigen || '127.0.0.1'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
