import React, { useState, useMemo, useEffect } from 'react';
import { 
  Building2, 
  Plus, 
  Play, 
  FileSpreadsheet, 
  Download, 
  Search, 
  Filter, 
  Trash2, 
  Edit3, 
  CheckCircle, 
  AlertCircle, 
  TrendingDown, 
  DollarSign, 
  Monitor, 
  Truck, 
  Armchair, 
  Wrench, 
  Globe, 
  Info, 
  FileText,
  Calendar,
  Layers,
  Sparkles,
  ExternalLink
} from 'lucide-react';
import { ActivoFijo, CategoriaActivoFijo } from '../types';
import { activosFijosService, REGLAS_FISCALES_NICARAGUA } from '../services/activosFijosService';
import NuevoEditarActivoModal from './activos/NuevoEditarActivoModal';
import EjecutarDepreciacionModal from './activos/EjecutarDepreciacionModal';
import BajaActivoModal from './activos/BajaActivoModal';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';

interface ActivosFijosViewProps {
  onNavigateToContabilidad?: () => void;
}

export default function ActivosFijosView({ onNavigateToContabilidad }: ActivosFijosViewProps) {
  const { can, canAny } = useUserPermissions();
  const canCrear = can('activos_fijos.crear');
  const canDepreciar = can('activos_fijos.depreciar');
  const canBajaVenta = can('activos_fijos.baja_venta');
  const canExportar = canAny(['reportes.exportar', 'activos_fijos.crear', 'activos_fijos.depreciar']);

  // Estados de datos
  const [activos, setActivos] = useState<ActivoFijo[]>(() => activosFijosService.getActivos());
  const [corridas, setCorridas] = useState(() => activosFijosService.getCorridas());

  // Estados de vista y filtros
  const [activeSubTab, setActiveSubTab] = useState<'catalogo' | 'cedula' | 'corridas' | 'normativa'>('catalogo');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoria, setSelectedCategoria] = useState<string>('TODAS');
  const [selectedEstado, setSelectedEstado] = useState<string>('TODOS');

  // Modales
  const [showNuevoModal, setShowNuevoModal] = useState(false);
  const [activoAEditar, setActivoAEditar] = useState<ActivoFijo | null>(null);
  const [showDepreciacionModal, setShowDepreciacionModal] = useState(false);
  const [activoABaja, setActivoABaja] = useState<ActivoFijo | null>(null);

  // Notificación de éxito
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activoToDelete, setActivoToDelete] = useState<{ id: string; nombre: string } | null>(null);

  const refreshData = () => {
    setActivos(activosFijosService.getActivos());
    setCorridas(activosFijosService.getCorridas());
  };

  useEffect(() => {
    const handleRemoteUpdate = () => refreshData();
    window.addEventListener('activos-fijos-updated', handleRemoteUpdate);
    return () => window.removeEventListener('activos-fijos-updated', handleRemoteUpdate);
  }, []);

  const showNotification = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 6000);
  };

  // Resumen ejecutivo
  const totales = useMemo(() => {
    return activosFijosService.getResumenTotales();
  }, [activos]);

  // Filtrado de activos
  const filteredActivos = useMemo(() => {
    return activos.filter(a => {
      const matchSearch = 
        a.nombre.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.codigo.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (a.numeroSerie && a.numeroSerie.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (a.placa && a.placa.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (a.custodioNombre && a.custodioNombre.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (a.ubicacion && a.ubicacion.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchCat = selectedCategoria === 'TODAS' || a.categoria === selectedCategoria;
      const matchEstado = selectedEstado === 'TODOS' || a.estado === selectedEstado;

      return matchSearch && matchCat && matchEstado;
    });
  }, [activos, searchQuery, selectedCategoria, selectedEstado]);

  const handleSaveActivo = (data: Partial<ActivoFijo>) => {
    if (!canCrear) {
      showNotification('Acceso denegado: no tiene permiso para crear o editar activos fijos.');
      throw new Error('Acceso denegado: no tiene permiso para crear o editar activos fijos.');
    }
    activosFijosService.upsertActivo(data);
    refreshData();
    showNotification(data.id ? 'Activo fijo actualizado correctamente.' : 'Activo fijo registrado y contabilizado con éxito.');
  };

  const handleEliminarActivo = (id: string, nombre: string) => {
    if (!canCrear) {
      showNotification('Acceso denegado: no tiene permiso para eliminar activos fijos.');
      return;
    }
    setActivoToDelete({ id, nombre });
  };

  const confirmEliminarActivo = () => {
    if (!activoToDelete) return;
    activosFijosService.eliminarActivo(activoToDelete.id);
    refreshData();
    showNotification('Activo eliminado.');
    setActivoToDelete(null);
  };

  const getCategoriaIcon = (cat: CategoriaActivoFijo) => {
    switch (cat) {
      case 'COMPUTO': return Monitor;
      case 'VEHICULOS': return Truck;
      case 'MOBILIARIO': return Armchair;
      case 'MAQUINARIA': return Wrench;
      case 'EDIFICIOS': return Building2;
      case 'TERRENOS': return Globe;
      default: return Layers;
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Toast Notificación */}
      {toastMsg && (
        <div className="p-4 bg-emerald-950 border border-emerald-500/50 text-white rounded-2xl shadow-xl flex items-center justify-between animate-in fade-in slide-in-from-top duration-300">
          <div className="flex items-center gap-3">
            <div className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg">
              <CheckCircle size={18} />
            </div>
            <span className="text-xs font-semibold">{toastMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded-lg"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* HEADER PRINCIPAL */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 bg-emerald-600/10 border border-emerald-500/20 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0">
            <Building2 size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-lg font-bold text-slate-900">Activos Fijos y Depreciación</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                Ley 822 Art. 44 • Nicaragua (C$)
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Control de bienes tangibles, vidas útiles fiscales, cédula analítica y generación de asientos contables automáticos
            </p>
          </div>
        </div>

        {/* Acciones principales */}
        <div className="flex items-center gap-2 flex-wrap">
          {canExportar && (
            <>
              <button
                type="button"
                onClick={() => activosFijosService.exportarExcel()}
                className="px-3 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Descargar cédula analítica en formato Microsoft Excel (.xlsx)"
              >
                <FileSpreadsheet size={15} className="text-emerald-600" />
                <span className="hidden sm:inline">Cédula Excel (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={() => activosFijosService.exportarCSV()}
                className="px-3 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Exportar archivo CSV estándar"
              >
                <Download size={15} className="text-slate-500" />
                <span className="hidden sm:inline">CSV</span>
              </button>
            </>
          )}

          {canDepreciar && (
            <button
              type="button"
              onClick={() => setShowDepreciacionModal(true)}
              className="px-3.5 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Play size={14} className="fill-emerald-600 text-emerald-600" />
              <span>Ejecutar Depreciación Mensual</span>
            </button>
          )}

          {canCrear && (
            <button
              type="button"
              onClick={() => {
                setActivoAEditar(null);
                setShowNuevoModal(true);
              }}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus size={16} />
              <span>Nuevo Activo Fijo</span>
            </button>
          )}
        </div>
      </div>

      {/* TARJETAS KPI DE RESUMEN EJECUTIVO */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Activos Fijos Totales</span>
            <Building2 size={16} className="text-slate-400" />
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono text-slate-900">
            {totales.totalActivos} <span className="text-xs font-normal text-slate-500">({totales.activosVigentes} activos)</span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-1">
            Costo Histórico: C$ {totales.costoTotalAdquisicion.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Depreciación Acumulada</span>
            <TrendingDown size={16} className="text-rose-500" />
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono text-rose-600">
            C$ {totales.depreciacionAcumuladaTotal.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-1">
            Amortización acumulada histórica
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Valor Neto en Libros</span>
            <DollarSign size={16} className="text-emerald-500" />
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono text-emerald-700">
            C$ {totales.valorLibrosTotal.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-1">
            Costo menos amortizaciones
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Gasto Mensual Estimado</span>
            <Calendar size={16} className="text-sky-500" />
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono text-sky-700">
            C$ {totales.cuotaMensualGlobal.toLocaleString('es-NI', { minimumFractionDigits: 2 })} / mes
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-1">
            Imputación al Libro Diario
          </div>
        </div>

      </div>

      {/* PESTAÑAS DE NAVEGACIÓN SECUNDARIA */}
      <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pb-2 gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'catalogo', label: 'Catálogo de Bienes', count: activos.length },
            { id: 'cedula', label: 'Cédula Analítica Fiscal', badge: 'Ley 822' },
            { id: 'corridas', label: 'Historial de Depreciaciones', count: corridas.length },
            { id: 'normativa', label: 'Tabla Fiscal de Nicaragua', badge: 'Art. 44' },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id as any)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeSubTab === tab.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  activeSubTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}>
                  {tab.count}
                </span>
              )}
              {tab.badge && (
                <span className={`text-[9px] px-1.5 py-0.2 rounded-full uppercase font-bold tracking-wider ${
                  activeSubTab === tab.id ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* VISTA 1: CATÁLOGO DE BIENES ACTIVOS */}
      {activeSubTab === 'catalogo' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-4 sm:p-5">
          
          {/* Barra de Filtros */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar por código, bien, serie, placa o custodio..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                value={selectedCategoria}
                onChange={e => setSelectedCategoria(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700 cursor-pointer"
              >
                <option value="TODAS">Todas las Categorías</option>
                <option value="COMPUTO">Cómputo (50%)</option>
                <option value="VEHICULOS">Vehículos (20%)</option>
                <option value="MOBILIARIO">Mobiliario (20%)</option>
                <option value="MAQUINARIA">Maquinaria (10%)</option>
                <option value="EDIFICIOS">Edificios (5%)</option>
                <option value="TERRENOS">Terrenos (0%)</option>
              </select>

              <select
                value={selectedEstado}
                onChange={e => setSelectedEstado(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700 cursor-pointer"
              >
                <option value="TODOS">Todos los Estados</option>
                <option value="ACTIVO">Activos</option>
                <option value="EN_MANTENIMIENTO">En Mantenimiento</option>
                <option value="TOTALMENTE_DEPRECIADO">Depreciados</option>
                <option value="DADO_DE_BAJA">Dados de Baja</option>
                <option value="VENDIDO">Vendidos</option>
              </select>
            </div>
          </div>

          {/* Tabla de Activos */}
          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-mono border-b border-slate-200">
                <tr>
                  <th className="p-3">Código</th>
                  <th className="p-3">Bien / Descripción</th>
                  <th className="p-3">Categoría Fiscal</th>
                  <th className="p-3">Fecha Adquisición</th>
                  <th className="p-3 text-right">Costo (C$)</th>
                  <th className="p-3 text-right">Deprec. Acum.</th>
                  <th className="p-3 text-right">Valor Libros</th>
                  <th className="p-3">Custodio / Ubicación</th>
                  <th className="p-3 text-center">Estado</th>
                  <th className="p-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredActivos.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400 italic">
                      No se encontraron activos fijos con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  filteredActivos.map(a => {
                    const CatIcon = getCategoriaIcon(a.categoria);
                    const depAcum = activosFijosService.getDepreciacionAcumulada(a);
                    const vLibros = activosFijosService.getValorEnLibros(a);
                    const regla = REGLAS_FISCALES_NICARAGUA[a.categoria];

                    return (
                      <tr key={a.id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3 font-mono font-bold text-emerald-700">
                          {a.codigo}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-900">{a.nombre}</div>
                          {(a.marca || a.modelo || a.numeroSerie || a.placa) && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {[a.marca, a.modelo, a.placa ? `Placa: ${a.placa}` : '', a.numeroSerie ? `S/N: ${a.numeroSerie}` : ''].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <CatIcon size={14} className="text-emerald-600" />
                            <span className="font-medium text-[11px]">{regla.nombreCategoria}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {a.porcentajeAnual}% anual ({a.vidaUtilAnios} años)
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-600">
                          {a.fechaAdquisicion}
                        </td>
                        <td className="p-3 text-right font-mono font-semibold text-slate-900">
                          C$ {a.costoAdquisicion.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-mono text-rose-600 font-semibold">
                          C$ {depAcum.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-700">
                          C$ {vLibros.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-3">
                          <div className="text-slate-800 font-medium">{a.custodioNombre || 'Sin custodio'}</div>
                          <div className="text-[10px] text-slate-400">{a.ubicacion || 'Sede Central'}</div>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            a.estado === 'ACTIVO' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            a.estado === 'EN_MANTENIMIENTO' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                            a.estado === 'TOTALMENTE_DEPRECIADO' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                            a.estado === 'VENDIDO' ? 'bg-sky-50 text-sky-700 border border-sky-200' :
                            'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}>
                            {a.estado === 'ACTIVO' ? 'Activo' :
                             a.estado === 'EN_MANTENIMIENTO' ? 'Mtto.' :
                             a.estado === 'TOTALMENTE_DEPRECIADO' ? 'Depreciado' :
                             a.estado === 'VENDIDO' ? 'Vendido' : 'Baja'}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canCrear && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActivoAEditar(a);
                                  setShowNuevoModal(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                                title="Editar activo"
                              >
                                <Edit3 size={14} />
                              </button>
                            )}

                            {canBajaVenta && a.estado === 'ACTIVO' && (
                              <button
                                type="button"
                                onClick={() => setActivoABaja(a)}
                                className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                title="Dar de baja o registrar venta"
                              >
                                <TrendingDown size={14} />
                              </button>
                            )}

                            {canCrear && (
                              <button
                                type="button"
                                onClick={() => handleEliminarActivo(a.id, a.nombre)}
                                className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Eliminar activo"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* VISTA 2: CÉDULA ANALÍTICA FISCAL (LEY 822) */}
      {activeSubTab === 'cedula' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Cédula Analítica de Depreciación de Activos Fijos
              </h3>
              <p className="text-xs text-slate-500">
                Detalle exhaustivo de base depreciable, tasas vigentes, cuotas mensuales y cuentas contables NIIF
              </p>
            </div>
            {canExportar && (
              <button
                type="button"
                onClick={() => activosFijosService.exportarExcel()}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <FileSpreadsheet size={15} />
                <span>Descargar Cédula en Excel (.xlsx)</span>
              </button>
            )}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900 text-white text-[10px] uppercase font-mono">
                <tr>
                  <th className="p-3">Código</th>
                  <th className="p-3">Nombre del Bien</th>
                  <th className="p-3">Clasificación Legal</th>
                  <th className="p-3 text-right">Costo Original (C$)</th>
                  <th className="p-3 text-right">Valor Residual (C$)</th>
                  <th className="p-3 text-right">Base Depreciable</th>
                  <th className="p-3 text-center">Tasa Anual</th>
                  <th className="p-3 text-right">Cuota Mensual</th>
                  <th className="p-3 text-right">Deprec. Acumulada</th>
                  <th className="p-3 text-right">Valor Neto Libros</th>
                  <th className="p-3">Cuentas Contables</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activos.map(a => {
                  const regla = REGLAS_FISCALES_NICARAGUA[a.categoria];
                  const base = activosFijosService.getBaseDepreciable(a);
                  const cuotaMes = activosFijosService.getCuotaMensual(a);
                  const depAcum = activosFijosService.getDepreciacionAcumulada(a);
                  const vLibros = activosFijosService.getValorEnLibros(a);

                  return (
                    <tr key={a.id} className="hover:bg-slate-50/80">
                      <td className="p-3 font-mono font-bold text-emerald-700">{a.codigo}</td>
                      <td className="p-3 font-medium text-slate-900">{a.nombre}</td>
                      <td className="p-3 text-[11px] text-slate-600">{regla.nombreCategoria}</td>
                      <td className="p-3 text-right font-mono font-semibold">
                        C$ {a.costoAdquisicion.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-500">
                        C$ {(a.valorResidual || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-slate-800">
                        C$ {base.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-emerald-700">
                        {a.porcentajeAnual}%
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-sky-700">
                        C$ {cuotaMes.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold text-rose-600">
                        C$ {depAcum.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">
                        C$ {vLibros.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 font-mono text-[10px] text-slate-500">
                        <div>Activo: {a.cuentaActivoCodigo}</div>
                        <div>Dep.Acum: {a.cuentaDeprecAcumCodigo}</div>
                        <div>Gasto: {a.cuentaGastoDeprecCodigo}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold font-mono text-slate-900">
                <tr>
                  <td colSpan={3} className="p-3 text-right uppercase font-mono text-[11px]">Totales Generales:</td>
                  <td className="p-3 text-right">
                    C$ {totales.costoTotalAdquisicion.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right text-slate-500">
                    -
                  </td>
                  <td className="p-3 text-right">
                    C$ {totales.costoTotalAdquisicion - totales.depreciacionAcumuladaTotal > 0 ? (totales.costoTotalAdquisicion * 0.9).toFixed(2) : '0.00'}
                  </td>
                  <td className="p-3 text-center">-</td>
                  <td className="p-3 text-right text-sky-700">
                    C$ {totales.cuotaMensualGlobal.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right text-rose-600">
                    C$ {totales.depreciacionAcumuladaTotal.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right text-emerald-700">
                    C$ {totales.valorLibrosTotal.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* VISTA 3: HISTORIAL DE ASIENTOS DE DEPRECIACIÓN */}
      {activeSubTab === 'corridas' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Historial de Corridas de Depreciación Mensual
              </h3>
              <p className="text-xs text-slate-500">
                Asientos generados automáticamente en el Libro Diario contable
              </p>
            </div>
            {canDepreciar && (
              <button
                type="button"
                onClick={() => setShowDepreciacionModal(true)}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Play size={14} />
                <span>Ejecutar Nueva Depreciación</span>
              </button>
            )}
          </div>

          <div className="border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-mono border-b border-slate-200">
                <tr>
                  <th className="p-3">Período Fiscal</th>
                  <th className="p-3">Número de Asiento</th>
                  <th className="p-3">Fecha Ejecución</th>
                  <th className="p-3">Activos Procesados</th>
                  <th className="p-3 text-right">Total Depreciado (C$)</th>
                  <th className="p-3">Usuario Auditoría</th>
                  <th className="p-3 text-center">Estado Contable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {corridas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400 italic">
                      Aún no se han ejecutado corridas de depreciación contable. Presione "Ejecutar Nueva Depreciación" para contabilizar el período mensual.
                    </td>
                  </tr>
                ) : (
                  corridas.map((c, i) => (
                    <tr key={i} className="hover:bg-slate-50/80">
                      <td className="p-3 font-mono font-bold text-emerald-700">
                        {c.periodo}
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-900 flex items-center gap-1">
                        <FileText size={14} className="text-slate-400" />
                        <span>Asiento #{c.numeroAsiento || c.asientoId}</span>
                      </td>
                      <td className="p-3 font-mono text-slate-600">
                        {c.fechaEjecucion}
                      </td>
                      <td className="p-3 font-mono">
                        {c.totalActivos} activos
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">
                        C$ {c.totalDepreciado.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3 text-slate-600 font-medium">
                        {c.ejecutadoPor}
                      </td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Contabilizado
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VISTA 4: TABLA FISCAL LEY 822 ART. 44 */}
      {activeSubTab === 'normativa' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-5">
          <div className="flex items-start gap-3.5 pb-4 border-b border-slate-200">
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl">
              <Info size={22} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Parámetros Fiscales Oficiales de Nicaragua — Ley 822 (Art. 44)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Reglas legales de vida útil máxima y porcentajes de depreciación anual por línea recta aplicadas automáticamente en el ERP
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.values(REGLAS_FISCALES_NICARAGUA).map(regla => {
              const Icon = getCategoriaIcon(regla.categoria);
              return (
                <div key={regla.categoria} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:shadow-xs transition space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-2 bg-emerald-600/10 text-emerald-600 rounded-xl">
                        <Icon size={18} />
                      </div>
                      <span className="font-bold text-xs text-slate-900">{regla.nombreCategoria}</span>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      {regla.porcentajeAnual}% anual
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Vida Útil Legal:</span>
                      <span className="font-mono font-bold text-slate-800">
                        {regla.vidaUtilAnios > 0 ? `${regla.vidaUtilAnios} años (${regla.vidaUtilAnios * 12} meses)` : 'Indefinida (No amortizable)'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Tasa Mensual:</span>
                      <span className="font-mono font-semibold text-slate-700">
                        {regla.porcentajeMensual.toFixed(4)}% / mes
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Cuenta Activo:</span>
                      <span className="font-mono font-semibold text-slate-800">{regla.cuentaActivoCodigo}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Deprec. Acumulada:</span>
                      <span className="font-mono font-semibold text-slate-800">{regla.cuentaDeprecAcumCodigo || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Gasto Deprec.:</span>
                      <span className="font-mono font-semibold text-slate-800">{regla.cuentaGastoDeprecCodigo || 'N/A'}</span>
                    </div>
                  </div>

                  <div className="p-2 bg-white rounded-xl border border-slate-200 text-[10.5px] text-slate-500 font-mono">
                    {regla.baseLegal}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODALES */}
      <NuevoEditarActivoModal
        isOpen={showNuevoModal}
        onClose={() => {
          setShowNuevoModal(false);
          setActivoAEditar(null);
        }}
        onSave={handleSaveActivo}
        activoEditar={activoAEditar}
      />

      <EjecutarDepreciacionModal
        isOpen={showDepreciacionModal}
        onClose={() => setShowDepreciacionModal(false)}
        onSuccess={(msg) => {
          refreshData();
          showNotification(msg);
        }}
      />

      <BajaActivoModal
        isOpen={Boolean(activoABaja)}
        onClose={() => setActivoABaja(null)}
        activo={activoABaja}
        onSuccess={(msg) => {
          refreshData();
          showNotification(msg);
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(activoToDelete)}
        title="Eliminar Activo Fijo"
        message={
          activoToDelete
            ? `¿Está seguro de eliminar permanentemente el activo "${activoToDelete.nombre}"?\n\nEsta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Sí, Eliminar Activo"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmEliminarActivo}
        onCancel={() => setActivoToDelete(null)}
      />

    </div>
  );
}
