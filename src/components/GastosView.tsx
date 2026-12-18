import React, { useState, useEffect, useMemo } from 'react';
import { 
  DollarSign, Plus, Search, Calendar, FileText, CheckCircle2, ShieldCheck, Tag, 
  Building2, Layers, PieChart, Filter, Download, Printer, Eye, Trash2, Edit3, 
  AlertTriangle, Wallet, Percent, ArrowUpRight, ArrowDownRight, ArrowLeft, ArrowRight,
  X, ChevronRight, TrendingUp, BarChart3, Clock, Check, RefreshCw, Landmark,
  CreditCard, User, FileSpreadsheet, Receipt, SlidersHorizontal, Ban
} from 'lucide-react';
import { Gasto, GastoPago, GastoFijo, FrecuenciaGastoFijo, CentroCosto, CategoriaGasto, TipoDocumentoGasto, Supplier } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { accountingEngine } from '../services/accountingEngine';
import { getOperationalBankAccounts } from '../utils/systemOptions';
import { hasActiveSession, authHeaders } from '../utils/safeFetch';
import { formatMoney, formatCurrency } from '../utils/formatters';
import { hoyLocal } from '../utils/dateUtils';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import { sanitizeCsvCell } from '../utils/sanitizeExport';

const LEGACY_PRELOADED_TIPOS_DOC_IDS = new Set([
  'td_fac_elec',
  'td_boleta',
  'td_servicios',
  'td_honorarios',
  'td_vale_caja',
  'td_comp_interno',
]);

function stripPreloadedTiposDocumento(items: unknown): TipoDocumentoGasto[] {
  if (!Array.isArray(items)) return [];
  return items.filter(
    (td: any) => td && !LEGACY_PRELOADED_TIPOS_DOC_IDS.has(String(td.id || '').trim())
  );
}


interface GastosViewProps {
  initialSuppliers?: Supplier[];
}

function readCachedList<T>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return null;
  }
}

function sanitizeCachedCentrosCostos(items: unknown): CentroCosto[] {
  if (!Array.isArray(items)) return [];
  const hasLegacy = items.some((c: any) => c?.responsable === 'Lic. Claudia Ruiz' || c?.codigo === 'CC-ADM-01');
  return hasLegacy ? [] : (items as CentroCosto[]);
}

function sanitizeCachedCategorias(items: unknown): CategoriaGasto[] {
  if (!Array.isArray(items)) return [];
  const hasLegacy = items.some((cat: any) => cat?.codigo === 'CAT-SERV');
  return hasLegacy ? [] : (items as CategoriaGasto[]);
}

export default function GastosView({ initialSuppliers }: GastosViewProps = {}) {
  const { can } = useUserPermissions();
  const canCrearGasto = can('gastos.crear');
  const canCentros = can('gastos.centros');
  const canAnularGasto = can('gastos.anular');
  const canExportar = can('reportes.exportar') || can('gastos.ver');

  // Pestañas principales (3 submódulos: Registro, Gastos Fijos y Parámetros)
  const [activeSubTab, setActiveSubTab] = useState<'gastos' | 'gastos_fijos' | 'parametros'>('gastos');
  const [paramSubTab, setParamSubTab] = useState<'categorias' | 'centros_costos' | 'tipos_documento' | 'analisis'>('categorias');

  // Estado de Datos (hidratación inmediata desde caché local para apertura instantánea sin bloqueo)
  const [gastos, setGastos] = useState<Gasto[]>(() => readCachedList<Gasto>('erp_gastos') ?? []);
  const [gastosLoaded, setGastosLoaded] = useState(false);
  const [gastosFijos, setGastosFijos] = useState<GastoFijo[]>(() => readCachedList<GastoFijo>('erp_gastos_fijos') ?? []);
  const [gastosFijosLoaded, setGastosFijosLoaded] = useState(false);
  const [centrosCostos, setCentrosCostos] = useState<CentroCosto[]>(() => sanitizeCachedCentrosCostos(readCachedList<CentroCosto>('erp_centros_costos')));
  const [centrosCostosLoaded, setCentrosCostosLoaded] = useState(false);
  const [categorias, setCategorias] = useState<CategoriaGasto[]>(() => sanitizeCachedCategorias(readCachedList<CategoriaGasto>('erp_categorias_gastos')));
  const [categoriasLoaded, setCategoriasLoaded] = useState(false);
  const [tiposDocumento, setTiposDocumento] = useState<TipoDocumentoGasto[]>(() => stripPreloadedTiposDocumento(readCachedList<TipoDocumentoGasto>('erp_tipos_documento_gastos')));
  const [tiposDocLoaded, setTiposDocLoaded] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => {
    if (Array.isArray(initialSuppliers) && initialSuppliers.length > 0) return initialSuppliers;
    return readCachedList<Supplier>('pos_suppliers') ?? [];
  });
  const [loading, setLoading] = useState<boolean>(() => readCachedList<Gasto>('erp_gastos') === null);

  useEffect(() => {
    if (Array.isArray(initialSuppliers) && initialSuppliers.length > 0) {
      setSuppliers(initialSuppliers);
    }
  }, [initialSuppliers]);

  // Configuración de Moneda e Impuestos del Sistema
  const [systemCurrency, setSystemCurrency] = useState('C$');
  const [taxName, setTaxName] = useState('IVA');
  const [taxRate, setTaxRate] = useState(15);

  useEffect(() => {
    try {
      const savedSettings = localStorage.getItem('erp_parametros_generales');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        if (parsed.monedaPrincipal === 'NIO') setSystemCurrency('C$');
        else if (parsed.monedaPrincipal === 'USD') setSystemCurrency('$');
        
        if (parsed.ivaConfig?.nombreImpuesto || parsed.nombreImpuesto) {
          setTaxName(parsed.ivaConfig?.nombreImpuesto || parsed.nombreImpuesto);
        }
        const tasa = typeof parsed.ivaConfig?.tasaGeneral === 'number'
          ? parsed.ivaConfig.tasaGeneral
          : (typeof parsed.iva?.tasaPorcentaje === 'number'
              ? parsed.iva.tasaPorcentaje
              : (Number(parsed.tasaIva || parsed.ivaTasa || parsed.igvTasa) || 15));
        setTaxRate(tasa);
      }
    } catch (e) {
      console.warn('Error reading system params:', e);
    }
  }, []);

  // Filtros de Gastos
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCentroCosto, setFilterCentroCosto] = useState('todos');
  const [filterCategoria, setFilterCategoria] = useState('todos');
  const [filterMetodoPago, setFilterMetodoPago] = useState('todos');
  const [filterEstado, setFilterEstado] = useState('todos');
  const [filterFechaInicio, setFilterFechaInicio] = useState('');
  const [filterFechaFin, setFilterFechaFin] = useState('');

  // Modales
  const [showModalGasto, setShowModalGasto] = useState(false);
  const [showModalGastoFijo, setShowModalGastoFijo] = useState(false);
  const [showModalCentroCosto, setShowModalCentroCosto] = useState(false);
  const [showModalCategoria, setShowModalCategoria] = useState(false);
  const [showModalTipoDocumento, setShowModalTipoDocumento] = useState(false);
  const [selectedGastoDetail, setSelectedGastoDetail] = useState<Gasto | null>(null);
  const [selectedCCDetail, setSelectedCCDetail] = useState<CentroCosto | null>(null);

  // Estado del modal de Pago de Gasto Pendiente
  const [payingGasto, setPayingGasto] = useState<Gasto | null>(null);
  const [payMonto, setPayMonto] = useState('');
  const [payFecha, setPayFecha] = useState(() => hoyLocal());
  const [payMetodoPago, setPayMetodoPago] = useState('EFECTIVO');
  const [payCajaBanco, setPayCajaBanco] = useState('CAJA-PRINCIPAL');
  const [payReferencia, setPayReferencia] = useState('');
  const [payNotas, setPayNotas] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');

  // Estado del modal de Anulación de Gasto (nunca borrado físico)
  const [voidingGasto, setVoidingGasto] = useState<Gasto | null>(null);
  const [voidMotivo, setVoidMotivo] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState('');

  // Estado de edición y pasos del registro de gasto
  const [gastoStep, setGastoStep] = useState<'document' | 'payment'>('document');
  const [editingGasto, setEditingGasto] = useState<Gasto | null>(null);
  const [payingFromGastoFijo, setPayingFromGastoFijo] = useState<GastoFijo | null>(null);
  const [editingGastoFijo, setEditingGastoFijo] = useState<GastoFijo | null>(null);
  const [editingCentroCosto, setEditingCentroCosto] = useState<CentroCosto | null>(null);
  const [editingCategoria, setEditingCategoria] = useState<CategoriaGasto | null>(null);
  const [editingTipoDocumento, setEditingTipoDocumento] = useState<TipoDocumentoGasto | null>(null);

  // Formulario Nuevo / Editar Gasto
  const [formConcepto, setFormConcepto] = useState('');
  const [formCentroCostoId, setFormCentroCostoId] = useState('');
  const [formCategoriaId, setFormCategoriaId] = useState('');
  const [formSubcategoria, setFormSubcategoria] = useState('');
  const [formMontoBase, setFormMontoBase] = useState('');
  const [formAplicaImpuesto, setFormAplicaImpuesto] = useState(false);
  const [formTasaImpuesto, setFormTasaImpuesto] = useState(0);
  const [formAplicaRetencion, setFormAplicaRetencion] = useState(false);
  const [formTasaRetencion, setFormTasaRetencion] = useState(0);
  const [formProveedor, setFormProveedor] = useState('');
  const [formProveedorRuc, setFormProveedorRuc] = useState('');
  const [formTipoComprobante, setFormTipoComprobante] = useState('');
  const [formNumeroComprobante, setFormNumeroComprobante] = useState('');
  const [formFecha, setFormFecha] = useState(() => new Date().toISOString().split('T')[0]);
  const [formFechaVencimiento, setFormFechaVencimiento] = useState('');

  const configuredCajaCode = 'CAJA-PRINCIPAL';
  const configuredBancoCode = '';

  const availableCashAccounts = useMemo(
    () => [
      { codigo: 'CAJA-PRINCIPAL', nombre: 'Caja General (Córdobas C$)', moneda: 'NIO' },
      { codigo: 'CAJA-CHICA', nombre: 'Caja Chica Operativa (C$)', moneda: 'NIO' },
    ],
    []
  );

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

  const [formMetodoPago, setFormMetodoPago] = useState('EFECTIVO');
  const [formCajaBanco, setFormCajaBanco] = useState('CAJA-PRINCIPAL');

  useEffect(() => {
    if (formMetodoPago === 'EFECTIVO') {
      if (!formCajaBanco || !availableCashAccounts.some(c => c.codigo === formCajaBanco)) {
        setFormCajaBanco(availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');
      }
    } else {
      if (!formCajaBanco || (availableBankAccounts.length > 0 && !availableBankAccounts.some(b => b.codigo === formCajaBanco))) {
        setFormCajaBanco(availableBankAccounts[0]?.codigo || '');
      }
    }
  }, [formMetodoPago, availableCashAccounts, availableBankAccounts]);
  const [formReferenciaPago, setFormReferenciaPago] = useState('');
  const [formEstadoPago, setFormEstadoPago] = useState('PAGADO');
  const [formNotas, setFormNotas] = useState('');
  const [submittingGasto, setSubmittingGasto] = useState(false);
  const [errorMsgGasto, setErrorMsgGasto] = useState('');
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Formulario Centro de Costo
  const [ccCodigo, setCcCodigo] = useState('');
  const [ccNombre, setCcNombre] = useState('');
  const [ccDepartamento, setCcDepartamento] = useState('');
  const [ccResponsable, setCcResponsable] = useState('');
  const [ccPresupuestoMensual, setCcPresupuestoMensual] = useState('');
  const [ccPresupuestoAnual, setCcPresupuestoAnual] = useState('');
  const [ccDescripcion, setCcDescripcion] = useState('');
  const [ccColor, setCcColor] = useState('blue');
  const [ccEstado, setCcEstado] = useState<'Activo' | 'Inactivo'>('Activo');

  // Formulario Categoría de Gasto
  const [catCodigo, setCatCodigo] = useState('');
  const [catNombre, setCatNombre] = useState('');
  const [catTipoGasto, setCatTipoGasto] = useState<'Operativo' | 'Administrativo' | 'Ventas' | 'Financiero'>('Operativo');
  const [catPresupuestoMensual, setCatPresupuestoMensual] = useState('');
  const [catSubcategoriasStr, setCatSubcategoriasStr] = useState('');
  const [catDescripcion, setCatDescripcion] = useState('');
  const [catColor, setCatColor] = useState('blue');
  const [catEstado, setCatEstado] = useState<'Activa' | 'Inactiva'>('Activa');

  // Formulario Tipo de Documento
  const [tdCodigo, setTdCodigo] = useState('');
  const [tdNombre, setTdNombre] = useState('');
  const [tdPrefijo, setTdPrefijo] = useState('');
  const [tdRequiereNumero, setTdRequiereNumero] = useState(true);
  const [tdAplicaIva, setTdAplicaIva] = useState(true);
  const [tdAplicaRetencion, setTdAplicaRetencion] = useState(false);
  const [tdDescripcion, setTdDescripcion] = useState('');
  const [tdEstado, setTdEstado] = useState<'Activo' | 'Inactivo'>('Activo');

  // Formulario Gasto Fijo
  const [gfCodigo, setGfCodigo] = useState('');
  const [gfNombre, setGfNombre] = useState('');
  const [gfCategoriaId, setGfCategoriaId] = useState('');
  const [gfCategoriaCustom, setGfCategoriaCustom] = useState('');
  const [gfCentroCostoId, setGfCentroCostoId] = useState('');
  const [gfProveedor, setGfProveedor] = useState('');
  const [gfMonto, setGfMonto] = useState('');
  const [gfFrecuencia, setGfFrecuencia] = useState<FrecuenciaGastoFijo>('MENSUAL');
  const [gfDiaVencimiento, setGfDiaVencimiento] = useState('1');
  const [gfFechaInicio, setGfFechaInicio] = useState(() => hoyLocal());
  const [gfMetodoPago, setGfMetodoPago] = useState('EFECTIVO');
  const [gfEstado, setGfEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [gfNotas, setGfNotas] = useState('');

  // Carga de datos iniciales: 1 sola petición agrupada (bootstrap) + respaldo en paralelo sin bloquear si ya hay caché
  const fetchData = async () => {
    const hasLocalSnapshot = readCachedList<Gasto>('erp_gastos') !== null;
    if (!hasLocalSnapshot) {
      setLoading(true);
    }

    const headers = authHeaders();
    const fetchJson = async (url: string) => {
      const res = await fetch(url, { headers, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    };

    try {
      // Intento principal: un solo viaje HTTP con todas las colecciones en paralelo en el servidor
      let bootstrapped = false;
      try {
        const boot = await fetchJson('/api/gastos/bootstrap');
        if (boot && typeof boot === 'object' && Array.isArray(boot.gastos)) {
          const listG: Gasto[] = boot.gastos;
          const listCC: CentroCosto[] = Array.isArray(boot.centrosCostos) ? boot.centrosCostos : [];
          const listCat: CategoriaGasto[] = Array.isArray(boot.categorias) ? boot.categorias : [];
          const listTD = stripPreloadedTiposDocumento(boot.tiposDocumento);
          const listGF: GastoFijo[] = Array.isArray(boot.gastosFijos) ? boot.gastosFijos : [];

          setGastos(listG);
          setCentrosCostos(listCC);
          setCategorias(listCat);
          setTiposDocumento(listTD);
          setGastosFijos(listGF);

          setGastosLoaded(true);
          setCentrosCostosLoaded(true);
          setCategoriasLoaded(true);
          setTiposDocLoaded(true);
          setGastosFijosLoaded(true);
          setLoading(false);

          try { localStorage.setItem('erp_gastos', JSON.stringify(listG)); } catch {}
          try { localStorage.setItem('erp_centros_costos', JSON.stringify(listCC)); } catch {}
          try { localStorage.setItem('erp_categorias_gastos', JSON.stringify(listCat)); } catch {}
          try { localStorage.setItem('erp_tipos_documento_gastos', JSON.stringify(listTD)); } catch {}
          try { localStorage.setItem('erp_gastos_fijos', JSON.stringify(listGF)); } catch {}
          bootstrapped = true;
        }
      } catch {
        // Si el endpoint agrupado no está disponible, se ejecuta el respaldo en paralelo
      }

      if (!bootstrapped) {
        const gastosTask = fetchJson('/api/gastos')
          .then((dataG) => {
            const list = Array.isArray(dataG) ? dataG : [];
            setGastos(list);
            try { localStorage.setItem('erp_gastos', JSON.stringify(list)); } catch {}
          })
          .catch((e) => {
            console.warn('Fallback gastos local:', e);
            setGastos(readCachedList<Gasto>('erp_gastos') ?? []);
          })
          .finally(() => {
            setGastosLoaded(true);
            setLoading(false);
          });

        const centrosTask = fetchJson('/api/gastos/centros-costos')
          .then((dataCC) => {
            const list = Array.isArray(dataCC) ? dataCC : [];
            setCentrosCostos(list);
            try { localStorage.setItem('erp_centros_costos', JSON.stringify(list)); } catch {}
          })
          .catch(() => {
            setCentrosCostos(sanitizeCachedCentrosCostos(readCachedList<CentroCosto>('erp_centros_costos')));
          })
          .finally(() => setCentrosCostosLoaded(true));

        const categoriasTask = fetchJson('/api/gastos/categorias')
          .then((dataCat) => {
            const list = Array.isArray(dataCat) ? dataCat : [];
            setCategorias(list);
            try { localStorage.setItem('erp_categorias_gastos', JSON.stringify(list)); } catch {}
          })
          .catch(() => {
            setCategorias(sanitizeCachedCategorias(readCachedList<CategoriaGasto>('erp_categorias_gastos')));
          })
          .finally(() => setCategoriasLoaded(true));

        const tiposDocTask = fetchJson('/api/gastos/tipos-documento')
          .then((dataTD) => {
            const cleaned = stripPreloadedTiposDocumento(dataTD);
            setTiposDocumento(cleaned);
            try { localStorage.setItem('erp_tipos_documento_gastos', JSON.stringify(cleaned)); } catch {}
          })
          .catch(() => {
            const cleaned = stripPreloadedTiposDocumento(readCachedList<TipoDocumentoGasto>('erp_tipos_documento_gastos'));
            setTiposDocumento(cleaned);
            try { localStorage.setItem('erp_tipos_documento_gastos', JSON.stringify(cleaned)); } catch {}
          })
          .finally(() => setTiposDocLoaded(true));

        const gastosFijosTask = fetchJson('/api/gastos/fijos')
          .then((dataGF) => {
            const list = Array.isArray(dataGF) ? dataGF : [];
            setGastosFijos(list);
            try { localStorage.setItem('erp_gastos_fijos', JSON.stringify(list)); } catch {}
          })
          .catch(() => {
            setGastosFijos(readCachedList<GastoFijo>('erp_gastos_fijos') ?? []);
          })
          .finally(() => setGastosFijosLoaded(true));

        await Promise.allSettled([gastosTask, centrosTask, categoriasTask, tiposDocTask, gastosFijosTask]);
      }

      // Proveedores para autocompletar: solo consultar al servidor si App no los pasó ya en memoria
      if (!Array.isArray(initialSuppliers) || initialSuppliers.length === 0) {
        fetch('/api/proveedores', { headers })
          .then((resSupp) => (resSupp.ok ? resSupp.json() : null))
          .then((dataSupp) => {
            if (Array.isArray(dataSupp)) setSuppliers(dataSupp);
          })
          .catch(() => {
            const cached = readCachedList<Supplier>('pos_suppliers');
            if (cached) setSuppliers(cached);
          });
      }
    } catch (e) {
      console.error('Error general fetching data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Sincronizar en localStorage como respaldo (incluso cuando la lista queda vacía tras borrar)
  useEffect(() => {
    if (gastosLoaded) {
      try { localStorage.setItem('erp_gastos', JSON.stringify(gastos)); } catch {}
    }
  }, [gastos, gastosLoaded]);

  useEffect(() => {
    if (centrosCostosLoaded) {
      try { localStorage.setItem('erp_centros_costos', JSON.stringify(centrosCostos)); } catch {}
    }
  }, [centrosCostos, centrosCostosLoaded]);

  useEffect(() => {
    if (categoriasLoaded) {
      try { localStorage.setItem('erp_categorias_gastos', JSON.stringify(categorias)); } catch {}
    }
  }, [categorias, categoriasLoaded]);

  useEffect(() => {
    if (tiposDocLoaded) {
      try { localStorage.setItem('erp_tipos_documento_gastos', JSON.stringify(tiposDocumento)); } catch {}
    }
  }, [tiposDocumento, tiposDocLoaded]);

  useEffect(() => {
    if (gastosFijosLoaded) {
      try { localStorage.setItem('erp_gastos_fijos', JSON.stringify(gastosFijos)); } catch {}
    }
  }, [gastosFijos, gastosFijosLoaded]);

  // Selección de Centro de Costo por defecto al abrir modal si no está seleccionado
  useEffect(() => {
    if (!formCentroCostoId && centrosCostos.length > 0) {
      setFormCentroCostoId(centrosCostos[0].id);
    }
    if (!formCategoriaId && categorias.length > 0) {
      setFormCategoriaId(categorias[0].id);
      if (categorias[0].subcategorias && categorias[0].subcategorias.length > 0) {
        setFormSubcategoria(categorias[0].subcategorias[0]);
      }
    }
  }, [centrosCostos, categorias, showModalGasto]);

  // Manejador de teclado para cerrar paneles laterales con Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (voidingGasto) {
          if (!voidSubmitting) {
            setVoidingGasto(null);
            setVoidError('');
          }
        } else if (payingGasto) {
          setPayingGasto(null);
          setPayError('');
        } else if (showModalGasto) {
          setShowModalGasto(false);
          setEditingGasto(null);
          setPayingFromGastoFijo(null);
        } else if (showModalGastoFijo) {
          setShowModalGastoFijo(false);
          setEditingGastoFijo(null);
        } else if (showModalCentroCosto) {
          setShowModalCentroCosto(false);
          setEditingCentroCosto(null);
        } else if (showModalCategoria) {
          setShowModalCategoria(false);
          setEditingCategoria(null);
        } else if (showModalTipoDocumento) {
          setShowModalTipoDocumento(false);
          setEditingTipoDocumento(null);
        } else if (selectedGastoDetail) {
          setSelectedGastoDetail(null);
        } else if (selectedCCDetail) {
          setSelectedCCDetail(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [voidingGasto, voidSubmitting, payingGasto, showModalGasto, showModalGastoFijo, showModalCentroCosto, showModalCategoria, showModalTipoDocumento, selectedGastoDetail, selectedCCDetail]);

  // Subcategorías dinámicas según categoría seleccionada
  const activeSubcategorias = useMemo(() => {
    const cat = categorias.find(c => c.id === formCategoriaId || c.nombre === formCategoriaId);
    return cat?.subcategorias || [];
  }, [formCategoriaId, categorias]);

  // Cálculos automáticos de importes en el modal de gastos
  const calculatedTotals = useMemo(() => {
    const isCuotaFija = accountingEngine.getRegimenFiscalActivo() === 'CUOTA_FIJA';
    const base = Number(formMontoBase) || 0;
    const impuestoMonto = formAplicaImpuesto ? (base * (formTasaImpuesto / 100)) : 0;
    const subtotalConImpuesto = base + impuestoMonto;
    const retencionMonto = isCuotaFija ? 0 : (formAplicaRetencion ? (base * (formTasaRetencion / 100)) : 0);
    const totalPagar = subtotalConImpuesto - retencionMonto;

    return {
      base: Number(base.toFixed(2)),
      impuesto: Number(impuestoMonto.toFixed(2)),
      subtotalConImpuesto: Number(subtotalConImpuesto.toFixed(2)),
      retencion: Number(retencionMonto.toFixed(2)),
      totalPagar: Number(totalPagar.toFixed(2)),
    };
  }, [formMontoBase, formAplicaImpuesto, formTasaImpuesto, formAplicaRetencion, formTasaRetencion]);

  const validateGastoStep1 = (): boolean => {
    if (!formConcepto.trim() || Number(formMontoBase) <= 0) {
      setErrorMsgGasto('Por favor ingrese un concepto descriptivo y un monto base mayor a 0.');
      return false;
    }

    const selectedDocType = tiposDocumento.find(t => t.nombre === formTipoComprobante);
    if (selectedDocType?.requiereNumero && !formNumeroComprobante.trim()) {
      setErrorMsgGasto(`El tipo de documento "${selectedDocType.nombre}" requiere ingresar el N° de comprobante.`);
      return false;
    }

    const fechaGasto = formFecha || hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaGasto)) {
      setErrorMsgGasto(`Operación bloqueada: El período contable de la fecha ${fechaGasto} (${fechaGasto.slice(0, 7)}) se encuentra cerrado o no habilitado.`);
      return false;
    }

    setErrorMsgGasto('');
    return true;
  };

  const handleNextToPayment = () => {
    if (validateGastoStep1()) {
      setGastoStep('payment');
    }
  };

  // Manejo de guardado de Gasto
  const handleSaveGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (gastoStep === 'document') {
      handleNextToPayment();
      return;
    }
    if (!canCrearGasto) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.crear para registrar o editar gastos.');
      return;
    }
    if (!validateGastoStep1()) {
      setGastoStep('document');
      return;
    }
    const fechaGasto = formFecha || hoyLocal();

    const defaultCashCode = configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL';
    const defaultBankCode = availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO';
    const isBankMethod = formMetodoPago !== 'EFECTIVO';
    const origenFondosGasto: 'CAJA' | 'BANCO' = isBankMethod ? 'BANCO' : 'CAJA';
    const resolvedOriginAccount = !isBankMethod
      ? (availableCashAccounts.some(c => c.codigo === formCajaBanco) ? formCajaBanco : defaultCashCode)
      : (availableBankAccounts.some(b => b.codigo === formCajaBanco) ? formCajaBanco : defaultBankCode);
    const selectedBankObj = isBankMethod
      ? availableBankAccounts.find(b => b.codigo === resolvedOriginAccount)
      : undefined;

    if (formEstadoPago === 'PAGADO') {
      const prevPaidSameSource = editingGasto && editingGasto.estado === 'PAGADO'
        ? Number(editingGasto.total || 0)
        : 0;
      const montoAdicionalValidar = Math.max(0, Number((calculatedTotals.totalPagar - prevPaidSameSource).toFixed(2)));
      if (montoAdicionalValidar > 0.005) {
        const balCheck = accountingEngine.verificarSaldoDisponible(
          origenFondosGasto,
          montoAdicionalValidar,
          isBankMethod ? (selectedBankObj?.codigo || (resolvedOriginAccount !== 'BANCO' ? resolvedOriginAccount : undefined)) : undefined
        );
        if (!balCheck.disponible) {
          setErrorMsgGasto(balCheck.error || `Saldo insuficiente en ${origenFondosGasto === 'CAJA' ? 'Caja' : 'Banco'} para desembolsar este gasto.`);
          return;
        }
      }
    }

    try {
      setSubmittingGasto(true);
      setErrorMsgGasto('');

      const ccObj = centrosCostos.find(c => c.id === formCentroCostoId);
      const catObj = categorias.find(c => c.id === formCategoriaId);

      const gastoId = editingGasto ? editingGasto.id : `gasto_${Date.now()}`;
      const correlativoCodigo = editingGasto ? editingGasto.codigo : `GAS-${new Date().getFullYear()}-${String(gastos.length + 1).padStart(4, '0')}`;

      const existingPagos = editingGasto && Array.isArray(editingGasto.pagos) ? editingGasto.pagos : [];
      const existingPagadoSum = existingPagos.reduce((s, p) => s + Number(p?.monto || 0), 0);
      const resolvedMontoPagado = formEstadoPago === 'PAGADO'
        ? calculatedTotals.totalPagar
        : formEstadoPago === 'PARCIAL'
          ? Math.min(calculatedTotals.totalPagar, Math.round((existingPagadoSum + Number.EPSILON) * 100) / 100)
          : 0;
      const resolvedSaldoPendiente = Math.max(0, Math.round(((calculatedTotals.totalPagar - resolvedMontoPagado) + Number.EPSILON) * 100) / 100);

      const newGastoRecord: Gasto = {
        id: gastoId,
        codigo: correlativoCodigo,
        concepto: formConcepto.trim(),
        centroCostoId: ccObj?.id || formCentroCostoId,
        centroCostoNombre: ccObj?.nombre || 'General',
        categoria: catObj?.nombre || 'General',
        categoriaId: catObj?.id || formCategoriaId,
        subcategoria: formSubcategoria || (catObj?.subcategorias?.[0] || ''),
        monto: calculatedTotals.base,
        iva: calculatedTotals.impuesto,
        igv: calculatedTotals.impuesto,
        retencion: calculatedTotals.retencion,
        total: calculatedTotals.totalPagar,
        montoPagado: resolvedMontoPagado,
        saldoPendiente: resolvedSaldoPendiente,
        ...(existingPagos.length > 0 ? { pagos: existingPagos } : {}),
        proveedor: formProveedor.trim() || 'Varios / No especificado',
        proveedorRuc: formProveedorRuc.trim(),
        tipoComprobante: formTipoComprobante,
        numeroComprobante: formNumeroComprobante.trim() || `S/N-${Date.now().toString().slice(-4)}`,
        fecha: fechaGasto,
        fechaVencimiento: formFechaVencimiento || '',
        metodoPago: formMetodoPago,
        cajaBanco: resolvedOriginAccount,
        ...(formEstadoPago === 'PAGADO' ? {
          origenFondos: origenFondosGasto,
          cuentaBancariaId: isBankMethod ? (selectedBankObj?.codigo || (resolvedOriginAccount !== 'BANCO' ? resolvedOriginAccount : undefined)) : undefined,
          cuentaBancariaNombre: isBankMethod ? (selectedBankObj?.nombre || 'Banco General') : undefined,
        } : {}),
        referenciaPago: formReferenciaPago.trim(),
        estado: formEstadoPago,
        tipoGasto: catObj?.tipoGasto || 'Operativo',
        cuentaContable: catObj?.cuentaContable || accountingEngine.getConfiguredAccountCode('gastoPorDefecto', ''),
        notas: formNotas.trim(),
        moneda: systemCurrency,
      };

      const hasSession = hasActiveSession();

      // 1. Validar y guardar primero el gasto en su módulo de origen (Backend) ANTES de registrar en Contabilidad
      const endpoint = editingGasto ? `/api/gastos/${editingGasto.id}` : '/api/gastos';
      const method = editingGasto ? 'PUT' : 'POST';

      if (hasSession) {
        const resGasto = await fetch(endpoint, {
          method,
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            ...newGastoRecord,
            aplicaIva: formAplicaImpuesto,
            aplicaRetencion: formAplicaRetencion,
            numeroReferencia: formReferenciaPago.trim(),
          }),
        });
        if (!resGasto.ok) {
          const errGasto = await resGasto.json().catch(() => ({}));
          setErrorMsgGasto(`No se puede registrar el gasto: ${errGasto.error || `HTTP ${resGasto.status} al guardar gasto`}`);
          return;
        }
      }

      // 2. Registrar en Contabilidad (Libro de Movimientos) únicamente tras aprobar el gasto en su módulo de origen
      const entry = accountingEngine.autoAccountExpense(newGastoRecord);
      if (!entry) {
        setErrorMsgGasto('No se puede registrar el gasto: verifique que el monto y los datos sean válidos.');
        return;
      }

      const isPendingStub = String(entry.id || '').startsWith('gasto_pend_');
      if (hasSession && !isPendingStub) {
        const idempKey = `idemp_gastos_${newGastoRecord.id}_${editingGasto ? Date.now() : (newGastoRecord.codigo || '')}`;
        const gastoConcepto = `Gasto ${newGastoRecord.codigo} — ${newGastoRecord.concepto}`;
        const canonicalMov = accountingEngine
          .getMovimientos({ incluirAnulados: true })
          .find((m) => m.id === entry.id);
        const resAcc = await fetch('/api/contabilidad/asientos', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({
            'Content-Type': 'application/json',
            'Idempotency-Key': idempKey
          }),
          body: JSON.stringify({
            id: entry.id,
            numeroAsiento: entry.numeroAsiento,
            modulo: 'GASTOS',
            fecha: newGastoRecord.fecha,
            concepto: gastoConcepto,
            glosa: gastoConcepto,
            referenciaId: newGastoRecord.id,
            monto: Number(canonicalMov?.monto ?? newGastoRecord.total ?? newGastoRecord.monto ?? 0),
            moneda: 'NIO',
            movimiento: canonicalMov || undefined,
            documentoOrigen: { tipo: 'GASTO', doc: newGastoRecord }
          })
        });

        if (resAcc.ok) {
          const confirmed = await resAcc.json();
          newGastoRecord.accountingStatus = 'CONTABILIZADO';
          newGastoRecord.asientoId = confirmed.skipLedger ? entry.id : confirmed.id;
          newGastoRecord.accountingError = undefined;
        } else {
          const errData = await resAcc.json().catch(() => ({}));
          try { accountingEngine.discardUncommittedMovement(entry.id); } catch {}
          setErrorMsgGasto(`No se puede registrar el gasto: ${errData.error || `HTTP ${resAcc.status} al registrar en el servidor`}`);
          return;
        }
      } else {
        newGastoRecord.accountingStatus = 'CONTABILIZADO';
        newGastoRecord.asientoId = entry.id;
      }

      // Actualizar estado local con el status contable actualizado
      if (editingGasto) {
        setGastos(prev => prev.map(g => g.id === editingGasto.id ? newGastoRecord : g));
      } else {
        setGastos(prev => [newGastoRecord, ...prev]);
      }

      // Reset y cerrar
      setShowModalGasto(false);
      setEditingGasto(null);
      setPayingFromGastoFijo(null);
      resetGastoForm();
    } catch (e: any) {
      setErrorMsgGasto(e.message || 'Error guardando gasto');
    } finally {
      setSubmittingGasto(false);
    }
  };

  const resetGastoForm = () => {
    const defaultDoc = tiposDocumento.find(t => t.estado === 'Activo');
    setGastoStep('document');
    setFormConcepto('');
    setFormMontoBase('');
    setFormProveedor('');
    setFormProveedorRuc('');
    setFormTipoComprobante(defaultDoc?.nombre || '');
    setFormNumeroComprobante('');
    setFormReferenciaPago('');
    setFormNotas('');
    setFormAplicaImpuesto(defaultDoc ? defaultDoc.aplicaIva : false);
    setFormAplicaRetencion(defaultDoc ? defaultDoc.aplicaRetencion : false);
    setFormFecha(new Date().toISOString().split('T')[0]);
    setFormFechaVencimiento('');
    setFormEstadoPago('PAGADO');
    setErrorMsgGasto('');
  };

  const handleEditGasto = (g: Gasto) => {
    if (!canCrearGasto) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.crear para editar gastos.');
      return;
    }
    if (String(g.estado || '').trim().toUpperCase() === 'ANULADO') {
      setErrorMsgGasto('No se puede editar un gasto que ya fue anulado.');
      return;
    }
    setGastoStep('document');
    setErrorMsgGasto('');
    setPayingFromGastoFijo(null);
    setEditingGasto(g);
    setFormConcepto(g.concepto);
    setFormCentroCostoId(g.centroCostoId || (centrosCostos.find(c => c.nombre === g.centroCostoNombre)?.id || ''));
    setFormCategoriaId(g.categoriaId || (categorias.find(c => c.nombre === g.categoria)?.id || ''));
    setFormSubcategoria(g.subcategoria || '');
    setFormMontoBase(String(g.monto));
    setFormProveedor(g.proveedor || '');
    setFormProveedorRuc(g.proveedorRuc || '');
    setFormTipoComprobante(g.tipoComprobante || 'Factura Electrónica');
    setFormNumeroComprobante(g.numeroComprobante || '');
    setFormFecha(g.fecha ? g.fecha.split('T')[0] : new Date().toISOString().split('T')[0]);
    setFormFechaVencimiento(g.fechaVencimiento || '');
    const metodo = g.metodoPago || 'EFECTIVO';
    setFormMetodoPago(metodo);
    setFormCajaBanco(
      g.cajaBanco || (metodo === 'EFECTIVO'
        ? (configuredCajaCode || availableCashAccounts[0]?.codigo || '')
        : (availableBankAccounts[0]?.codigo || configuredBancoCode || ''))
    );
    setFormReferenciaPago(g.referenciaPago || '');
    setFormEstadoPago(g.estado || 'PAGADO');
    setFormNotas(g.notas || '');
    setFormAplicaImpuesto(Number(g.iva ?? g.igv ?? 0) > 0);
    setFormAplicaRetencion(Number(g.retencion || 0) > 0);
    setShowModalGasto(true);
  };

  const getGastoPaymentProgress = (g: Gasto) => {
    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const totalGasto = r2(Number(g.total ?? g.monto ?? 0));
    const st = String(g.estado || 'PAGADO').trim().toUpperCase();
    const pagosList: GastoPago[] = Array.isArray(g.pagos) ? g.pagos : [];
    if (st === 'ANULADO') {
      const pagado = pagosList.length > 0
        ? r2(pagosList.reduce((s, p) => s + Number(p?.monto || 0), 0))
        : r2(Number(g.montoPagado || 0));
      return { totalGasto, montoPagado: pagado, saldoPendiente: 0, pagosList };
    }
    if (pagosList.length > 0) {
      const pagado = Math.min(totalGasto, r2(pagosList.reduce((s, p) => s + Number(p?.monto || 0), 0)));
      const saldo = Math.max(0, r2(totalGasto - pagado));
      return { totalGasto, montoPagado: pagado, saldoPendiente: saldo, pagosList };
    }
    if (st === 'PAGADO') {
      return { totalGasto, montoPagado: totalGasto, saldoPendiente: 0, pagosList };
    }
    if (st === 'PARCIAL') {
      const pagado = Math.min(totalGasto, Math.max(0, r2(Number(g.montoPagado || 0))));
      const saldo = Math.max(0, r2(totalGasto - pagado));
      return { totalGasto, montoPagado: pagado, saldoPendiente: saldo, pagosList };
    }
    return { totalGasto, montoPagado: 0, saldoPendiente: totalGasto, pagosList };
  };

  // Abrir modal de pago / abono para un gasto con saldo pendiente (PENDIENTE o PARCIAL)
  const openPayGastoModal = (g: Gasto) => {
    if (!canCrearGasto) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.crear para registrar pagos de gastos.');
      return;
    }
    const { saldoPendiente } = getGastoPaymentProgress(g);
    if (saldoPendiente <= 0.005) {
      return;
    }
    const defaultMetodo = g.metodoPago && g.metodoPago !== 'CREDITO' ? g.metodoPago : 'EFECTIVO';
    const isBank = defaultMetodo !== 'EFECTIVO';
    const defaultAccount = !isBank
      ? (availableCashAccounts.some(c => c.codigo === g.cajaBanco) ? String(g.cajaBanco) : (configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL'))
      : (availableBankAccounts.some(b => b.codigo === g.cajaBanco) ? String(g.cajaBanco) : (availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO'));

    setSelectedGastoDetail(null);
    setPayingGasto(g);
    setPayMonto(saldoPendiente.toFixed(2));
    setPayFecha(hoyLocal());
    setPayMetodoPago(defaultMetodo);
    setPayCajaBanco(defaultAccount);
    setPayReferencia('');
    setPayNotas('');
    setPayError('');
  };

  const handleConfirmPayGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingGasto) return;
    if (!canCrearGasto) {
      setPayError('Permiso denegado: requiere gastos.crear para pagar gastos.');
      return;
    }

    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const { totalGasto, montoPagado: prevPagado, saldoPendiente: prevSaldo, pagosList } = getGastoPaymentProgress(payingGasto);
    const rawMonto = Number(String(payMonto || '').replace(',', '.'));
    const montoAbono = r2(rawMonto);
    if (!Number.isFinite(montoAbono) || montoAbono <= 0) {
      setPayError('Ingrese una cantidad a pagar válida mayor a cero.');
      return;
    }
    if (montoAbono > prevSaldo + 0.005) {
      setPayError(`La cantidad a pagar (${systemCurrency} ${formatMoney(montoAbono)}) no puede superar el saldo pendiente (${systemCurrency} ${formatMoney(prevSaldo)}).`);
      return;
    }

    const fechaPago = payFecha || hoyLocal();
    const defaultCashCode = configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL';
    const defaultBankCode = availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO';
    const isBankMethod = payMetodoPago !== 'EFECTIVO';
    const origenFondosGasto: 'CAJA' | 'BANCO' = isBankMethod ? 'BANCO' : 'CAJA';
    const resolvedOriginAccount = !isBankMethod
      ? (availableCashAccounts.some(c => c.codigo === payCajaBanco) ? payCajaBanco : defaultCashCode)
      : (availableBankAccounts.some(b => b.codigo === payCajaBanco) ? payCajaBanco : defaultBankCode);
    const selectedBankObj = isBankMethod
      ? availableBankAccounts.find(b => b.codigo === resolvedOriginAccount)
      : undefined;

    const balCheck = accountingEngine.verificarSaldoDisponible(
      origenFondosGasto,
      montoAbono,
      isBankMethod ? (selectedBankObj?.codigo || (resolvedOriginAccount !== 'BANCO' ? resolvedOriginAccount : undefined)) : undefined
    );
    if (!balCheck.disponible) {
      setPayError(balCheck.error || `Saldo insuficiente en ${origenFondosGasto === 'CAJA' ? 'Caja' : 'Banco'} para realizar este pago.`);
      return;
    }

    const origBase = r2(Number(payingGasto.monto ?? totalGasto));
    const origIva = r2(Number(payingGasto.iva ?? payingGasto.igv ?? 0));
    const origRet = r2(Number(payingGasto.retencion ?? 0));
    const aplicaIva = origIva > 0;
    const aplicaRetencion = origRet > 0;

    const newPago: GastoPago = {
      id: `gp_${Date.now()}`,
      fecha: fechaPago,
      monto: montoAbono,
      metodoPago: payMetodoPago,
      cajaBanco: resolvedOriginAccount,
      origenFondos: origenFondosGasto,
      cuentaBancariaId: isBankMethod ? (selectedBankObj?.codigo || (resolvedOriginAccount !== 'BANCO' ? resolvedOriginAccount : undefined)) : undefined,
      cuentaBancariaNombre: isBankMethod ? (selectedBankObj?.nombre || 'Banco General') : undefined,
      referencia: payReferencia.trim(),
      notas: payNotas.trim(),
      creadoEn: new Date().toISOString(),
    };

    const nextPagos: GastoPago[] = [...pagosList, newPago];
    const nextMontoPagado = Math.min(totalGasto, r2(prevPagado + montoAbono));
    const nextSaldoPendiente = Math.max(0, r2(totalGasto - nextMontoPagado));
    const nextEstado = nextSaldoPendiente <= 0.005 ? 'PAGADO' : 'PARCIAL';

    // IMPORTANTE: Nunca se modifica el monto original del gasto (monto / iva / retencion / total permanecen intactos)
    const paidGastoRecord: Gasto = {
      ...payingGasto,
      estado: nextEstado,
      montoPagado: nextMontoPagado,
      saldoPendiente: nextSaldoPendiente,
      pagos: nextPagos,
      fechaPago,
      metodoPago: payMetodoPago,
      cajaBanco: resolvedOriginAccount,
      origenFondos: origenFondosGasto,
      cuentaBancariaId: newPago.cuentaBancariaId,
      cuentaBancariaNombre: newPago.cuentaBancariaNombre,
      referenciaPago: payReferencia.trim() || payingGasto.referenciaPago || '',
    };

    try {
      setPaySubmitting(true);
      setPayError('');
      const hasSession = hasActiveSession();

      if (hasSession) {
        const resGasto = await fetch(`/api/gastos/${payingGasto.id}`, {
          method: 'PUT',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            ...paidGastoRecord,
            subtotal: origBase,
            netoAPagar: totalGasto,
            aplicaIva,
            aplicaRetencion,
            numeroReferencia: paidGastoRecord.referenciaPago,
          }),
        });
        if (!resGasto.ok) {
          const errGasto = await resGasto.json().catch(() => ({}));
          setPayError(`No se puede registrar el pago: ${errGasto.error || `HTTP ${resGasto.status}`}`);
          return;
        }
      }

      const entry = accountingEngine.autoAccountGastoPago(paidGastoRecord, newPago);
      if (!entry) {
        setPayError('No se pudo contabilizar el pago del gasto. Verifique los datos.');
        return;
      }

      if (hasSession) {
        const idempKey = `idemp_gastos_pay_${paidGastoRecord.id}_${newPago.id}`;
        const esAbono = nextEstado === 'PARCIAL' || pagosList.length > 0;
        const gastoConcepto = esAbono
          ? `Abono gasto ${paidGastoRecord.codigo} — ${paidGastoRecord.concepto}`
          : `Pago de gasto ${paidGastoRecord.codigo} — ${paidGastoRecord.concepto}`;
        const canonicalMov = accountingEngine
          .getMovimientos({ incluirAnulados: true })
          .find((m) => m.id === entry.id);
        const resAcc = await fetch('/api/contabilidad/asientos', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({
            'Content-Type': 'application/json',
            'Idempotency-Key': idempKey,
          }),
          body: JSON.stringify({
            id: entry.id,
            numeroAsiento: entry.numeroAsiento,
            modulo: 'GASTOS',
            fecha: fechaPago,
            concepto: gastoConcepto,
            glosa: gastoConcepto,
            referenciaId: `${paidGastoRecord.id}_pago_${newPago.id}`,
            monto: Number(canonicalMov?.monto ?? montoAbono),
            moneda: 'NIO',
            movimiento: canonicalMov || undefined,
            documentoOrigen: { tipo: 'GASTO', doc: paidGastoRecord },
          }),
        });

        if (resAcc.ok) {
          const confirmed = await resAcc.json();
          const finalAsientoId = confirmed.skipLedger ? entry.id : confirmed.id;
          newPago.asientoId = finalAsientoId;
          paidGastoRecord.accountingStatus = 'CONTABILIZADO';
          paidGastoRecord.asientoId = finalAsientoId;
          paidGastoRecord.accountingError = undefined;
        } else {
          const errData = await resAcc.json().catch(() => ({}));
          try { accountingEngine.discardUncommittedMovement(entry.id); } catch {}
          try {
            await fetch(`/api/gastos/${payingGasto.id}`, {
              method: 'PUT',
              credentials: 'same-origin',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                ...payingGasto,
                subtotal: origBase,
                netoAPagar: totalGasto,
                aplicaIva,
                aplicaRetencion,
              }),
            });
          } catch {}
          setPayError(`No se pudo registrar el pago en Contabilidad: ${errData.error || `HTTP ${resAcc.status}`}`);
          return;
        }
      } else {
        newPago.asientoId = entry.id;
        paidGastoRecord.accountingStatus = 'CONTABILIZADO';
        paidGastoRecord.asientoId = entry.id;
      }

      setGastos(prev => prev.map(g => g.id === payingGasto.id ? paidGastoRecord : g));
      setPayingGasto(null);
      setPayMonto('');
      setPayError('');
    } catch (err: any) {
      setPayError(err?.message || 'Error procesando el pago del gasto.');
    } finally {
      setPaySubmitting(false);
    }
  };

  // Abrir modal de anulación de gasto (los gastos nunca se borran, solo se anulan)
  const openVoidGastoModal = (g: Gasto) => {
    if (!canAnularGasto) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.anular para anular gastos.');
      return;
    }
    if (String(g.estado || '').trim().toUpperCase() === 'ANULADO') {
      return;
    }
    setSelectedGastoDetail(null);
    setVoidingGasto(g);
    setVoidMotivo('');
    setVoidError('');
  };

  const handleConfirmVoidGasto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingGasto) return;
    if (!canAnularGasto) {
      setVoidError('Permiso denegado: requiere gastos.anular para anular gastos.');
      return;
    }
    const cleanMotivo = voidMotivo.trim();
    if (cleanMotivo.length < 3) {
      setVoidError('Debe indicar el motivo de la anulación (mínimo 3 caracteres).');
      return;
    }

    const normPrevVoid = String(voidingGasto.estado || '').trim().toUpperCase();
    const { montoPagado: prevPagadoVoid, pagosList: prevPagosVoid } = getGastoPaymentProgress(voidingGasto);
    const wasPaid = normPrevVoid === 'PAGADO' || normPrevVoid === 'PARCIAL' || prevPagadoVoid > 0 || prevPagosVoid.length > 0;
    const fechaOriginal = String(voidingGasto.fecha || '').slice(0, 10);
    const fechaPago = voidingGasto.fechaPago ? String(voidingGasto.fechaPago).slice(0, 10) : '';
    if (fechaOriginal && !accountingEngine.isPeriodoAbierto(fechaOriginal)) {
      setVoidError(`No se puede anular: el período contable original (${fechaOriginal.slice(0, 7)}) está cerrado.`);
      return;
    }
    if (fechaPago && !accountingEngine.isPeriodoAbierto(fechaPago)) {
      setVoidError(`No se puede anular: el período contable del pago (${fechaPago.slice(0, 7)}) está cerrado.`);
      return;
    }

    try {
      setVoidSubmitting(true);
      setVoidError('');
      const hasSession = hasActiveSession();
      const nowIso = new Date().toISOString();
      let serverGasto: any = null;
      let fechaRev = hoyLocal();

      // 1. Marcar gasto como ANULADO en el servidor (nunca borrar)
      if (hasSession) {
        const resVoid = await fetch(`/api/gastos/${encodeURIComponent(String(voidingGasto.id))}/anular`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ motivo: cleanMotivo }),
        });
        if (!resVoid.ok) {
          const errData = await resVoid.json().catch(() => ({}));
          setVoidError(errData.error || `No se pudo anular el gasto (HTTP ${resVoid.status}).`);
          return;
        }
        const payload = await resVoid.json().catch(() => ({}));
        serverGasto = payload.gasto || null;
        if (payload.fechaAnulacion) {
          fechaRev = String(payload.fechaAnulacion).slice(0, 10);
        }
      }

      const annulledGastoRecord: Gasto = {
        ...voidingGasto,
        ...(serverGasto || {}),
        estado: 'ANULADO',
        saldoPendiente: 0,
        motivoAnulacion: cleanMotivo,
        fechaAnulacion: serverGasto?.fechaAnulacion || nowIso,
        anuladoPor: serverGasto?.anuladoPor || 'ADMINISTRADOR',
      };

      // 2. Crear movimiento(s) de reversión en Contabilidad (si el gasto tuvo desembolsos totales o parciales)
      const revEntry = accountingEngine.autoAccountGastoAnnulment(voidingGasto, {
        motivo: cleanMotivo,
        usuario: annulledGastoRecord.anuladoPor,
        fechaAnulacion: fechaRev,
        wasPaid,
      });

      if (revEntry) {
        annulledGastoRecord.reversionAsientoId = revEntry.id;
        if (hasSession) {
          const revItems = Array.isArray(revEntry.reversals) && revEntry.reversals.length > 0
            ? revEntry.reversals
            : [{ id: revEntry.id, numeroAsiento: revEntry.numeroAsiento, referenciaId: `${voidingGasto.id}_rev`, monto: prevPagadoVoid }];
          for (const revItem of revItems) {
            const idempKey = `idemp_gastos_rev_${voidingGasto.id}_${revItem.id}_${Date.now()}`;
            const revConcepto = `Reversión por anulación de gasto ${voidingGasto.codigo} — ${voidingGasto.concepto}`;
            const canonicalRevMov = accountingEngine
              .getMovimientos({ incluirAnulados: true })
              .find((m) => m.id === revItem.id);
            const resAcc = await fetch('/api/contabilidad/asientos', {
              method: 'POST',
              credentials: 'same-origin',
              headers: authHeaders({
                'Content-Type': 'application/json',
                'Idempotency-Key': idempKey,
              }),
              body: JSON.stringify({
                id: revItem.id,
                numeroAsiento: revItem.numeroAsiento,
                modulo: 'GASTOS',
                fecha: canonicalRevMov?.fecha || fechaRev,
                concepto: revConcepto,
                glosa: revConcepto,
                referenciaId: revItem.referenciaId,
                monto: Number(canonicalRevMov?.monto ?? revItem.monto ?? 0),
                moneda: 'NIO',
                movimiento: canonicalRevMov || undefined,
                documentoOrigen: { tipo: 'GASTO', doc: annulledGastoRecord },
              }),
            });
            if (!resAcc.ok) {
              const errAcc = await resAcc.json().catch(() => ({}));
              try { accountingEngine.discardUncommittedMovement(revItem.id); } catch {}
              setErrorMsgGasto(
                `Gasto anulado, pero hubo un error al persistir la reversión en Contabilidad: ${errAcc.error || `HTTP ${resAcc.status}`}`
              );
            } else {
              const confirmed = await resAcc.json().catch(() => ({}));
              if (confirmed?.id && !confirmed.skipLedger) {
                annulledGastoRecord.reversionAsientoId = confirmed.id;
              }
            }
          }
        }
      }

      setGastos(prev => prev.map(g => (g.id === voidingGasto.id ? annulledGastoRecord : g)));
      setVoidingGasto(null);
      setVoidMotivo('');
      setVoidError('');
    } catch (err: any) {
      setVoidError(err?.message || 'Error al anular el gasto.');
    } finally {
      setVoidSubmitting(false);
    }
  };

  // Manejo de Centro de Costo
  const handleSaveCentroCosto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para gestionar centros de costo.');
      return;
    }
    if (!ccCodigo.trim() || !ccNombre.trim()) return;

    const id = editingCentroCosto ? editingCentroCosto.id : `cc_${Date.now()}`;
    const newCC: CentroCosto = {
      id,
      codigo: ccCodigo.trim().toUpperCase(),
      nombre: ccNombre.trim(),
      departamento: ccDepartamento.trim() || 'General',
      responsable: ccResponsable.trim() || 'No asignado',
      presupuestoMensual: Number(ccPresupuestoMensual) || 0,
      presupuestoAnual: Number(ccPresupuestoAnual) || ((Number(ccPresupuestoMensual) || 0) * 12),
      descripcion: ccDescripcion.trim(),
      color: ccColor,
      estado: ccEstado,
      createdAt: editingCentroCosto?.createdAt || new Date().toISOString().split('T')[0]
    };

    try {
      await fetch('/api/gastos/centros-costos', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(newCC)
      });
    } catch {}

    if (editingCentroCosto) {
      setCentrosCostos(prev => prev.map(c => c.id === editingCentroCosto.id ? newCC : c));
    } else {
      setCentrosCostos(prev => [...prev, newCC]);
    }

    setShowModalCentroCosto(false);
    setEditingCentroCosto(null);
    resetCentroCostoForm();
  };

  const resetCentroCostoForm = () => {
    setCcCodigo('');
    setCcNombre('');
    setCcDepartamento('');
    setCcResponsable('');
    setCcPresupuestoMensual('');
    setCcPresupuestoAnual('');
    setCcDescripcion('');
    setCcColor('blue');
    setCcEstado('Activo');
  };

  const handleEditCentroCosto = (cc: CentroCosto) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para editar centros de costo.');
      return;
    }
    setEditingCentroCosto(cc);
    setCcCodigo(cc.codigo);
    setCcNombre(cc.nombre);
    setCcDepartamento(cc.departamento || '');
    setCcResponsable(cc.responsable || '');
    setCcPresupuestoMensual(String(cc.presupuestoMensual || ''));
    setCcPresupuestoAnual(String(cc.presupuestoAnual || ''));
    setCcDescripcion(cc.descripcion || '');
    setCcColor(cc.color || 'blue');
    setCcEstado(cc.estado || 'Activo');
    setShowModalCentroCosto(true);
  };

  const handleDeleteCentroCosto = (id: string) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para eliminar centros de costo.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Centro de Costos',
      message: '¿Está seguro de eliminar este Centro de Costos? Los gastos previamente asociados conservarán su histórico.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await fetch(`/api/gastos/centros-costos/${id}`, { method: 'DELETE', headers: authHeaders() });
        } catch {}
        setCentrosCostos(prev => prev.filter(c => c.id !== id));
      }
    });
  };

  // Manejo de Categoría de Gasto
  const handleSaveCategoria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para gestionar categorías de gasto.');
      return;
    }
    if (!catCodigo.trim() || !catNombre.trim()) return;

    const id = editingCategoria ? editingCategoria.id : `cat_${Date.now()}`;
    const subcats = catSubcategoriasStr
      .split(',')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    const newCat: CategoriaGasto = {
      id,
      codigo: catCodigo.trim().toUpperCase(),
      nombre: catNombre.trim(),
      tipoGasto: catTipoGasto,
      cuentaContable: editingCategoria?.cuentaContable || '',
      presupuestoMensual: Number(catPresupuestoMensual) || 0,
      subcategorias: subcats.length > 0 ? subcats : ['General'],
      descripcion: catDescripcion.trim(),
      color: catColor,
      estado: catEstado,
      createdAt: editingCategoria?.createdAt || new Date().toISOString().split('T')[0]
    };

    try {
      await fetch('/api/gastos/categorias', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(newCat)
      });
    } catch {}

    if (editingCategoria) {
      setCategorias(prev => prev.map(c => c.id === editingCategoria.id ? newCat : c));
    } else {
      setCategorias(prev => [...prev, newCat]);
    }

    setShowModalCategoria(false);
    setEditingCategoria(null);
    resetCategoriaForm();
  };

  const resetCategoriaForm = () => {
    setCatCodigo('');
    setCatNombre('');
    setCatTipoGasto('Operativo');
    setCatPresupuestoMensual('');
    setCatSubcategoriasStr('');
    setCatDescripcion('');
    setCatColor('blue');
    setCatEstado('Activa');
  };

  const handleEditCategoria = (cat: CategoriaGasto) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para editar categorías.');
      return;
    }
    setEditingCategoria(cat);
    setCatCodigo(cat.codigo);
    setCatNombre(cat.nombre);
    setCatTipoGasto(cat.tipoGasto || 'Operativo');
    setCatPresupuestoMensual(String(cat.presupuestoMensual || ''));
    setCatSubcategoriasStr(cat.subcategorias ? cat.subcategorias.join(', ') : '');
    setCatDescripcion(cat.descripcion || '');
    setCatColor(cat.color || 'blue');
    setCatEstado(cat.estado || 'Activa');
    setShowModalCategoria(true);
  };

  const handleDeleteCategoria = (id: string) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para eliminar categorías.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Categoría de Gasto',
      message: '¿Está seguro de eliminar esta Categoría de Gasto?',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await fetch(`/api/gastos/categorias/${id}`, { method: 'DELETE', headers: authHeaders() });
        } catch {}
        setCategorias(prev => prev.filter(c => c.id !== id));
      }
    });
  };

  // Manejo de Tipo de Documento de Gasto
  const handleSaveTipoDocumento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para gestionar tipos de documento.');
      return;
    }
    if (!tdCodigo.trim() || !tdNombre.trim()) return;

    const id = editingTipoDocumento ? editingTipoDocumento.id : `td_${Date.now()}`;
    const newTD: TipoDocumentoGasto = {
      id,
      codigo: tdCodigo.trim().toUpperCase(),
      nombre: tdNombre.trim(),
      prefijo: tdPrefijo.trim().toUpperCase(),
      requiereNumero: tdRequiereNumero,
      aplicaIva: tdAplicaIva,
      aplicaRetencion: tdAplicaRetencion,
      descripcion: tdDescripcion.trim(),
      estado: tdEstado,
      createdAt: editingTipoDocumento?.createdAt || new Date().toISOString().split('T')[0],
    };

    try {
      await fetch('/api/gastos/tipos-documento', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(newTD),
      });
    } catch {}

    if (editingTipoDocumento) {
      setTiposDocumento(prev => prev.map(t => (t.id === editingTipoDocumento.id ? newTD : t)));
    } else {
      setTiposDocumento(prev => [...prev, newTD]);
    }

    setShowModalTipoDocumento(false);
    setEditingTipoDocumento(null);
    resetTipoDocumentoForm();
  };

  const resetTipoDocumentoForm = () => {
    setTdCodigo('');
    setTdNombre('');
    setTdPrefijo('');
    setTdRequiereNumero(true);
    setTdAplicaIva(true);
    setTdAplicaRetencion(false);
    setTdDescripcion('');
    setTdEstado('Activo');
  };

  const handleEditTipoDocumento = (td: TipoDocumentoGasto) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para editar tipos de documento.');
      return;
    }
    setEditingTipoDocumento(td);
    setTdCodigo(td.codigo);
    setTdNombre(td.nombre);
    setTdPrefijo(td.prefijo || '');
    setTdRequiereNumero(td.requiereNumero ?? true);
    setTdAplicaIva(td.aplicaIva ?? false);
    setTdAplicaRetencion(td.aplicaRetencion ?? false);
    setTdDescripcion(td.descripcion || '');
    setTdEstado(td.estado || 'Activo');
    setShowModalTipoDocumento(true);
  };

  const handleDeleteTipoDocumento = (id: string) => {
    if (!canCentros) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.centros para eliminar tipos de documento.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Tipo de Documento',
      message: '¿Está seguro de eliminar este Tipo de Documento? Los gastos ya registrados conservarán el nombre de su comprobante histórico.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await fetch(`/api/gastos/tipos-documento/${id}`, { method: 'DELETE', headers: authHeaders() });
        } catch {}
        setTiposDocumento(prev => prev.filter(t => t.id !== id));
      },
    });
  };

  // --- CRUD de Gastos Fijos ---
  const resetGastoFijoForm = () => {
    setGfCodigo('');
    setGfNombre('');
    setGfCategoriaId(categorias[0]?.id || '');
    setGfCategoriaCustom('');
    setGfCentroCostoId(centrosCostos[0]?.id || '');
    setGfProveedor('');
    setGfMonto('');
    setGfFrecuencia('MENSUAL');
    setGfDiaVencimiento('1');
    setGfFechaInicio(hoyLocal());
    setGfMetodoPago('EFECTIVO');
    setGfEstado('Activo');
    setGfNotas('');
  };

  const handleSaveGastoFijo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrearGasto && !canCentros) {
      setErrorMsgGasto('Permiso denegado para configurar gastos fijos.');
      return;
    }
    const nombreLimpio = gfNombre.trim();
    if (!nombreLimpio) return;

    const selectedCat = categorias.find(c => c.id === gfCategoriaId);
    const categoriaNombreFinal =
      selectedCat?.nombre || gfCategoriaCustom.trim() || 'Gastos Operativos';
    const selectedCC = centrosCostos.find(c => c.id === gfCentroCostoId);
    const matchedSupp = suppliers.find(
      s => s.name?.toLowerCase() === gfProveedor.trim().toLowerCase()
    );
    const montoNum = Math.max(0, Number(gfMonto || 0));
    const diaNum = Math.min(31, Math.max(1, Math.round(Number(gfDiaVencimiento || 1))));

    const payload: GastoFijo = {
      id: editingGastoFijo ? editingGastoFijo.id : `gf_${Date.now()}`,
      codigo:
        gfCodigo.trim().toUpperCase() ||
        `GF-${String(gastosFijos.length + 1).padStart(2, '0')}`,
      nombre: nombreLimpio,
      categoriaId: selectedCat?.id,
      categoriaNombre: categoriaNombreFinal,
      centroCostoId: selectedCC?.id,
      centroCostoNombre: selectedCC?.nombre,
      proveedor: gfProveedor.trim() || undefined,
      proveedorRuc: matchedSupp?.ruc || undefined,
      monto: Math.round(montoNum * 100) / 100,
      frecuencia: gfFrecuencia,
      diaVencimiento: diaNum,
      fechaInicio: gfFechaInicio || hoyLocal(),
      metodoPagoPreferido: gfMetodoPago || 'EFECTIVO',
      estado: gfEstado,
      notas: gfNotas.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    try {
      if (hasActiveSession()) {
        await fetch('/api/gastos/fijos', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
        });
      }
    } catch {}

    if (editingGastoFijo) {
      setGastosFijos(prev => prev.map(item => (item.id === editingGastoFijo.id ? payload : item)));
    } else {
      setGastosFijos(prev => [payload, ...prev]);
    }

    setShowModalGastoFijo(false);
    setEditingGastoFijo(null);
    resetGastoFijoForm();
  };

  const handleEditGastoFijo = (gf: GastoFijo) => {
    if (!canCrearGasto && !canCentros) {
      setErrorMsgGasto('Permiso denegado para editar gastos fijos.');
      return;
    }
    setEditingGastoFijo(gf);
    setGfCodigo(gf.codigo || '');
    setGfNombre(gf.nombre || '');
    const catMatch = categorias.find(
      c => c.id === gf.categoriaId || c.nombre.toLowerCase() === (gf.categoriaNombre || '').toLowerCase()
    );
    setGfCategoriaId(catMatch?.id || '');
    setGfCategoriaCustom(catMatch ? '' : gf.categoriaNombre || '');
    setGfCentroCostoId(gf.centroCostoId || '');
    setGfProveedor(gf.proveedor || '');
    setGfMonto(gf.monto > 0 ? String(gf.monto) : '');
    setGfFrecuencia(gf.frecuencia || 'MENSUAL');
    setGfDiaVencimiento(String(gf.diaVencimiento || 1));
    setGfFechaInicio(gf.fechaInicio || hoyLocal());
    setGfMetodoPago(gf.metodoPagoPreferido || 'EFECTIVO');
    setGfEstado(gf.estado || 'Activo');
    setGfNotas(gf.notas || '');
    setShowModalGastoFijo(true);
  };

  const handleDeleteGastoFijo = (id: string) => {
    if (!canCentros && !canAnularGasto) {
      setErrorMsgGasto('Permiso denegado para eliminar gastos fijos.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Gasto Fijo',
      message: '¿Deseas eliminar este gasto fijo de tu programación? Los gastos ya registrados en el historial no se verán afectados.',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        try {
          if (hasActiveSession()) {
            await fetch(`/api/gastos/fijos/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers: authHeaders(),
            });
          }
        } catch {}
        setGastosFijos(prev => prev.filter(item => item.id !== id));
      },
    });
  };

  const handleRegistrarDesdeGastoFijo = (gf: GastoFijo) => {
    if (!canCrearGasto) {
      setErrorMsgGasto('Permiso denegado: requiere gastos.crear para registrar gastos.');
      return;
    }
    resetGastoForm();
    setEditingGasto(null);
    setPayingFromGastoFijo(gf);

    const today = hoyLocal();
    const [y, m] = today.slice(0, 7).split('-').map(Number);
    const lastDayOfMonth = new Date(y, m, 0).getDate();
    const safeDay = Math.min(lastDayOfMonth, Math.max(1, Number(gf.diaVencimiento || 1)));
    const dueDateThisMonth = `${today.slice(0, 7)}-${String(safeDay).padStart(2, '0')}`;

    const catMatch = categorias.find(
      c => c.id === gf.categoriaId || c.nombre.toLowerCase() === (gf.categoriaNombre || '').toLowerCase()
    );
    const ccMatch = centrosCostos.find(
      cc =>
        (gf.centroCostoId && cc.id === gf.centroCostoId) ||
        (gf.centroCostoNombre && cc.nombre.toLowerCase() === gf.centroCostoNombre.toLowerCase())
    );
    const metodoPref = gf.metodoPagoPreferido || 'EFECTIVO';
    const isBankMethod = metodoPref !== 'EFECTIVO';
    const defaultAccount = isBankMethod
      ? (availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO')
      : (configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');

    setFormConcepto(gf.nombre);
    if (catMatch) {
      setFormCategoriaId(catMatch.id);
    }
    if (ccMatch) {
      setFormCentroCostoId(ccMatch.id);
    } else if (gf.centroCostoId) {
      setFormCentroCostoId(gf.centroCostoId);
    }
    setFormMontoBase(gf.monto > 0 ? String(gf.monto) : '');
    setFormProveedor(gf.proveedor || '');
    setFormProveedorRuc(gf.proveedorRuc || '');
    setFormFecha(today);
    setFormFechaVencimiento(dueDateThisMonth);
    setFormEstadoPago('PAGADO');
    setFormMetodoPago(metodoPref);
    setFormCajaBanco(defaultAccount);
    setFormNotas(
      [gf.notas, `[Gasto Fijo ${gf.codigo}]`].filter(Boolean).join(' · ')
    );
    setGastoStep('document');
    setActiveSubTab('gastos');
    setShowModalGasto(true);
  };

  const gastosFijosSummary = useMemo(() => {
    const currentYm = hoyLocal().slice(0, 7);
    const activos = gastosFijos.filter(gf => gf.estado !== 'Inactivo');
    const monthlyFactor: Record<FrecuenciaGastoFijo, number> = {
      SEMANAL: 4,
      QUINCENAL: 2,
      MENSUAL: 1,
      BIMESTRAL: 0.5,
      TRIMESTRAL: 1 / 3,
      ANUAL: 1 / 12,
    };
    const totalMensual = activos.reduce(
      (sum, gf) => sum + Number(gf.monto || 0) * (monthlyFactor[gf.frecuencia] ?? 1),
      0
    );

    const paidIds = new Set<string>();
    const pendingPaymentIds = new Set<string>();
    const registeredIds = new Set<string>();
    const gastosMesActual = gastos.filter(
      g =>
        String(g.estado || '').toUpperCase() !== 'ANULADO' &&
        String(g.fecha || '').slice(0, 7) === currentYm
    );

    activos.forEach(gf => {
      const codeTag = `[Gasto Fijo ${gf.codigo}]`.toLowerCase();
      const nameNorm = gf.nombre.trim().toLowerCase();
      const matched = gastosMesActual.filter(g => {
        const notasNorm = String(g.notas || '').toLowerCase();
        const conceptoNorm = String(g.concepto || '').trim().toLowerCase();
        return notasNorm.includes(codeTag) || (nameNorm.length >= 3 && conceptoNorm === nameNorm);
      });
      if (matched.length > 0) {
        registeredIds.add(gf.id);
        const hasPaid = matched.some(g => String(g.estado || '').toUpperCase() === 'PAGADO');
        if (hasPaid) {
          paidIds.add(gf.id);
        } else {
          pendingPaymentIds.add(gf.id);
        }
      }
    });

    return {
      totalMensual: Math.round(totalMensual * 100) / 100,
      activosCount: activos.length,
      pagadosCount: paidIds.size,
      registradosCount: registeredIds.size,
      pendientesCount: Math.max(0, activos.length - paidIds.size),
      paidIds,
      pendingPaymentIds,
      registeredIds,
      currentYm,
    };
  }, [gastosFijos, gastos]);

  // Filtrado de Gastos
  const filteredGastos = useMemo(() => {
    return gastos.filter(g => {
      const matchSearch = 
        (g.concepto || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.codigo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.proveedor || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.categoria || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.centroCostoNombre || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (g.numeroComprobante || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchCC = filterCentroCosto === 'todos' || g.centroCostoId === filterCentroCosto || g.centroCostoNombre === filterCentroCosto;
      const matchCat = filterCategoria === 'todos' || g.categoriaId === filterCategoria || g.categoria === filterCategoria;
      const matchMetodo = filterMetodoPago === 'todos' || g.metodoPago === filterMetodoPago;
      const normEstado = String(g.estado || 'PAGADO').trim().toUpperCase();
      const matchEstado = filterEstado === 'todos' || normEstado === filterEstado;

      let matchFecha = true;
      if (filterFechaInicio && g.fecha) {
        matchFecha = matchFecha && g.fecha.split('T')[0] >= filterFechaInicio;
      }
      if (filterFechaFin && g.fecha) {
        matchFecha = matchFecha && g.fecha.split('T')[0] <= filterFechaFin;
      }

      return matchSearch && matchCC && matchCat && matchMetodo && matchEstado && matchFecha;
    });
  }, [gastos, searchTerm, filterCentroCosto, filterCategoria, filterMetodoPago, filterEstado, filterFechaInicio, filterFechaFin]);

  // Gastos activos (excluye anulados para KPIs y presupuestos)
  const activeGastos = useMemo(
    () => gastos.filter(g => String(g.estado || '').trim().toUpperCase() !== 'ANULADO'),
    [gastos]
  );

  // Cálculos de Totales y Presupuestos
  const totalMontoGastos = useMemo(() => {
    return activeGastos.reduce((sum, g) => sum + Number(g.total || 0), 0);
  }, [activeGastos]);

  const totalPresupuestoMensual = useMemo(() => {
    return centrosCostos.reduce((sum, cc) => sum + Number(cc.presupuestoMensual || 0), 0);
  }, [centrosCostos]);

  const porcentajeEjecucionGlobal = useMemo(() => {
    if (totalPresupuestoMensual <= 0) return 0;
    return Math.min(100, Math.round((totalMontoGastos / totalPresupuestoMensual) * 100));
  }, [totalMontoGastos, totalPresupuestoMensual]);

  // Gasto por Centro de Costo (cálculo dinámico — excluye anulados)
  const ccSpendingStats = useMemo(() => {
    const stats: Record<string, { totalGastado: number; count: number }> = {};
    centrosCostos.forEach(cc => {
      stats[cc.id] = { totalGastado: 0, count: 0 };
    });

    activeGastos.forEach(g => {
      const cc = centrosCostos.find(c => c.id === g.centroCostoId || c.nombre === g.centroCostoNombre);
      if (cc) {
        stats[cc.id] = stats[cc.id] || { totalGastado: 0, count: 0 };
        stats[cc.id].totalGastado += Number(g.total || 0);
        stats[cc.id].count += 1;
      }
    });

    return stats;
  }, [centrosCostos, activeGastos]);

  // Gasto por Categoría (cálculo dinámico — excluye anulados)
  const catSpendingStats = useMemo(() => {
    const stats: Record<string, { totalGastado: number; count: number }> = {};
    categorias.forEach(cat => {
      stats[cat.id] = { totalGastado: 0, count: 0 };
    });

    activeGastos.forEach(g => {
      const cat = categorias.find(c => c.id === g.categoriaId || c.nombre === g.categoria);
      if (cat) {
        stats[cat.id] = stats[cat.id] || { totalGastado: 0, count: 0 };
        stats[cat.id].totalGastado += Number(g.total || 0);
        stats[cat.id].count += 1;
      }
    });

    return stats;
  }, [categorias, activeGastos]);

  // Gasto por Tipo de Documento (cálculo dinámico — excluye anulados)
  const docTypeSpendingStats = useMemo(() => {
    const stats: Record<string, { totalGastado: number; count: number }> = {};
    tiposDocumento.forEach(td => {
      stats[td.id] = { totalGastado: 0, count: 0 };
    });

    activeGastos.forEach(g => {
      const td = tiposDocumento.find(
        t => t.nombre.toLowerCase() === (g.tipoComprobante || '').toLowerCase()
      );
      if (td) {
        stats[td.id] = stats[td.id] || { totalGastado: 0, count: 0 };
        stats[td.id].totalGastado += Number(g.total || 0);
        stats[td.id].count += 1;
      }
    });

    return stats;
  }, [tiposDocumento, activeGastos]);

  // Exportar reporte básico a CSV
  const handleExportCSV = () => {
    if (filteredGastos.length === 0) return;
    const headers = ['Codigo', 'Fecha', 'Tipo Comprobante', 'N Comprobante', 'Concepto', 'Centro Costo', 'Categoria', 'Proveedor', 'Metodo Pago', 'Base Imponible', 'IVA', 'Retencion', 'Total Pagado', 'Estado'];
    const rows = filteredGastos.map(g => [
      sanitizeCsvCell(g.codigo),
      sanitizeCsvCell(g.fecha ? g.fecha.split('T')[0] : ''),
      sanitizeCsvCell(g.tipoComprobante || ''),
      sanitizeCsvCell(g.numeroComprobante || ''),
      sanitizeCsvCell(g.concepto || '', true),
      sanitizeCsvCell(g.centroCostoNombre || '', true),
      sanitizeCsvCell(g.categoria || '', true),
      sanitizeCsvCell(g.proveedor || '', true),
      sanitizeCsvCell(g.metodoPago),
      Number(g.monto || 0).toFixed(2),
      Number(g.iva ?? g.igv ?? 0).toFixed(2),
      Number(g.retencion || 0).toFixed(2),
      Number(g.total || 0).toFixed(2),
      sanitizeCsvCell(g.estado || 'PAGADO')
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `reporte_gastos_operativos_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col w-full min-h-0 h-full space-y-2 animate-fadeIn pb-1">
      {errorMsgGasto && !showModalGasto && (
        <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-rose-700 text-xs font-bold shadow-xs shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0 text-rose-500" />
            <span>{errorMsgGasto}</span>
          </div>
          <button type="button" onClick={() => setErrorMsgGasto('')} className="text-rose-500 hover:text-rose-700 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {/* =========================================================================
          BARRA UNIFICADA: TÍTULO, SUBMÓDULOS Y ACCIONES
          ========================================================================= */}
      <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap min-w-0">
          <div className="flex items-center gap-2 pr-2.5 border-r border-slate-200 shrink-0">
            <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg border border-rose-100">
              <DollarSign size={16} />
            </div>
            <h1 className="text-sm font-black text-slate-800 tracking-tight leading-none whitespace-nowrap">
              Control de Gastos
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setActiveSubTab('gastos')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'gastos'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <FileText size={13} />
              <span>Registro</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeSubTab === 'gastos' ? 'bg-rose-800 text-rose-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {gastos.length}
              </span>
            </button>

            <button
              onClick={() => setActiveSubTab('gastos_fijos')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'gastos_fijos'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Calendar size={13} />
              <span>Gastos Fijos</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeSubTab === 'gastos_fijos' ? 'bg-rose-800 text-rose-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {gastosFijos.length}
              </span>
            </button>

            <button
              onClick={() => setActiveSubTab('parametros')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'parametros'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal size={13} />
              <span>Parámetros</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeSubTab === 'parametros' ? 'bg-rose-800 text-rose-100' : 'bg-slate-200 text-slate-700'
              }`}>
                {categorias.length + centrosCostos.length + tiposDocumento.length}
              </span>
            </button>
          </div>
        </div>

        {/* Acciones contextuales + botón principal */}
        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          {activeSubTab === 'gastos' && canExportar && (
            <button
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
            >
              <Download size={13} /> CSV
            </button>
          )}

          {activeSubTab === 'gastos_fijos' && (canCrearGasto || canCentros) && (
            <button
              onClick={() => {
                setEditingGastoFijo(null);
                resetGastoFijoForm();
                setGfCodigo(`GF-${String(gastosFijos.length + 1).padStart(2, '0')}`);
                setShowModalGastoFijo(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <Plus size={13} /> Nuevo Gasto Fijo
            </button>
          )}

          {activeSubTab === 'parametros' && paramSubTab === 'centros_costos' && canCentros && (
            <button
              onClick={() => {
                setEditingCentroCosto(null);
                resetCentroCostoForm();
                setCcCodigo(`CC-${String(centrosCostos.length + 1).padStart(2, '0')}`);
                setShowModalCentroCosto(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <Plus size={13} /> Nuevo Centro de Costo
            </button>
          )}

          {activeSubTab === 'parametros' && paramSubTab === 'categorias' && canCentros && (
            <button
              onClick={() => {
                setEditingCategoria(null);
                resetCategoriaForm();
                setCatCodigo(`CAT-${String(categorias.length + 1).padStart(2, '0')}`);
                setShowModalCategoria(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <Plus size={13} /> Nueva Categoría de Gasto
            </button>
          )}

          {activeSubTab === 'parametros' && paramSubTab === 'tipos_documento' && canCentros && (
            <button
              onClick={() => {
                setEditingTipoDocumento(null);
                resetTipoDocumentoForm();
                setTdCodigo(`TD-${String(tiposDocumento.length + 1).padStart(2, '0')}`);
                setShowModalTipoDocumento(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-lg transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <Plus size={13} /> Nuevo Tipo de Documento
            </button>
          )}

          {canCrearGasto && (
            <button
              onClick={() => {
                setEditingGasto(null);
                setPayingFromGastoFijo(null);
                resetGastoForm();
                setShowModalGasto(true);
              }}
              className="flex items-center justify-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-1.5 rounded-lg shadow-2xs transition-all cursor-pointer text-xs whitespace-nowrap"
            >
              <Plus size={14} />
              <span>Registrar Gasto</span>
            </button>
          )}
        </div>
      </div>

      {/* =========================================================================
          KPIs COMPACTOS EN UNA SOLA FRANJA
          ========================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
        {/* KPI 1 */}
        <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-tight">Total Desembolsado</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <h3 className="text-base font-black text-slate-900 font-mono leading-tight">
                {systemCurrency} {formatMoney(totalMontoGastos)}
              </h3>
              <span className="text-[10px] text-rose-600 font-semibold whitespace-nowrap">
                {activeGastos.length} comp.
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100 shrink-0">
            <DollarSign size={16} />
          </div>
        </div>

        {/* KPI 2 */}
        <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-tight">Presupuesto Mensual</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <h3 className="text-base font-black text-slate-900 font-mono leading-tight">
                {systemCurrency} {formatMoney(totalPresupuestoMensual)}
              </h3>
              <span className="text-[10px] text-emerald-600 font-semibold whitespace-nowrap">
                {centrosCostos.length} centros
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
            <Building2 size={16} />
          </div>
        </div>

        {/* KPI 3 */}
        <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-tight">Ejecución Presup.</p>
            <div className="flex items-center gap-2 mt-0.5">
              <h3 className="text-base font-black text-slate-900 font-mono leading-tight">
                {porcentajeEjecucionGlobal}%
              </h3>
              <div className="flex-1 max-w-24 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div 
                  className={`h-1.5 rounded-full ${
                    porcentajeEjecucionGlobal > 90 ? 'bg-rose-500' : porcentajeEjecucionGlobal > 70 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, porcentajeEjecucionGlobal)}%` }}
                />
              </div>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
            <Percent size={15} />
          </div>
        </div>

        {/* KPI 4 */}
        <div className="bg-white px-3 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-tight">Categorías Activas</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <h3 className="text-base font-black text-slate-900 font-mono leading-tight">
                {categorias.length}
              </h3>
              <span className="text-[10px] text-indigo-600 font-semibold whitespace-nowrap">
                en catálogo
              </span>
            </div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
            <Tag size={15} />
          </div>
        </div>
      </div>

      {/* =========================================================================
          PESTAÑA 1: REGISTRO Y CONTROL DE GASTOS
          ========================================================================= */}
      {activeSubTab === 'gastos' && (
        <div className="flex-1 flex flex-col min-h-0 space-y-2">
          {/* Barra de Búsqueda y Filtros en una sola línea */}
          <div className="bg-white px-2.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar concepto, proveedor, código, factura..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all"
              />
            </div>

            <select
              value={filterCentroCosto}
              onChange={(e) => setFilterCentroCosto(e.target.value)}
              className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 sm:max-w-[180px]"
            >
              <option value="todos">Centros de Costo</option>
              {centrosCostos.map(cc => (
                <option key={cc.id} value={cc.id}>{cc.codigo} - {cc.nombre}</option>
              ))}
            </select>

            <select
              value={filterCategoria}
              onChange={(e) => setFilterCategoria(e.target.value)}
              className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 sm:max-w-[160px]"
            >
              <option value="todos">Categorías</option>
              {categorias.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.nombre}</option>
              ))}
            </select>

            <select
              value={filterMetodoPago}
              onChange={(e) => setFilterMetodoPago(e.target.value)}
              className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            >
              <option value="todos">Métodos</option>
              <option value="EFECTIVO">Efectivo / Caja</option>
              <option value="TRANSFERENCIA">Transferencia</option>
              <option value="TARJETA">Tarjeta</option>
              <option value="CHEQUE">Cheque</option>
            </select>

            <select
              value={filterEstado}
              onChange={(e) => setFilterEstado(e.target.value)}
              className="w-full sm:w-auto px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            >
              <option value="todos">Estados</option>
              <option value="PAGADO">Pagados</option>
              <option value="PARCIAL">Parciales</option>
              <option value="PENDIENTE">Pendientes</option>
              <option value="ANULADO">Anulados</option>
            </select>

            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 w-full sm:w-auto">
              <input
                type="date"
                title="Fecha inicio"
                value={filterFechaInicio}
                onChange={(e) => setFilterFechaInicio(e.target.value)}
                className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              />
              <span className="text-[11px] text-slate-400">–</span>
              <input
                type="date"
                title="Fecha fin"
                value={filterFechaFin}
                onChange={(e) => setFilterFechaFin(e.target.value)}
                className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              />
            </div>

            {(filterCentroCosto !== 'todos' || filterCategoria !== 'todos' || filterMetodoPago !== 'todos' || filterEstado !== 'todos' || filterFechaInicio || filterFechaFin || searchTerm) && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setFilterCentroCosto('todos');
                  setFilterCategoria('todos');
                  setFilterMetodoPago('todos');
                  setFilterEstado('todos');
                  setFilterFechaInicio('');
                  setFilterFechaFin('');
                }}
                className="text-rose-600 hover:text-rose-700 font-bold text-xs cursor-pointer px-1.5 whitespace-nowrap"
              >
                Limpiar
              </button>
            )}
          </div>

          {/* Tabla de Historial de Gastos (área principal ampliada) */}
          <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden min-h-0">
            <div className="overflow-auto flex-1 min-h-0">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px] shadow-3xs">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Código / Fecha</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Comprobante</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Concepto del Gasto</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Centro de Costo</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Categoría</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Beneficiario</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Subtotal</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">{taxName}</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Estado</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="px-6 py-20 text-center text-slate-400">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-rose-500" />
                        Cargando módulo de gastos...
                      </td>
                    </tr>
                  ) : filteredGastos.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-6 py-20 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center text-slate-400 space-y-2">
                          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center border border-rose-100">
                            <DollarSign size={22} className="stroke-[1.5]" />
                          </div>
                          <p className="font-bold text-slate-700 text-sm">No se encontraron gastos registrados</p>
                          <p className="text-xs text-slate-400 max-w-sm">Haga clic en &ldquo;Registrar Gasto&rdquo; para crear el primero.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredGastos.map((g) => {
                      const normEstado = String(g.estado || 'PAGADO').trim().toUpperCase();
                      const isAnulado = normEstado === 'ANULADO';
                      const isPendiente = normEstado === 'PENDIENTE';
                      const isParcial = normEstado === 'PARCIAL';
                      const { montoPagado: gPagado, saldoPendiente: gSaldo } = getGastoPaymentProgress(g);
                      const canPagarRow = !isAnulado && (isPendiente || isParcial) && gSaldo > 0.005;
                      return (
                      <tr key={g.id} className={`hover:bg-slate-50/80 transition-colors ${isAnulado ? 'opacity-65 bg-slate-50/60' : ''}`}>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className={`font-mono font-bold leading-tight ${isAnulado ? 'text-slate-400 line-through' : 'text-rose-600'}`}>{g.codigo}</div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                            <Calendar size={10} /> {g.fecha ? new Date(g.fecha).toLocaleDateString('es-NI') : '-'}
                          </div>
                        </td>

                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-bold text-slate-800 leading-tight">{g.numeroComprobante || 'S/N'}</div>
                          <div className="text-[10px] text-slate-400">{g.tipoComprobante || 'Comprobante'}</div>
                        </td>

                        <td className="px-3 py-2">
                          <div className={`font-bold text-slate-900 max-w-xs truncate leading-tight ${isAnulado ? 'line-through text-slate-500' : ''}`} title={g.concepto}>
                            {g.concepto}
                          </div>
                          {isAnulado && g.motivoAnulacion ? (
                            <div className="text-[10px] text-rose-600 font-medium truncate max-w-xs" title={g.motivoAnulacion}>
                              Anulado: {g.motivoAnulacion}
                            </div>
                          ) : g.notas ? (
                            <div className="text-[10px] text-slate-400 truncate max-w-xs">{g.notas}</div>
                          ) : null}
                        </td>

                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200/60">
                            <Building2 className="w-3 h-3" /> {g.centroCostoNombre || 'General'}
                          </span>
                        </td>

                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-800 flex items-center gap-1 leading-tight">
                            <Tag className="w-3 h-3 text-slate-400 shrink-0" /> {g.categoria}
                          </div>
                          {g.subcategoria && (
                            <div className="text-[10px] text-slate-400 font-medium">{g.subcategoria}</div>
                          )}
                        </td>

                        <td className="px-3 py-2 text-slate-700">
                          <div className="font-medium text-slate-900 leading-tight">{g.proveedor || 'Varios'}</div>
                          {g.proveedorRuc && (
                            <div className="text-[10px] text-slate-400 font-mono">RUC: {g.proveedorRuc}</div>
                          )}
                        </td>

                        <td className={`px-3 py-2 text-right font-mono text-slate-600 whitespace-nowrap ${isAnulado ? 'line-through' : ''}`}>
                          {systemCurrency} {formatMoney(g.monto)}
                        </td>

                        <td className={`px-3 py-2 text-right font-mono text-slate-500 whitespace-nowrap ${isAnulado ? 'line-through' : ''}`}>
                          {systemCurrency} {formatMoney(g.iva ?? g.igv ?? 0)}
                        </td>

                        <td className={`px-3 py-2 text-right font-mono whitespace-nowrap ${isAnulado ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                          <div className="font-black text-xs tabular-nums">
                            {systemCurrency} {formatMoney(g.total)}
                          </div>
                          {!isAnulado && isParcial && gSaldo > 0.005 && (
                            <div className="text-[10px] font-semibold text-sky-700 tabular-nums mt-0.5">
                              Pagado: {systemCurrency} {formatMoney(gPagado)} · Resta: {systemCurrency} {formatMoney(gSaldo)}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isAnulado
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : isParcial
                                ? 'bg-sky-100 text-sky-800 border border-sky-200'
                                : isPendiente
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}>
                            {normEstado}
                          </span>
                        </td>

                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            {canPagarRow && canCrearGasto && (
                              <button
                                type="button"
                                onClick={() => openPayGastoModal(g)}
                                title={isParcial ? `Abonar o liquidar saldo restante (${systemCurrency} ${formatMoney(gSaldo)})` : 'Registrar pago o abono de este gasto pendiente'}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition cursor-pointer shadow-2xs"
                              >
                                <Wallet size={12} />
                                <span>Pagar</span>
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedGastoDetail(g)}
                              title="Ver Comprobante de Egreso"
                              className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition cursor-pointer"
                            >
                              <Eye size={14} />
                            </button>
                            {!isAnulado && canCrearGasto && (
                              <button
                                onClick={() => handleEditGasto(g)}
                                title="Editar Gasto"
                                className="p-1 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-md transition cursor-pointer"
                              >
                                <Edit3 size={14} />
                              </button>
                            )}
                            {!isAnulado && canAnularGasto && (
                              <button
                                type="button"
                                onClick={() => openVoidGastoModal(g)}
                                title="Anular Gasto y crear reversión en Contabilidad"
                                className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                              >
                                <Ban size={14} />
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

            {/* Pie de tabla compacto con totales (excluye anulados) */}
            {(() => {
              const filteredActivos = filteredGastos.filter(
                g => String(g.estado || '').trim().toUpperCase() !== 'ANULADO'
              );
              return (
                <div className="bg-slate-50 px-3 py-2 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs shrink-0">
                  <span className="text-slate-500 font-semibold">
                    Mostrando {filteredGastos.length} de {gastos.length} gastos ({filteredActivos.length} activos)
                  </span>
                  <div className="flex items-center gap-5 font-mono">
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px] mr-1.5">Base:</span>
                      <span className="font-bold text-slate-700">
                        {systemCurrency} {formatMoney(filteredActivos.reduce((s, g) => s + Number(g.monto || 0), 0))}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px] mr-1.5">{taxName}:</span>
                      <span className="font-bold text-slate-700">
                        {systemCurrency} {formatMoney(filteredActivos.reduce((s, g) => s + Number(g.iva ?? g.igv ?? 0), 0))}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px] mr-1.5">Total Activo:</span>
                      <span className="font-black text-rose-600 text-xs">
                        {systemCurrency} {formatMoney(filteredActivos.reduce((s, g) => s + Number(g.total || 0), 0))}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* =========================================================================
          PESTAÑA 1B: GASTOS FIJOS (PROGRAMACIÓN DE CATEGORÍAS, FECHAS Y MONTOS)
          ========================================================================= */}
      {activeSubTab === 'gastos_fijos' && (
        <div className="space-y-5">
          {/* Resumen ejecutivo de gastos fijos */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Compromiso Mensual Estimado
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {systemCurrency} {formatMoney(gastosFijosSummary.totalMensual)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Suma normalizada de gastos fijos activos al mes
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Gastos Fijos Configurados
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-slate-900 mt-1">
                {gastosFijosSummary.activosCount}{' '}
                <span className="text-xs font-semibold text-slate-400">
                  activos de {gastosFijos.length}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Alquiler, servicios básicos, internet, suscripciones, etc.
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Control del Mes ({gastosFijosSummary.currentYm})
              </div>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-xl font-black font-mono tabular-nums text-emerald-700">
                  {gastosFijosSummary.pagadosCount}
                </span>
                <span className="text-xs font-semibold text-slate-500">pagados</span>
                <span className="text-slate-300">·</span>
                <span className="text-xl font-black font-mono tabular-nums text-amber-600">
                  {gastosFijosSummary.pendientesCount}
                </span>
                <span className="text-xs font-semibold text-slate-500">pendientes</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Haz clic en &ldquo;Pagar&rdquo; para abrir Nuevo Gasto y completar el desembolso
              </div>
            </div>
          </div>

          {/* Tabla de Gastos Fijos */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Programación de Gastos Fijos
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Asigna categoría, fecha de vencimiento, frecuencia y monto estimado a tus gastos recurrentes del negocio.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-6 py-3.5">Concepto / Proveedor</th>
                    <th className="px-6 py-3.5">Categoría</th>
                    <th className="px-6 py-3.5">Frecuencia y Fecha</th>
                    <th className="px-6 py-3.5 text-right">Monto Asignado</th>
                    <th className="px-6 py-3.5 text-center">Mes Actual</th>
                    <th className="px-6 py-3.5 text-center">Estado</th>
                    <th className="px-6 py-3.5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {gastosFijos.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-16 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center space-y-2.5">
                          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
                            <Calendar size={22} />
                          </div>
                          <p className="font-bold text-slate-700 text-sm">
                            Aún no has configurado gastos fijos
                          </p>
                          <p className="text-xs text-slate-400 max-w-md">
                            Agrega tus gastos recurrentes (alquiler, luz, agua, internet, vigilancia, etc.) con su categoría, día de pago y monto para controlarlos cada mes.
                          </p>
                          {(canCrearGasto || canCentros) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGastoFijo(null);
                                resetGastoFijoForm();
                                setGfCodigo('GF-01');
                                setShowModalGastoFijo(true);
                              }}
                              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer transition"
                            >
                              <Plus size={13} /> Agregar primer gasto fijo
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    gastosFijos.map((gf) => {
                      const isPaidThisMonth = gastosFijosSummary.paidIds.has(gf.id);
                      const isPendingPaymentThisMonth = gastosFijosSummary.pendingPaymentIds.has(gf.id);
                      const freqLabels: Record<FrecuenciaGastoFijo, string> = {
                        SEMANAL: 'Semanal',
                        QUINCENAL: 'Quincenal',
                        MENSUAL: 'Mensual',
                        BIMESTRAL: 'Bimestral',
                        TRIMESTRAL: 'Trimestral',
                        ANUAL: 'Anual',
                      };
                      return (
                        <tr key={gf.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] font-bold text-amber-700">
                                {gf.codigo}
                              </span>
                              <span className="font-bold text-slate-900 text-sm">
                                {gf.nombre}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                              {gf.proveedor && <span>{gf.proveedor}</span>}
                              {gf.metodoPagoPreferido && (
                                <>
                                  {gf.proveedor && <span>•</span>}
                                  <span>{gf.metodoPagoPreferido}</span>
                                </>
                              )}
                              {gf.notas && (
                                <>
                                  <span>•</span>
                                  <span className="truncate max-w-xs">{gf.notas}</span>
                                </>
                              )}
                            </div>
                          </td>

                          <td className="px-6 py-4">
                            <div className="font-semibold text-slate-800">
                              {gf.categoriaNombre || 'Sin categoría'}
                            </div>
                            {gf.centroCostoNombre && (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {gf.centroCostoNombre}
                              </div>
                            )}
                          </td>

                          <td className="px-6 py-4">
                            <div className="font-semibold text-slate-800">
                              {freqLabels[gf.frecuencia] || 'Mensual'} · Día {gf.diaVencimiento}
                            </div>
                            {gf.fechaInicio && (
                              <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                Desde: {gf.fechaInicio}
                              </div>
                            )}
                          </td>

                          <td className="px-6 py-4 text-right font-mono font-black text-slate-900 text-sm tabular-nums whitespace-nowrap">
                            {gf.monto > 0 ? (
                              `${systemCurrency} ${formatMoney(gf.monto)}`
                            ) : (
                              <span className="font-sans text-xs font-semibold text-slate-400">
                                Variable
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-4 text-center whitespace-nowrap">
                            {gf.estado === 'Inactivo' ? (
                              <span className="text-[11px] text-slate-400">—</span>
                            ) : isPaidThisMonth ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                <Check size={11} /> Pagado
                              </span>
                            ) : isPendingPaymentThisMonth ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700">
                                <Clock size={11} /> Por pagar
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700">
                                <Clock size={11} /> Pendiente
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-4 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                gf.estado === 'Activo'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {gf.estado}
                            </span>
                          </td>

                          <td className="px-6 py-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {canCrearGasto && gf.estado === 'Activo' && (
                                <button
                                  type="button"
                                  onClick={() => handleRegistrarDesdeGastoFijo(gf)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                                    isPaidThisMonth
                                      ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200'
                                      : 'text-white bg-emerald-600 hover:bg-emerald-700 shadow-2xs'
                                  }`}
                                  title="Ir a Nuevo Gasto precargado con este gasto fijo para completar el proceso de pago"
                                >
                                  <Wallet size={13} />
                                  Pagar
                                </button>
                              )}
                              {(canCrearGasto || canCentros) && (
                                <button
                                  type="button"
                                  onClick={() => handleEditGastoFijo(gf)}
                                  className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                  title="Editar Gasto Fijo"
                                >
                                  <Edit3 size={15} />
                                </button>
                              )}
                              {(canCentros || canAnularGasto) && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGastoFijo(gf.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                  title="Eliminar Gasto Fijo"
                                >
                                  <Trash2 size={15} />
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
        </div>
      )}

      {/* =========================================================================
          SUB-NAVEGACIÓN DE PARÁMETROS (CATEGORÍAS, CENTROS DE COSTO, DOCUMENTOS, PRESUPUESTOS)
          ========================================================================= */}
      {activeSubTab === 'parametros' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setParamSubTab('categorias')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                paramSubTab === 'categorias'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tag size={13} />
              <span>Categorías</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200/80 text-slate-700">
                {categorias.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('centros_costos')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                paramSubTab === 'centros_costos'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 size={13} />
              <span>Centros de Costo</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200/80 text-slate-700">
                {centrosCostos.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('tipos_documento')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                paramSubTab === 'tipos_documento'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt size={13} />
              <span>Tipos de Documentos</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200/80 text-slate-700">
                {tiposDocumento.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setParamSubTab('analisis')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                paramSubTab === 'analisis'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 size={13} />
              <span>Presupuestos</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-500 hidden md:inline">
            Configuración de catálogos y control presupuestario de gastos
          </span>
        </div>
      )}

      {/* =========================================================================
          PESTAÑA 2: SUB-MÓDULO DE CENTROS DE COSTOS (COST CENTERS)
          ========================================================================= */}
      {activeSubTab === 'parametros' && paramSubTab === 'centros_costos' && (
        <div className="space-y-6">
          {/* Header del Submódulo */}
          <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Building2 size={24} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">Estructura de Centros de Costos</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Permite imputar cada gasto operativo a un área responsable para medir el presupuesto asignado vs ejecutado.
                </p>
              </div>
            </div>
          </div>

          {/* Tarjetas / Grid de Centros de Costo */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {centrosCostos.map((cc) => {
              const gastado = ccSpendingStats[cc.id]?.totalGastado || 0;
              const count = ccSpendingStats[cc.id]?.count || 0;
              const presupuesto = cc.presupuestoMensual || 0;
              const percent = presupuesto > 0 ? Math.round((gastado / presupuesto) * 100) : 0;
              const saldoDisponible = Math.max(0, presupuesto - gastado);
              const isSobregirado = gastado > presupuesto && presupuesto > 0;

              return (
                <div 
                  key={cc.id}
                  className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs px-2.5 py-1 bg-blue-50 text-blue-700 rounded-lg border border-blue-200/60">
                        {cc.codigo}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          cc.estado === 'Activo' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {cc.estado}
                        </span>
                        {canCentros && (
                          <>
                            <button
                              onClick={() => handleEditCentroCosto(cc)}
                              className="p-1 text-slate-400 hover:text-amber-600 rounded-md transition"
                              title="Editar"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteCentroCosto(cc.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-md transition"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 className="font-black text-slate-900 text-base">{cc.nombre}</h4>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{cc.descripcion || 'Sin descripción detallada'}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs py-2 border-y border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Departamento</span>
                        <span className="font-semibold text-slate-800">{cc.departamento || 'General'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase font-bold block">Responsable</span>
                        <span className="font-semibold text-slate-800 truncate block">{cc.responsable || 'No asignado'}</span>
                      </div>
                    </div>

                    {/* Barra de Presupuesto */}
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 font-semibold">Ejecución Presupuestaria:</span>
                        <span className={`font-mono font-bold ${
                          isSobregirado ? 'text-rose-600' : percent > 80 ? 'text-amber-600' : 'text-emerald-600'
                        }`}>
                          {percent}%
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                        <div 
                          className={`h-2 rounded-full transition-all ${
                            isSobregirado ? 'bg-rose-500' : percent > 80 ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, percent)}%` }}
                        />
                      </div>
                    </div>

                    {/* Importes Financieros */}
                    <div className="bg-slate-50 p-3 rounded-2xl space-y-1 text-xs font-mono">
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-bold uppercase text-[10px]">Presupuesto Mensual:</span>
                        <span className="font-bold text-slate-800">{systemCurrency} {presupuesto.toLocaleString('es-NI', { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 font-bold uppercase text-[10px]">Gasto Real Ejecutado:</span>
                        <span className="font-black text-rose-600">{systemCurrency} {gastado.toLocaleString('es-NI', { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1">
                        <span className="text-slate-400 font-bold uppercase text-[10px]">Saldo Disponible:</span>
                        <span className={`font-bold ${isSobregirado ? 'text-rose-600 font-black' : 'text-emerald-700'}`}>
                          {isSobregirado ? `SOBREGIRO ${systemCurrency} ${(gastado - presupuesto).toFixed(2)}` : `${systemCurrency} ${saldoDisponible.toFixed(2)}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">{count} gastos imputados</span>
                    <button
                      onClick={() => setSelectedCCDetail(cc)}
                      className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      Ver Historial <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          PESTAÑA 3: SUB-MÓDULO DE CATEGORÍAS DE GASTOS
          ========================================================================= */}
      {activeSubTab === 'parametros' && paramSubTab === 'categorias' && (
        <div className="space-y-6">
          {/* Header del Submódulo */}
          <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Tag size={24} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">Catálogo de Categorías de Gastos</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Estandariza los conceptos y subcategorías de gastos operativos del negocio.
                </p>
              </div>
            </div>
          </div>

          {/* Tabla de Categorías */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-6 py-3.5">Código</th>
                    <th className="px-6 py-3.5">Nombre de la Categoría</th>
                    <th className="px-6 py-3.5">Tipo de Gasto</th>
                    <th className="px-6 py-3.5">Subcategorías Asociadas</th>
                    <th className="px-6 py-3.5 text-right">Presupuesto Referencial</th>
                    <th className="px-6 py-3.5 text-right">Gasto Real Acumulado</th>
                    <th className="px-6 py-3.5 text-center">Estado</th>
                    <th className="px-6 py-3.5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {categorias.map((cat) => {
                    const gastado = catSpendingStats[cat.id]?.totalGastado || 0;
                    const count = catSpendingStats[cat.id]?.count || 0;

                    return (
                      <tr key={cat.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-6 py-4 font-mono font-bold text-indigo-600">{cat.codigo}</td>

                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-900 text-sm">{cat.nombre}</div>
                          {cat.descripcion && (
                            <div className="text-[11px] text-slate-400 mt-0.5">{cat.descripcion}</div>
                          )}
                        </td>

                        <td className="px-6 py-4">
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                            {cat.tipoGasto}
                          </span>
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {(cat.subcategorias || ['General']).map((sub, idx) => (
                              <span key={idx} className="bg-slate-100 text-slate-600 text-[10px] px-2 py-0.5 rounded-md font-medium">
                                {sub}
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="px-6 py-4 text-right font-mono text-slate-600 font-semibold">
                          {systemCurrency} {Number(cat.presupuestoMensual || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                        </td>

                        <td className="px-6 py-4 text-right font-mono font-black text-rose-600 text-sm">
                          {systemCurrency} {gastado.toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                          <div className="text-[10px] text-slate-400 font-normal">{count} registros</div>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            cat.estado === 'Activa' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {cat.estado}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-center">
                          {canCentros ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => handleEditCategoria(cat)}
                                className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition"
                                title="Editar Categoría"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                onClick={() => handleDeleteCategoria(cat.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Eliminar Categoría"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">Solo lectura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PESTAÑA 3B: SUB-MÓDULO DE TIPOS DE DOCUMENTOS DE GASTO
          ========================================================================= */}
      {activeSubTab === 'parametros' && paramSubTab === 'tipos_documento' && (
        <div className="space-y-6">
          {/* Header del Submódulo */}
          <div className="bg-teal-50/70 border border-teal-200/80 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Receipt size={24} />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">Catálogo de Tipos de Documentos</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Administra los comprobantes de respaldo admitidos al registrar gastos y sus reglas por defecto de {taxName}, retención y numeración.
                </p>
              </div>
            </div>
          </div>

          {/* Tabla de Tipos de Documentos */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-6 py-3.5">Código</th>
                    <th className="px-6 py-3.5">Tipo de Documento</th>
                    <th className="px-6 py-3.5">Prefijo / Serie</th>
                    <th className="px-6 py-3.5">Reglas Fiscales y Control</th>
                    <th className="px-6 py-3.5 text-right">Gasto Acumulado</th>
                    <th className="px-6 py-3.5 text-center">Estado</th>
                    <th className="px-6 py-3.5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {tiposDocumento.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-16 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center space-y-2.5">
                          <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center border border-teal-100">
                            <Receipt size={22} />
                          </div>
                          <p className="font-bold text-slate-700 text-sm">No hay tipos de documento configurados</p>
                          <p className="text-xs text-slate-400 max-w-md">
                            Usa el botón &ldquo;Nuevo Tipo de Documento&rdquo; en la barra superior para crear tus propios comprobantes.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    tiposDocumento.map((td) => {
                      const stats = docTypeSpendingStats[td.id] || { totalGastado: 0, count: 0 };
                      return (
                        <tr key={td.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4 font-mono font-bold text-teal-700">{td.codigo}</td>

                          <td className="px-6 py-4">
                            <div className="font-bold text-slate-900 text-sm">{td.nombre}</div>
                            {td.descripcion && (
                              <div className="text-[11px] text-slate-400 mt-0.5 max-w-md">{td.descripcion}</div>
                            )}
                          </td>

                          <td className="px-6 py-4 font-mono text-slate-700 font-semibold">
                            {td.prefijo ? `${td.prefijo}-###` : 'Sin prefijo'}
                          </td>

                          <td className="px-6 py-4">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600">
                              <span className={td.requiereNumero ? 'text-slate-800 font-semibold' : 'text-slate-400'}>
                                {td.requiereNumero ? 'N° Obligatorio' : 'N° Opcional'}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">/</span>
                              <span className={td.aplicaIva ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                {td.aplicaIva ? `Con ${taxName}` : `Sin ${taxName}`}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">/</span>
                              <span className={td.aplicaRetencion ? 'text-amber-700 font-semibold' : 'text-slate-400'}>
                                {td.aplicaRetencion ? 'Con Retención' : 'Sin Retención'}
                              </span>
                            </div>
                          </td>

                          <td className="px-6 py-4 text-right font-mono font-black text-slate-900 text-sm tabular-nums">
                            {systemCurrency} {formatMoney(stats.totalGastado)}
                            <div className="text-[10px] text-slate-400 font-normal">{stats.count} comprobantes</div>
                          </td>

                          <td className="px-6 py-4 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              td.estado === 'Activo' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            }`}>
                              {td.estado}
                            </span>
                          </td>

                          <td className="px-6 py-4 text-center">
                            {canCentros ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleEditTipoDocumento(td)}
                                  className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                  title="Editar Tipo de Documento"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  onClick={() => handleDeleteTipoDocumento(td.id)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                  title="Eliminar Tipo de Documento"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">Solo lectura</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PESTAÑA 4: ANÁLISIS PRESUPUESTARIO Y REPORTES
          ========================================================================= */}
      {activeSubTab === 'parametros' && paramSubTab === 'analisis' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gráfico / Distribución por Centro de Costo */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                    <Building2 className="text-blue-600" size={18} /> Distribución por Centro de Costos
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">Porcentaje de gastos acumulados por área</p>
                </div>
                <span className="font-mono font-bold text-xs bg-slate-100 px-2.5 py-1 rounded-lg">
                  Total: {systemCurrency} {totalMontoGastos.toFixed(2)}
                </span>
              </div>

              <div className="space-y-3.5">
                {centrosCostos.map(cc => {
                  const gastoCC = ccSpendingStats[cc.id]?.totalGastado || 0;
                  const ratio = totalMontoGastos > 0 ? Math.round((gastoCC / totalMontoGastos) * 100) : 0;
                  return (
                    <div key={cc.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700">{cc.codigo} - {cc.nombre}</span>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-slate-500">{systemCurrency} {gastoCC.toFixed(2)}</span>
                          <span className="font-bold text-blue-600">({ratio}%)</span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                        <div 
                          className="bg-blue-600 h-2 rounded-full transition-all"
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Gráfico / Distribución por Categorías */}
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                    <Tag className="text-indigo-600" size={18} /> Distribución por Categoría de Gastos
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">Participación de cada rubro en el presupuesto</p>
                </div>
                <span className="font-mono font-bold text-xs bg-slate-100 px-2.5 py-1 rounded-lg">
                  {categorias.length} Rubros
                </span>
              </div>

              <div className="space-y-3.5">
                {categorias.map(cat => {
                  const gastoCat = catSpendingStats[cat.id]?.totalGastado || 0;
                  const ratio = totalMontoGastos > 0 ? Math.round((gastoCat / totalMontoGastos) * 100) : 0;
                  return (
                    <div key={cat.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-700">{cat.nombre}</span>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-slate-500">{systemCurrency} {gastoCat.toFixed(2)}</span>
                          <span className="font-bold text-indigo-600">({ratio}%)</span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                        <div 
                          className="bg-indigo-600 h-2 rounded-full transition-all"
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL EN 2 PASOS: REGISTRAR / EDITAR GASTO OPERATIVO
          ========================================================================= */}
      {showModalGasto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex justify-end overflow-hidden"
          onClick={() => {
            setShowModalGasto(false);
            setEditingGasto(null);
            setPayingFromGastoFijo(null);
          }}
        >
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-2xl sm:max-w-3xl h-full bg-[#f8fafc] shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden text-slate-900"
          >
            {/* 1. Encabezado Editorial Limpio */}
            <div className="bg-white px-5 sm:px-7 pt-4 pb-3.5 flex items-center justify-between gap-4 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-medium text-slate-500">
                  <span>Control de Gastos</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    {editingGasto
                      ? 'Edición de comprobante'
                      : payingFromGastoFijo
                      ? `Pago de Gasto Fijo (${payingFromGastoFijo.codigo})`
                      : 'Nuevo gasto operativo'}
                  </span>
                </div>
                <h3 className="font-bold text-slate-950 text-lg sm:text-xl tracking-tight leading-snug mt-0.5 truncate">
                  {editingGasto
                    ? 'Editar Gasto Operativo'
                    : payingFromGastoFijo
                    ? `Pagar Gasto Fijo — ${payingFromGastoFijo.nombre}`
                    : 'Registrar Gasto Operativo'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {editingGasto
                    ? 'Modifica el comprobante, clasificación contable o condiciones de desembolso'
                    : payingFromGastoFijo
                    ? 'Datos precargados desde Gastos Fijos · Completa comprobante/monto y finaliza el pago en el Paso 2'
                    : 'Imputación a Centro de Costos, Categoría contable y Libro Diario'}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:flex flex-col items-end">
                  <span className="text-[11px] font-medium text-slate-400 leading-none mb-1">
                    N° de registro
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 text-sm tracking-tight">
                    {editingGasto
                      ? editingGasto.codigo
                      : `GAS-${new Date().getFullYear()}-${String(gastos.length + 1).padStart(4, '0')}`}
                  </span>
                </div>

                <div className="h-8 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    setShowModalGasto(false);
                    setEditingGasto(null);
                    setPayingFromGastoFijo(null);
                  }}
                  aria-label="Cerrar panel"
                  title="Cerrar panel (Esc)"
                  className="w-9 h-9 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* 2. Stepper Arquitectónico de 2 Pasos */}
            <nav
              aria-label="Pasos del registro de gasto"
              className="bg-slate-50/75 px-4 sm:px-7 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 sm:gap-4 shrink-0"
            >
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsgGasto('');
                    setGastoStep('document');
                  }}
                  className={`py-3 border-b-2 text-xs sm:text-[13px] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                    gastoStep === 'document'
                      ? 'border-slate-950 text-slate-950 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      gastoStep === 'document' ? 'text-slate-950 font-bold' : 'text-slate-400'
                    }`}
                  >
                    01
                  </span>
                  <span>Documento y Clasificación</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (gastoStep === 'document') {
                      handleNextToPayment();
                    }
                  }}
                  className={`py-3 border-b-2 text-xs sm:text-[13px] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                    gastoStep === 'payment'
                      ? 'border-slate-950 text-slate-950 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      gastoStep === 'payment' ? 'text-slate-950 font-bold' : 'text-slate-400'
                    }`}
                  >
                    02
                  </span>
                  <span>Datos de Pago y Retenciones</span>
                </button>
              </div>

              <div className="hidden md:block shrink-0">
                <span className="text-xs text-slate-400 font-medium tabular-nums">
                  {gastoStep === 'document' ? 'Paso 1 de 2' : 'Paso 2 de 2'}
                </span>
              </div>
            </nav>

            {payingFromGastoFijo && !editingGasto && (
              <div className="bg-emerald-50/90 text-emerald-900 text-xs px-5 sm:px-7 py-2.5 border-b border-emerald-200 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar size={14} className="text-emerald-700 shrink-0" />
                  <span className="font-semibold truncate">
                    Gasto fijo <span className="font-mono font-bold">{payingFromGastoFijo.codigo}</span>:
                    {payingFromGastoFijo.monto > 0
                      ? ` monto estimado ${systemCurrency} ${formatMoney(payingFromGastoFijo.monto)} · verifica los datos y completa el pago en el Paso 2.`
                      : ' monto variable · ingresa el monto y comprobante en el Paso 1, luego finaliza el pago en el Paso 2.'}
                  </span>
                </div>
              </div>
            )}

            {errorMsgGasto && (
              <div className="bg-rose-50 text-rose-800 text-xs px-5 sm:px-7 py-2.5 border-b border-rose-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                  <span className="font-semibold">{errorMsgGasto}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsgGasto('')}
                  className="text-rose-600 hover:text-rose-900 font-bold cursor-pointer"
                  aria-label="Cerrar aviso"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* 3. Form Body */}
            <form onSubmit={handleSaveGasto} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* =================================================================
                  PASO 1: DOCUMENTO, CLASIFICACIÓN E IMPORTE BASE
                  ================================================================= */}
              {gastoStep === 'document' && (
                <>
                  <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 custom-scrollbar">
                    {/* Sección 1: Destino y Clasificación */}
                    <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                          Clasificación Presupuestaria y Centro de Costos
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">Imputación contable</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Centro de Costos {centrosCostos.length > 0 ? '*' : ''}
                          </label>
                          <select
                            required={centrosCostos.length > 0}
                            value={formCentroCostoId}
                            onChange={(e) => setFormCentroCostoId(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          >
                            {centrosCostos.length === 0 ? (
                              <option value="">General (Sin centro asignado)</option>
                            ) : (
                              centrosCostos.map(cc => (
                                <option key={cc.id} value={cc.id}>
                                  {cc.codigo} - {cc.nombre}
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Categoría de Gasto {categorias.length > 0 ? '*' : ''}
                          </label>
                          <select
                            required={categorias.length > 0}
                            value={formCategoriaId}
                            onChange={(e) => {
                              setFormCategoriaId(e.target.value);
                              const selCat = categorias.find(c => c.id === e.target.value);
                              if (selCat && selCat.subcategorias && selCat.subcategorias.length > 0) {
                                setFormSubcategoria(selCat.subcategorias[0]);
                              }
                            }}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          >
                            {categorias.length === 0 ? (
                              <option value="">General (Cuenta por defecto)</option>
                            ) : (
                              categorias.map(cat => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.nombre} ({cat.tipoGasto})
                                </option>
                              ))
                            )}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Subcategoría / Rubro
                          </label>
                          {activeSubcategorias.length > 0 ? (
                            <select
                              value={formSubcategoria}
                              onChange={(e) => setFormSubcategoria(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                            >
                              {activeSubcategorias.map((sub, i) => (
                                <option key={i} value={sub}>{sub}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              placeholder="Ej. Consumo específico"
                              value={formSubcategoria}
                              onChange={(e) => setFormSubcategoria(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Sección 2: Documento de Sustento y Concepto */}
                    <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 space-y-3.5">
                      <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">
                        Documento de Respaldo y Concepto
                      </span>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                          Concepto Principal del Gasto *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Ej. Pago de Alquiler de Local Central - Mes Octubre 2026"
                          value={formConcepto}
                          onChange={(e) => setFormConcepto(e.target.value)}
                          className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Tipo de Documento
                          </label>
                          <select
                            value={formTipoComprobante}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              setFormTipoComprobante(nextName);
                              if (!editingGasto) {
                                const matchedTD = tiposDocumento.find(t => t.nombre === nextName);
                                if (matchedTD) {
                                  setFormAplicaImpuesto(matchedTD.aplicaIva);
                                  setFormAplicaRetencion(matchedTD.aplicaRetencion);
                                }
                              }
                            }}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          >
                            {tiposDocumento.length === 0 && !formTipoComprobante && (
                              <option value="">Sin tipo de documento</option>
                            )}
                            {tiposDocumento
                              .filter(td => td.estado === 'Activo' || td.nombre === formTipoComprobante)
                              .map(td => (
                                <option key={td.id} value={td.nombre}>
                                  {td.nombre}
                                </option>
                              ))}
                            {!tiposDocumento.some(td => td.nombre === formTipoComprobante) && formTipoComprobante && (
                              <option value={formTipoComprobante}>{formTipoComprobante}</option>
                            )}
                          </select>
                        </div>

                        {(() => {
                          const activeTD = tiposDocumento.find(t => t.nombre === formTipoComprobante);
                          const isNumRequired = Boolean(activeTD?.requiereNumero);
                          const placeholderText = activeTD?.prefijo ? `Ej. ${activeTD.prefijo}-004523` : 'Ej. B001-004523';
                          return (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                                N° Comprobante / Factura {isNumRequired ? '*' : ''}
                              </label>
                              <input
                                type="text"
                                required={isNumRequired}
                                placeholder={placeholderText}
                                value={formNumeroComprobante}
                                onChange={(e) => setFormNumeroComprobante(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                              />
                            </div>
                          );
                        })()}

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Fecha de Emisión *
                          </label>
                          <input
                            type="date"
                            required
                            value={formFecha}
                            onChange={(e) => setFormFecha(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Proveedor / Beneficiario
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. Distribuidora Eléctrica, Propietario Local..."
                            value={formProveedor}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFormProveedor(val);
                              const matched = suppliers.find(
                                s => s.name.toLowerCase() === val.trim().toLowerCase()
                              );
                              if (matched?.ruc && !formProveedorRuc) {
                                setFormProveedorRuc(matched.ruc);
                              }
                            }}
                            className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                            list="proveedores-gastos-list"
                          />
                          <datalist id="proveedores-gastos-list">
                            {suppliers.map(s => (
                              <option key={s.id} value={s.name}>{s.ruc ? `RUC: ${s.ruc}` : ''}</option>
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            RUC / Cédula / Identificación Fiscal
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. J0310000000"
                            value={formProveedorRuc}
                            onChange={(e) => setFormProveedorRuc(e.target.value)}
                            className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Sección 3: Importe del Documento e Impuesto */}
                    <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 space-y-3.5">
                      <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">
                        Importe del Documento e Impuesto ({taxName})
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Monto Base / Subtotal ({systemCurrency}) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            placeholder="0.00"
                            value={formMontoBase}
                            onChange={(e) => setFormMontoBase(e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-lg text-sm font-black font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          />
                        </div>

                        <div className="space-y-1.5 pb-1">
                          <label className="block text-[11px] font-bold text-slate-700 uppercase">
                            Tratamiento Fiscal (Cuota Fija)
                          </label>
                          <div className="flex items-center h-[38px] px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 text-[11px] font-medium text-emerald-900">
                            Monto total absorbido al gasto (sin crédito fiscal IVA)
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 font-mono text-xs tabular-nums">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">Régimen</span>
                          <span className="font-bold text-emerald-700">Cuota Fija · IVA 100% al gasto</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">Total del Gasto</span>
                          <span className="font-black text-slate-950 text-base">
                            {systemCurrency} {formatMoney(calculatedTotals.subtotalConImpuesto)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Sticky Footer Paso 1 */}
                  <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShowModalGasto(false);
                        setEditingGasto(null);
                        setPayingFromGastoFijo(null);
                      }}
                      className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 transition cursor-pointer"
                    >
                      Cancelar
                    </button>

                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-400 font-medium hidden sm:inline">
                        Paso 1 de 2 · Documento
                      </span>
                      <button
                        type="button"
                        onClick={handleNextToPayment}
                        className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white text-xs sm:text-sm font-semibold rounded-xl transition flex items-center gap-2 shadow-xs cursor-pointer whitespace-nowrap"
                      >
                        <span>Siguiente: Pago y Retenciones</span>
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* =================================================================
                  PASO 2: DATOS DE PAGO, RETENCIONES Y ASIENTO CONTABLE
                  ================================================================= */}
              {gastoStep === 'payment' && (
                <>
                  {/* Resumen Superior Limpio del Documento */}
                  <div className="px-5 sm:px-7 py-2.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 flex-wrap">
                    <div className="flex items-center gap-2 text-xs text-slate-600 flex-wrap min-w-0">
                      <span className="font-semibold text-slate-900">
                        {formTipoComprobante} {formNumeroComprobante ? `· ${formNumeroComprobante}` : ''}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="truncate max-w-[200px] sm:max-w-[260px]" title={formConcepto}>
                        {formConcepto}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-950">
                        {systemCurrency} {formatMoney(calculatedTotals.subtotalConImpuesto)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setGastoStep('document')}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-950 underline underline-offset-4 cursor-pointer shrink-0"
                    >
                      Editar documento
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 custom-scrollbar">
                    {/* En Cuota Fija no se practican retenciones a proveedores */}
                    <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 flex items-center justify-between gap-4">
                      <div>
                        <span className="text-xs font-bold text-emerald-900 block">
                          Régimen Cuota Fija — Sin retenciones en egresos
                        </span>
                        <span className="text-[11px] text-emerald-800">
                          El desembolso corresponde al 100% del documento registrado.
                        </span>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <span className="text-[10px] text-emerald-700 font-bold uppercase block">
                          Neto a Desembolsar
                        </span>
                        <span className="font-black text-emerald-900 text-base">
                          {systemCurrency} {formatMoney(calculatedTotals.totalPagar)}
                        </span>
                      </div>
                    </div>

                    {/* Sección 2: Datos de Pago y Tesorería */}
                    <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 space-y-4">
                      <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">
                        Datos de Pago y Tesorería
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                            Estado del Desembolso
                          </label>
                          <select
                            value={formEstadoPago}
                            onChange={(e) => setFormEstadoPago(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                          >
                            <option value="PAGADO">Pagado / Desembolsado</option>
                            <option value="PENDIENTE">Pendiente de Pago (CxP)</option>
                          </select>
                        </div>

                        {formEstadoPago === 'PENDIENTE' ? (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                              Fecha de Vencimiento
                            </label>
                            <input
                              type="date"
                              value={formFechaVencimiento}
                              onChange={(e) => setFormFechaVencimiento(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                              Origen del Dinero y Método *
                            </label>
                            <div className="grid grid-cols-2 gap-1.5 mb-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setFormMetodoPago('EFECTIVO');
                                  setErrorMsgGasto('');
                                  setFormCajaBanco(configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');
                                }}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                                  formMetodoPago === 'EFECTIVO'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                Caja (C$ {formatMoney(accountingEngine.getSaldoCaja())})
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (formMetodoPago === 'EFECTIVO') setFormMetodoPago('TRANSFERENCIA');
                                  setErrorMsgGasto('');
                                  setFormCajaBanco(availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO');
                                }}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                                  formMetodoPago !== 'EFECTIVO'
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                Banco (C$ {formatMoney(accountingEngine.getSaldoBanco())})
                              </button>
                            </div>
                            <select
                              value={formMetodoPago}
                              onChange={(e) => {
                                const nextMetodo = e.target.value;
                                setFormMetodoPago(nextMetodo);
                                setErrorMsgGasto('');
                                if (nextMetodo === 'EFECTIVO') {
                                  if (!availableCashAccounts.some(c => c.codigo === formCajaBanco)) {
                                    setFormCajaBanco(configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');
                                  }
                                } else if (!availableBankAccounts.some(b => b.codigo === formCajaBanco)) {
                                  setFormCajaBanco(availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO');
                                }
                              }}
                              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                            >
                              <option value="EFECTIVO">Caja Chica / Efectivo</option>
                              <option value="TRANSFERENCIA">Banco — Transferencia Bancaria</option>
                              <option value="TARJETA">Banco — Tarjeta Débito / Crédito</option>
                              <option value="CHEQUE">Banco — Cheque Corporativo</option>
                            </select>
                          </div>
                        )}
                      </div>

                      {formEstadoPago === 'PAGADO' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <label className="text-[11px] font-bold text-slate-700 uppercase truncate">
                                Cuenta de Salida *
                              </label>
                              {(() => {
                                const isBank = formMetodoPago !== 'EFECTIVO';
                                const defaultBank = availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO';
                                const activeBank = availableBankAccounts.some(b => b.codigo === formCajaBanco) ? formCajaBanco : defaultBank;
                                const disp = isBank
                                  ? accountingEngine.getSaldoBanco(activeBank !== 'BANCO' ? activeBank : undefined)
                                  : accountingEngine.getSaldoCaja();
                                const insuff = formEstadoPago === 'PAGADO' && calculatedTotals.totalPagar > disp + 0.005;
                                return (
                                  <span className={`text-[10px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${insuff ? 'text-rose-600' : 'text-emerald-700'}`}>
                                    Disp: {systemCurrency} {formatMoney(disp)}
                                  </span>
                                );
                              })()}
                            </div>
                            {formMetodoPago === 'EFECTIVO' ? (
                              <select
                                value={formCajaBanco}
                                onChange={(e) => { setFormCajaBanco(e.target.value); setErrorMsgGasto(''); }}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 cursor-pointer"
                              >
                                {availableCashAccounts.length === 0 ? (
                                  <option value="CAJA-PRINCIPAL">{configuredCajaCode || 'Caja General'}</option>
                                ) : (
                                  availableCashAccounts.map((c) => (
                                    <option key={c.codigo} value={c.codigo}>
                                      {c.codigo} - {c.nombre} ({c.moneda || 'NIO'})
                                    </option>
                                  ))
                                )}
                              </select>
                            ) : (
                              <select
                                value={formCajaBanco}
                                onChange={(e) => { setFormCajaBanco(e.target.value); setErrorMsgGasto(''); }}
                                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/15 cursor-pointer"
                              >
                                {availableBankAccounts.length === 0 ? (
                                  <option value="BANCO">Banco General (Cuenta Operativa)</option>
                                ) : (
                                  <>
                                    <optgroup label="Cuentas Bancarias en Moneda Nacional (NIO)">
                                      {availableBankAccounts.filter(b => b.moneda !== 'USD').map((b) => (
                                        <option key={b.codigo} value={b.codigo}>
                                          {b.nombre} ({b.moneda || 'NIO'})
                                        </option>
                                      ))}
                                    </optgroup>
                                    <optgroup label="Cuentas Bancarias en Moneda Extranjera (USD)">
                                      {availableBankAccounts.filter(b => b.moneda === 'USD').map((b) => (
                                        <option key={b.codigo} value={b.codigo}>
                                          {b.nombre} (USD)
                                        </option>
                                      ))}
                                    </optgroup>
                                  </>
                                )}
                              </select>
                            )}
                            {(() => {
                              const isBank = formMetodoPago !== 'EFECTIVO';
                              const defaultBank = availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO';
                              const activeBank = availableBankAccounts.some(b => b.codigo === formCajaBanco) ? formCajaBanco : defaultBank;
                              const disp = isBank
                                ? accountingEngine.getSaldoBanco(activeBank !== 'BANCO' ? activeBank : undefined)
                                : accountingEngine.getSaldoCaja();
                              if (calculatedTotals.totalPagar > disp + 0.005) {
                                return (
                                  <p className="mt-1.5 text-[11px] font-semibold text-rose-600">
                                    Saldo insuficiente en {isBank ? 'Banco' : 'Caja'}: no se permiten saldos negativos.
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                              N° Referencia / Operación
                            </label>
                            <input
                              type="text"
                              placeholder="Ej. TRANSF-091823"
                              value={formReferenciaPago}
                              onChange={(e) => setFormReferenciaPago(e.target.value)}
                              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                          Observaciones / Sustento Adicional
                        </label>
                        <input
                          type="text"
                          placeholder="Aprobado por Gerencia, autorización memo #04..."
                          value={formNotas}
                          onChange={(e) => setFormNotas(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                        />
                      </div>
                    </div>

                    {/* Sección 3: Previsualización del Asiento Contable Automático */}
                    <div className="bg-slate-900 text-slate-200 p-4 rounded-xl text-xs space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                        <span className="flex items-center gap-1.5 text-emerald-400">
                          <ShieldCheck size={14} /> Asiento Contable en Partida Doble (Libro Diario)
                        </span>
                        <span>Catálogo Contable</span>
                      </div>
                      <div className="grid grid-cols-3 text-[11px] font-mono border-t border-slate-800 pt-2 text-slate-400">
                        <span>Cuenta Contable</span>
                        <span className="text-right">Debe ({systemCurrency})</span>
                        <span className="text-right">Haber ({systemCurrency})</span>
                      </div>
                      <div className="grid grid-cols-3 text-xs font-mono tabular-nums">
                        <span className="text-white font-semibold truncate pr-2">
                          Gasto Operativo ({formConcepto || 'Gasto'})
                        </span>
                        <span className="text-right font-bold text-emerald-400">{formatMoney(calculatedTotals.base)}</span>
                        <span className="text-right text-slate-500">0.00</span>
                      </div>
                      {formAplicaImpuesto && calculatedTotals.impuesto > 0 && (
                        <div className="grid grid-cols-3 text-xs font-mono tabular-nums">
                          <span className="text-white font-semibold">Crédito Fiscal {taxName}</span>
                          <span className="text-right font-bold text-emerald-400">{formatMoney(calculatedTotals.impuesto)}</span>
                          <span className="text-right text-slate-500">0.00</span>
                        </div>
                      )}
                      {formAplicaRetencion && calculatedTotals.retencion > 0 && (
                        <div className="grid grid-cols-3 text-xs font-mono tabular-nums">
                          <span className="text-white font-semibold">Retenciones por Pagar ({formTasaRetencion}%)</span>
                          <span className="text-right text-slate-500">0.00</span>
                          <span className="text-right font-bold text-amber-400">{formatMoney(calculatedTotals.retencion)}</span>
                        </div>
                      )}
                      <div className="grid grid-cols-3 text-xs font-mono tabular-nums">
                        <span className="text-white font-semibold">
                          {formEstadoPago === 'PENDIENTE'
                            ? 'Cuentas por Pagar Diversas'
                            : formMetodoPago === 'EFECTIVO'
                              ? 'Caja / Efectivo'
                              : 'Bancos / Cuentas Operativas'}
                        </span>
                        <span className="text-right text-slate-500">0.00</span>
                        <span className="text-right font-bold text-rose-400">{formatMoney(calculatedTotals.totalPagar)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Sticky Footer Paso 2 */}
                  <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setGastoStep('document')}
                      className="px-4 py-2 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition flex items-center gap-2 cursor-pointer"
                    >
                      <ArrowLeft size={14} />
                      <span>Volver al Documento</span>
                    </button>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowModalGasto(false);
                          setEditingGasto(null);
                          setPayingFromGastoFijo(null);
                        }}
                        className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={submittingGasto}
                        className={`px-5 py-2.5 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                          payingFromGastoFijo && formEstadoPago === 'PAGADO'
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-rose-600 hover:bg-rose-700'
                        }`}
                      >
                        {submittingGasto ? (
                          <>
                            <RefreshCw size={14} className="animate-spin" /> Guardando...
                          </>
                        ) : (
                          <>
                            <Check size={14} />{' '}
                            {editingGasto
                              ? 'Guardar Cambios'
                              : payingFromGastoFijo && formEstadoPago === 'PAGADO'
                              ? 'Confirmar Pago y Generar Asiento'
                              : 'Registrar Gasto y Generar Asiento'}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </form>
          </motion.aside>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: CREAR / EDITAR CENTRO DE COSTOS
          ========================================================================= */}
      {showModalCentroCosto && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/55 flex justify-end"
          onClick={() => {
            setShowModalCentroCosto(false);
            setEditingCentroCosto(null);
          }}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-lg sm:max-w-xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-xs">
                  <Building2 size={16} />
                </div>
                <div>
                  <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                    {editingCentroCosto ? 'Editar Centro de Costos' : 'Nuevo Centro de Costos'}
                    <span className="bg-blue-950 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-blue-800">
                      Lateral
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-300 font-mono">
                    Imputación presupuestaria y contable
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => {
                    setShowModalCentroCosto(false);
                    setEditingCentroCosto(null);
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveCentroCosto} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 custom-scrollbar">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Código *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. CC-ADM-01"
                      value={ccCodigo}
                      onChange={(e) => setCcCodigo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Estado</label>
                    <select
                      value={ccEstado}
                      onChange={(e) => setCcEstado(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                    >
                      <option value="Activo">Activo</option>
                      <option value="Inactivo">Inactivo</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Nombre del Centro de Costo *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Administración y Finanzas, Marketing Digital..."
                    value={ccNombre}
                    onChange={(e) => setCcNombre(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Departamento</label>
                    <input
                      type="text"
                      placeholder="Ej. Administración, Ventas"
                      value={ccDepartamento}
                      onChange={(e) => setCcDepartamento(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Responsable</label>
                    <input
                      type="text"
                      placeholder="Ej. Nombre del Responsable"
                      value={ccResponsable}
                      onChange={(e) => setCcResponsable(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Presupuesto Mensual ({systemCurrency})</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ccPresupuestoMensual}
                      onChange={(e) => {
                        setCcPresupuestoMensual(e.target.value);
                        if (!ccPresupuestoAnual || Number(ccPresupuestoAnual) === 0) {
                          setCcPresupuestoAnual(String((Number(e.target.value) || 0) * 12));
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Presupuesto Anual ({systemCurrency})</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={ccPresupuestoAnual}
                      onChange={(e) => setCcPresupuestoAnual(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Descripción / Alcance</label>
                  <textarea
                    rows={2}
                    placeholder="Detalle de actividades o proyectos cubiertos por este centro de costo..."
                    value={ccDescripcion}
                    onChange={(e) => setCcDescripcion(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowModalCentroCosto(false);
                    setEditingCentroCosto(null);
                  }}
                  className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  {editingCentroCosto ? 'Actualizar Centro' : 'Crear Centro de Costo'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: CREAR / EDITAR CATEGORÍA DE GASTO
          ========================================================================= */}
      {showModalCategoria && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/55 flex justify-end"
          onClick={() => {
            setShowModalCategoria(false);
            setEditingCategoria(null);
          }}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-lg sm:max-w-xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-indigo-600 text-white rounded-lg shadow-xs">
                  <Tag size={16} />
                </div>
                <div>
                  <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                    {editingCategoria ? 'Editar Categoría de Gasto' : 'Nueva Categoría de Gasto'}
                    <span className="bg-indigo-950 text-indigo-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-indigo-800">
                      Lateral
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-300 font-mono">
                    Clasificación simple de gastos del negocio
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => {
                    setShowModalCategoria(false);
                    setEditingCategoria(null);
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveCategoria} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 custom-scrollbar">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Código *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. CAT-SERV"
                      value={catCodigo}
                      onChange={(e) => setCatCodigo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Tipo de Gasto</label>
                    <select
                      value={catTipoGasto}
                      onChange={(e) => setCatTipoGasto(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                    >
                      <option value="Operativo">Operativo (OPEX)</option>
                      <option value="Administrativo">Administrativo</option>
                      <option value="Ventas">Ventas y Comercial</option>
                      <option value="Financiero">Financiero</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Nombre de la Categoría *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Servicios Básicos, Alquileres, Combustible..."
                    value={catNombre}
                    onChange={(e) => setCatNombre(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Subcategorías (separadas por coma)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Luz, Agua, Internet, Gas"
                    value={catSubcategoriasStr}
                    onChange={(e) => setCatSubcategoriasStr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Presupuesto Mensual Sugerido</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={catPresupuestoMensual}
                      onChange={(e) => setCatPresupuestoMensual(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Estado</label>
                    <select
                      value={catEstado}
                      onChange={(e) => setCatEstado(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                    >
                      <option value="Activa">Activa</option>
                      <option value="Inactiva">Inactiva</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowModalCategoria(false);
                    setEditingCategoria(null);
                  }}
                  className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  {editingCategoria ? 'Actualizar Categoría' : 'Crear Categoría'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: CREAR / EDITAR TIPO DE DOCUMENTO DE GASTO
          ========================================================================= */}
      {showModalTipoDocumento && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 flex justify-end"
          onClick={() => {
            setShowModalTipoDocumento(false);
            setEditingTipoDocumento(null);
          }}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-lg sm:max-w-xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-teal-600 text-white rounded-lg shadow-xs">
                  <Receipt size={16} />
                </div>
                <div>
                  <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                    {editingTipoDocumento ? 'Editar Tipo de Documento' : 'Nuevo Tipo de Documento'}
                  </h3>
                  <p className="text-[10px] text-slate-300 font-mono">
                    Configuración de comprobante y reglas fiscales por defecto
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowModalTipoDocumento(false);
                    setEditingTipoDocumento(null);
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveTipoDocumento} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 custom-scrollbar">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Código *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. TD-01"
                      value={tdCodigo}
                      onChange={(e) => setTdCodigo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Estado</label>
                    <select
                      value={tdEstado}
                      onChange={(e) => setTdEstado(e.target.value as 'Activo' | 'Inactivo')}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                    >
                      <option value="Activo">Activo</option>
                      <option value="Inactivo">Inactivo</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Nombre del Documento *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Factura Comercial, Nota de Cargo..."
                      value={tdNombre}
                      onChange={(e) => setTdNombre(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Prefijo / Serie</label>
                    <input
                      type="text"
                      placeholder="Ej. FAC"
                      maxLength={8}
                      value={tdPrefijo}
                      onChange={(e) => setTdPrefijo(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase focus:ring-2 focus:ring-teal-500/20"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                  <span className="text-[11px] font-black uppercase text-slate-500 tracking-wider block">
                    Reglas Automáticas al Registrar Gasto
                  </span>
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tdRequiereNumero}
                      onChange={(e) => setTdRequiereNumero(e.target.checked)}
                      className="mt-0.5 rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      <strong className="block text-slate-900">Exigir N° de Comprobante</strong>
                      <span className="text-[11px] text-slate-500">Obliga a capturar la serie o folio al registrar un gasto con este documento.</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tdAplicaIva}
                      onChange={(e) => setTdAplicaIva(e.target.checked)}
                      className="mt-0.5 rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      <strong className="block text-slate-900">Aplica {taxName} por defecto</strong>
                      <span className="text-[11px] text-slate-500">Activa automáticamente el desglose de {taxName} al seleccionar este comprobante.</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tdAplicaRetencion}
                      onChange={(e) => setTdAplicaRetencion(e.target.checked)}
                      className="mt-0.5 rounded text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      <strong className="block text-slate-900">Aplica Retención en la Fuente por defecto</strong>
                      <span className="text-[11px] text-slate-500">Preselecciona la retención fiscal aplicable al elegir este tipo de documento.</span>
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">Descripción / Uso</label>
                  <textarea
                    rows={2}
                    placeholder="Detalle cuándo debe utilizarse este tipo de comprobante..."
                    value={tdDescripcion}
                    onChange={(e) => setTdDescripcion(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowModalTipoDocumento(false);
                    setEditingTipoDocumento(null);
                  }}
                  className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  {editingTipoDocumento ? 'Actualizar Tipo de Documento' : 'Crear Tipo de Documento'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: VISTA DE COMPROBANTE / VOUCHER DE GASTO OPERATIVO
          ========================================================================= */}
      {selectedGastoDetail && (
        <div 
          onClick={() => setSelectedGastoDetail(null)}
          className="fixed inset-0 z-50 bg-slate-950/55 flex justify-end"
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-xl sm:max-w-2xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            {/* Header Lateral */}
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-rose-600 text-white rounded-lg shadow-xs">
                  <Receipt size={16} />
                </div>
                <div>
                  <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                    Comprobante de Egreso / Gasto
                    <span className="bg-rose-950 text-rose-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-rose-800">
                      {selectedGastoDetail.codigo}
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-300 font-mono">
                    Auditoría de egreso, retenciones y registro contable
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => setSelectedGastoDetail(null)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 custom-scrollbar">
              {String(selectedGastoDetail.estado || '').trim().toUpperCase() === 'ANULADO' && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-rose-900">
                    <Ban size={14} className="text-rose-600 shrink-0" />
                    <span>Gasto Anulado (con reversión contable)</span>
                  </div>
                  {selectedGastoDetail.motivoAnulacion && (
                    <div><strong>Motivo:</strong> {selectedGastoDetail.motivoAnulacion}</div>
                  )}
                  <div className="text-[11px] text-rose-700 flex flex-wrap gap-x-3">
                    {selectedGastoDetail.fechaAnulacion && (
                      <span>Fecha: {new Date(selectedGastoDetail.fechaAnulacion).toLocaleString('es-NI')}</span>
                    )}
                    {selectedGastoDetail.anuladoPor && (
                      <span>Por: {selectedGastoDetail.anuladoPor}</span>
                    )}
                  </div>
                </div>
              )}

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Fecha:</span>
                  <span className="font-semibold text-slate-800">
                    {selectedGastoDetail.fecha ? new Date(selectedGastoDetail.fecha).toLocaleDateString('es-NI') : '-'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Comprobante:</span>
                  <span className="font-bold text-slate-800">
                    {selectedGastoDetail.tipoComprobante} • {selectedGastoDetail.numeroComprobante || 'S/N'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Centro de Costos:</span>
                  <span className="font-bold text-blue-700">{selectedGastoDetail.centroCostoNombre || 'General'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Categoría:</span>
                  <span className="font-bold text-indigo-700">{selectedGastoDetail.categoria}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Proveedor / Beneficiario:</span>
                  <span className="font-bold text-slate-800">{selectedGastoDetail.proveedor || 'Varios'}</span>
                </div>
                {selectedGastoDetail.proveedorRuc && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase text-[10px]">RUC / Identificación:</span>
                    <span className="font-mono text-slate-700">{selectedGastoDetail.proveedorRuc}</span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Estado:</span>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                    String(selectedGastoDetail.estado || '').trim().toUpperCase() === 'ANULADO'
                      ? 'bg-rose-100 text-rose-700 border border-rose-200'
                      : String(selectedGastoDetail.estado || '').trim().toUpperCase() === 'PARCIAL'
                        ? 'bg-sky-100 text-sky-800 border border-sky-200'
                        : String(selectedGastoDetail.estado || '').trim().toUpperCase() === 'PENDIENTE'
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}>
                    {selectedGastoDetail.estado || 'PAGADO'}
                  </span>
                </div>
                {selectedGastoDetail.fechaVencimiento && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase text-[10px]">Fecha de Vencimiento:</span>
                    <span className="font-semibold text-slate-800">
                      {new Date(selectedGastoDetail.fechaVencimiento).toLocaleDateString('es-NI')}
                    </span>
                  </div>
                )}
                {selectedGastoDetail.fechaPago && String(selectedGastoDetail.estado || '').trim().toUpperCase() !== 'PENDIENTE' && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase text-[10px]">Último Pago:</span>
                    <span className="font-semibold text-emerald-700">
                      {new Date(selectedGastoDetail.fechaPago).toLocaleDateString('es-NI')}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Método de Pago:</span>
                  <span className="font-semibold uppercase text-slate-800">{selectedGastoDetail.metodoPago}</span>
                </div>
              </div>

              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase block mb-1">Concepto Detallado</span>
                <p className="text-xs font-semibold text-slate-800 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  {selectedGastoDetail.concepto}
                </p>
              </div>

              {/* Desglose de Totales + Progreso de Pagos */}
              {(() => {
                const detailProg = getGastoPaymentProgress(selectedGastoDetail);
                const detailEstado = String(selectedGastoDetail.estado || 'PAGADO').trim().toUpperCase();
                return (
                  <>
                    <div className="bg-slate-900 text-slate-100 p-4 rounded-2xl space-y-2 text-xs font-mono">
                      <div className="flex justify-between text-slate-400">
                        <span>Subtotal / Base:</span>
                        <span>{systemCurrency} {formatMoney(selectedGastoDetail.monto)}</span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>{taxName}:</span>
                        <span>{systemCurrency} {formatMoney(selectedGastoDetail.iva ?? selectedGastoDetail.igv ?? 0)}</span>
                      </div>
                      {Number(selectedGastoDetail.retencion || 0) > 0 && (
                        <div className="flex justify-between text-rose-400 font-bold">
                          <span>Retención Fiscal:</span>
                          <span>- {systemCurrency} {formatMoney(selectedGastoDetail.retencion)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-base font-black text-white border-t border-slate-700 pt-2">
                        <span>Total del Gasto:</span>
                        <span className="text-rose-400">{systemCurrency} {formatMoney(detailProg.totalGasto)}</span>
                      </div>
                      {detailEstado !== 'ANULADO' && (detailEstado === 'PARCIAL' || detailEstado === 'PENDIENTE' || detailProg.pagosList.length > 0) && (
                        <>
                          <div className="flex justify-between text-emerald-400 pt-1">
                            <span>Total Abonado / Pagado:</span>
                            <span>{systemCurrency} {formatMoney(detailProg.montoPagado)}</span>
                          </div>
                          <div className="flex justify-between text-amber-300 font-bold">
                            <span>Saldo Pendiente:</span>
                            <span>{systemCurrency} {formatMoney(detailProg.saldoPendiente)}</span>
                          </div>
                        </>
                      )}
                    </div>

                    {detailProg.pagosList.length > 0 && (
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                        <div className="text-[11px] font-bold text-slate-700">
                          Historial de pagos y abonos ({detailProg.pagosList.length})
                        </div>
                        <div className="divide-y divide-slate-200">
                          {detailProg.pagosList.map((p, idx) => (
                            <div key={p.id || idx} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800">
                                  Abono #{idx + 1} · {p.origenFondos === 'BANCO' ? 'Banco' : 'Caja'} ({p.metodoPago})
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {p.fecha ? new Date(p.fecha).toLocaleDateString('es-NI') : '-'}
                                  {p.referencia ? ` · Ref. ${p.referencia}` : ''}
                                  {p.notas ? ` · ${p.notas}` : ''}
                                </div>
                              </div>
                              <div className="font-mono tabular-nums font-bold text-emerald-700 shrink-0">
                                {systemCurrency} {formatMoney(p.monto)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Footer Lateral */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => setSelectedGastoDetail(null)}
                className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Cerrar
              </button>
              {(() => {
                const detailSt = String(selectedGastoDetail.estado || '').trim().toUpperCase();
                const { saldoPendiente: detailSaldo } = getGastoPaymentProgress(selectedGastoDetail);
                return (detailSt === 'PENDIENTE' || detailSt === 'PARCIAL') && detailSaldo > 0.005 && canCrearGasto ? (
                  <button
                    type="button"
                    onClick={() => openPayGastoModal(selectedGastoDetail)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Wallet size={14} /> {detailSt === 'PARCIAL' ? 'Registrar Abono / Pago' : 'Pagar Gasto'}
                  </button>
                ) : null;
              })()}
              {String(selectedGastoDetail.estado || '').trim().toUpperCase() !== 'ANULADO' && canAnularGasto && (
                <button
                  type="button"
                  onClick={() => openVoidGastoModal(selectedGastoDetail)}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Ban size={14} /> Anular Gasto
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Printer size={14} /> Imprimir Comprobante
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: HISTORIAL DE GASTOS POR CENTRO DE COSTO
          ========================================================================= */}
      {selectedCCDetail && (
        <div 
          onClick={() => setSelectedCCDetail(null)}
          className="fixed inset-0 z-50 bg-slate-950/55 flex justify-end"
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-xl sm:max-w-2xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            {/* Header Lateral */}
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-xs">
                  <Building2 size={16} />
                </div>
                <div>
                  <h3 className="font-sans font-bold text-sm leading-tight text-white flex items-center gap-2">
                    Gastos en: {selectedCCDetail.nombre}
                    <span className="bg-blue-950 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-blue-800">
                      {selectedCCDetail.codigo}
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-300 font-mono">
                    Historial de imputaciones asociadas al centro de costo
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  type="button"
                  onClick={() => setSelectedCCDetail(null)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>
            </div>

            {/* Scrollable list */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-2.5 custom-scrollbar">
              {gastos.filter(g => g.centroCostoId === selectedCCDetail.id || g.centroCostoNombre === selectedCCDetail.nombre).length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  No hay gastos registrados para este centro de costo.
                </div>
              ) : (
                gastos
                  .filter(g => g.centroCostoId === selectedCCDetail.id || g.centroCostoNombre === selectedCCDetail.nombre)
                  .map(g => (
                    <div key={g.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 flex items-center justify-between text-xs hover:border-slate-300 transition">
                      <div>
                        <div className="font-bold text-slate-900">{g.concepto}</div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
                          <span className="font-mono">{g.codigo}</span>
                          <span>•</span>
                          <span>{g.fecha ? new Date(g.fecha).toLocaleDateString('es-NI') : '-'}</span>
                          <span>•</span>
                          <span>{g.proveedor || 'Varios'}</span>
                        </div>
                      </div>
                      <div className="font-mono font-black text-rose-600 text-sm">
                        {systemCurrency} {formatMoney(g.total)}
                      </div>
                    </div>
                  ))
              )}
            </div>

            {/* Sticky footer */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-between text-xs shrink-0 font-mono">
              <span className="text-slate-500 font-bold uppercase text-[11px]">Total Imputado:</span>
              <span className="text-lg font-black text-rose-600">
                {systemCurrency} {formatMoney(ccSpendingStats[selectedCCDetail.id]?.totalGastado || 0)}
              </span>
            </div>
          </motion.div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CREAR / EDITAR GASTO FIJO
          ========================================================================= */}
      {showModalGastoFijo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            setShowModalGastoFijo(false);
            setEditingGastoFijo(null);
          }}
        >
          <form
            onSubmit={handleSaveGastoFijo}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {editingGastoFijo ? 'Editar Gasto Fijo' : 'Nuevo Gasto Fijo'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Define categoría, fecha de pago, frecuencia y monto asignado para este gasto recurrente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModalGastoFijo(false);
                  setEditingGastoFijo(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Código</label>
                  <input
                    type="text"
                    value={gfCodigo}
                    onChange={(e) => setGfCodigo(e.target.value)}
                    placeholder="GF-01"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-slate-900 bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Nombre / Concepto <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={gfNombre}
                    onChange={(e) => setGfNombre(e.target.value)}
                    placeholder="Ej. Alquiler de local, Energía eléctrica, Internet"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Categoría</label>
                  {categorias.length > 0 ? (
                    <select
                      value={gfCategoriaId}
                      onChange={(e) => {
                        setGfCategoriaId(e.target.value);
                        if (e.target.value) setGfCategoriaCustom('');
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                    >
                      <option value="">Escribir categoría manualmente...</option>
                      {categorias.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {(categorias.length === 0 || !gfCategoriaId) && (
                    <input
                      type="text"
                      value={gfCategoriaCustom}
                      onChange={(e) => setGfCategoriaCustom(e.target.value)}
                      placeholder="Ej. Alquiler, Servicios Básicos, Telecomunicaciones"
                      className={`w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white ${
                        categorias.length > 0 ? 'mt-2' : ''
                      }`}
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Centro de Costo <span className="text-slate-400 font-normal">(opcional)</span>
                  </label>
                  <select
                    value={gfCentroCostoId}
                    onChange={(e) => setGfCentroCostoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  >
                    <option value="">Sin centro de costo</option>
                    {centrosCostos.map((cc) => (
                      <option key={cc.id} value={cc.id}>
                        {cc.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Monto Asignado ({systemCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={gfMonto}
                    onChange={(e) => setGfMonto(e.target.value)}
                    placeholder="0.00 (variable)"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums font-bold text-slate-900 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Frecuencia</label>
                  <select
                    value={gfFrecuencia}
                    onChange={(e) => setGfFrecuencia(e.target.value as FrecuenciaGastoFijo)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  >
                    <option value="MENSUAL">Mensual</option>
                    <option value="QUINCENAL">Quincenal</option>
                    <option value="SEMANAL">Semanal</option>
                    <option value="BIMESTRAL">Bimestral</option>
                    <option value="TRIMESTRAL">Trimestral</option>
                    <option value="ANUAL">Anual</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Día de pago (1-31)</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={gfDiaVencimiento}
                    onChange={(e) => setGfDiaVencimiento(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Fecha de inicio</label>
                  <input
                    type="date"
                    value={gfFechaInicio}
                    onChange={(e) => setGfFechaInicio(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-slate-900 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Método de pago</label>
                  <select
                    value={gfMetodoPago}
                    onChange={(e) => setGfMetodoPago(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  >
                    <option value="EFECTIVO">Efectivo (Caja)</option>
                    <option value="TRANSFERENCIA">Transferencia Bancaria</option>
                    <option value="TARJETA">Tarjeta</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Estado</label>
                  <select
                    value={gfEstado}
                    onChange={(e) => setGfEstado(e.target.value as 'Activo' | 'Inactivo')}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  >
                    <option value="Activo">Activo</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Proveedor / Beneficiario <span className="text-slate-400 font-normal">(opcional)</span>
                  </label>
                  <input
                    type="text"
                    list="gf-suppliers-list"
                    value={gfProveedor}
                    onChange={(e) => setGfProveedor(e.target.value)}
                    placeholder="Ej. Arrendador, Disnorte, Claro"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  />
                  <datalist id="gf-suppliers-list">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Notas <span className="text-slate-400 font-normal">(opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={gfNotas}
                    onChange={(e) => setGfNotas(e.target.value)}
                    placeholder="Ej. Contrato #12, incluye agua"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowModalGastoFijo(false);
                  setEditingGastoFijo(null);
                }}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer shadow-2xs"
              >
                {editingGastoFijo ? 'Guardar cambios' : 'Guardar gasto fijo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =========================================================================
          MODAL: PAGAR / ABONAR GASTO PENDIENTE
          ========================================================================= */}
      {payingGasto && (() => {
        const { totalGasto, montoPagado: prevPagado, saldoPendiente: saldoActual, pagosList } = getGastoPaymentProgress(payingGasto);
        const parsedPayMonto = Number(String(payMonto || '').replace(',', '.'));
        const validPayMonto = Number.isFinite(parsedPayMonto) && parsedPayMonto > 0
          ? Math.round((parsedPayMonto + Number.EPSILON) * 100) / 100
          : 0;
        const excedeSaldo = validPayMonto > saldoActual + 0.005;
        const saldoDespuesPago = Math.max(0, Math.round(((saldoActual - validPayMonto) + Number.EPSILON) * 100) / 100);
        const esAbonoParcial = validPayMonto > 0 && !excedeSaldo && saldoDespuesPago > 0.005;

        const saldoCaja = accountingEngine.getSaldoCaja();
        const saldoBancoTotal = accountingEngine.getSaldoBanco();
        const isBank = payMetodoPago !== 'EFECTIVO';
        const defaultBank = availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO';
        const activeBank = availableBankAccounts.some(b => b.codigo === payCajaBanco) ? payCajaBanco : defaultBank;
        const dispCuenta = isBank
          ? accountingEngine.getSaldoBanco(activeBank !== 'BANCO' ? activeBank : undefined)
          : saldoCaja;
        const insufFondos = validPayMonto > dispCuenta + 0.005;

        return (
          <div
            onClick={() => {
              if (!paySubmitting) {
                setPayingGasto(null);
                setPayError('');
              }
            }}
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
          >
            <form
              onSubmit={handleConfirmPayGasto}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              {/* Encabezado limpio y espacioso */}
              <div className="px-6 py-5 bg-white border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                    <span>Control de Gastos</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-700 font-semibold">{payingGasto.codigo}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="truncate">{payingGasto.proveedor || 'Proveedor general'}</span>
                  </div>
                  <h3 className="text-xl font-bold tracking-tight text-slate-950 mt-1">
                    {prevPagado > 0 ? 'Registrar Abono o Liquidación de Gasto' : 'Pagar Gasto Pendiente'}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={paySubmitting}
                  onClick={() => {
                    setPayingGasto(null);
                    setPayError('');
                  }}
                  aria-label="Cerrar ventana"
                  className="w-9 h-9 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Cuerpo */}
              <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                {payError && (
                  <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3 text-rose-800 text-xs sm:text-sm font-medium">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                      <span>{payError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPayError('')}
                      className="text-rose-500 hover:text-rose-800 cursor-pointer shrink-0"
                      aria-label="Cerrar error"
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}

                {/* Resumen del gasto (monto original inmutable) + Cantidad a pagar/abonar */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                  <div className="sm:col-span-7 min-w-0 space-y-1.5">
                    <div className="text-xs font-medium text-slate-500">
                      Concepto del gasto
                    </div>
                    <div className="text-base font-bold text-slate-950 leading-snug break-words">
                      {payingGasto.concepto}
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                      <span>{payingGasto.categoria}</span>
                      {payingGasto.centroCostoNombre && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span>{payingGasto.centroCostoNombre}</span>
                        </>
                      )}
                      {payingGasto.numeroComprobante && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono">Comp. {payingGasto.numeroComprobante}</span>
                        </>
                      )}
                      {payingGasto.fechaVencimiento && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span>Vence {new Date(payingGasto.fechaVencimiento).toLocaleDateString('es-NI')}</span>
                        </>
                      )}
                    </div>
                    <div className="pt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="text-slate-500">
                        Total gasto:{' '}
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          {systemCurrency} {formatMoney(totalGasto)}
                        </span>
                      </span>
                      {prevPagado > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-emerald-700">
                            Abonado:{' '}
                            <span className="font-mono tabular-nums font-bold">
                              {systemCurrency} {formatMoney(prevPagado)}
                            </span>
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-amber-700">
                        Saldo pendiente:{' '}
                        <span className="font-mono tabular-nums font-bold">
                          {systemCurrency} {formatMoney(saldoActual)}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="pay-gasto-monto-input"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Cantidad a pagar ({systemCurrency})
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-sm font-mono font-bold text-slate-500 pointer-events-none select-none">
                        {systemCurrency}
                      </span>
                      <input
                        id="pay-gasto-monto-input"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={saldoActual}
                        inputMode="decimal"
                        required
                        value={payMonto}
                        onChange={(e) => {
                          setPayMonto(e.target.value);
                          setPayError('');
                        }}
                        placeholder="0.00"
                        className={`w-full h-12 pl-10 pr-3.5 bg-white border rounded-xl font-mono tabular-nums text-xl font-bold text-slate-950 text-right focus:outline-none focus:ring-2 transition-colors ${
                          excedeSaldo
                            ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                            : 'border-slate-300 focus:ring-emerald-600/20 focus:border-emerald-600'
                        }`}
                      />
                    </div>
                    <div className="mt-1.5 min-h-[18px] flex items-center justify-between gap-2 text-[11px]">
                      {excedeSaldo ? (
                        <span className="font-semibold text-rose-600">
                          Excede el saldo pendiente ({systemCurrency} {formatMoney(saldoActual)})
                        </span>
                      ) : esAbonoParcial ? (
                        <>
                          <span className="font-mono tabular-nums font-semibold text-sky-700">
                            Restará: {systemCurrency} {formatMoney(saldoDespuesPago)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPayMonto(saldoActual.toFixed(2));
                              setPayError('');
                            }}
                            className="font-semibold text-slate-600 hover:text-slate-950 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                          >
                            Pagar total
                          </button>
                        </>
                      ) : validPayMonto > 0 ? (
                        <span className="font-semibold text-emerald-700">
                          Pago total · Saldo quedará en {systemCurrency} 0.00
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          Ingresa abono parcial o el saldo total
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Historial de abonos previos (si existen) */}
                {pagosList.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
                    <div className="text-xs font-semibold text-slate-700 mb-2">
                      Abonos anteriores registrados ({pagosList.length})
                    </div>
                    <div className="divide-y divide-slate-100 max-h-28 overflow-y-auto custom-scrollbar">
                      {pagosList.map((p, idx) => (
                        <div key={p.id || idx} className="py-1.5 flex items-center justify-between gap-3 text-xs">
                          <div className="text-slate-600 truncate">
                            <span className="font-semibold text-slate-800">Abono #{idx + 1}</span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                            <span>{p.fecha ? new Date(p.fecha).toLocaleDateString('es-NI') : '-'}</span>
                            <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                            <span>{p.origenFondos === 'BANCO' ? 'Banco' : 'Caja'} ({p.metodoPago})</span>
                            {p.referencia && (
                              <>
                                <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                                <span className="font-mono text-slate-500">{p.referencia}</span>
                              </>
                            )}
                          </div>
                          <span className="font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap shrink-0">
                            {systemCurrency} {formatMoney(p.monto)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Origen de fondos */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Origen del dinero
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPayMetodoPago('EFECTIVO');
                        setPayError('');
                        setPayCajaBanco(configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');
                      }}
                      className={`px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                        !isBank
                          ? 'bg-emerald-50/70 border-emerald-600 ring-1 ring-emerald-600/20'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          !isBank ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          <Wallet size={17} />
                        </div>
                        <div className="min-w-0">
                          <div className={`text-sm font-bold leading-tight ${!isBank ? 'text-emerald-950' : 'text-slate-900'}`}>
                            Caja
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            Efectivo disponible
                          </div>
                        </div>
                      </div>
                      <div className={`font-mono tabular-nums text-sm font-bold whitespace-nowrap shrink-0 ${
                        !isBank ? 'text-emerald-800' : 'text-slate-700'
                      }`}>
                        {systemCurrency} {formatMoney(saldoCaja)}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (payMetodoPago === 'EFECTIVO') setPayMetodoPago('TRANSFERENCIA');
                        setPayError('');
                        setPayCajaBanco(availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO');
                      }}
                      className={`px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                        isBank
                          ? 'bg-blue-50/70 border-blue-600 ring-1 ring-blue-600/20'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isBank ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          <Landmark size={17} />
                        </div>
                        <div className="min-w-0">
                          <div className={`text-sm font-bold leading-tight ${isBank ? 'text-blue-950' : 'text-slate-900'}`}>
                            Banco
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            Transferencia, tarjeta o cheque
                          </div>
                        </div>
                      </div>
                      <div className={`font-mono tabular-nums text-sm font-bold whitespace-nowrap shrink-0 ${
                        isBank ? 'text-blue-800' : 'text-slate-700'
                      }`}>
                        {systemCurrency} {formatMoney(saldoBancoTotal)}
                      </div>
                    </button>
                  </div>
                </div>

                {/* Fecha de pago + Método de pago */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Fecha de pago
                    </label>
                    <input
                      type="date"
                      required
                      value={payFecha}
                      onChange={(e) => { setPayFecha(e.target.value); setPayError(''); }}
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Método de pago
                    </label>
                    <select
                      value={payMetodoPago}
                      onChange={(e) => {
                        const nextMetodo = e.target.value;
                        setPayMetodoPago(nextMetodo);
                        setPayError('');
                        if (nextMetodo === 'EFECTIVO') {
                          setPayCajaBanco(configuredCajaCode || availableCashAccounts[0]?.codigo || 'CAJA-PRINCIPAL');
                        } else if (!availableBankAccounts.some(b => b.codigo === payCajaBanco)) {
                          setPayCajaBanco(availableBankAccounts[0]?.codigo || configuredBancoCode || 'BANCO');
                        }
                      }}
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 cursor-pointer"
                    >
                      <option value="EFECTIVO">Caja Chica / Efectivo</option>
                      <option value="TRANSFERENCIA">Banco — Transferencia Bancaria</option>
                      <option value="TARJETA">Banco — Tarjeta Débito / Crédito</option>
                      <option value="CHEQUE">Banco — Cheque Corporativo</option>
                    </select>
                  </div>
                </div>

                {/* Cuenta de salida a ancho completo */}
                <div>
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Cuenta de salida
                    </label>
                    <span className={`text-xs font-mono font-semibold tabular-nums whitespace-nowrap ${
                      insufFondos ? 'text-rose-600' : 'text-emerald-700'
                    }`}>
                      {insufFondos
                        ? `Saldo insuficiente · Disponible: ${systemCurrency} ${formatMoney(dispCuenta)}`
                        : `Disponible: ${systemCurrency} ${formatMoney(dispCuenta)}`}
                    </span>
                  </div>
                  {!isBank ? (
                    <select
                      value={payCajaBanco}
                      onChange={(e) => { setPayCajaBanco(e.target.value); setPayError(''); }}
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 cursor-pointer"
                    >
                      {availableCashAccounts.map((c) => (
                        <option key={c.codigo} value={c.codigo}>
                          {c.codigo} — {c.nombre}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={payCajaBanco}
                      onChange={(e) => { setPayCajaBanco(e.target.value); setPayError(''); }}
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 cursor-pointer"
                    >
                      {availableBankAccounts.length === 0 ? (
                        <option value="BANCO">Banco General (Cuenta Operativa)</option>
                      ) : (
                        availableBankAccounts.map((b) => (
                          <option key={b.codigo} value={b.codigo}>
                            {b.nombre} ({b.moneda || 'NIO'})
                          </option>
                        ))
                      )}
                    </select>
                  )}
                </div>

                {/* Referencia y Observaciones */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      N° de referencia / comprobante
                    </label>
                    <input
                      type="text"
                      value={payReferencia}
                      onChange={(e) => setPayReferencia(e.target.value)}
                      placeholder="Ej. TRANSF-00412"
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Notas del pago
                    </label>
                    <input
                      type="text"
                      value={payNotas}
                      onChange={(e) => setPayNotas(e.target.value)}
                      placeholder="Opcional..."
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              {/* Footer con confirmación clara de desembolso y saldo restante */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                  <span>Desembolso:</span>
                  <span className="font-mono tabular-nums text-base font-bold text-slate-950">
                    {systemCurrency} {formatMoney(validPayMonto)}
                  </span>
                  {esAbonoParcial && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums font-semibold text-sky-700">
                        Resta: {systemCurrency} {formatMoney(saldoDespuesPago)}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    disabled={paySubmitting}
                    onClick={() => {
                      setPayingGasto(null);
                      setPayError('');
                    }}
                    className="px-4 py-2.5 text-sm font-semibold text-slate-700 hover:text-slate-950 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={paySubmitting || validPayMonto <= 0 || excedeSaldo || insufFondos}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer shadow-xs flex items-center gap-2 whitespace-nowrap"
                  >
                    <CheckCircle2 size={16} />
                    <span>
                      {paySubmitting
                        ? 'Procesando pago...'
                        : esAbonoParcial
                          ? 'Registrar Abono'
                          : 'Confirmar Pago Total'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL: ANULAR GASTO OPERATIVO (CON REVERSIÓN EN CONTABILIDAD)
          ========================================================================= */}
      {voidingGasto && (
        <div
          onClick={() => {
            if (!voidSubmitting) {
              setVoidingGasto(null);
              setVoidError('');
            }
          }}
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmVoidGasto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-rose-600 text-white rounded-xl shrink-0">
                  <Ban size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold leading-tight truncate">
                    Anular Gasto Operativo
                  </h3>
                  <p className="text-[11px] text-slate-300 font-mono truncate">
                    {voidingGasto.codigo} · {systemCurrency} {formatMoney(voidingGasto.total)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={voidSubmitting}
                onClick={() => {
                  setVoidingGasto(null);
                  setVoidError('');
                }}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 text-xs">
              {voidError && (
                <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-2 text-rose-700 font-semibold">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0 text-rose-500" />
                    <span>{voidError}</span>
                  </div>
                  <button type="button" onClick={() => setVoidError('')} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                    <X size={13} />
                  </button>
                </div>
              )}

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-amber-900 space-y-1">
                <div className="font-bold text-slate-900">{voidingGasto.concepto}</div>
                {String(voidingGasto.estado || '').trim().toUpperCase() === 'PAGADO' ? (
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    El gasto pasará a estado <strong>ANULADO</strong> (se conserva en el historial para auditoría) y se creará automáticamente un <strong>movimiento de reversión en Contabilidad</strong> devolviendo{' '}
                    <strong className="font-mono">{systemCurrency} {formatMoney(voidingGasto.total)}</strong> a{' '}
                    <strong>{voidingGasto.origenFondos === 'BANCO' || voidingGasto.metodoPago !== 'EFECTIVO' ? 'Banco' : 'Caja'}</strong>.
                  </p>
                ) : (
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    El gasto pendiente pasará a estado <strong>ANULADO</strong> (se conserva en el historial para auditoría) y dejará de figurar como gasto pendiente de pago en el Balance.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Motivo de la Anulación *
                </label>
                <textarea
                  required
                  rows={3}
                  value={voidMotivo}
                  onChange={(e) => { setVoidMotivo(e.target.value); setVoidError(''); }}
                  placeholder="Ej. Comprobante duplicado, error en monto o proveedor..."
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={voidSubmitting}
                onClick={() => {
                  setVoidingGasto(null);
                  setVoidError('');
                }}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={voidSubmitting}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg cursor-pointer shadow-2xs flex items-center gap-1.5"
              >
                <Ban size={14} />
                <span>{voidSubmitting ? 'Anulando...' : 'Confirmar Anulación'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!confirmConfig}
        onCancel={() => setConfirmConfig(null)}
        onConfirm={async () => {
          if (!confirmConfig) return;
          await confirmConfig.onConfirm();
          setConfirmConfig(null);
        }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        confirmLabel={confirmConfig?.confirmLabel || 'Confirmar'}
        variant={confirmConfig?.variant || 'danger'}
      />
    </div>
  );
}
