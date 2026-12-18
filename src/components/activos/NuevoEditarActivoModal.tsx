import React, { useState, useEffect, useMemo } from 'react';
import { X, Save, AlertCircle, Building2, Truck, Monitor, Armchair, Wrench, Globe, HelpCircle, Landmark } from 'lucide-react';
import { ActivoFijo, CategoriaActivoFijo } from '../../types';
import { REGLAS_FISCALES_NICARAGUA } from '../../services/activosFijosService';
import { accountingEngine } from '../../services/accountingEngine';
import { getOperationalBankAccounts } from '../../utils/systemOptions';
import { formatMoney } from '../../utils/formatters';
import { hoyLocal } from '../../utils/dateUtils';

interface NuevoEditarActivoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (activo: Partial<ActivoFijo> & { metodoPago?: string; cuentaPagoCodigo?: string }) => void;
  activoEditar?: ActivoFijo | null;
}

export default function NuevoEditarActivoModal({
  isOpen,
  onClose,
  onSave,
  activoEditar
}: NuevoEditarActivoModalProps) {
  const [categoria, setCategoria] = useState<CategoriaActivoFijo>('COMPUTO');
  const [nombre, setNombre] = useState('');
  const [codigo, setCodigo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [numeroSerie, setNumeroSerie] = useState('');
  const [placa, setPlaca] = useState('');
  const [fechaAdquisicion, setFechaAdquisicion] = useState(hoyLocal());
  const [fechaDisponibilidadUso, setFechaDisponibilidadUso] = useState(hoyLocal());
  const [costoAdquisicion, setCostoAdquisicion] = useState<number>(0);
  const [valorResidual, setValorResidual] = useState<number>(0);
  const [vidaUtilAnios, setVidaUtilAnios] = useState<number>(2);
  const [porcentajeAnual, setPorcentajeAnual] = useState<number>(50);
  const [vidaUtilFiscalAnios, setVidaUtilFiscalAnios] = useState<number>(2);
  const [porcentajeFiscalAnual, setPorcentajeFiscalAnual] = useState<number>(50);
  const [depreciacionAceleradaAutorizada, setDepreciacionAceleradaAutorizada] = useState(false);
  const [resolucionDgiAutorizacion, setResolucionDgiAutorizacion] = useState('');
  const [ubicacion, setUbicacion] = useState('Sede Central');
  const [custodioNombre, setCustodioNombre] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [facturaReferencia, setFacturaReferencia] = useState('');
  const [estado, setEstado] = useState<ActivoFijo['estado']>('ACTIVO');
  const [cuentaActivoCodigo, setCuentaActivoCodigo] = useState('');
  const [cuentaActivoNombre, setCuentaActivoNombre] = useState('');
  const [cuentaDeprecAcumCodigo, setCuentaDeprecAcumCodigo] = useState('');
  const [cuentaDeprecAcumNombre, setCuentaDeprecAcumNombre] = useState('');
  const [cuentaGastoDeprecCodigo, setCuentaGastoDeprecCodigo] = useState('');
  const [cuentaGastoDeprecNombre, setCuentaGastoDeprecNombre] = useState('');
  const [notas, setNotas] = useState('');
  const [metodoPago, setMetodoPago] = useState<'TRANSFERENCIA' | 'EFECTIVO' | 'CREDITO'>('TRANSFERENCIA');
  const [cuentaPagoCodigo, setCuentaPagoCodigo] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [availableBankAccounts, setAvailableBankAccounts] = useState(() => getOperationalBankAccounts());

  useEffect(() => {
    const refreshBanks = () => setAvailableBankAccounts(getOperationalBankAccounts());
    window.addEventListener('storage', refreshBanks);
    window.addEventListener('erp_settings_updated', refreshBanks);
    const unsub = accountingEngine.subscribe(refreshBanks);
    return () => {
      window.removeEventListener('storage', refreshBanks);
      window.removeEventListener('erp_settings_updated', refreshBanks);
      unsub();
    };
  }, []);

  // Auto-cargar datos al abrir modal o cambiar de modo edición
  useEffect(() => {
    if (activoEditar) {
      setCategoria(activoEditar.categoria);
      setNombre(activoEditar.nombre);
      setCodigo(activoEditar.codigo);
      setDescripcion(activoEditar.descripcion || '');
      setMarca(activoEditar.marca || '');
      setModelo(activoEditar.modelo || '');
      setNumeroSerie(activoEditar.numeroSerie || '');
      setPlaca(activoEditar.placa || '');
      setFechaAdquisicion(activoEditar.fechaAdquisicion);
      setFechaDisponibilidadUso(activoEditar.fechaDisponibilidadUso || activoEditar.fechaAdquisicion);
      setCostoAdquisicion(activoEditar.costoAdquisicion);
      setValorResidual(activoEditar.valorResidual || 0);
      setVidaUtilAnios(activoEditar.vidaUtilAnios);
      setPorcentajeAnual(activoEditar.porcentajeAnual);
      setVidaUtilFiscalAnios(activoEditar.vidaUtilFiscalAnios || activoEditar.vidaUtilAnios);
      setPorcentajeFiscalAnual(activoEditar.porcentajeFiscalAnual || activoEditar.porcentajeAnual);
      setDepreciacionAceleradaAutorizada(Boolean(activoEditar.depreciacionAceleradaAutorizada));
      setResolucionDgiAutorizacion(activoEditar.resolucionDgiAutorizacion || '');
      setUbicacion(activoEditar.ubicacion || 'Sede Central');
      setCustodioNombre(activoEditar.custodioNombre || '');
      setProveedor(activoEditar.proveedor || '');
      setFacturaReferencia(activoEditar.facturaReferencia || '');
      setEstado(activoEditar.estado);
      setCuentaActivoCodigo(activoEditar.cuentaActivoCodigo);
      setCuentaActivoNombre(activoEditar.cuentaActivoNombre || '');
      setCuentaDeprecAcumCodigo(activoEditar.cuentaDeprecAcumCodigo);
      setCuentaDeprecAcumNombre(activoEditar.cuentaDeprecAcumNombre || '');
      setCuentaGastoDeprecCodigo(activoEditar.cuentaGastoDeprecCodigo);
      setCuentaGastoDeprecNombre(activoEditar.cuentaGastoDeprecNombre || '');
      setNotas(activoEditar.notas || '');
      setMetodoPago(((activoEditar as any).metodoPago as any) || 'TRANSFERENCIA');
      setCuentaPagoCodigo((activoEditar as any).cuentaPagoCodigo || availableBankAccounts[0]?.codigo || accountingEngine.getConfiguredAccountCode('bancos', ''));
      setErrorMsg('');
    } else {
      const regla = REGLAS_FISCALES_NICARAGUA['COMPUTO'];
      setCategoria('COMPUTO');
      setNombre('');
      setCodigo('');
      setDescripcion('');
      setMarca('');
      setModelo('');
      setNumeroSerie('');
      setPlaca('');
      setFechaAdquisicion(hoyLocal());
      setFechaDisponibilidadUso(hoyLocal());
      setCostoAdquisicion(0);
      setValorResidual(0);
      setVidaUtilAnios(regla.vidaUtilAnios);
      setPorcentajeAnual(regla.porcentajeAnual);
      setVidaUtilFiscalAnios(regla.vidaUtilAnios);
      setPorcentajeFiscalAnual(regla.porcentajeAnual);
      setDepreciacionAceleradaAutorizada(false);
      setResolucionDgiAutorizacion('');
      setUbicacion('Sede Central');
      setCustodioNombre('');
      setProveedor('');
      setFacturaReferencia('');
      setEstado('ACTIVO');
      setCuentaActivoCodigo('');
      setCuentaActivoNombre(regla.cuentaActivoNombre || 'Activo Fijo');
      setCuentaDeprecAcumCodigo('');
      setCuentaDeprecAcumNombre(regla.cuentaDeprecAcumNombre || 'Depreciación Acumulada');
      setCuentaGastoDeprecCodigo('');
      setCuentaGastoDeprecNombre(regla.cuentaGastoDeprecNombre || 'Gasto por Depreciación');
      setNotas('');
      setMetodoPago('TRANSFERENCIA');
      setCuentaPagoCodigo(availableBankAccounts[0]?.codigo || '');
      setErrorMsg('');
    }
  }, [activoEditar, isOpen, availableBankAccounts]);

  // Al cambiar de categoría en modo creación, prellenar vida útil financiera de referencia
  const handleCategoriaChange = (newCat: CategoriaActivoFijo) => {
    setCategoria(newCat);
    const regla = REGLAS_FISCALES_NICARAGUA[newCat];
    if (regla && !activoEditar) {
      setVidaUtilAnios(regla.vidaUtilAnios);
      setPorcentajeAnual(regla.porcentajeAnual);
      setVidaUtilFiscalAnios(regla.vidaUtilAnios);
      setPorcentajeFiscalAnual(regla.porcentajeAnual);
      setCuentaActivoCodigo('');
      setCuentaActivoNombre(regla.cuentaActivoNombre || 'Activo Fijo');
      setCuentaDeprecAcumCodigo('');
      setCuentaDeprecAcumNombre(newCat === 'TERRENOS' ? '' : (regla.cuentaDeprecAcumNombre || 'Depreciación Acumulada'));
      setCuentaGastoDeprecCodigo('');
      setCuentaGastoDeprecNombre(newCat === 'TERRENOS' ? '' : (regla.cuentaGastoDeprecNombre || 'Gasto por Depreciación'));

      // Sugerencia estándar de valor residual (10% sugerido para vehículos/edificios)
      if (costoAdquisicion > 0 && valorResidual === 0) {
        if (newCat === 'VEHICULOS' || newCat === 'EDIFICIOS') {
          setValorResidual(Math.round(costoAdquisicion * 0.10));
        }
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!nombre.trim()) {
      setErrorMsg('Por favor ingrese el nombre o descripción del activo fijo.');
      return;
    }
    if (costoAdquisicion <= 0) {
      setErrorMsg('El costo de adquisición debe ser mayor a 0.');
      return;
    }

    if (!activoEditar) {
      if (!accountingEngine.isPeriodoAbierto(fechaAdquisicion)) {
        setErrorMsg(`Operación bloqueada: El período del ${fechaAdquisicion} (${fechaAdquisicion.slice(0, 7)}) está cerrado.`);
        return;
      }
    }

    try {
      onSave({
        id: activoEditar ? activoEditar.id : undefined,
        codigo: codigo.trim() || undefined,
        nombre: nombre.trim(),
        descripcion: descripcion.trim(),
        categoria,
        marca: marca.trim(),
        modelo: modelo.trim(),
        numeroSerie: numeroSerie.trim(),
        placa: placa.trim(),
        fechaAdquisicion,
        fechaDisponibilidadUso,
        costoAdquisicion: Number(costoAdquisicion),
        valorResidual: Number(valorResidual || 0),
        vidaUtilAnios: Number(vidaUtilAnios),
        porcentajeAnual: Number(porcentajeAnual),
        vidaUtilContableAnios: Number(vidaUtilAnios),
        porcentajeContableAnual: Number(porcentajeAnual),
        valorResidualContable: Number(valorResidual || 0),
        vidaUtilFiscalAnios: Number(vidaUtilFiscalAnios),
        porcentajeFiscalAnual: Number(porcentajeFiscalAnual),
        depreciacionAceleradaAutorizada,
        resolucionDgiAutorizacion: resolucionDgiAutorizacion.trim() || undefined,
        metodoDepreciacion: 'LINEA_RECTA',
        ubicacion: ubicacion.trim(),
        custodioNombre: custodioNombre.trim(),
        proveedor: proveedor.trim(),
        facturaReferencia: facturaReferencia.trim(),
        estado,
        cuentaActivoCodigo,
        cuentaActivoNombre,
        cuentaDeprecAcumCodigo,
        cuentaDeprecAcumNombre,
        cuentaGastoDeprecCodigo,
        cuentaGastoDeprecNombre,
        notas: notas.trim(),
        metodoPago,
        cuentaPagoCodigo: metodoPago === 'TRANSFERENCIA' ? cuentaPagoCodigo : undefined
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se puede registrar el activo fijo.');
    }
  };

  if (!isOpen) return null;

  const reglaActual = REGLAS_FISCALES_NICARAGUA[categoria];
  const baseDepreciable = Math.max(0, costoAdquisicion - valorResidual);
  const cuotaAnualEstimada = vidaUtilAnios > 0 ? (baseDepreciable * (porcentajeAnual / 100)) : 0;
  const cuotaMensualEstimada = cuotaAnualEstimada / 12;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        
        {/* Cabecera */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/10 border border-emerald-500/20 text-emerald-600 flex items-center justify-center">
              <Building2 size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {activoEditar ? 'Editar Activo Fijo' : 'Registrar Nuevo Activo Fijo'}
              </h3>
              <p className="text-xs text-slate-500">
                Parámetros fiscales y vida útil según Ley 822 de Nicaragua (Art. 44)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-xl transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Formulario con Scroll */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle size={15} className="text-rose-600 shrink-0" />
                <span className="font-semibold">{errorMsg}</span>
              </div>
              <button type="button" onClick={() => setErrorMsg('')} className="font-bold text-rose-700 cursor-pointer">✕</button>
            </div>
          )}
          
          {/* Fila 1: Selección de Categoría Fiscal */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Categoría Fiscal (Ley 822 Art. 44) *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {[
                { id: 'COMPUTO', label: 'Cómputo (2a / 50%)', icon: Monitor },
                { id: 'VEHICULOS', label: 'Vehículos (5a / 20%)', icon: Truck },
                { id: 'MOBILIARIO', label: 'Mobiliario (5a / 20%)', icon: Armchair },
                { id: 'MAQUINARIA', label: 'Maquinaria (10a / 10%)', icon: Wrench },
                { id: 'EDIFICIOS', label: 'Edificios (20a / 5%)', icon: Building2 },
                { id: 'TERRENOS', label: 'Terrenos (0%)', icon: Globe },
              ].map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleCategoriaChange(item.id as CategoriaActivoFijo)}
                  className={`flex flex-col items-center text-center p-2.5 rounded-xl border transition cursor-pointer ${
                    categoria === item.id
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800 shadow-xs ring-1 ring-emerald-500'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <item.icon size={18} className={categoria === item.id ? 'text-emerald-600' : 'text-slate-400'} />
                  <span className="text-[11px] font-bold mt-1.5 leading-tight">{item.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-2.5 p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 text-xs text-emerald-800">
              <HelpCircle size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>{reglaActual.nombreCategoria}:</strong> {reglaActual.baseLegal}.
                {reglaActual.depreciable 
                  ? ` Cuota mensual legal: ${(reglaActual.porcentajeMensual).toFixed(4)}% sobre costo menos valor residual.` 
                  : ' No genera cuota de depreciación por tener vida útil indefinida.'}
              </span>
            </div>
          </div>

          {/* Fila 2: Datos Generales */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Código del Activo
              </label>
              <input
                type="text"
                value={codigo || ''}
                onChange={e => setCodigo(e.target.value)}
                placeholder="Autogenerado (ej: CPT-001)"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombre o Descripción Principal del Bien *
              </label>
              <input
                type="text"
                required
                value={nombre || ''}
                onChange={e => setNombre(e.target.value)}
                placeholder="Ej: Computadora Dell Servidor POS con SAI"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
              />
            </div>
          </div>

          {/* Fila 3: Identificación Física */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Marca</label>
              <input
                type="text"
                value={marca || ''}
                onChange={e => setMarca(e.target.value)}
                placeholder="Ej: Dell / Toyota"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Modelo</label>
              <input
                type="text"
                value={modelo || ''}
                onChange={e => setModelo(e.target.value)}
                placeholder="Ej: OptiPlex 7090"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Número de Serie</label>
              <input
                type="text"
                value={numeroSerie || ''}
                onChange={e => setNumeroSerie(e.target.value)}
                placeholder="SN-12345678"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Placa (si es vehículo)</label>
              <input
                type="text"
                value={placa || ''}
                onChange={e => setPlaca(e.target.value)}
                placeholder="M 000-000"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
              />
            </div>
          </div>

          {/* Fila 4: Valores Monetarios y Depreciación */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>Valores y Cálculo de Depreciación (Córdobas C$)</span>
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fecha Adquisición *
                </label>
                <input
                  type="date"
                  required
                  value={fechaAdquisicion}
                  onChange={e => {
                    setFechaAdquisicion(e.target.value);
                    if (!fechaDisponibilidadUso || fechaDisponibilidadUso === fechaAdquisicion) {
                      setFechaDisponibilidadUso(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                  <span>Puesta en Marcha *</span>
                </label>
                <input
                  type="date"
                  required
                  value={fechaDisponibilidadUso}
                  onChange={e => setFechaDisponibilidadUso(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                  title="NIC 16: La depreciación inicia cuando el activo está disponible para su uso"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Costo Histórico (C$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={costoAdquisicion || ''}
                  onChange={e => setCostoAdquisicion(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Valor Residual / Rescate (C$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={valorResidual || ''}
                  onChange={e => setValorResidual(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Vida Útil (Años)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={vidaUtilAnios}
                  onChange={e => {
                    const v = parseInt(e.target.value) || 0;
                    setVidaUtilAnios(v);
                    if (v > 0) setPorcentajeAnual(Number((100 / v).toFixed(2)));
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Cuadro de resumen en vivo */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/80 text-xs">
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 block font-semibold">Base Depreciable</span>
                <span className="text-xs font-bold text-slate-800 font-mono">
                  C$ {baseDepreciable.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 block font-semibold">Tasa Anual</span>
                <span className="text-xs font-bold text-emerald-600 font-mono">
                  {porcentajeAnual}% anual
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                <span className="text-[10px] text-slate-400 block font-semibold">Cuota Anual Estimada</span>
                <span className="text-xs font-bold text-slate-800 font-mono">
                  C$ {cuotaAnualEstimada.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                <span className="text-[10px] text-emerald-700 block font-bold">Cuota Mensual Estimada</span>
                <span className="text-xs font-bold text-emerald-700 font-mono">
                  C$ {cuotaMensualEstimada.toLocaleString('es-NI', { minimumFractionDigits: 2 })} / mes
                </span>
              </div>
            </div>
          </div>

          {/* Fila 5: Cuentas Contables Asignadas */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Cuentas Contables del Asiento Automático (Catálogo de Cuentas)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Cuenta Activo Fijo
                </label>
                <input
                  type="text"
                  value={cuentaActivoCodigo || ''}
                  onChange={e => setCuentaActivoCodigo(e.target.value)}
                  placeholder="Ej. Código cuenta activo"
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 font-mono"
                />
                <span className="text-[10px] text-slate-400 truncate block mt-0.5">{cuentaActivoNombre}</span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Cuenta Deprec. Acumulada
                </label>
                <input
                  type="text"
                  value={cuentaDeprecAcumCodigo || ''}
                  onChange={e => setCuentaDeprecAcumCodigo(e.target.value)}
                  placeholder="Ej. Código deprec. acum."
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 font-mono"
                />
                <span className="text-[10px] text-slate-400 truncate block mt-0.5">{cuentaDeprecAcumNombre}</span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Cuenta Gasto Depreciación
                </label>
                <input
                  type="text"
                  value={cuentaGastoDeprecCodigo || ''}
                  onChange={e => setCuentaGastoDeprecCodigo(e.target.value)}
                  placeholder="Ej. Código gasto deprec."
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 font-mono"
                />
                <span className="text-[10px] text-slate-400 truncate block mt-0.5">{cuentaGastoDeprecNombre}</span>
              </div>
            </div>
          </div>

          {/* Fila 6: Custodio y Ubicación */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Custodio Responsable</label>
              <input
                type="text"
                value={custodioNombre || ''}
                onChange={e => setCustodioNombre(e.target.value)}
                placeholder="Nombre del empleado / cargo"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ubicación Física</label>
              <input
                type="text"
                value={ubicacion || ''}
                onChange={e => setUbicacion(e.target.value)}
                placeholder="Sucursal, Bodega o Oficina"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estado Operativo</label>
              <select
                value={estado || 'ACTIVO'}
                onChange={e => setEstado(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ACTIVO">Activo y Operativo</option>
                <option value="EN_MANTENIMIENTO">En Mantenimiento</option>
                <option value="TOTALMENTE_DEPRECIADO">Totalmente Depreciado</option>
                <option value="DADO_DE_BAJA">Dado de Baja</option>
                <option value="VENDIDO">Vendido / Enajenado</option>
              </select>
            </div>
          </div>

          {/* Fila 7: Proveedor y Factura */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Proveedor de Compra</label>
              <input
                type="text"
                value={proveedor || ''}
                onChange={e => setProveedor(e.target.value)}
                placeholder="Razón social del proveedor"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Factura de Compra / Póliza</label>
              <input
                type="text"
                value={facturaReferencia || ''}
                onChange={e => setFacturaReferencia(e.target.value)}
                placeholder="Número de factura o documento de origen"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Fila 7.1: Forma de Pago de Adquisición */}
          {!activoEditar && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Landmark size={14} className="text-emerald-600" />
                  <span>Forma de Pago y Origen de Fondos</span>
                </h4>
                {costoAdquisicion > 0 && (
                  <span className="text-[11px] font-mono font-bold text-slate-600">
                    Desembolso total (Cuota Fija, costo absorbido): C$ {formatMoney(Number(costoAdquisicion))}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Método de Pago *</label>
                  <select
                    value={metodoPago}
                    onChange={e => { setMetodoPago(e.target.value as any); setErrorMsg(''); }}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    <option value="TRANSFERENCIA">Transferencia / Cheque Bancario</option>
                    <option value="EFECTIVO">Efectivo (Caja General)</option>
                    <option value="CREDITO">Crédito (Cuenta por Pagar Proveedor)</option>
                  </select>
                </div>

                {metodoPago === 'TRANSFERENCIA' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Cuenta Bancaria Origen</label>
                    <select
                      value={cuentaPagoCodigo}
                      onChange={e => { setCuentaPagoCodigo(e.target.value); setErrorMsg(''); }}
                      className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      {availableBankAccounts.length === 0 ? (
                        <option value="">Banco Principal</option>
                      ) : (
                        availableBankAccounts.map(b => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.nombre}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Notas */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Observaciones / Notas Adicionales</label>
            <textarea
              rows={2}
              value={notas || ''}
              onChange={e => setNotas(e.target.value)}
              placeholder="Detalles sobre seguro, estado físico, mantenimientos programados..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
            />
          </div>

        </form>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-xl transition cursor-pointer"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleSubmit}
            className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Save size={15} />
            <span>{activoEditar ? 'Guardar Cambios' : 'Registrar Activo'}</span>
          </button>
        </div>

      </div>
    </div>
  );
}
