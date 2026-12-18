import React, { useState, useEffect } from 'react';
import { 
  DollarSign, 
  ArrowUpRight, 
  ArrowDownLeft, 
  ShieldCheck, 
  Plus, 
  Minus,
  Lock, 
  Unlock, 
  RefreshCw, 
  Receipt, 
  Clock, 
  Calendar, 
  User, 
  AlertTriangle, 
  CheckCircle2, 
  Printer, 
  Coins, 
  Wallet, 
  FileText,
  Search,
  Filter,
  Check,
  X,
  Banknote,
  Shield
} from 'lucide-react';
import { Caja, MovimientoCaja } from '../types';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { formatMoney } from '../utils/formatters';
import { accountingEngine } from '../services/accountingEngine';
import { syncWorker } from '../services/backgroundSyncWorker';
import { getOperationalBankAccounts } from '../utils/systemOptions';
import { hoyLocal } from '../utils/dateUtils';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';

interface ArqueoRecord {
  id: string;
  cajaId: string | number;
  cajero: string;
  turno: string;
  fechaApertura: string;
  fechaCierre: string;
  saldoInicial: number;
  totalVentasEfectivo: number;
  totalOtrosIngresos: number;
  totalEgresosGastos: number;
  saldoEsperado: number;
  efectivoRealContado: number;
  diferencia: number;
  estadoDiferencia: 'CUADRADO' | 'SOBRANTE' | 'FALTANTE';
  desgloseBilletes?: Record<string, number>;
  notas?: string;
  creadoEn: string;
}

export default function CajaView() {
  const { can } = useUserPermissions();
  const canAperturaCierre = can('caja.apertura_cierre');
  const canIngresos = can('caja.ingresos');
  const canEgresos = can('caja.egresos');

  const [caja, setCaja] = useState<Caja | null>(null);
  const [cajas, setCajas] = useState<Caja[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>([]);
  const [arqueos, setArqueos] = useState<ArqueoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'dinero_disponible' | 'turno_actual' | 'arqueos_historial'>('dinero_disponible');

  // Modal States
  const [showAperturaModal, setShowAperturaModal] = useState(false);
  const [showMovimientoModal, setShowMovimientoModal] = useState(false);
  const [showCierreModal, setShowCierreModal] = useState(false);
  const [showConfirmCierre, setShowConfirmCierre] = useState(false);
  const [showPrintArqueoModal, setShowPrintArqueoModal] = useState<ArqueoRecord | null>(null);

  // Modal States: Dinero Disponible (Apertura Inicial de Empresa y Aporte/Retiro seguro)
  const [showAperturaEmpresaModal, setShowAperturaEmpresaModal] = useState(false);
  const [aperturaEmpMonto, setAperturaEmpMonto] = useState('');
  const [aperturaEmpFecha, setAperturaEmpFecha] = useState(() => hoyLocal());
  const [aperturaEmpResponsable, setAperturaEmpResponsable] = useState('Administrador');
  const [aperturaEmpConcepto, setAperturaEmpConcepto] = useState('Apertura Inicial de Efectivo de la Empresa');
  const [aperturaEmpNotas, setAperturaEmpNotas] = useState('');

  const [showDispMovModal, setShowDispMovModal] = useState(false);
  const [dispMovTipo, setDispMovTipo] = useState<'INGRESO' | 'EGRESO'>('INGRESO');
  const [dispMovMonto, setDispMovMonto] = useState('');
  const [dispMovFecha, setDispMovFecha] = useState(() => hoyLocal());
  const [dispMovConcepto, setDispMovConcepto] = useState('');
  const [dispMovNotas, setDispMovNotas] = useState('');

  // Filtros de la sub-pestaña Dinero Disponible
  const [dispSearch, setDispSearch] = useState('');
  const [dispFiltroTipo, setDispFiltroTipo] = useState<'TODOS' | 'ENTRADA' | 'SALIDA'>('TODOS');

  // Totales de turno calculados
  const [totales, setTotales] = useState({
    saldoInicial: 0,
    ventasEfectivo: 0,
    ingresosDirectos: 0,
    egresosDirectos: 0,
    saldoActual: 0
  });

  // Currency
  const [systemCurrency, setSystemCurrency] = useState<string>(() => {
    try {
      const savedParams = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
      if (savedParams) {
        const parsed = JSON.parse(savedParams);
        if (parsed.monedaPrincipal === 'USD') return '$';
        if (parsed.monedaPrincipal === 'PEN') return 'S/';
        if (parsed.monedaPrincipal === 'NIO') return 'C$';
        if (parsed.monedaPrincipal) return parsed.monedaPrincipal;
      }
    } catch {}
    return 'C$';
  });

  // Form: Apertura de Turno
  const [aperturaCajero, setAperturaCajero] = useState('Cajero Principal');
  const [aperturaTurno, setAperturaTurno] = useState('Mañana');
  const [aperturaFondoInicial, setAperturaFondoInicial] = useState('0');
  const [aperturaOrigen, setAperturaOrigen] = useState<'CAJA_GENERAL' | 'BANCO' | 'APORTE_CAPITAL'>('CAJA_GENERAL');
  const [aperturaNotas, setAperturaNotas] = useState('');

  // Form: Movimiento Manual
  const [movTipo, setMovTipo] = useState<'INGRESO' | 'EGRESO'>('INGRESO');
  const [movMonto, setMovMonto] = useState('');
  const [movConcepto, setMovConcepto] = useState('');
  const [movCategoria, setMovCategoria] = useState('General');
  const [movComprobante, setMovComprobante] = useState('');

  // Form: Cierre / Arqueo
  const [cierreEfectivoContado, setCierreEfectivoContado] = useState('');
  const [cierreNotas, setCierreNotas] = useState('');
  const [denominaciones, setDenominaciones] = useState<Record<string, number>>({
    '1000': 0,
    '500': 0,
    '200': 0,
    '100': 0,
    '50': 0,
    '20': 0,
    '10': 0,
    '5': 0,
    '1': 0
  });

  // Status & Feedback
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Search & Filter
  const [filtroTipo, setFiltroTipo] = useState<'TODOS' | 'INGRESO' | 'EGRESO'>('TODOS');
  const [searchTerm, setSearchTerm] = useState('');

  const fetchCajaData = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const [data, arqData] = await Promise.all([
        safeFetchJson<{ caja?: any; cajas?: any[]; movimientos?: any[]; totales?: any }>('/api/caja'),
        safeFetchJson<ArqueoRecord[]>('/api/caja/arqueos')
      ]);

      if (data) {
        setCaja(data.caja || null);
        setCajas(data.cajas || []);
        setMovimientos(data.movimientos || []);
        if (data.totales) {
          setTotales(data.totales);
        }
      }

      if (Array.isArray(arqData)) {
        setArqueos(arqData);
      }
    } catch (e: any) {
      console.warn('Notice fetching caja data:', e);
      setErrorMsg('No se pudo conectar con el servidor de caja. Reintentando...');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCajaData();

    const updateCurrency = () => {
      try {
        const savedParams = localStorage.getItem('erp_parametros_generales') || localStorage.getItem('erp_parametros_empresa');
        if (savedParams) {
          const parsed = JSON.parse(savedParams);
          if (parsed.monedaPrincipal === 'USD') setSystemCurrency('$');
          else if (parsed.monedaPrincipal === 'PEN') setSystemCurrency('S/');
          else if (parsed.monedaPrincipal === 'NIO') setSystemCurrency('C$');
          else if (parsed.monedaPrincipal) setSystemCurrency(parsed.monedaPrincipal);
          else setSystemCurrency('C$');
        }
      } catch {}
    };

    window.addEventListener('storage', updateCurrency);
    window.addEventListener('erp_settings_updated', updateCurrency);
    const unsubEngine = accountingEngine.subscribe(() => {
      setCatalogoTick(t => t + 1);
    });
    return () => {
      window.removeEventListener('storage', updateCurrency);
      window.removeEventListener('erp_settings_updated', updateCurrency);
      unsubEngine();
    };
  }, []);

  const [catalogoTick, setCatalogoTick] = useState(0);

  // Resumen consolidado en tiempo real del efectivo disponible de toda la empresa
  const resumenEfectivo = React.useMemo(
    () => accountingEngine.getResumenEfectivoDisponible(),
    [catalogoTick, movimientos, caja]
  );

  const movimientosEfectivoFiltrados = React.useMemo(() => {
    const q = dispSearch.trim().toLowerCase();
    return resumenEfectivo.movimientosEfectivo.filter((m) => {
      if (dispFiltroTipo === 'ENTRADA' && m.impacto <= 0) return false;
      if (dispFiltroTipo === 'SALIDA' && m.impacto >= 0) return false;
      if (!q) return true;
      return (
        String(m.concepto || '').toLowerCase().includes(q) ||
        String(m.numero || '').toLowerCase().includes(q) ||
        String(m.moduloOrigen || '').toLowerCase().includes(q) ||
        String(m.categoriaNombre || '').toLowerCase().includes(q) ||
        String(m.usuario || '').toLowerCase().includes(q)
      );
    });
  }, [resumenEfectivo.movimientosEfectivo, dispSearch, dispFiltroTipo]);

  const getDefaultBankCode = (): string => {
    const banks = getOperationalBankAccounts();
    return banks[0]?.codigo || 'BANCO-PRINCIPAL';
  };

  const getDefaultCajaCode = (): string => {
    return 'CAJA-PRINCIPAL';
  };

  // Recalcular total contado en calculadora de billetes
  useEffect(() => {
    const sum = Object.entries(denominaciones).reduce((acc, [denom, cant]) => {
      return acc + (Number(denom) * (Number(cant) || 0));
    }, 0);
    if (sum > 0) {
      setCierreEfectivoContado(sum.toFixed(2));
    }
  }, [denominaciones]);

  // 0. APERTURA INICIAL DE CAJA DE LA EMPRESA (DINERO DISPONIBLE)
  const handleAperturaEmpresaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAperturaCierre) {
      setErrorMsg('Acceso denegado: no tiene permiso para aperturar el efectivo inicial de la empresa.');
      return;
    }
    const montoNum = Number(aperturaEmpMonto);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorMsg('Ingrese un monto de efectivo inicial válido mayor a 0.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);
      const mov = accountingEngine.registrarAperturaInicialEmpresa({
        monto: montoNum,
        fecha: aperturaEmpFecha || hoyLocal(),
        concepto: aperturaEmpConcepto.trim() || 'Apertura Inicial de Efectivo de la Empresa',
        usuario: aperturaEmpResponsable.trim() || 'Administrador',
        notas: aperturaEmpNotas.trim()
      });
      void syncWorker.forceSyncNow().catch(() => {});
      setCatalogoTick(t => t + 1);
      setSuccessMsg(`¡Apertura inicial de efectivo registrada (${mov.numero}) por ${systemCurrency} ${formatMoney(montoNum)}! Su entorno de dinero disponible está activo.`);
      setShowAperturaEmpresaModal(false);
      setAperturaEmpMonto('');
      setAperturaEmpNotas('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo registrar la apertura inicial de efectivo.');
    } finally {
      setSubmitting(false);
    }
  };

  // 0b. APORTE O RETIRO SEGURO EN DINERO DISPONIBLE
  const handleDispMovSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dispMovTipo === 'INGRESO' && !canIngresos) {
      setErrorMsg('Acceso denegado: no tiene permiso para registrar aportes/ingresos en efectivo.');
      return;
    }
    if (dispMovTipo === 'EGRESO' && !canEgresos) {
      setErrorMsg('Acceso denegado: no tiene permiso para registrar retiros de efectivo.');
      return;
    }
    const montoNum = Number(dispMovMonto);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorMsg('El monto debe ser mayor a 0.');
      return;
    }
    if (!dispMovConcepto.trim()) {
      setErrorMsg('Debe indicar un concepto claro para el movimiento.');
      return;
    }
    if (dispMovTipo === 'EGRESO' && montoNum > resumenEfectivo.saldoDisponible + 0.005) {
      setErrorMsg(`Saldo insuficiente en Dinero Disponible. Disponible actual: ${systemCurrency} ${formatMoney(resumenEfectivo.saldoDisponible)}.`);
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);
      const mov = accountingEngine.registrarMovimientoDineroDisponible({
        tipo: dispMovTipo,
        monto: montoNum,
        fecha: dispMovFecha || hoyLocal(),
        concepto: dispMovConcepto.trim(),
        notas: dispMovNotas.trim()
      });
      void syncWorker.forceSyncNow().catch(() => {});
      setCatalogoTick(t => t + 1);
      setSuccessMsg(
        dispMovTipo === 'INGRESO'
          ? `Aporte de ${systemCurrency} ${formatMoney(montoNum)} sumado a Dinero Disponible (${mov.numero}).`
          : `Retiro de ${systemCurrency} ${formatMoney(montoNum)} descontado de Dinero Disponible (${mov.numero}).`
      );
      setShowDispMovModal(false);
      setDispMovMonto('');
      setDispMovConcepto('');
      setDispMovNotas('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo registrar el movimiento en Dinero Disponible.');
    } finally {
      setSubmitting(false);
    }
  };

  // 1. MANEJAR APERTURA DE TURNO DE CAJA
  const handleAperturaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAperturaCierre) {
      setErrorMsg('Acceso denegado: no tiene permiso para aperturar o cerrar caja.');
      return;
    }
    const montoNum = Number(aperturaFondoInicial);
    if (isNaN(montoNum) || montoNum < 0) {
      setErrorMsg('Ingrese un monto de fondo inicial válido (0 o mayor).');
      return;
    }

    const fechaHoy = hoyLocal();
    const defaultBankCode = getDefaultBankCode();
    if (montoNum > 0) {
      if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
        setErrorMsg(`Operación bloqueada: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
        return;
      }
      if (aperturaOrigen === 'CAJA_GENERAL') {
        if (montoNum > resumenEfectivo.saldoDisponible + 0.005) {
          setErrorMsg(
            `Dinero disponible insuficiente (${systemCurrency} ${formatMoney(resumenEfectivo.saldoDisponible)}). Aperture o inyecte efectivo en la pestaña "Dinero Disponible" o seleccione otro origen.`
          );
          return;
        }
      } else if (aperturaOrigen === 'BANCO') {
        const bankCheck = accountingEngine.verificarSaldoDisponible(defaultBankCode, montoNum);
        if (!bankCheck.disponible) {
          setErrorMsg(bankCheck.error || `Saldo insuficiente en cuenta bancaria (${defaultBankCode || 'sin configurar'}) para entregar fondo inicial.`);
          return;
        }
      }
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);

      // 1. Validar y aperturar primero en el servidor (nunca registrar en Contabilidad si Caja falla)
      const res = await fetch('/api/caja/aperturar', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cajaId: caja?.id || 'caja_principal',
          cajero: aperturaCajero || 'Cajero Principal',
          montoInicial: montoNum,
          turno: aperturaTurno,
          notas: aperturaNotas,
          origenFondoInicial: aperturaOrigen,
          cuentaOrigenCodigo: aperturaOrigen === 'BANCO' ? defaultBankCode : ''
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Error al aperturar caja en el servidor');
      }

      // 2. Registrar en Contabilidad únicamente tras confirmar apertura en Caja
      // Si el fondo viene de CAJA_GENERAL (Dinero Disponible), el efectivo ya existe en Caja General
      // y no se duplica como un nuevo ingreso en el Libro de Operaciones.
      if (montoNum > 0 && aperturaOrigen !== 'CAJA_GENERAL') {
        accountingEngine.autoAccountCashOperation({
          tipo: 'APERTURA',
          monto: montoNum,
          concepto: `Fondo Inicial Apertura Caja - Turno ${aperturaTurno}`,
          fecha: fechaHoy,
          usuario: aperturaCajero || 'Cajero Principal',
          cuentaContrapartidaCodigo: aperturaOrigen === 'BANCO' ? (defaultBankCode || undefined) : 'APORTE_CAPITAL',
          origenFondoInicial: aperturaOrigen === 'BANCO' ? 'BANCO' : 'APORTE_CAPITAL',
          referenciaId: `caja_ap_${Date.now()}`
        });
      }

      void syncWorker.forceSyncNow().catch(() => {});
      setSuccessMsg(`¡Caja aperturada exitosamente con fondo inicial de ${systemCurrency} ${formatMoney(montoNum)}!`);
      setShowAperturaModal(false);
      setAperturaFondoInicial('0');
      setAperturaNotas('');
      await fetchCajaData();
    } catch (e: any) {
      setErrorMsg(`No se puede aperturar la caja: ${e.message || 'Error inesperado'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // 2. MANEJAR REGISTRO DE MOVIMIENTO DIRECTO
  const handleMovimientoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (movTipo === 'INGRESO' && !canIngresos) {
      setErrorMsg('Acceso denegado: no tiene permiso para registrar ingresos en caja.');
      return;
    }
    if (movTipo === 'EGRESO' && !canEgresos) {
      setErrorMsg('Acceso denegado: no tiene permiso para registrar egresos/retiros de caja.');
      return;
    }
    const montoNum = Number(movMonto);
    if (isNaN(montoNum) || montoNum <= 0) {
      setErrorMsg('El monto debe ser mayor a 0');
      return;
    }
    if (!movConcepto.trim()) {
      setErrorMsg('Debe ingresar un concepto claro para el movimiento.');
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setErrorMsg(`Operación bloqueada: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    if (movTipo === 'EGRESO') {
      if (montoNum > totales.saldoActual + 0.005) {
        setErrorMsg(`Saldo insuficiente en caja. Saldo disponible: ${systemCurrency} ${formatMoney(totales.saldoActual)}, monto solicitado: ${systemCurrency} ${formatMoney(montoNum)}.`);
        return;
      }
      const defaultCajaCode = getDefaultCajaCode();
      const cashCheck = accountingEngine.verificarSaldoDisponible(defaultCajaCode, montoNum);
      if (!cashCheck.disponible) {
        setErrorMsg(cashCheck.error || `Saldo contable insuficiente en Caja General (${defaultCajaCode || 'sin configurar'}) para este egreso.`);
        return;
      }
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);

      // 1. Validar y guardar primero en el servidor de Caja (nunca escribir en Contabilidad si falla)
      const res = await fetch('/api/caja/movimiento', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cajaId: caja?.id || 'caja_principal',
          tipo: movTipo,
          monto: montoNum,
          concepto: movConcepto.trim(),
          categoria: movCategoria,
          comprobante: movComprobante,
          usuario: caja?.cajero || 'Cajero'
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Error al registrar movimiento en el servidor');
      }

      // 2. Registrar en Contabilidad solo tras confirmar el movimiento en Caja
      accountingEngine.autoAccountCashOperation({
        tipo: movTipo === 'INGRESO' ? 'INGRESO_DIRECTO' : 'EGRESO_DIRECTO',
        monto: montoNum,
        concepto: movConcepto.trim(),
        fecha: fechaHoy,
        usuario: caja?.cajero || 'Cajero',
        referenciaId: `caja_mov_${Date.now()}`
      });

      setSuccessMsg(`¡${movTipo === 'INGRESO' ? 'Ingreso' : 'Egreso'} de ${systemCurrency} ${formatMoney(montoNum)} registrado correctamente!`);
      setShowMovimientoModal(false);
      setMovMonto('');
      setMovConcepto('');
      setMovComprobante('');
      await fetchCajaData();
    } catch (e: any) {
      setErrorMsg(`No se puede registrar el movimiento de caja: ${e.message || 'Error inesperado'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // 3. MANEJAR CIERRE Y ARQUEO DE CAJA
  const handleCierreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAperturaCierre) {
      setErrorMsg('Acceso denegado: no tiene permiso para cerrar caja o realizar arqueo.');
      return;
    }
    const contadoNum = Number(cierreEfectivoContado);
    if (isNaN(contadoNum) || contadoNum < 0) {
      setErrorMsg('Ingrese el monto de efectivo físico contado.');
      return;
    }

    const fechaHoy = hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaHoy)) {
      setErrorMsg(`Operación bloqueada: El período contable actual (${fechaHoy.slice(0, 7)}) se encuentra cerrado.`);
      return;
    }

    setShowConfirmCierre(true);
  };

  const executeCierreCaja = async () => {
    const contadoNum = Number(cierreEfectivoContado);
    const fechaHoy = hoyLocal();

    const cierreRefTag = Date.now();
    const dif = Number((contadoNum - totales.saldoActual).toFixed(2));

    try {
      setSubmitting(true);
      setErrorMsg(null);

      // 1. Persistir y validar primero el cierre en el servidor (nunca escribir en Contabilidad si falla)
      const res = await fetch('/api/caja/cierre', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cajaId: caja?.id || 'caja_principal',
          efectivoRealContado: contadoNum,
          desgloseBilletes: denominaciones,
          notas: cierreNotas,
          cajero: caja?.cajero || 'Cajero'
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Error al cerrar caja en el servidor');
      }

      const resData = await res.json();

      // 2. Registrar ajuste de arqueo (sobrante/faltante) y remesa bancaria en Contabilidad solo tras confirmar cierre
      if (Math.abs(dif) >= 0.01) {
        accountingEngine.autoAccountCashRegisterAdjustment({
          tipo: dif > 0 ? 'SOBRANTE' : 'FALTANTE',
          monto: Math.abs(dif),
          motivo: `Ajuste de arqueo en cierre de caja: ${cierreNotas || 'Sin notas'}`,
          fecha: fechaHoy,
          usuario: caja?.cajero || 'Cajero',
          referenciaId: `arq_${cierreRefTag}`
        });
      }

      if (contadoNum > 0) {
        const defaultBankCode = getDefaultBankCode();
        accountingEngine.autoAccountCashOperation({
          tipo: 'CIERRE_ARQUEO',
          monto: contadoNum,
          concepto: `Remesa bancaria por cierre y arqueo de caja`,
          fecha: fechaHoy,
          usuario: caja?.cajero || 'Cajero',
          cuentaContrapartidaCodigo: defaultBankCode || undefined,
          referenciaId: `remesa_arq_${cierreRefTag}`
        });
      }

      setSuccessMsg('¡Turno de caja cerrado y arqueo guardado exitosamente!');
      setShowCierreModal(false);
      setCierreEfectivoContado('');
      setCierreNotas('');
      if (resData.arqueo) {
        setShowPrintArqueoModal(resData.arqueo);
      }
      await fetchCajaData();
    } catch (e: any) {
      setErrorMsg(`No se puede cerrar la caja: ${e.message || 'Error al cerrar la caja'}`);
    } finally {
      setSubmitting(false);
      setShowConfirmCierre(false);
    }
  };

  const isCajaAbierta = caja?.estado === 'ABIERTA';

  // Filtrado de movimientos
  const movimientosFiltrados = movimientos.filter((m) => {
    const matchTipo = filtroTipo === 'TODOS' || m.tipo === filtroTipo;
    const matchSearch = !searchTerm || 
      m.concepto.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.moduloOrigen || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.comprobante || '').toLowerCase().includes(searchTerm.toLowerCase());
    return matchTipo && matchSearch;
  });

  return (
    <div className="space-y-3 font-sans">
      {/* HEADER PRINCIPAL COMPACTO */}
      <div className="bg-slate-900 text-white px-4 py-3 rounded-xl border border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 bg-amber-500/20 text-amber-400 rounded-lg border border-amber-500/30 shrink-0">
            <Wallet size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-bold tracking-tight leading-tight">Caja y Control de Efectivo</h1>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide flex items-center gap-1.5 ${
                isCajaAbierta 
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' 
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isCajaAbierta ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                {isCajaAbierta ? 'Caja Abierta' : 'Caja Cerrada'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">
              {isCajaAbierta 
                ? `Turno: ${caja?.turno || 'Mañana'} • Cajero: ${caja?.cajero || 'Principal'} • Abierto: ${caja?.fechaApertura ? new Date(caja.fechaApertura).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : 'Hoy'}`
                : 'La caja se encuentra cerrada. Aperture turno para registrar cobros y pagos en efectivo.'}
            </p>
          </div>
        </div>

        {/* BOTONES DE ACCIÓN PRINCIPAL */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Indicador permanente de Dinero Disponible de la Empresa */}
          <button
            type="button"
            onClick={() => setActiveTab('dinero_disponible')}
            className="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 rounded-lg text-left transition cursor-pointer flex items-center gap-2"
            title="Ver pestaña Dinero Disponible"
          >
            <Banknote size={15} className="text-emerald-400 shrink-0" />
            <div className="leading-tight">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                Dinero Disponible
              </span>
              <span className="block text-xs font-black font-mono text-white">
                {systemCurrency} {formatMoney(resumenEfectivo.saldoDisponible)}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={fetchCajaData}
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold flex items-center transition cursor-pointer"
            title="Refrescar datos de caja"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>

          {!isCajaAbierta ? (
            canAperturaCierre && (
              <button
                type="button"
                onClick={() => setShowAperturaModal(true)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Unlock size={14} />
                <span>Aperturar Turno de Caja</span>
              </button>
            )
          ) : (
            <>
              {canIngresos && (
                <button
                  type="button"
                  onClick={() => {
                    setMovTipo('INGRESO');
                    setShowMovimientoModal(true);
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Ingreso</span>
                </button>
              )}

              {canEgresos && (
                <button
                  type="button"
                  onClick={() => {
                    setMovTipo('EGRESO');
                    setShowMovimientoModal(true);
                  }}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1 cursor-pointer"
                >
                  <Minus size={14} />
                  <span>Egreso</span>
                </button>
              )}

              {canAperturaCierre && (
                <button
                  type="button"
                  onClick={() => {
                    setCierreEfectivoContado(totales.saldoActual.toFixed(2));
                    setShowCierreModal(true);
                  }}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-lg shadow-xs transition flex items-center gap-1 cursor-pointer"
                >
                  <Lock size={14} />
                  <span>Cierre / Arqueo</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* MENSAJES DE ALERTA Y FEEDBACK */}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 rounded-xl flex items-center justify-between text-xs shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            <span className="font-semibold">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="font-bold uppercase text-[10px] text-emerald-700 cursor-pointer">Cerrar</button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2 rounded-xl flex items-center justify-between text-xs shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-rose-600 shrink-0" />
            <span className="font-semibold">{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="font-bold uppercase text-[10px] text-rose-700 cursor-pointer">Cerrar</button>
        </div>
      )}

      {/* BARRA DE PESTAÑAS + ACCIONES CONTEXTUALES EN UNA SOLA FILA */}
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2 border-b border-slate-200 pb-0">
        <div className="flex flex-wrap items-center gap-1 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('dinero_disponible')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-t-lg text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'dinero_disponible'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/70'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Banknote size={15} />
            <span>Dinero Disponible</span>
            <span className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${
              activeTab === 'dinero_disponible'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-100 text-emerald-800'
            }`}>
              {systemCurrency} {formatMoney(resumenEfectivo.saldoDisponible)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('turno_actual')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-t-lg text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'turno_actual'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/60'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Receipt size={15} />
            <span>Movimientos ({movimientosFiltrados.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('arqueos_historial')}
            className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-t-lg text-xs font-bold transition cursor-pointer border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'arqueos_historial'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/60'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck size={15} />
            <span>Arqueos ({arqueos.length})</span>
          </button>
        </div>

        {/* Acciones rápidas contextuales para Dinero Disponible (sin ocupar otra fila vertical) */}
        {activeTab === 'dinero_disponible' && resumenEfectivo.aperturaInicial && (
          <div className="flex flex-wrap items-center gap-2 pb-2 md:pb-1.5">
            <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800">
              <ShieldCheck size={13} className="text-emerald-600" />
              <span>Entorno Seguro Activo</span>
            </span>
            {canIngresos && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setDispMovTipo('INGRESO');
                  setDispMovFecha(hoyLocal());
                  setDispMovConcepto('');
                  setDispMovMonto('');
                  setDispMovNotas('');
                  setShowDispMovModal(true);
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg transition flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Plus size={13} />
                <span>Aporte de Efectivo</span>
              </button>
            )}
            {canEgresos && (
              <button
                type="button"
                disabled={resumenEfectivo.saldoDisponible <= 0}
                onClick={() => {
                  setErrorMsg(null);
                  setDispMovTipo('EGRESO');
                  setDispMovFecha(hoyLocal());
                  setDispMovConcepto('');
                  setDispMovMonto('');
                  setDispMovNotas('');
                  setShowDispMovModal(true);
                }}
                className="px-3 py-1.5 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-bold text-xs rounded-lg transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Minus size={13} />
                <span>Retiro / Resguardo</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* TAB 0: DINERO DISPONIBLE (ENTORNO SEGURO DE EFECTIVO Y APERTURA INICIAL DE LA EMPRESA) */}
      {activeTab === 'dinero_disponible' && (
        <div className="space-y-3">
          {/* Banner compacto SOLO si falta la apertura inicial de la empresa */}
          {!resumenEfectivo.aperturaInicial && (
            <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950 text-white rounded-xl border border-emerald-500/30 px-4 py-2.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                  <Shield size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xs sm:text-sm font-extrabold tracking-tight">
                      Apertura de Caja Inicial de la Empresa
                    </h2>
                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase bg-amber-500/20 text-amber-300 border border-amber-400/30">
                      Pendiente
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 truncate">
                    Registre el efectivo inicial de la empresa para activar el control consolidado y protegido de su saldo disponible.
                  </p>
                </div>
              </div>

              {canAperturaCierre && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setAperturaEmpFecha(hoyLocal());
                    setShowAperturaEmpresaModal(true);
                  }}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow-sm transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Unlock size={14} />
                  <span>Aperturar Caja de la Empresa</span>
                </button>
              )}
            </div>
          )}

          {/* 4 Tarjetas KPI Compactas de Dinero Disponible */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
            <div className="min-w-0 bg-white px-3 sm:px-3.5 py-2.5 rounded-xl border-2 border-emerald-500/35 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="font-extrabold uppercase text-[9.5px] text-emerald-700 tracking-wider truncate">
                  Dinero Disponible Real
                </span>
                <Banknote size={14} className="text-emerald-600 shrink-0" />
              </div>
              <div className="mt-1">
                <span className="text-base sm:text-xl font-black text-slate-900 font-mono leading-none block truncate">
                  {systemCurrency} {formatMoney(resumenEfectivo.saldoDisponible)}
                </span>
              </div>
              <span className="text-[10px] text-slate-500 mt-1 truncate">
                {isCajaAbierta
                  ? `Gaveta turno: ${systemCurrency} ${formatMoney(totales.saldoActual)} · Resguardo: ${systemCurrency} ${formatMoney(Math.max(0, resumenEfectivo.saldoDisponible - totales.saldoActual))}`
                  : 'Efectivo total seguro disponible en la empresa'}
              </span>
            </div>

            <div className="min-w-0 bg-white px-3 sm:px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="font-extrabold uppercase text-[9.5px] text-slate-500 tracking-wider truncate">
                  Apertura Inicial Empresa
                </span>
                <Coins size={14} className="text-slate-400 shrink-0" />
              </div>
              <div className="mt-1">
                <span className="text-base sm:text-xl font-extrabold text-slate-800 font-mono leading-none block truncate">
                  {systemCurrency} {formatMoney(resumenEfectivo.montoAperturaInicial)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">
                {resumenEfectivo.aperturaInicial
                  ? `${resumenEfectivo.aperturaInicial.fecha} · ${resumenEfectivo.aperturaInicial.usuario || 'Administrador'}`
                  : 'Sin registro de apertura inicial'}
              </span>
            </div>

            <div className="min-w-0 bg-white px-3 sm:px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="font-extrabold uppercase text-[9.5px] text-emerald-600 tracking-wider truncate">
                  Total Entradas Efectivo
                </span>
                <ArrowDownLeft size={14} className="text-emerald-600 shrink-0" />
              </div>
              <div className="mt-1">
                <span className="text-base sm:text-xl font-extrabold text-emerald-700 font-mono leading-none block truncate">
                  + {systemCurrency} {formatMoney(resumenEfectivo.totalEntradas)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Apertura, ventas, cobros y aportes</span>
            </div>

            <div className="min-w-0 bg-white px-3 sm:px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <span className="font-extrabold uppercase text-[9.5px] text-rose-600 tracking-wider truncate">
                  Total Salidas Efectivo
                </span>
                <ArrowUpRight size={14} className="text-rose-600 shrink-0" />
              </div>
              <div className="mt-1">
                <span className="text-base sm:text-xl font-extrabold text-rose-700 font-mono leading-none block truncate">
                  - {systemCurrency} {formatMoney(resumenEfectivo.totalSalidas)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Compras, gastos, pagos CxP y retiros</span>
            </div>
          </div>

          {/* Libro de Efectivo Disponible con Saldo Acumulado (área maximizada) */}
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
                <span>Control Consolidado de Efectivo Disponible ({movimientosEfectivoFiltrados.length})</span>
              </h3>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Buscar concepto, N° mov, módulo..."
                    value={dispSearch}
                    onChange={(e) => setDispSearch(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <select
                  value={dispFiltroTipo}
                  onChange={(e) => setDispFiltroTipo(e.target.value as 'TODOS' | 'ENTRADA' | 'SALIDA')}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none"
                >
                  <option value="TODOS">Todos los Movimientos</option>
                  <option value="ENTRADA">Solo Entradas (+)</option>
                  <option value="SALIDA">Solo Salidas (-)</option>
                </select>
              </div>
            </div>

            <div className="overflow-auto overscroll-x-contain rounded-lg border border-slate-200 max-h-[65dvh] md:max-h-[calc(100vh-310px)] min-h-[260px] md:min-h-[360px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2 px-3">Fecha</th>
                    <th className="py-2 px-3">N° Mov.</th>
                    <th className="py-2 px-3">Tipo</th>
                    <th className="py-2 px-3">Concepto / Glosa</th>
                    <th className="py-2 px-3">Origen</th>
                    <th className="py-2 px-3">Responsable</th>
                    <th className="py-2 px-3 text-right">Movimiento ({systemCurrency})</th>
                    <th className="py-2 px-3 text-right">Saldo Disponible</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                  {movimientosEfectivoFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400 font-sans italic">
                        {!resumenEfectivo.aperturaInicial
                          ? 'Aún no hay movimientos de efectivo. Haga clic en "Aperturar Caja de la Empresa" para registrar su saldo inicial disponible.'
                          : 'No se encontraron movimientos de efectivo con el filtro aplicado.'}
                      </td>
                    </tr>
                  ) : (
                    movimientosEfectivoFiltrados.map((m) => {
                      const esEntrada = m.impacto > 0;
                      const esAperturaEmp = m.referenciaId === 'apertura_inicial_empresa_caja';
                      return (
                        <tr
                          key={m.id}
                          className={esAperturaEmp ? 'bg-emerald-50/50 hover:bg-emerald-50 transition' : 'hover:bg-slate-50/80 transition'}
                        >
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{m.fecha}</td>
                          <td className="py-2 px-3 font-bold text-slate-700 whitespace-nowrap">{m.numero}</td>
                          <td className="py-2 px-3 font-sans">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold ${
                              esAperturaEmp
                                ? 'bg-emerald-600 text-white'
                                : esEntrada
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                            }`}>
                              {esEntrada ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                              {esAperturaEmp ? 'APERTURA' : esEntrada ? 'ENTRADA' : 'SALIDA'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-sans font-semibold text-slate-800 max-w-[320px]">
                            <div className="truncate">{m.concepto}</div>
                            {m.notas && (
                              <div className="text-[10px] font-normal text-slate-400 truncate">{m.notas}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 font-sans">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                              {m.moduloOrigen || 'CAJA'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-sans text-slate-600 whitespace-nowrap">
                            {m.usuario || 'Sistema'}
                          </td>
                          <td className={`py-2 px-3 text-right font-black whitespace-nowrap ${
                            esEntrada ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {esEntrada ? '+' : '-'} {formatMoney(Math.abs(m.impacto))}
                          </td>
                          <td className="py-2 px-3 text-right font-black text-slate-900 whitespace-nowrap bg-slate-50/60">
                            {systemCurrency} {formatMoney(m.saldoAcumulado)}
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

      {/* TAB 1: MOVIMIENTOS DEL TURNO ACTUAL */}
      {activeTab === 'turno_actual' && (
        <div className="space-y-3">
          {/* 5 Tarjetas KPI Compactas del Turno Actual (visibles solo en esta pestaña) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            <div className="bg-white px-3.5 py-2.5 rounded-xl border-2 border-emerald-500/30 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-extrabold uppercase text-[9.5px] text-emerald-700">Saldo en Gaveta</span>
                <Wallet size={14} className="text-emerald-600" />
              </div>
              <div className="mt-1">
                <span className="text-lg sm:text-xl font-black text-slate-900 font-mono leading-none">
                  {systemCurrency} {formatMoney(totales.saldoActual)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Efectivo físico del turno</span>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-extrabold uppercase text-[9.5px] text-slate-500">Fondo Inicial</span>
                <Coins size={14} className="text-slate-400" />
              </div>
              <div className="mt-1">
                <span className="text-lg font-bold text-slate-800 font-mono leading-none">
                  {systemCurrency} {formatMoney(totales.saldoInicial)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Asignado al abrir turno</span>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-extrabold uppercase text-[9.5px] text-emerald-600">Ventas Efectivo</span>
                <ArrowDownLeft size={14} className="text-emerald-600" />
              </div>
              <div className="mt-1">
                <span className="text-lg font-bold text-emerald-700 font-mono leading-none">
                  + {systemCurrency} {formatMoney(totales.ventasEfectivo)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Cobros POS del turno</span>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-extrabold uppercase text-[9.5px] text-blue-600">Otros Ingresos</span>
                <Plus size={14} className="text-blue-600" />
              </div>
              <div className="mt-1">
                <span className="text-lg font-bold text-blue-700 font-mono leading-none">
                  + {systemCurrency} {formatMoney(totales.ingresosDirectos)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Cobranzas y aportes</span>
            </div>

            <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-extrabold uppercase text-[9.5px] text-rose-600">Egresos / Gastos</span>
                <ArrowUpRight size={14} className="text-rose-600" />
              </div>
              <div className="mt-1">
                <span className="text-lg font-bold text-rose-700 font-mono leading-none">
                  - {systemCurrency} {formatMoney(totales.egresosDirectos)}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 truncate">Pagos menores y retiros</span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="relative w-full sm:w-72">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar por concepto o comprobante..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Filter size={14} className="text-slate-400" />
                <select
                  value={filtroTipo}
                  onChange={(e: any) => setFiltroTipo(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none"
                >
                  <option value="TODOS">Todos los Movimientos</option>
                  <option value="INGRESO">Solo Ingresos (+)</option>
                  <option value="EGRESO">Solo Egresos (-)</option>
                </select>
              </div>
            </div>

            <div className="overflow-auto overscroll-x-contain rounded-lg border border-slate-200 max-h-[65dvh] md:max-h-[calc(100vh-310px)] min-h-[260px] md:min-h-[360px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2 px-3">Fecha y Hora</th>
                    <th className="py-2 px-3">Tipo</th>
                    <th className="py-2 px-3">Concepto / Glosa</th>
                    <th className="py-2 px-3">Origen</th>
                    <th className="py-2 px-3">Comprobante</th>
                    <th className="py-2 px-3">Usuario</th>
                    <th className="py-2 px-3 text-right">Monto ({systemCurrency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                  {movimientosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400 font-sans italic">
                        {isCajaAbierta 
                          ? 'No se registran movimientos en este turno aún. Los cobros en efectivo del POS y gastos aparecerán aquí automáticamente.'
                          : 'La caja está cerrada. Abra turno para comenzar a operar.'}
                      </td>
                    </tr>
                  ) : (
                    movimientosFiltrados.map((m) => {
                      const esIngreso = m.tipo === 'INGRESO';
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/80 transition">
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {m.fecha ? new Date(m.fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'N/A'}
                          </td>
                          <td className="py-2 px-3 font-sans">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold ${
                              esIngreso ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {esIngreso ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                              {m.tipo}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-sans font-semibold text-slate-800 max-w-[300px] truncate">
                            {m.concepto}
                          </td>
                          <td className="py-2 px-3 font-sans">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                              {m.moduloOrigen || 'MANUAL'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-500 font-sans truncate max-w-[140px]">
                            {m.comprobante || '—'}
                          </td>
                          <td className="py-2 px-3 font-sans text-slate-600 whitespace-nowrap">
                            {m.usuario || caja?.cajero || 'Cajero'}
                          </td>
                          <td className={`py-2 px-3 text-right font-black whitespace-nowrap ${
                            esIngreso ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {esIngreso ? '+' : '-'} {formatMoney(Number(m.monto || 0))}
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

      {/* TAB 2: HISTORIAL DE ARQUEOS Y CIERRES */}
      {activeTab === 'arqueos_historial' && (
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
              <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
              <span>Historial Inmutable de Arqueos y Cierres de Caja ({arqueos.length})</span>
            </h2>
            <span className="hidden md:inline text-[11px] text-slate-400">
              Cierres diarios, diferencias y comprobantes de arqueo
            </span>
          </div>

          <div className="overflow-auto overscroll-x-contain rounded-lg border border-slate-200 max-h-[65dvh] md:max-h-[calc(100vh-235px)] min-h-[260px] md:min-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="text-slate-500 border-b border-slate-200 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-2 px-3">Fecha de Cierre</th>
                  <th className="py-2 px-3">Cajero / Turno</th>
                  <th className="py-2 px-3 text-right">Saldo Inicial</th>
                  <th className="py-2 px-3 text-right">Ventas Efectivo</th>
                  <th className="py-2 px-3 text-right">Saldo Esperado</th>
                  <th className="py-2 px-3 text-right">Efectivo Contado</th>
                  <th className="py-2 px-3 text-center">Diferencia</th>
                  <th className="py-2 px-3 text-center">Estado</th>
                  <th className="py-2 px-3 text-right">Comprobante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11.5px]">
                {arqueos.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400 font-sans italic">
                      Aún no se han realizado cierres de caja. Al realizar su primer arqueo se guardará el comprobante aquí.
                    </td>
                  </tr>
                ) : (
                  arqueos.map((a) => {
                    const esCuadrado = a.estadoDiferencia === 'CUADRADO';
                    const esSobrante = a.estadoDiferencia === 'SOBRANTE';
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {a.fechaCierre ? new Date(a.fechaCierre).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'N/A'}
                        </td>
                        <td className="py-2 px-3 font-sans">
                          <span className="font-bold text-slate-700">{a.cajero}</span>
                          <span className="text-[10px] text-slate-400 font-mono ml-1.5">· {a.turno}</span>
                        </td>
                        <td className="py-2 px-3 text-right text-slate-600">
                          {Number(a.saldoInicial || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-700 font-bold">
                          +{Number(a.totalVentasEfectivo || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-slate-800">
                          {Number(a.saldoEsperado || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-black text-slate-900">
                          {Number(a.efectivoRealContado || 0).toFixed(2)}
                        </td>
                        <td className={`py-2 px-3 text-center font-bold ${
                          esCuadrado ? 'text-emerald-700' : esSobrante ? 'text-blue-700' : 'text-rose-700'
                        }`}>
                          {a.diferencia > 0 ? `+${a.diferencia.toFixed(2)}` : a.diferencia.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-center font-sans">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            esCuadrado 
                              ? 'bg-emerald-100 text-emerald-800' 
                              : esSobrante 
                              ? 'bg-blue-100 text-blue-800' 
                              : 'bg-rose-100 text-rose-800'
                          }`}>
                            {a.estadoDiferencia}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => setShowPrintArqueoModal(a)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer"
                          >
                            <Printer size={12} />
                            <span>Imprimir</span>
                          </button>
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

      {/* MODAL 1: APERTURA DE CAJA */}
      {showAperturaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Unlock size={18} className="text-emerald-400" />
                <h3 className="text-sm font-bold">Apertura de Turno de Caja</h3>
              </div>
              <button 
                onClick={() => setShowAperturaModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAperturaSubmit} className="p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{errorMsg}</span>
                  </div>
                  <button type="button" onClick={() => setErrorMsg(null)} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}

              <div>
                <label className="block text-slate-700 font-bold mb-1">Cajero Responsable:</label>
                <input
                  type="text"
                  required
                  value={aperturaCajero}
                  onChange={(e) => setAperturaCajero(e.target.value)}
                  placeholder="Nombre del cajero"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Turno:</label>
                  <select
                    value={aperturaTurno}
                    onChange={(e) => setAperturaTurno(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="Mañana">Mañana</option>
                    <option value="Tarde">Tarde</option>
                    <option value="Noche">Noche</option>
                    <option value="Completo">Jornada Completa</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Fondo Inicial ({systemCurrency}):</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={aperturaFondoInicial}
                    onChange={(e) => { setAperturaFondoInicial(e.target.value); setErrorMsg(null); }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-black font-mono text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Origen del Fondo Inicial:</label>
                <select
                  value={aperturaOrigen}
                  onChange={(e) => {
                    setAperturaOrigen(e.target.value as 'CAJA_GENERAL' | 'BANCO' | 'APORTE_CAPITAL');
                    setErrorMsg(null);
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="CAJA_GENERAL">Dinero Disponible (Caja General de la Empresa)</option>
                  <option value="BANCO">Traslado desde Cuenta Bancaria</option>
                  <option value="APORTE_CAPITAL">Aporte Directo de Efectivo Nuevo</option>
                </select>
              </div>

              {Number(aperturaFondoInicial) > 0 && aperturaOrigen === 'CAJA_GENERAL' && (() => {
                const dispCaja = resumenEfectivo.saldoDisponible;
                const insuf = Number(aperturaFondoInicial) > dispCaja + 0.005;
                return (
                  <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                    insuf ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}>
                    <span className="font-bold">Dinero Disponible en Empresa:</span>
                    <span className="font-black font-mono">{systemCurrency} {formatMoney(dispCaja)}</span>
                  </div>
                );
              })()}

              {Number(aperturaFondoInicial) > 0 && aperturaOrigen === 'BANCO' && (() => {
                const bankCode = getDefaultBankCode();
                if (!bankCode) {
                  return (
                    <div className="px-3 py-2 rounded-xl border text-[11px] bg-amber-50 border-amber-200 text-amber-800 font-semibold">
                      Configure su cuenta bancaria predeterminada en Parámetros Generales → Información Contable.
                    </div>
                  );
                }
                const dispBanco = accountingEngine.getCuentaSaldo(bankCode).saldoNeto;
                const insuf = Number(aperturaFondoInicial) > dispBanco + 0.005;
                return (
                  <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                    insuf ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}>
                    <span className="font-bold">Origen Banco ({bankCode}):</span>
                    <span className="font-black font-mono">{systemCurrency} {formatMoney(dispBanco)}</span>
                  </div>
                );
              })()}

              {/* Botones rápidos de fondo */}
              <div className="flex gap-2">
                {[0, 500, 1000, 2000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAperturaFondoInicial(String(v))}
                    className="flex-1 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10.5px] font-bold font-mono transition cursor-pointer"
                  >
                    {systemCurrency} {v}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Notas / Observaciones:</label>
                <textarea
                  rows={2}
                  value={aperturaNotas}
                  onChange={(e) => setAperturaNotas(e.target.value)}
                  placeholder="Detalles sobre billetes para cambio, etc..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAperturaModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} />
                  <span>{submitting ? 'Aperturando...' : 'Confirmar Apertura'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: REGISTRAR INGRESO / EGRESO MANUAL */}
      {showMovimientoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[92dvh] flex flex-col">
            <div className={`p-4 text-white flex items-center justify-between shrink-0 ${
              movTipo === 'INGRESO' ? 'bg-emerald-700' : 'bg-rose-700'
            }`}>
              <div className="flex items-center gap-2">
                {movTipo === 'INGRESO' ? <Plus size={18} /> : <Minus size={18} />}
                <h3 className="text-sm font-bold">
                  {movTipo === 'INGRESO' ? 'Registrar Ingreso de Efectivo' : 'Registrar Egreso / Retiro de Efectivo'}
                </h3>
              </div>
              <button 
                onClick={() => setShowMovimientoModal(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleMovimientoSubmit} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{errorMsg}</span>
                  </div>
                  <button type="button" onClick={() => setErrorMsg(null)} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  disabled={!canIngresos}
                  onClick={() => setMovTipo('INGRESO')}
                  className={`py-1.5 rounded-lg font-bold text-xs transition ${
                    !canIngresos ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    movTipo === 'INGRESO' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  + Ingreso
                </button>
                <button
                  type="button"
                  disabled={!canEgresos}
                  onClick={() => setMovTipo('EGRESO')}
                  className={`py-1.5 rounded-lg font-bold text-xs transition ${
                    !canEgresos ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    movTipo === 'EGRESO' ? 'bg-white text-rose-800 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  - Egreso
                </button>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Monto ({systemCurrency}):</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  value={movMonto}
                  onChange={(e) => setMovMonto(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base font-black font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {movTipo === 'EGRESO' && (
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    Saldo disponible para egresos: <strong>{systemCurrency} {totales.saldoActual.toFixed(2)}</strong>
                  </span>
                )}
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Concepto / Glosa:</label>
                <input
                  type="text"
                  required
                  value={movConcepto}
                  onChange={(e) => setMovConcepto(e.target.value)}
                  placeholder="Ej. Pago de flete, compras menores, cambio, etc."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Categoría:</label>
                  <select
                    value={movCategoria}
                    onChange={(e) => setMovCategoria(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="General">General</option>
                    <option value="Gastos Menores">Gastos Menores</option>
                    <option value="Suministros">Suministros</option>
                    <option value="Anticipos">Anticipos</option>
                    <option value="Depósito Bancario">Depósito a Banco</option>
                    <option value="Aporte">Aporte de Capital</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">N° Comprobante / Recibo:</label>
                  <input
                    type="text"
                    value={movComprobante}
                    onChange={(e) => setMovComprobante(e.target.value)}
                    placeholder="Opcional (Ej. REC-01)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowMovimientoModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-5 py-2 text-white rounded-xl font-bold transition cursor-pointer disabled:opacity-50 ${
                    movTipo === 'INGRESO' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {submitting ? 'Guardando...' : `Confirmar ${movTipo === 'INGRESO' ? 'Ingreso' : 'Egreso'}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: CIERRE DE CAJA Y ARQUEO */}
      {showCierreModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Lock size={18} className="text-amber-400" />
                <h3 className="text-sm font-bold">Cierre de Turno y Arqueo de Caja</h3>
              </div>
              <button 
                onClick={() => setShowCierreModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCierreSubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{errorMsg}</span>
                  </div>
                  <button type="button" onClick={() => setErrorMsg(null)} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}
              {/* Resumen del sistema */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                <span className="font-bold text-slate-700 block uppercase tracking-wider text-[10px]">
                  Cálculo Teórico del Sistema (Debería haber):
                </span>
                <div className="space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between text-slate-600">
                    <span>Fondo Inicial:</span>
                    <span>{systemCurrency} {totales.saldoInicial.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>(+) Ventas Efectivo POS:</span>
                    <span>+{systemCurrency} {totales.ventasEfectivo.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-blue-700">
                    <span>(+) Otros Ingresos Directos:</span>
                    <span>+{systemCurrency} {totales.ingresosDirectos.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>(-) Egresos y Retiros:</span>
                    <span>-{systemCurrency} {totales.egresosDirectos.toFixed(2)}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-300 flex justify-between font-bold text-sm text-slate-900">
                    <span>Saldo Teórico Esperado:</span>
                    <span>{systemCurrency} {totales.saldoActual.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Calculadora interactiva de billetes y monedas */}
              <div className="space-y-2">
                <span className="font-bold text-slate-700 flex items-center gap-1.5">
                  <Coins size={14} className="text-amber-600" />
                  <span>Conteo Físico de Billetes y Monedas (Opcional):</span>
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.keys(denominaciones).map((denom) => (
                    <div key={denom} className="bg-slate-50 p-2 rounded-lg border border-slate-200 flex items-center justify-between">
                      <span className="font-bold text-slate-600 text-[11px] font-mono">{denom}:</span>
                      <input
                        type="number"
                        min="0"
                        value={denominaciones[denom] || ''}
                        onChange={(e) => {
                          const val = Math.max(0, parseInt(e.target.value) || 0);
                          setDenominaciones((prev) => ({ ...prev, [denom]: val }));
                        }}
                        placeholder="0"
                        className="w-12 text-right bg-white border border-slate-200 rounded px-1.5 py-0.5 text-xs font-mono font-bold focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Monto total contado manual */}
              <div>
                <label className="block text-slate-800 font-bold mb-1">
                  Total de Efectivo Físico Contado ({systemCurrency}):
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={cierreEfectivoContado}
                  onChange={(e) => setCierreEfectivoContado(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-50 border-2 border-amber-500/50 rounded-xl px-3 py-2 text-lg font-black font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Comparador de diferencia en tiempo real */}
              {cierreEfectivoContado !== '' && (
                <div className="p-3 rounded-xl border flex items-center justify-between font-mono text-xs">
                  {(() => {
                    const contado = Number(cierreEfectivoContado) || 0;
                    const dif = contado - totales.saldoActual;
                    if (Math.abs(dif) < 0.01) {
                      return (
                        <div className="w-full flex items-center justify-between text-emerald-800 bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                          <span className="font-bold font-sans flex items-center gap-1.5">
                            <CheckCircle2 size={16} className="text-emerald-600" />
                            Caja 100% Cuadrada
                          </span>
                          <span className="font-bold font-mono">Diferencia: {systemCurrency} 0.00</span>
                        </div>
                      );
                    } else if (dif > 0) {
                      return (
                        <div className="w-full flex items-center justify-between text-blue-800 bg-blue-50 p-2 rounded-lg border border-blue-200">
                          <span className="font-bold font-sans flex items-center gap-1.5">
                            <AlertTriangle size={16} className="text-blue-600" />
                            Sobrante en Caja
                          </span>
                          <span className="font-bold font-mono">+{systemCurrency} {dif.toFixed(2)}</span>
                        </div>
                      );
                    } else {
                      return (
                        <div className="w-full flex items-center justify-between text-rose-800 bg-rose-50 p-2 rounded-lg border border-rose-200">
                          <span className="font-bold font-sans flex items-center gap-1.5">
                            <AlertTriangle size={16} className="text-rose-600" />
                            Faltante en Caja
                          </span>
                          <span className="font-bold font-mono">{systemCurrency} {dif.toFixed(2)}</span>
                        </div>
                      );
                    }
                  })()}
                </div>
              )}

              <div>
                <label className="block text-slate-700 font-bold mb-1">Notas de Cierre:</label>
                <textarea
                  rows={2}
                  value={cierreNotas}
                  onChange={(e) => setCierreNotas(e.target.value)}
                  placeholder="Justificaciones de faltante/sobrante, entregas a gerencia..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCierreModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Lock size={14} />
                  <span>{submitting ? 'Cerrando...' : 'Confirmar Cierre y Arqueo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: COMPROBANTE OFICIAL DE ARQUEO IMPRIMIBLE */}
      {showPrintArqueoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between shrink-0 print:hidden">
              <div className="flex items-center gap-2">
                <Printer size={18} className="text-emerald-400" />
                <h3 className="text-sm font-bold">Comprobante Oficial de Arqueo de Caja</h3>
              </div>
              <button 
                onClick={() => setShowPrintArqueoModal(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div id="print-arqueo-content" className="p-6 space-y-4 text-xs overflow-y-auto">
              <div className="text-center border-b border-slate-200 pb-3">
                <h2 className="text-base font-black text-slate-900 uppercase">Comprobante de Cierre de Caja</h2>
                <p className="text-[11px] text-slate-500 font-mono">ID: {showPrintArqueoModal.id}</p>
                <p className="text-[11px] text-slate-500">
                  Fecha de Cierre: {showPrintArqueoModal.fechaCierre ? new Date(showPrintArqueoModal.fechaCierre).toLocaleString('es-ES') : 'N/A'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-[11px]">
                <div>
                  <span className="text-slate-400 block font-bold">Cajero:</span>
                  <span className="font-bold text-slate-800">{showPrintArqueoModal.cajero}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-bold">Turno:</span>
                  <span className="font-bold text-slate-800">{showPrintArqueoModal.turno}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-bold">Apertura:</span>
                  <span className="text-slate-700 font-mono">
                    {showPrintArqueoModal.fechaApertura ? new Date(showPrintArqueoModal.fechaApertura).toLocaleTimeString('es-ES') : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block font-bold">Estado:</span>
                  <span className="font-bold text-emerald-700">{showPrintArqueoModal.estadoDiferencia}</span>
                </div>
              </div>

              {/* Desglose Contable */}
              <div className="border border-slate-200 rounded-xl overflow-hidden font-mono text-[11px]">
                <div className="bg-slate-100 px-3 py-1.5 font-bold font-sans text-slate-600 text-[10px] uppercase">
                  Balance de Movimientos del Turno
                </div>
                <div className="p-3 space-y-1">
                  <div className="flex justify-between">
                    <span>Fondo Inicial:</span>
                    <span>{systemCurrency} {Number(showPrintArqueoModal.saldoInicial || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>(+) Ventas Efectivo:</span>
                    <span>+{systemCurrency} {Number(showPrintArqueoModal.totalVentasEfectivo || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-blue-700">
                    <span>(+) Otros Ingresos:</span>
                    <span>+{systemCurrency} {Number(showPrintArqueoModal.totalOtrosIngresos || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>(-) Egresos / Gastos:</span>
                    <span>-{systemCurrency} {Number(showPrintArqueoModal.totalEgresosGastos || 0).toFixed(2)}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-300 flex justify-between font-bold text-xs text-slate-900">
                    <span>Saldo Esperado:</span>
                    <span>{systemCurrency} {Number(showPrintArqueoModal.saldoEsperado || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-black text-sm text-slate-900 pt-1">
                    <span>Efectivo Real Contado:</span>
                    <span>{systemCurrency} {Number(showPrintArqueoModal.efectivoRealContado || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold pt-1 border-t border-dashed border-slate-300">
                    <span>Diferencia:</span>
                    <span className={showPrintArqueoModal.diferencia >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {showPrintArqueoModal.diferencia >= 0 ? '+' : ''}{systemCurrency} {Number(showPrintArqueoModal.diferencia || 0).toFixed(2)} ({showPrintArqueoModal.estadoDiferencia})
                    </span>
                  </div>
                </div>
              </div>

              {showPrintArqueoModal.notas && (
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[11px] text-slate-600">
                  <span className="font-bold block text-slate-700">Observaciones:</span>
                  {showPrintArqueoModal.notas}
                </div>
              )}

              {/* Firmas */}
              <div className="pt-8 grid grid-cols-2 gap-6 text-center text-[10px]">
                <div className="border-t border-slate-400 pt-1">
                  <span className="font-bold text-slate-700 block">Firma Cajero</span>
                  <span className="text-slate-400">{showPrintArqueoModal.cajero}</span>
                </div>
                <div className="border-t border-slate-400 pt-1">
                  <span className="font-bold text-slate-700 block">Firma Supervisor</span>
                  <span className="text-slate-400">Administración</span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end gap-2 bg-slate-50 shrink-0">
              <button
                type="button"
                onClick={() => setShowPrintArqueoModal(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold cursor-pointer text-xs"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer text-xs"
              >
                <Printer size={14} />
                <span>Imprimir Arqueo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: APERTURA INICIAL DE CAJA DE LA EMPRESA (DINERO DISPONIBLE) */}
      {showAperturaEmpresaModal && (
        <div
          onClick={() => !submitting && setShowAperturaEmpresaModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield size={18} className="text-emerald-400" />
                <h3 className="text-sm font-bold">Aperturar Caja Inicial de la Empresa</h3>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowAperturaEmpresaModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAperturaEmpresaSubmit} className="p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{errorMsg}</span>
                  </div>
                  <button type="button" onClick={() => setErrorMsg(null)} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-900">
                Establece el <strong>fondo inicial de efectivo</strong> con el que la empresa inicia operaciones. Quedará registrado en el Libro de Operaciones y sincronizado de forma permanente.
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Monto de Efectivo Inicial ({systemCurrency}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={aperturaEmpMonto}
                  onChange={(e) => { setAperturaEmpMonto(e.target.value); setErrorMsg(null); }}
                  placeholder="0.00"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base font-black font-mono text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <div className="flex gap-1.5 mt-2">
                  {[5000, 10000, 25000, 50000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => { setAperturaEmpMonto(String(val)); setErrorMsg(null); }}
                      className="flex-1 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10.5px] font-bold font-mono transition cursor-pointer"
                    >
                      {systemCurrency} {val.toLocaleString('es-ES')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Fecha de Apertura *</label>
                  <input
                    type="date"
                    required
                    value={aperturaEmpFecha}
                    onChange={(e) => setAperturaEmpFecha(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Responsable *</label>
                  <input
                    type="text"
                    required
                    value={aperturaEmpResponsable}
                    onChange={(e) => setAperturaEmpResponsable(e.target.value)}
                    placeholder="Nombre del responsable"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Concepto:</label>
                <input
                  type="text"
                  required
                  value={aperturaEmpConcepto}
                  onChange={(e) => setAperturaEmpConcepto(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Observaciones / Respaldo:</label>
                <textarea
                  rows={2}
                  value={aperturaEmpNotas}
                  onChange={(e) => setAperturaEmpNotas(e.target.value)}
                  placeholder="Ej. Acta de inicio de operaciones, efectivo en caja fuerte..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowAperturaEmpresaModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} />
                  <span>{submitting ? 'Registrando...' : 'Confirmar Apertura'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: APORTE / RETIRO SEGURO EN DINERO DISPONIBLE */}
      {showDispMovModal && (
        <div
          onClick={() => !submitting && setShowDispMovModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className={`p-4 flex items-center justify-between text-white ${
              dispMovTipo === 'INGRESO' ? 'bg-emerald-700' : 'bg-rose-700'
            }`}>
              <div className="flex items-center gap-2">
                {dispMovTipo === 'INGRESO' ? <Plus size={18} /> : <Minus size={18} />}
                <h3 className="text-sm font-bold">
                  {dispMovTipo === 'INGRESO' ? 'Aporte / Inyección a Dinero Disponible' : 'Retiro / Resguardo de Dinero Disponible'}
                </h3>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowDispMovModal(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleDispMovSubmit} className="p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={15} className="text-rose-600 shrink-0" />
                    <span className="font-semibold">{errorMsg}</span>
                  </div>
                  <button type="button" onClick={() => setErrorMsg(null)} className="font-bold text-rose-700 cursor-pointer">✕</button>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between">
                <span className="font-bold text-slate-600">Dinero Disponible Actual:</span>
                <span className="font-mono font-black text-slate-900 text-sm">
                  {systemCurrency} {formatMoney(resumenEfectivo.saldoDisponible)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Monto ({systemCurrency}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={dispMovMonto}
                    onChange={(e) => { setDispMovMonto(e.target.value); setErrorMsg(null); }}
                    placeholder="0.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-black font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Fecha *</label>
                  <input
                    type="date"
                    required
                    value={dispMovFecha}
                    onChange={(e) => setDispMovFecha(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {Number(dispMovMonto) > 0 && (() => {
                const mVal = Number(dispMovMonto);
                const proyectado = dispMovTipo === 'INGRESO'
                  ? resumenEfectivo.saldoDisponible + mVal
                  : resumenEfectivo.saldoDisponible - mVal;
                const negativo = proyectado < -0.005;
                return (
                  <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between ${
                    negativo ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}>
                    <span className="font-bold">Saldo proyectado tras operación:</span>
                    <span className="font-mono font-black">{systemCurrency} {formatMoney(proyectado)}</span>
                  </div>
                );
              })()}

              <div>
                <label className="block text-slate-700 font-bold mb-1">Concepto *</label>
                <input
                  type="text"
                  required
                  value={dispMovConcepto}
                  onChange={(e) => setDispMovConcepto(e.target.value)}
                  placeholder={dispMovTipo === 'INGRESO' ? 'Ej. Aporte adicional de capital en efectivo' : 'Ej. Retiro de utilidades / Resguardo de socios'}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Observaciones:</label>
                <textarea
                  rows={2}
                  value={dispMovNotas}
                  onChange={(e) => setDispMovNotas(e.target.value)}
                  placeholder="Detalles adicionales o referencia de respaldo..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowDispMovModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || (dispMovTipo === 'EGRESO' && Number(dispMovMonto || 0) > resumenEfectivo.saldoDisponible + 0.005)}
                  className={`px-5 py-2 text-white rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                    dispMovTipo === 'INGRESO' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  <Check size={14} />
                  <span>{submitting ? 'Guardando...' : dispMovTipo === 'INGRESO' ? 'Registrar Aporte' : 'Registrar Retiro'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showConfirmCierre}
        title="Confirmar Cierre y Arqueo de Caja"
        message={`¿Está seguro de cerrar el turno de caja y generar el arqueo definitivo?\n\nEfectivo contado: ${systemCurrency} ${formatMoney(Number(cierreEfectivoContado || 0))}`}
        confirmLabel="Sí, Cerrar Turno de Caja"
        cancelLabel="Cancelar"
        variant="warning"
        onConfirm={executeCierreCaja}
        onCancel={() => setShowConfirmCierre(false)}
      />
    </div>
  );
}
