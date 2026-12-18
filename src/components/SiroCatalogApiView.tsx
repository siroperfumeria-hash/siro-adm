import React, { useState } from 'react';
import { Copy, Play, Radio, ShieldCheck } from 'lucide-react';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';

const CATALOG_ENDPOINTS = [
  { method: 'GET', path: '/api/catalog/v1/products', desc: 'Productos publicados y existencias en vivo (omite costos).' },
  { method: 'GET', path: '/api/catalog/v1/collections', desc: 'Colecciones activas ordenadas con sus productos.' },
  { method: 'GET', path: '/api/catalog/v1/categories', desc: 'Categorías comerciales activas.' },
  { method: 'GET', path: '/api/catalog/v1/attributes', desc: 'Definición de atributos dinámicos del catálogo.' },
  { method: 'POST', path: '/api/catalog/v1/club/validate', desc: 'Validar estado de código SIRO CLUB.' },
  { method: 'POST', path: '/api/catalog/v1/club/spin', desc: 'Ejecutar giro atómico de ruleta en servidor.' },
  { method: 'POST', path: '/api/catalog/v1/club/redeem', desc: 'Canjear premio de código SIRO CLUB.' },
];

export default function SiroCatalogApiView() {
  const { status: wsStatus, lastEvent } = useSiroRealtime('*');
  const [selectedPath, setSelectedPath] = useState('/api/catalog/v1/products');
  const [selectedMethod, setSelectedMethod] = useState<'GET' | 'POST'>('GET');
  const [apiKey, setApiKey] = useState('');
  const [clubCodeInput, setClubCodeInput] = useState('');
  const [responseJson, setResponseJson] = useState<string>('');
  const [testing, setTesting] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const handleRunTest = async () => {
    setTesting(true);
    try {
      const headers: Record<string, string> = {};
      if (apiKey.trim()) headers['X-API-Key'] = apiKey.trim();

      const body =
        selectedMethod === 'POST'
          ? JSON.stringify({
              code: clubCodeInput.trim() || 'SIRO-TEST-0000',
              saleSubtotal: 100,
              orderRef: 'TEST-WEB',
            })
          : undefined;

      const res = await siroApiFetch(selectedPath, {
        method: selectedMethod,
        headers,
        body,
      });
      setResponseJson(JSON.stringify(res, null, 2));
    } catch (e: any) {
      setResponseJson(JSON.stringify({ error: e?.message || 'Error consultando endpoint' }, null, 2));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>API REST v1</span>
            <span aria-hidden="true">·</span>
            <span>WebSockets /ws</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Radio size={12} className={wsStatus === 'connected' ? 'text-emerald-600' : 'text-amber-600'} />
              <span>WS: {wsStatus}</span>
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
            Integración Catálogo Digital SIRO
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Endpoints públicos versionados para conectar tiendas web externas sin exponer costos internos ni registros contables.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
          <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
          <span>Opcional: define <code className="font-mono font-semibold">SIRO_CATALOG_API_KEY</code> en el servidor</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Endpoint directory */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-950">Endpoints Disponibles</h2>
          <div className="divide-y divide-slate-100">
            {CATALOG_ENDPOINTS.map((ep) => {
              const active = selectedPath === ep.path;
              return (
                <div key={ep.path} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-emerald-700">{ep.method}</span>
                      <code className="font-mono text-xs text-slate-950 truncate">{ep.path}</code>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{ep.desc}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(`${origin}${ep.path}`)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                      title="Copiar URL completa"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPath(ep.path);
                        setSelectedMethod(ep.method as 'GET' | 'POST');
                      }}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Probar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {lastEvent && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono text-slate-600">
              Último evento WebSocket: {lastEvent.domain} · {lastEvent.action} ({lastEvent.ts?.slice(11, 19)})
            </div>
          )}
        </div>

        {/* Interactive Console */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-950">Consola de Prueba en Vivo</h2>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleRunTest()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
            >
              <Play size={13} />
              <span>{testing ? 'Consultando...' : `Ejecutar ${selectedMethod}`}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">X-API-Key (si está configurada)</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Opcional en desarrollo"
                className="w-full h-9 px-3 border border-slate-200 rounded-xl font-mono"
              />
            </div>
            {selectedMethod === 'POST' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Código SIRO CLUB</label>
                <input
                  type="text"
                  value={clubCodeInput}
                  onChange={(e) => setClubCodeInput(e.target.value.toUpperCase())}
                  placeholder="SIRO-XXXX-XXXX"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl font-mono"
                />
              </div>
            )}
          </div>

          <pre className="w-full h-80 p-3.5 bg-slate-950 text-slate-100 rounded-xl text-[11px] font-mono overflow-auto">
            {responseJson || '// Selecciona un endpoint y presiona "Ejecutar" para inspeccionar la respuesta JSON real.'}
          </pre>
        </div>
      </div>
    </div>
  );
}
