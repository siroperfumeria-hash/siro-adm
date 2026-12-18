import React, { useState, useEffect, useMemo } from 'react';
import {
  Sliders,
  Building2,
  ShieldCheck,
  Save,
  CheckCircle2,
  AlertCircle,
  Landmark,
  Receipt,
  Lock,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  RotateCcw,
  Package,
  Users,
  Store,
} from 'lucide-react';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { accountingEngine } from '../services/accountingEngine';
import { taxCalculationEngine } from '../services/taxCalculationEngine';
import { payrollService } from '../services/payrollService';
import {
  CUOTA_FIJA_LEYENDA_LEGAL,
  TOPES_LEGALES_CUOTA_FIJA,
  validarPersonaJuridicaCuotaFija,
} from '../lib/fiscalConfig';

// =====================================================================
// INTERFACES — VERSIÓN EXCLUSIVA CUOTA FIJA (SIN CATÁLOGO DE CUENTAS)
// =====================================================================

export interface SucursalRecord {
  id: string;
  codigo: string;
  nombre: string;
  direccion: string;
  municipio: string;
  bodegaAsociada: string;
  bodegasAsignadas?: string[];
  cajasAsignadas: string;
  seriesFacturacion: string;
}

export interface BodegaRecord {
  codigo: string;
  nombre: string;
  esPrincipal: boolean;
}

export interface RolPermisoRecord {
  rol: string;
  anularDocumentos: boolean;
  cerrarPeriodos: boolean;
  aprobarDescuentos: boolean;
  asientosManuales: boolean;
  modificarPrecios: boolean;
}

export interface SerieFacturacionSucursal {
  sucursalCodigo: string;
  sucursalNombre: string;
  serie: string;
  rangoDesde: number;
  rangoHasta: number;
  siguienteNumero: number;
  alertaLimite: number;
}

export interface ParametrosGeneralesData {
  // Información General del Negocio
  razonSocial: string;
  nombreComercial: string;
  tipoContribuyente: 'Persona Natural' | 'Persona Jurídica';
  ruc: string;
  actividadEconomicaPrincipal: string;
  actividadesSecundarias: string;
  fechaConstitucion: string;
  fechaInicioOperaciones: string;
  representanteLegal: string;
  representanteLegalCedula: string;
  representanteLegalCargo: string;
  logoUrl?: string;

  departamentoFiscal: string;
  municipioFiscal: string;
  direccion: string;
  telefono: string;
  email: string;
  sitioWeb?: string;

  esMultiSucursal: boolean;
  cantidadSucursales?: number;
  sucursales: SucursalRecord[];
  bodegas: BodegaRecord[];
  almacenDefecto: string;

  monedaPrincipal: 'NIO' | 'USD';
  monedaExtranjera: 'USD' | 'NIO';
  tipoCambio: number;
  formatoFecha: 'YYYY-MM-DD' | 'DD/MM/YYYY';
  decimales: number;
  zonaHoraria: string;
  idioma: string;

  rolesPermisos: RolPermisoRecord[];

  // Operación & Inventario
  ejercicioFiscalInicio: string;
  ejercicioFiscalCierre: string;
  fechaInicioUsoSistema: string;
  monedaFuncional: string;

  numeracion: {
    prefijoMovimientos: string;
    prefijoFacturas: string;
    prefijoCompras: string;
    prefijoRecibosCaja: string;
    prefijoNotasCredito: string;
    prefijoNotasDebito: string;
    prefijoCheques: string;
  };

  inventarioConfig: {
    metodoValuacion: 'Promedio Ponderado' | 'PEPS';
    permitirSaldosNegativos: boolean;
  };

  activosFijosConfig: {
    metodoDepreciacion: string;
    valorMinimoCapitalizar: number;
  };

  // Régimen Exclusivo: Cuota Fija (Ley N.° 822 Nicaragua)
  regimenFiscal: 'CuotaFija';
  regimenFiscalERP: 'CUOTA_FIJA';
  cuotaFijaMensualDgi: number;
  modalidadMunicipalCuotaFija: 'IMI_1_PCT' | 'CUOTA_FIJA_MUNICIPAL';
  cuotaFijaMunicipalMensual: number;
  dgiContribuyente: {
    regimen: 'Cuota Fija';
    agenteRetenedor: false;
    responsableRecaudadorIva: false;
    administracionRentas: string;
  };
  aplicarIva: false;
  tasaIva: 0;
  ivaTasa: 0;
  ivaConfig: {
    aplicarIva: false;
    tasaGeneral: 0;
    nombreImpuesto: string;
  };
  municipalesConfig: {
    municipio: string;
    planArbitrios: string;
    tasaImi: number;
    matriculaNumero: string;
    matriculaFecha: string;
    matriculaTasa: number;
  };
  facturacionDgiConfig: {
    numeroAutorizacion: string;
    fechaAutorizacion: string;
    seriesSucursales: SerieFacturacionSucursal[];
    tiposDocumentosAutorizados: string[];
    leyendaLegal: string;
  };

  // Retenciones Sufridas en Ventas (acreditables contra Cuota Fija e IMI)
  retencion1IMIAlcaldiaVentas: number;
  retencion2IRVentas: number;

  // Nómina y Seguridad Social (INSS / INATEC)
  inscritoInss: boolean;
  seguridadSocialConfig: {
    inscritoInss: boolean;
    numeroPatronalInss: string;
    tasaLaboralInss: number;
    tasaPatronalMenos50: number;
    tasaPatronal50oMas: number;
    tasaInatec: number;
    salarioMinimoSectorial: number;
    tasaAguinaldo: number;
    tasaVacaciones: number;
    tasaIndemnizacion: number;
    topeIndemnizacionMeses: number;
  };
  inssLaboral: number;
  inssPatronal: number;
  inatecPatronal: number;
  provisionAguinaldo: number;
  provisionVacaciones: number;
  provisionIndemnizacion: number;

  // Calendario y controles
  alcaldiaMunicipio: string;
  tasaImiAlcaldia: number;
  matriculaAnualAlcaldia: number;
  diasLimiteDeclaracionDgi: number;
  diasLimiteDeclaracionAlcaldia: number;
  diasLimiteDeclaracionInss: number;
  bloqueoPeriodoCerrado: boolean;
  modoAuditoria: boolean;
}

export const DEFAULT_PARAMETROS_GENERALES: ParametrosGeneralesData = {
  razonSocial: 'COMERCIAL CUOTA FIJA',
  nombreComercial: 'COMERCIAL CUOTA FIJA',
  tipoContribuyente: 'Persona Natural',
  ruc: '001-010185-0001A',
  actividadEconomicaPrincipal: 'Comercio al por menor de productos y suministros generales',
  actividadesSecundarias: '',
  fechaConstitucion: '2024-01-01',
  fechaInicioOperaciones: '2024-01-01',
  representanteLegal: '',
  representanteLegalCedula: '',
  representanteLegalCargo: 'Propietario',
  logoUrl: '',

  departamentoFiscal: 'Managua',
  municipioFiscal: 'Managua',
  direccion: 'Managua, Nicaragua',
  telefono: '+505 2222-3333',
  email: 'contacto@negocio.com.ni',
  sitioWeb: '',

  esMultiSucursal: false,
  cantidadSucursales: 1,
  sucursales: [
    {
      id: 'suc_01',
      codigo: 'SUC-01',
      nombre: 'Casa Matriz',
      direccion: 'Managua, Nicaragua',
      municipio: 'Managua',
      bodegaAsociada: 'BOD-01',
      bodegasAsignadas: ['BOD-01'],
      cajasAsignadas: 'Caja Principal (CAJA-001)',
      seriesFacturacion: 'REC-A, NC-A',
    },
  ],
  bodegas: [
    { codigo: 'BOD-01', nombre: 'Bodega Principal', esPrincipal: true },
  ],
  almacenDefecto: 'BOD-01 (Bodega Principal)',

  monedaPrincipal: 'NIO',
  monedaExtranjera: 'USD',
  tipoCambio: 36.6243,
  formatoFecha: 'YYYY-MM-DD',
  decimales: 2,
  zonaHoraria: 'America/Managua (UTC-6)',
  idioma: 'Español (Nicaragua)',

  rolesPermisos: [
    { rol: 'Administrador', anularDocumentos: true, cerrarPeriodos: true, aprobarDescuentos: true, asientosManuales: true, modificarPrecios: true },
    { rol: 'Contador', anularDocumentos: true, cerrarPeriodos: true, aprobarDescuentos: true, asientosManuales: true, modificarPrecios: false },
    { rol: 'Cajero', anularDocumentos: false, cerrarPeriodos: false, aprobarDescuentos: false, asientosManuales: false, modificarPrecios: false },
    { rol: 'Vendedor', anularDocumentos: false, cerrarPeriodos: false, aprobarDescuentos: false, asientosManuales: false, modificarPrecios: false },
    { rol: 'Auditor (Solo Lectura)', anularDocumentos: false, cerrarPeriodos: false, aprobarDescuentos: false, asientosManuales: false, modificarPrecios: false },
  ],

  ejercicioFiscalInicio: '01-01',
  ejercicioFiscalCierre: '12-31',
  fechaInicioUsoSistema: new Date().toISOString().slice(0, 10),
  monedaFuncional: 'C$ - Córdobas (NIO)',

  numeracion: {
    prefijoMovimientos: 'MOV-',
    prefijoFacturas: 'REC-',
    prefijoCompras: 'COM-',
    prefijoRecibosCaja: 'RC-',
    prefijoNotasCredito: 'NC-',
    prefijoNotasDebito: 'ND-',
    prefijoCheques: 'CH-',
  },

  inventarioConfig: {
    metodoValuacion: 'Promedio Ponderado',
    permitirSaldosNegativos: false,
  },

  activosFijosConfig: {
    metodoDepreciacion: 'Línea Recta',
    valorMinimoCapitalizar: 5000,
  },

  regimenFiscal: 'CuotaFija',
  regimenFiscalERP: 'CUOTA_FIJA',
  cuotaFijaMensualDgi: 0,
  modalidadMunicipalCuotaFija: 'IMI_1_PCT',
  cuotaFijaMunicipalMensual: 0,
  dgiContribuyente: {
    regimen: 'Cuota Fija',
    agenteRetenedor: false,
    responsableRecaudadorIva: false,
    administracionRentas: 'Administración de Rentas Managua',
  },
  aplicarIva: false,
  tasaIva: 0,
  ivaTasa: 0,
  ivaConfig: {
    aplicarIva: false,
    tasaGeneral: 0,
    nombreImpuesto: 'No Aplica (Cuota Fija)',
  },
  municipalesConfig: {
    municipio: 'Managua',
    planArbitrios: 'Plan de Arbitrios Municipal',
    tasaImi: 1.0,
    matriculaNumero: '',
    matriculaFecha: '',
    matriculaTasa: 2.0,
  },
  facturacionDgiConfig: {
    numeroAutorizacion: '',
    fechaAutorizacion: '',
    seriesSucursales: [
      { sucursalCodigo: 'SUC-01', sucursalNombre: 'Casa Matriz', serie: 'REC-A', rangoDesde: 1, rangoHasta: 5000, siguienteNumero: 1, alertaLimite: 500 },
    ],
    tiposDocumentosAutorizados: ['Factura / Recibo Cuota Fija', 'Nota de Crédito', 'Nota de Débito'],
    leyendaLegal: CUOTA_FIJA_LEYENDA_LEGAL,
  },

  retencion1IMIAlcaldiaVentas: 1,
  retencion2IRVentas: 2,

  inscritoInss: true,
  seguridadSocialConfig: {
    inscritoInss: true,
    numeroPatronalInss: '',
    tasaLaboralInss: 7.0,
    tasaPatronalMenos50: 21.5,
    tasaPatronal50oMas: 22.5,
    tasaInatec: 2.0,
    salarioMinimoSectorial: 7800,
    tasaAguinaldo: 8.3333,
    tasaVacaciones: 8.3333,
    tasaIndemnizacion: 8.3333,
    topeIndemnizacionMeses: 5,
  },
  inssLaboral: 7.0,
  inssPatronal: 21.5,
  inatecPatronal: 2.0,
  provisionAguinaldo: 8.3333,
  provisionVacaciones: 8.3333,
  provisionIndemnizacion: 8.3333,

  alcaldiaMunicipio: 'Managua',
  tasaImiAlcaldia: 1.0,
  matriculaAnualAlcaldia: 2.0,
  diasLimiteDeclaracionDgi: 15,
  diasLimiteDeclaracionAlcaldia: 15,
  diasLimiteDeclaracionInss: 18,
  bloqueoPeriodoCerrado: true,
  modoAuditoria: true,
};

export function migrarParametrosPrevios(raw: any): ParametrosGeneralesData {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PARAMETROS_GENERALES };

  const rawSucursales: SucursalRecord[] =
    Array.isArray(raw.sucursales) && raw.sucursales.length > 0
      ? raw.sucursales
      : DEFAULT_PARAMETROS_GENERALES.sucursales;

  const rawBodegas: BodegaRecord[] =
    Array.isArray(raw.bodegas) && raw.bodegas.length > 0
      ? raw.bodegas
      : DEFAULT_PARAMETROS_GENERALES.bodegas;

  const esMultiSucursal =
    typeof raw.esMultiSucursal === 'boolean' ? raw.esMultiSucursal : rawSucursales.length > 1;

  const validBodegaCodes = new Set(rawBodegas.map((b) => b.codigo));
  const fallbackBodegaCode = rawBodegas[0]?.codigo || 'BOD-01';

  const normalizedSucursales: SucursalRecord[] = rawSucursales.map((s: any, index: number) => {
    const parsedAssigned: string[] =
      Array.isArray(s?.bodegasAsignadas) && s.bodegasAsignadas.length > 0
        ? s.bodegasAsignadas.map((c: any) => String(c || '').trim()).filter(Boolean)
        : String(s?.bodegaAsociada || '')
            .split(',')
            .map((c: string) => c.trim())
            .filter(Boolean);
    let finalAssigned = parsedAssigned.filter((code) => validBodegaCodes.has(code));
    if (!esMultiSucursal && index === 0) {
      finalAssigned = rawBodegas.map((b) => b.codigo);
    } else if (finalAssigned.length === 0) {
      finalAssigned = [fallbackBodegaCode];
    }
    return {
      ...s,
      id: s?.id || `suc_${index + 1}`,
      codigo: s?.codigo || `SUC-${String(index + 1).padStart(2, '0')}`,
      nombre: s?.nombre || (index === 0 ? 'Casa Matriz' : `Sucursal ${index + 1}`),
      direccion: s?.direccion || raw.direccion || 'Managua, Nicaragua',
      municipio: s?.municipio || raw.municipioFiscal || 'Managua',
      bodegasAsignadas: Array.from(new Set(finalAssigned)),
      bodegaAsociada: Array.from(new Set(finalAssigned)).join(', '),
      cajasAsignadas: s?.cajasAsignadas || `CAJA-${String(index + 1).padStart(3, '0')}`,
      seriesFacturacion: s?.seriesFacturacion || `REC-${String.fromCharCode(65 + Math.min(index, 25))}`,
    };
  });

  const rawLeyenda = String(raw.facturacionDgiConfig?.leyendaLegal || '').trim();
  const leyendaLegal =
    !rawLeyenda || /responsable del iva/i.test(rawLeyenda)
      ? CUOTA_FIJA_LEYENDA_LEGAL
      : rawLeyenda;

  const fiscalLocal = taxCalculationEngine.getPerfil();

  const merged: ParametrosGeneralesData = {
    ...DEFAULT_PARAMETROS_GENERALES,
    ...raw,
    razonSocial: raw.razonSocial || raw.nombreComercial || DEFAULT_PARAMETROS_GENERALES.razonSocial,
    nombreComercial: raw.nombreComercial || raw.razonSocial || DEFAULT_PARAMETROS_GENERALES.nombreComercial,
    tipoContribuyente: raw.tipoContribuyente === 'Persona Jurídica' ? 'Persona Jurídica' : 'Persona Natural',
    esMultiSucursal,
    cantidadSucursales: esMultiSucursal
      ? Math.max(2, Number(raw.cantidadSucursales) || normalizedSucursales.length)
      : 1,
    sucursales: normalizedSucursales,
    bodegas: rawBodegas,
    rolesPermisos:
      Array.isArray(raw.rolesPermisos) && raw.rolesPermisos.length > 0
        ? raw.rolesPermisos
        : DEFAULT_PARAMETROS_GENERALES.rolesPermisos,
    numeracion: {
      ...DEFAULT_PARAMETROS_GENERALES.numeracion,
      ...(raw.numeracion || {}),
    },
    inventarioConfig: {
      ...DEFAULT_PARAMETROS_GENERALES.inventarioConfig,
      ...(raw.inventarioConfig || {}),
    },
    activosFijosConfig: {
      ...DEFAULT_PARAMETROS_GENERALES.activosFijosConfig,
      ...(raw.activosFijosConfig || {}),
    },
    // Bloqueo absoluto en Cuota Fija
    regimenFiscal: 'CuotaFija',
    regimenFiscalERP: 'CUOTA_FIJA',
    cuotaFijaMensualDgi: Number(raw.cuotaFijaMensualDgi ?? fiscalLocal.cuotaFijaMensualDGI ?? 0),
    modalidadMunicipalCuotaFija:
      raw.modalidadMunicipalCuotaFija === 'CUOTA_FIJA_MUNICIPAL' ||
      fiscalLocal.regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL'
        ? 'CUOTA_FIJA_MUNICIPAL'
        : 'IMI_1_PCT',
    cuotaFijaMunicipalMensual: Number(
      raw.cuotaFijaMunicipalMensual ?? fiscalLocal.cuotaFijaMunicipal ?? 0
    ),
    dgiContribuyente: {
      regimen: 'Cuota Fija',
      agenteRetenedor: false,
      responsableRecaudadorIva: false,
      administracionRentas:
        raw.dgiContribuyente?.administracionRentas ||
        DEFAULT_PARAMETROS_GENERALES.dgiContribuyente.administracionRentas,
    },
    aplicarIva: false,
    tasaIva: 0,
    ivaTasa: 0,
    ivaConfig: {
      aplicarIva: false,
      tasaGeneral: 0,
      nombreImpuesto: 'No Aplica (Cuota Fija)',
    },
    municipalesConfig: {
      ...DEFAULT_PARAMETROS_GENERALES.municipalesConfig,
      ...(raw.municipalesConfig || {}),
      tasaImi: Number(raw.municipalesConfig?.tasaImi ?? raw.tasaImiAlcaldia ?? 1),
    },
    facturacionDgiConfig: {
      ...DEFAULT_PARAMETROS_GENERALES.facturacionDgiConfig,
      ...(raw.facturacionDgiConfig || {}),
      leyendaLegal,
    },
    inscritoInss:
      typeof raw.inscritoInss === 'boolean'
        ? raw.inscritoInss
        : typeof raw.seguridadSocialConfig?.inscritoInss === 'boolean'
          ? raw.seguridadSocialConfig.inscritoInss
          : true,
    seguridadSocialConfig: {
      ...DEFAULT_PARAMETROS_GENERALES.seguridadSocialConfig,
      ...(raw.seguridadSocialConfig || {}),
      inscritoInss:
        typeof raw.inscritoInss === 'boolean'
          ? raw.inscritoInss
          : typeof raw.seguridadSocialConfig?.inscritoInss === 'boolean'
            ? raw.seguridadSocialConfig.inscritoInss
            : true,
      tasaLaboralInss: Number(raw.inssLaboral ?? raw.seguridadSocialConfig?.tasaLaboralInss ?? 7),
      tasaPatronalMenos50: Number(raw.inssPatronal ?? raw.seguridadSocialConfig?.tasaPatronalMenos50 ?? 21.5),
      tasaInatec: Number(raw.inatecPatronal ?? raw.seguridadSocialConfig?.tasaInatec ?? 2),
    },
    retencion1IMIAlcaldiaVentas: Number(raw.retencion1IMIAlcaldiaVentas ?? 1),
    retencion2IRVentas: Number(raw.retencion2IRVentas ?? 2),
    inssLaboral: Number(raw.inssLaboral ?? raw.seguridadSocialConfig?.tasaLaboralInss ?? 7),
    inssPatronal: Number(raw.inssPatronal ?? raw.seguridadSocialConfig?.tasaPatronalMenos50 ?? 21.5),
    inatecPatronal: Number(raw.inatecPatronal ?? raw.seguridadSocialConfig?.tasaInatec ?? 2),
    tasaImiAlcaldia: Number(raw.municipalesConfig?.tasaImi ?? raw.tasaImiAlcaldia ?? 1),
    alcaldiaMunicipio: raw.municipalesConfig?.municipio || raw.alcaldiaMunicipio || raw.municipioFiscal || 'Managua',
    tipoCambio: (() => {
      const candidate = Number(raw.tipoCambio ?? raw.tasaCambio ?? DEFAULT_PARAMETROS_GENERALES.tipoCambio);
      return Number.isFinite(candidate) && candidate > 0 ? candidate : DEFAULT_PARAMETROS_GENERALES.tipoCambio;
    })(),
    bloqueoPeriodoCerrado: raw.bloqueoPeriodoCerrado !== false,
    modoAuditoria: raw.modoAuditoria !== false,
  };

  return merged;
}

type TabKey = 'negocio' | 'cuota_fija' | 'facturacion_inv' | 'nomina_seguridad';

export default function ParametrosGeneralesView() {
  const { can } = useUserPermissions();
  const canParametros = can('sistema.parametros');
  const canRestaurar = can('sistema.restaurar');

  const [activeTab, setActiveTab] = useState<TabKey>('negocio');
  const [empresa, setEmpresa] = useState<ParametrosGeneralesData>(() => {
    try {
      const local = localStorage.getItem('erp_parametros_generales');
      if (local) return migrarParametrosPrevios(JSON.parse(local));
    } catch {}
    return migrarParametrosPrevios(DEFAULT_PARAMETROS_GENERALES);
  });

  const [saving, setSaving] = useState(false);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sucursales & Bodegas edición
  const [editingSucursalId, setEditingSucursalId] = useState<string | null>(null);
  const [sucursalDraft, setSucursalDraft] = useState<SucursalRecord | null>(null);
  const [isAddingSucursal, setIsAddingSucursal] = useState(false);
  const [isAddingBodega, setIsAddingBodega] = useState(false);
  const [bodegaDraft, setBodegaDraft] = useState<BodegaRecord>({ codigo: '', nombre: '', esPrincipal: false });

  // Limpiar sistema
  const [clearingModalOpen, setClearingModalOpen] = useState(false);
  const [isClearingSystem, setIsClearingSystem] = useState(false);
  const [clearMessage, setClearMessage] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    const loadServer = async () => {
      try {
        setLoadingServer(true);
        const serverData = await safeFetchJson<any>('/api/parametros-generales');
        if (serverData && typeof serverData === 'object' && Object.keys(serverData).length > 0) {
          const migrated = migrarParametrosPrevios(serverData);
          setEmpresa(migrated);
          localStorage.setItem('erp_parametros_generales', JSON.stringify(migrated));
          accountingEngine.setParametrosContables(migrated);
          payrollService.saveParametros({
            inscritoInss: migrated.inscritoInss,
            calcularProvisiones: migrated.inscritoInss,
            inssLaboralPct: migrated.seguridadSocialConfig.tasaLaboralInss,
            inssPatronalMenor50Pct: migrated.seguridadSocialConfig.tasaPatronalMenos50,
            inssPatronalMayor50Pct: migrated.seguridadSocialConfig.tasaPatronal50oMas,
            inatecPatronalPct: migrated.seguridadSocialConfig.tasaInatec,
          });
        }
      } catch (err) {
        console.warn('Fallback local parametros:', err);
      } finally {
        setLoadingServer(false);
      }
    };
    loadServer();
  }, []);

  const validacionPJ = useMemo(
    () =>
      validarPersonaJuridicaCuotaFija({
        regimenFiscal: 'CUOTA_FIJA',
        tipoPersona: empresa.tipoContribuyente === 'Persona Jurídica' ? 'JURIDICA' : 'NATURAL',
        razonSocial: empresa.razonSocial || empresa.nombreComercial,
        ruc: empresa.ruc,
      }),
    [empresa.tipoContribuyente, empresa.razonSocial, empresa.nombreComercial, empresa.ruc]
  );

  const persistConfig = async (payload: ParametrosGeneralesData, successMsg = 'Parámetros de Cuota Fija guardados.') => {
    try {
      setSaving(true);
      setSaveError(null);

      const normalized: ParametrosGeneralesData = migrarParametrosPrevios({
        ...payload,
        regimenFiscal: 'CuotaFija',
        regimenFiscalERP: 'CUOTA_FIJA',
        aplicarIva: false,
        tasaIva: 0,
        ivaTasa: 0,
        alcaldiaMunicipio: payload.municipalesConfig.municipio || payload.municipioFiscal,
        tasaImiAlcaldia: payload.municipalesConfig.tasaImi,
        inscritoInss: payload.inscritoInss,
        seguridadSocialConfig: {
          ...payload.seguridadSocialConfig,
          inscritoInss: payload.inscritoInss,
        },
        inssLaboral: payload.seguridadSocialConfig.tasaLaboralInss,
        inssPatronal: payload.seguridadSocialConfig.tasaPatronalMenos50,
        inatecPatronal: payload.seguridadSocialConfig.tasaInatec,
        provisionAguinaldo: payload.seguridadSocialConfig.tasaAguinaldo,
        provisionVacaciones: payload.seguridadSocialConfig.tasaVacaciones,
        provisionIndemnizacion: payload.seguridadSocialConfig.tasaIndemnizacion,
      });

      localStorage.setItem('erp_parametros_generales', JSON.stringify(normalized));
      accountingEngine.setParametrosContables(normalized);

      // Sincronizar régimen fijo de INSS y tasas con el módulo de Planilla y Nómina
      payrollService.saveParametros({
        inscritoInss: normalized.inscritoInss,
        calcularProvisiones: normalized.inscritoInss,
        inssLaboralPct: normalized.seguridadSocialConfig.tasaLaboralInss,
        inssPatronalMenor50Pct: normalized.seguridadSocialConfig.tasaPatronalMenos50,
        inssPatronalMayor50Pct: normalized.seguridadSocialConfig.tasaPatronal50oMas,
        inatecPatronalPct: normalized.seguridadSocialConfig.tasaInatec,
      });

      // Sincronizar configuración tributaria de Cuota Fija
      taxCalculationEngine.setPerfil({
        razonSocial: normalized.razonSocial,
        nombreComercial: normalized.nombreComercial,
        ruc: normalized.ruc,
        municipio: normalized.municipalesConfig.municipio || normalized.municipioFiscal || 'Managua',
        regimen: 'CUOTA_FIJA',
        cuotaFijaMensualDGI: Number(normalized.cuotaFijaMensualDgi || 0),
        regimenMunicipal:
          normalized.modalidadMunicipalCuotaFija === 'CUOTA_FIJA_MUNICIPAL'
            ? 'CUOTA_FIJA_MUNICIPAL'
            : 'IMI_1_PORCIENTO',
        cuotaFijaMunicipal: Number(normalized.cuotaFijaMunicipalMensual || 0),
        tasaImiPropia: Number((normalized.municipalesConfig.tasaImi || 1) / 100),
      });

      // Persistir en servidor
      try {
        await fetch('/api/parametros-generales', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify(normalized),
        });
      } catch (e) {
        console.warn('No se pudo sincronizar parametros con servidor, guardado local activo:', e);
      }

      setEmpresa(normalized);
      window.dispatchEvent(new Event('erp_settings_updated'));
      showToast('success', successMsg);
    } catch (err: any) {
      const msg = err?.message || 'Error al guardar los parámetros';
      setSaveError(msg);
      showToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!empresa.razonSocial.trim() || !empresa.ruc.trim()) {
      setSaveError('El nombre del titular / negocio y la Cédula o RUC son obligatorios.');
      return;
    }
    if (!empresa.bodegas || empresa.bodegas.length === 0) {
      setSaveError('Debe existir al menos una bodega configurada.');
      return;
    }
    await persistConfig(empresa);
  };

  const handleSaveSucursal = async () => {
    if (!sucursalDraft || !sucursalDraft.codigo.trim() || !sucursalDraft.nombre.trim()) {
      showToast('error', 'El código y nombre de la sucursal son obligatorios.');
      return;
    }
    const assigned =
      sucursalDraft.bodegasAsignadas && sucursalDraft.bodegasAsignadas.length > 0
        ? sucursalDraft.bodegasAsignadas
        : [empresa.bodegas[0]?.codigo || 'BOD-01'];

    const normalizedSuc: SucursalRecord = {
      ...sucursalDraft,
      codigo: sucursalDraft.codigo.trim(),
      nombre: sucursalDraft.nombre.trim(),
      bodegasAsignadas: assigned,
      bodegaAsociada: assigned.join(', '),
      seriesFacturacion: sucursalDraft.seriesFacturacion.trim() || 'REC-A',
    };

    const nextSucursales = isAddingSucursal
      ? [...empresa.sucursales, normalizedSuc]
      : empresa.sucursales.map((s) => (s.id === normalizedSuc.id ? normalizedSuc : s));

    const nextEmpresa: ParametrosGeneralesData = {
      ...empresa,
      esMultiSucursal: nextSucursales.length > 1,
      cantidadSucursales: nextSucursales.length,
      sucursales: nextSucursales,
    };

    setEditingSucursalId(null);
    setSucursalDraft(null);
    setIsAddingSucursal(false);
    await persistConfig(nextEmpresa, 'Sucursal guardada correctamente.');
  };

  const handleDeleteSucursal = async (id: string) => {
    if (empresa.sucursales.length <= 1) {
      showToast('error', 'Debe conservar al menos la sucursal principal.');
      return;
    }
    const nextSucursales = empresa.sucursales.filter((s) => s.id !== id);
    await persistConfig(
      {
        ...empresa,
        esMultiSucursal: nextSucursales.length > 1,
        cantidadSucursales: nextSucursales.length,
        sucursales: nextSucursales,
      },
      'Sucursal eliminada.'
    );
  };

  const handleAddBodega = async () => {
    const codigo = bodegaDraft.codigo.trim().toUpperCase();
    const nombre = bodegaDraft.nombre.trim();
    if (!codigo || !nombre) {
      showToast('error', 'Ingrese el código y nombre de la bodega.');
      return;
    }
    if (empresa.bodegas.some((b) => b.codigo.toUpperCase() === codigo)) {
      showToast('error', `Ya existe una bodega con el código ${codigo}.`);
      return;
    }
    const nextBodegas = [...empresa.bodegas, { codigo, nombre, esPrincipal: empresa.bodegas.length === 0 }];
    setIsAddingBodega(false);
    setBodegaDraft({ codigo: '', nombre: '', esPrincipal: false });
    await persistConfig({ ...empresa, bodegas: nextBodegas }, `Bodega ${codigo} agregada.`);
  };

  const handleDeleteBodega = async (codigo: string) => {
    if (empresa.bodegas.length <= 1) {
      showToast('error', 'Debe mantener al menos una bodega activa.');
      return;
    }
    const nextBodegas = empresa.bodegas.filter((b) => b.codigo !== codigo);
    await persistConfig({ ...empresa, bodegas: nextBodegas }, `Bodega ${codigo} eliminada.`);
  };

  const handleResetToCleanSlate = async () => {
    if (!canRestaurar) return;
    try {
      setIsClearingSystem(true);
      setClearMessage(null);
      const res = await fetch('/api/sistema/limpiar-datos', {
        method: 'POST',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error('El servidor rechazó el restablecimiento.');

      accountingEngine.clearAllData();
      const localKeys = [
        'pos_products',
        'pos_clients',
        'pos_suppliers',
        'pos_purchases',
        'pos_purchase_orders',
        'pos_invoices',
        'pos_credit_debit_notes',
        'pos_temporary_sales',
        'inv_movements',
        'inv_adjustments',
        'inv_subcategories',
        'erp_movimientos_financieros_v1',
        'erp_auditoria_contable_v2',
        'erp_cash_register_state_v1',
        'erp_bank_reconciliations_v1',
      ];
      localKeys.forEach((k) => {
        try {
          localStorage.setItem(k, JSON.stringify([]));
        } catch {}
      });

      setClearMessage('Sistema restablecido a cero. Todos los datos operativos de prueba fueron eliminados.');
      setClearingModalOpen(false);
      window.dispatchEvent(new Event('erp_settings_updated'));
    } catch (e: any) {
      setSaveError('Error al restablecer sistema: ' + (e?.message || e));
    } finally {
      setIsClearingSystem(false);
    }
  };

  if (!canParametros && !canRestaurar) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-3">
        <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock size={20} />
        </div>
        <h2 className="text-base font-bold text-slate-900">Acceso restringido a Parámetros</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Su usuario no tiene permisos para consultar ni modificar la configuración general del negocio.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 w-full">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1">
            <Sliders size={14} />
            <span>Configuración del Negocio · Régimen Cuota Fija (Ley N.° 822)</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Parámetros Generales</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Datos del contribuyente, cuota fija DGI y municipal, series de facturación, inventario y nómina. Sin catálogo de cuentas ni configuraciones de Régimen General.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {canParametros && (
            <button
              type="button"
              onClick={() => handleSaveAll()}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              <Save size={15} />
              <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Notices */}
      {toast && (
        <div
          className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {saveError && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-medium flex items-center justify-between">
          <span>{saveError}</span>
          <button type="button" onClick={() => setSaveError(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {clearMessage && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium flex items-center justify-between">
          <span>{clearMessage}</span>
          <button type="button" onClick={() => setClearMessage(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-1">
        {(
          [
            { id: 'negocio', label: 'Negocio y Sucursales', icon: Building2 },
            { id: 'cuota_fija', label: 'Cuota Fija y Tributos', icon: Landmark },
            { id: 'facturacion_inv', label: 'Facturación e Inventario', icon: Package },
            { id: 'nomina_seguridad', label: 'Nómina y Seguridad', icon: ShieldCheck },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: NEGOCIO Y SUCURSALES */}
      {activeTab === 'negocio' && (
        <div className="space-y-6">
          {validacionPJ.esIncompatible && validacionPJ.advertencia && (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertCircle size={15} />
                <span>Aviso legal Ley N.° 822 (Art. 246)</span>
              </div>
              <p className="leading-relaxed">{validacionPJ.advertencia}</p>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Identificación del Contribuyente</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tipo de Persona</label>
                <select
                  value={empresa.tipoContribuyente}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      tipoContribuyente: e.target.value as 'Persona Natural' | 'Persona Jurídica',
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                >
                  <option value="Persona Natural">Persona Natural (Recomendado Cuota Fija)</option>
                  <option value="Persona Jurídica">Persona Jurídica</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {empresa.tipoContribuyente === 'Persona Natural' ? 'Nombre Completo del Titular' : 'Razón Social'}
                </label>
                <input
                  type="text"
                  value={empresa.razonSocial}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, razonSocial: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre Comercial</label>
                <input
                  type="text"
                  value={empresa.nombreComercial}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, nombreComercial: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Cédula / Número RUC</label>
                <input
                  type="text"
                  value={empresa.ruc}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, ruc: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Actividad Económica Principal</label>
                <input
                  type="text"
                  value={empresa.actividadEconomicaPrincipal}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, actividadEconomicaPrincipal: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Departamento</label>
                <input
                  type="text"
                  value={empresa.departamentoFiscal}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, departamentoFiscal: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Municipio</label>
                <input
                  type="text"
                  value={empresa.municipioFiscal}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      municipioFiscal: e.target.value,
                      alcaldiaMunicipio: e.target.value,
                      municipalesConfig: { ...prev.municipalesConfig, municipio: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Teléfono</label>
                <input
                  type="text"
                  value={empresa.telefono}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, telefono: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Dirección del Establecimiento</label>
                <input
                  type="text"
                  value={empresa.direccion}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, direccion: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Correo Electrónico</label>
                <input
                  type="email"
                  value={empresa.email}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, email: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Tasa de Cambio Oficial (C$ por USD $1)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs font-mono font-bold text-slate-400">C$</span>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    max="1000"
                    value={empresa.tipoCambio}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setEmpresa((prev) => ({
                        ...prev,
                        tipoCambio: Number.isFinite(val) && val > 0 ? val : 0,
                      }));
                    }}
                    className="w-full pl-9 pr-14 py-2 text-xs font-mono font-semibold border border-slate-200 rounded-lg text-slate-900"
                  />
                  <span className="absolute right-3 top-2 text-[10px] font-mono font-semibold text-slate-400">
                    / USD
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-400 mt-1">
                  Se utiliza para calcular equivalentes entre Córdobas (C$) y Dólares ($) en Bancos y reportes.
                </p>
              </div>
              <div className="md:col-span-3 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-800 mb-2">
                  ¿La empresa está inscrita como empleador en el INSS?
                </label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setEmpresa((prev) => ({
                        ...prev,
                        inscritoInss: true,
                        seguridadSocialConfig: { ...prev.seguridadSocialConfig, inscritoInss: true },
                      }))
                    }
                    className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      empresa.inscritoInss
                        ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-500/30'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      empresa.inscritoInss ? 'border-emerald-600' : 'border-slate-300'
                    }`}>
                      {empresa.inscritoInss && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-900">Sí, está inscrita en el INSS</span>
                      <span className="block text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                        Calcula planillas con obligaciones sociales y tributarias (INSS Laboral, INSS Patronal, INATEC e IR Ley 822).
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setEmpresa((prev) => ({
                        ...prev,
                        inscritoInss: false,
                        seguridadSocialConfig: { ...prev.seguridadSocialConfig, inscritoInss: false },
                      }))
                    }
                    className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      !empresa.inscritoInss
                        ? 'bg-amber-50/70 border-amber-500 ring-1 ring-amber-500/30'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      !empresa.inscritoInss ? 'border-amber-600' : 'border-slate-300'
                    }`}>
                      {!empresa.inscritoInss && <span className="w-2 h-2 rounded-full bg-amber-600" />}
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-900">No, no está inscrita en el INSS</span>
                      <span className="block text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                        Calcula planillas directas sin INSS Laboral, sin IR salarial y sin aportes patronales (C$ 0.00).
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Sucursales y Bodegas */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Store size={16} className="text-slate-600" />
                  <h2 className="text-sm font-bold text-slate-900">Sucursales ({empresa.sucursales.length})</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextNum = empresa.sucursales.length + 1;
                    setIsAddingSucursal(true);
                    setEditingSucursalId(`suc_${Date.now()}`);
                    setSucursalDraft({
                      id: `suc_${Date.now()}`,
                      codigo: `SUC-${String(nextNum).padStart(2, '0')}`,
                      nombre: `Sucursal ${nextNum}`,
                      direccion: empresa.direccion,
                      municipio: empresa.municipioFiscal,
                      bodegaAsociada: empresa.bodegas[0]?.codigo || 'BOD-01',
                      bodegasAsignadas: [empresa.bodegas[0]?.codigo || 'BOD-01'],
                      cajasAsignadas: `CAJA-${String(nextNum).padStart(3, '0')}`,
                      seriesFacturacion: `REC-${String.fromCharCode(64 + Math.min(nextNum, 26))}`,
                    });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-200 px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Agregar</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {empresa.sucursales.map((suc) => (
                  <div
                    key={suc.id}
                    className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {suc.codigo} · {suc.nombre}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {suc.municipio} · Bodegas: {suc.bodegaAsociada} · Serie: {suc.seriesFacturacion}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingSucursal(false);
                          setEditingSucursalId(suc.id);
                          setSucursalDraft({ ...suc });
                        }}
                        className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Editar"
                      >
                        <Edit2 size={14} />
                      </button>
                      {empresa.sucursales.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSucursal(suc.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Eliminar"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {editingSucursalId && sucursalDraft && (
                <div className="p-4 rounded-lg border border-slate-300 bg-slate-50 space-y-3">
                  <div className="text-xs font-bold text-slate-900">
                    {isAddingSucursal ? 'Nueva Sucursal' : `Editar ${sucursalDraft.codigo}`}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Código (ej. SUC-02)"
                      value={sucursalDraft.codigo}
                      onChange={(e) => setSucursalDraft({ ...sucursalDraft, codigo: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Nombre"
                      value={sucursalDraft.nombre}
                      onChange={(e) => setSucursalDraft({ ...sucursalDraft, nombre: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Municipio"
                      value={sucursalDraft.municipio}
                      onChange={(e) => setSucursalDraft({ ...sucursalDraft, municipio: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Serie (ej. REC-B)"
                      value={sucursalDraft.seriesFacturacion}
                      onChange={(e) => setSucursalDraft({ ...sucursalDraft, seriesFacturacion: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSucursalId(null);
                        setSucursalDraft(null);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSucursal}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md cursor-pointer"
                    >
                      <Check size={13} />
                      <span>Guardar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package size={16} className="text-slate-600" />
                  <h2 className="text-sm font-bold text-slate-900">Bodegas ({empresa.bodegas.length})</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingBodega(true);
                    setBodegaDraft({
                      codigo: `BOD-${String(empresa.bodegas.length + 1).padStart(2, '0')}`,
                      nombre: '',
                      esPrincipal: false,
                    });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-200 px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Agregar</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {empresa.bodegas.map((bod) => (
                  <div
                    key={bod.codigo}
                    className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {bod.codigo} · {bod.nombre}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {bod.esPrincipal ? 'Bodega principal de operaciones' : 'Bodega secundaria'}
                      </div>
                    </div>
                    {empresa.bodegas.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteBodega(bod.codigo)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Eliminar bodega"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {isAddingBodega && (
                <div className="p-4 rounded-lg border border-slate-300 bg-slate-50 space-y-3">
                  <div className="text-xs font-bold text-slate-900">Nueva Bodega</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Código (ej. BOD-02)"
                      value={bodegaDraft.codigo}
                      onChange={(e) => setBodegaDraft({ ...bodegaDraft, codigo: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Nombre de bodega"
                      value={bodegaDraft.nombre}
                      onChange={(e) => setBodegaDraft({ ...bodegaDraft, nombre: e.target.value })}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddingBodega(false)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-600 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBodega}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md cursor-pointer"
                    >
                      <Check size={13} />
                      <span>Agregar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUOTA FIJA Y TRIBUTOS */}
      {activeTab === 'cuota_fija' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Régimen Tributario Activo</h2>
                <p className="text-xs text-slate-500">
                  Esta versión opera exclusivamente bajo el Régimen Simplificado de Cuota Fija (Ley N.° 822, Arts. 245–259).
                </p>
              </div>
              <span className="text-xs font-bold text-emerald-700 font-mono">CUOTA FIJA · IVA 0%</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 font-medium">Facturación en Ventas</div>
                <div className="font-bold text-slate-900 mt-1">No traslada IVA (0% fijo)</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Imprime leyenda legal Cuota Fija en cada comprobante.</div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 font-medium">Compras e Inventario</div>
                <div className="font-bold text-slate-900 mt-1">IVA absorbido 100% al costo</div>
                <div className="text-[11px] text-slate-500 mt-0.5">No practica retenciones a proveedores (no es agente retenedor).</div>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="text-slate-500 font-medium">Topes de referencia Ley 822</div>
                <div className="font-bold text-slate-900 font-mono tabular-nums mt-1">
                  C$ {TOPES_LEGALES_CUOTA_FIJA.VENTAS_MENSUALES_MAX.toLocaleString('es-NI')} / mes
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Inventario máx. C$ {TOPES_LEGALES_CUOTA_FIJA.INVENTARIO_MAX.toLocaleString('es-NI')}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Cuota Fija Mensual DGI (C$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={empresa.cuotaFijaMensualDgi}
                  onChange={(e) =>
                    setEmpresa((prev) => ({ ...prev, cuotaFijaMensualDgi: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
                <p className="text-[11px] text-slate-500 mt-1">Monto asignado por la DGI según categoría mensual.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Modalidad Municipal (Alcaldía)
                </label>
                <select
                  value={empresa.modalidadMunicipalCuotaFija}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      modalidadMunicipalCuotaFija: e.target.value as 'IMI_1_PCT' | 'CUOTA_FIJA_MUNICIPAL',
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                >
                  <option value="IMI_1_PCT">IMI 1% sobre ingresos brutos mensuales</option>
                  <option value="CUOTA_FIJA_MUNICIPAL">Cuota Fija Municipal mensual</option>
                </select>
              </div>

              {empresa.modalidadMunicipalCuotaFija === 'CUOTA_FIJA_MUNICIPAL' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Cuota Fija Municipal Mensual (C$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={empresa.cuotaFijaMunicipalMensual}
                    onChange={(e) =>
                      setEmpresa((prev) => ({
                        ...prev,
                        cuotaFijaMunicipalMensual: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tasa IMI Alcaldía (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    step="0.1"
                    value={empresa.municipalesConfig.tasaImi}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setEmpresa((prev) => ({
                        ...prev,
                        tasaImiAlcaldia: val,
                        municipalesConfig: { ...prev.municipalesConfig, tasaImi: val },
                      }));
                    }}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Administración de Rentas (DGI)
                </label>
                <input
                  type="text"
                  value={empresa.dgiContribuyente.administracionRentas}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      dgiContribuyente: { ...prev.dgiContribuyente, administracionRentas: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Retención Sufrida IR Ventas (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.5"
                  value={empresa.retencion2IRVentas}
                  onChange={(e) =>
                    setEmpresa((prev) => ({ ...prev, retencion2IRVentas: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Retención Sufrida IMI Ventas (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.5"
                  value={empresa.retencion1IMIAlcaldiaVentas}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      retencion1IMIAlcaldiaVentas: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Leyenda Legal en Comprobantes / Facturas de Venta
              </label>
              <input
                type="text"
                value={empresa.facturacionDgiConfig.leyendaLegal}
                onChange={(e) =>
                  setEmpresa((prev) => ({
                    ...prev,
                    facturacionDgiConfig: { ...prev.facturacionDgiConfig, leyendaLegal: e.target.value },
                  }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Día límite pago DGI</label>
                <input
                  type="number"
                  min="1"
                  max="28"
                  value={empresa.diasLimiteDeclaracionDgi}
                  onChange={(e) =>
                    setEmpresa((prev) => ({ ...prev, diasLimiteDeclaracionDgi: Math.min(28, Math.max(1, Number(e.target.value) || 15)) }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Día límite pago Alcaldía</label>
                <input
                  type="number"
                  min="1"
                  max="28"
                  value={empresa.diasLimiteDeclaracionAlcaldia}
                  onChange={(e) =>
                    setEmpresa((prev) => ({ ...prev, diasLimiteDeclaracionAlcaldia: Math.min(28, Math.max(1, Number(e.target.value) || 15)) }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Día límite pago INSS</label>
                <input
                  type="number"
                  min="1"
                  max="28"
                  value={empresa.diasLimiteDeclaracionInss}
                  onChange={(e) =>
                    setEmpresa((prev) => ({ ...prev, diasLimiteDeclaracionInss: Math.min(28, Math.max(1, Number(e.target.value) || 18)) }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FACTURACIÓN E INVENTARIO */}
      {activeTab === 'facturacion_inv' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Receipt size={16} className="text-slate-600" />
              <h2 className="text-sm font-bold text-slate-900">Numeración de Documentos</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Prefijo Facturas / Recibos</label>
                <input
                  type="text"
                  value={empresa.numeracion.prefijoFacturas}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      numeracion: { ...prev.numeracion, prefijoFacturas: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Prefijo Compras</label>
                <input
                  type="text"
                  value={empresa.numeracion.prefijoCompras}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      numeracion: { ...prev.numeracion, prefijoCompras: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Prefijo Recibos de Caja</label>
                <input
                  type="text"
                  value={empresa.numeracion.prefijoRecibosCaja}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      numeracion: { ...prev.numeracion, prefijoRecibosCaja: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Prefijo Movimientos Libro</label>
                <input
                  type="text"
                  value={empresa.numeracion.prefijoMovimientos}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      numeracion: { ...prev.numeracion, prefijoMovimientos: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Política de Inventario y Costeo</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Método de Valuación</label>
                <select
                  value={empresa.inventarioConfig.metodoValuacion}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      inventarioConfig: {
                        ...prev.inventarioConfig,
                        metodoValuacion: e.target.value as 'Promedio Ponderado' | 'PEPS',
                      },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                >
                  <option value="Promedio Ponderado">Costo Promedio Ponderado (PPP)</option>
                  <option value="PEPS">Primeras Entradas, Primeras Salidas (PEPS)</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  En Cuota Fija el 100% del total de compra (incluyendo IVA facturado por proveedor y fletes) se integra al costo unitario.
                </p>
              </div>
              <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Permitir salidas con stock negativo</div>
                  <div className="text-[11px] text-slate-500">Recomendado mantener desactivado para control exacto de Kardex.</div>
                </div>
                <input
                  type="checkbox"
                  checked={empresa.inventarioConfig.permitirSaldosNegativos}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      inventarioConfig: { ...prev.inventarioConfig, permitirSaldosNegativos: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-slate-900 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {canRestaurar && (
            <div className="bg-white border border-rose-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-rose-800">Restablecer Operaciones a Cero</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Elimina ventas, compras, inventario, caja, bancos y movimientos del libro financiero para iniciar operaciones reales desde cero.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClearingModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 border border-rose-300 hover:bg-rose-50 rounded-lg shrink-0 cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Limpiar Datos Operativos</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: NÓMINA Y SEGURIDAD */}
      {activeTab === 'nomina_seguridad' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-slate-600" />
                <h2 className="text-sm font-bold text-slate-900">Parámetros de Planilla e INSS</h2>
              </div>
              <span className={`text-xs font-semibold ${empresa.inscritoInss ? 'text-emerald-700' : 'text-amber-700'}`}>
                {empresa.inscritoInss ? 'Con obligaciones sociales y tributarias' : 'Sin obligaciones sociales ni tributarias'}
              </span>
            </div>

            <div className="space-y-2.5 pb-3 border-b border-slate-100">
              <label className="block text-xs font-bold text-slate-800">
                ¿La empresa está inscrita como empleador en el INSS?
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setEmpresa((prev) => ({
                      ...prev,
                      inscritoInss: true,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, inscritoInss: true },
                    }))
                  }
                  className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    empresa.inscritoInss
                      ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-500/30'
                      : 'bg-slate-50/60 border-slate-200 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    empresa.inscritoInss ? 'border-emerald-600' : 'border-slate-300'
                  }`}>
                    {empresa.inscritoInss && <span className="w-2 h-2 rounded-full bg-emerald-600" />}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900">Sí, está inscrita en el INSS</span>
                    <span className="block text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Aplica INSS Laboral, INSS Patronal, INATEC, Retención IR (Ley 822) y provisiones de ley en Planilla.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setEmpresa((prev) => ({
                      ...prev,
                      inscritoInss: false,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, inscritoInss: false },
                    }))
                  }
                  className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    !empresa.inscritoInss
                      ? 'bg-amber-50/70 border-amber-500 ring-1 ring-amber-500/30'
                      : 'bg-slate-50/60 border-slate-200 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    !empresa.inscritoInss ? 'border-amber-600' : 'border-slate-300'
                  }`}>
                    {!empresa.inscritoInss && <span className="w-2 h-2 rounded-full bg-amber-600" />}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900">No, no está inscrita en el INSS</span>
                    <span className="block text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Calcula planillas y liquidaciones sin deducciones de INSS, sin retención IR y sin aportes patronales (C$ 0.00).
                    </span>
                  </div>
                </button>
              </div>
            </div>

            <div className={`grid grid-cols-2 md:grid-cols-4 gap-4 transition-opacity ${empresa.inscritoInss ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">N.° Patronal INSS</label>
                <input
                  type="text"
                  disabled={!empresa.inscritoInss}
                  value={empresa.seguridadSocialConfig.numeroPatronalInss}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, numeroPatronalInss: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">INSS Laboral (%)</label>
                <input
                  type="number"
                  step="0.1"
                  disabled={!empresa.inscritoInss}
                  value={empresa.seguridadSocialConfig.tasaLaboralInss}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, tasaLaboralInss: Number(e.target.value) || 0 },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">INSS Patronal (%)</label>
                <input
                  type="number"
                  step="0.1"
                  disabled={!empresa.inscritoInss}
                  value={empresa.seguridadSocialConfig.tasaPatronalMenos50}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, tasaPatronalMenos50: Number(e.target.value) || 0 },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">INATEC (%)</label>
                <input
                  type="number"
                  step="0.1"
                  disabled={!empresa.inscritoInss}
                  value={empresa.seguridadSocialConfig.tasaInatec}
                  onChange={(e) =>
                    setEmpresa((prev) => ({
                      ...prev,
                      seguridadSocialConfig: { ...prev.seguridadSocialConfig, tasaInatec: Number(e.target.value) || 0 },
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Control de Períodos y Auditoría</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Bloquear registros en períodos cerrados</div>
                  <div className="text-[11px] text-slate-500">Evita registrar o anular movimientos en meses ya cerrados.</div>
                </div>
                <input
                  type="checkbox"
                  checked={empresa.bloqueoPeriodoCerrado}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, bloqueoPeriodoCerrado: e.target.checked }))}
                  className="h-4 w-4 accent-slate-900 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Bitácora de auditoría activa</div>
                  <div className="text-[11px] text-slate-500">Registra trazabilidad de altas, anulaciones y cierres de mes.</div>
                </div>
                <input
                  type="checkbox"
                  checked={empresa.modoAuditoria}
                  onChange={(e) => setEmpresa((prev) => ({ ...prev, modoAuditoria: e.target.checked }))}
                  className="h-4 w-4 accent-slate-900 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal confirmar limpieza */}
      {clearingModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">¿Restablecer sistema a cero?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta acción eliminará facturas, compras, inventario, caja, bancos y movimientos del libro financiero. Su configuración general del negocio se conservará.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearingModalOpen(false)}
                disabled={isClearingSystem}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleResetToCleanSlate}
                disabled={isClearingSystem}
                className="px-4 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg cursor-pointer"
              >
                {isClearingSystem ? 'Limpiando...' : 'Sí, limpiar todo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {loadingServer && (
        <div className="text-[11px] text-slate-400">Sincronizando configuración con el servidor...</div>
      )}
    </div>
  );
}
