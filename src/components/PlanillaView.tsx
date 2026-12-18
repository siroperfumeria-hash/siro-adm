import React, { useState, useEffect } from 'react';
import { 
  FileSpreadsheet, Play, CheckCircle2, ShieldCheck, DollarSign, Users, 
  Clock, FileText, Palmtree, Coins, Plus, Search, Filter, XCircle, 
  AlertCircle, Calendar, UserCheck, Printer, Download, Check, Trash2, Eye, Gift, Calculator, ChevronRight, ChevronLeft, X,
  TrendingUp, FileCheck, Building2, Briefcase, RefreshCw, Send, HelpCircle, Sliders, Save, RotateCcw, Edit3, Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Planilla, Empleado, RegistroAsistencia, Liquidacion, SolicitudVacaciones, CalculoAguinaldo, DetallePlanilla } from '../types';
import { accountingEngine } from '../services/accountingEngine';
import { 
  payrollService, 
  INSS_LABORAL_TASA, 
  INSS_PATRONAL_TASA, 
  INATEC_PATRONAL_TASA, 
  PROVISION_PRESTACIONES_TASA,
  calcularIRLaboralNicaragua,
  calcularHorasExtras,
  calcularMinutosTardanza,
  formatTipoPeriodoLabel,
  getCategoriaTipoPeriodo,
  getDefaultPeriodoPorCategoria,
  normalizarPeriodoPagoEmpleado,
  TABLA_IR_LEY_822,
  type PayrollParameters,
  type TipoPeriodoPlanilla,
  type TipoPlanillaCategoria,
  type TiposPlanillaHabilitados
} from '../services/payrollService';
import { hoyLocal, r2, periodoDe } from '../utils/dateUtils';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { getOperationalBankAccounts } from '../utils/systemOptions';
import { DEFAULT_EMPLEADOS } from './PersonalView';
import { useUserPermissions } from '../hooks/useUserPermissions';

export default function PlanillaView() {
  const { can, canAny } = useUserPermissions();
  const canCalcular = can('planilla.calcular');
  const canPagar = can('planilla.pagar');
  const canExportar = canAny(['reportes.exportar', 'planilla.calcular', 'planilla.pagar']);

  // 3 GRANDES SUBMÓDULOS: ASISTENCIA | PLANILLAS | PARÁMETROS
  const [activeSubmodule, setActiveSubmodule] = useState<'asistencia' | 'planillas' | 'parametros'>('planillas');
  const [planillaSection, setPlanillaSection] = useState<'planilla' | 'retenciones' | 'aguinaldo' | 'vacaciones' | 'liquidaciones'>('planilla');

  // Parámetros de Planilla (persistentes y sincronizados con Parámetros Generales)
  const [parametros, setParametros] = useState<PayrollParameters>(() => payrollService.getParametros());
  const [paramsDraft, setParamsDraft] = useState<PayrollParameters>(() => payrollService.getParametros());
  const [paramsDirty, setParamsDirty] = useState(false);

  useEffect(() => {
    const syncFromGeneralSettings = () => {
      const fresh = payrollService.getParametros();
      setParametros(fresh);
      setParamsDraft(fresh);
      setParamsDirty(false);
    };
    window.addEventListener('erp_settings_updated', syncFromGeneralSettings);
    window.addEventListener('storage', syncFromGeneralSettings);
    return () => {
      window.removeEventListener('erp_settings_updated', syncFromGeneralSettings);
      window.removeEventListener('storage', syncFromGeneralSettings);
    };
  }, []);

  useEffect(() => {
    if (!parametros.inscritoInss && planillaSection === 'retenciones') {
      setPlanillaSection('planilla');
    }
  }, [parametros.inscritoInss, planillaSection]);

  // Shared Data States
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [loadingEmps, setLoadingEmps] = useState(false);

  // 1. Planilla State
  const [planillas, setPlanillas] = useState<Planilla[]>([]);
  const [loadingPlanilla, setLoadingPlanilla] = useState(true);
  const [processingPlanilla, setProcessingPlanilla] = useState(false);
  const [selectedPeriodo, setSelectedPeriodo] = useState<string>(() => {
    const d = new Date();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${d.getFullYear()}-${month}`;
  });
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodoPlanilla>(() => payrollService.getParametros().periodicidadDefault);
  const [errorMsgPlanilla, setErrorMsgPlanilla] = useState('');
  const [successMsgPlanilla, setSuccessMsgPlanilla] = useState('');
  const [selectedPlanilla, setSelectedPlanilla] = useState<Planilla | null>(null);
  const [searchEmp, setSearchEmp] = useState('');
  const [filterDepto, setFilterDepto] = useState('Todos');

  // Modals for Planilla
  const [showBoletaModal, setShowBoletaModal] = useState(false);
  const [boletaEmpleado, setBoletaEmpleado] = useState<DetallePlanilla & { periodo?: string } | null>(null);
  const [showBatchBoletasModal, setShowBatchBoletasModal] = useState(false);
  const [showCalcModal, setShowCalcModal] = useState(false);
  const [calcStep, setCalcStep] = useState<1 | 2>(1);
  const [calcCategoria, setCalcCategoria] = useState<TipoPlanillaCategoria>(() =>
    getCategoriaTipoPeriodo(payrollService.getParametros().periodicidadDefault)
  );
  const [selectedEmpIdsForCalc, setSelectedEmpIdsForCalc] = useState<string[]>([]);
  const [calcEmpSearch, setCalcEmpSearch] = useState('');
  const [showOtrasPlanillasEmps, setShowOtrasPlanillasEmps] = useState(false);
  const [planillaOrigenFondos, setPlanillaOrigenFondos] = useState<'CAJA' | 'BANCO'>('CAJA');
  const [planillaCuentaBancariaId, setPlanillaCuentaBancariaId] = useState<string>('');
  const [aguinaldoOrigenFondos, setAguinaldoOrigenFondos] = useState<'CAJA' | 'BANCO'>('CAJA');
  const [aguinaldoCuentaBancariaId, setAguinaldoCuentaBancariaId] = useState<string>('');

  // 2. Asistencia State
  const [asistencias, setAsistencias] = useState<RegistroAsistencia[]>([]);
  const [fechaAsistencia, setFechaAsistencia] = useState<string>(hoyLocal());
  const [asistenciaVista, setAsistenciaVista] = useState<'dia' | 'mes'>('dia');
  const [asistenciaMes, setAsistenciaMes] = useState<string>(() => hoyLocal().slice(0, 7));
  const [asistenciaSearch, setAsistenciaSearch] = useState('');
  const [showModalAsistencia, setShowModalAsistencia] = useState(false);
  const [asisForm, setAsisForm] = useState<Partial<RegistroAsistencia>>({
    empleadoId: '',
    fecha: hoyLocal(),
    horaEntrada: '08:00',
    horaSalida: '17:00',
    estado: 'Presente',
    horasExtras: 0,
    minutosTardanza: 0,
    observacion: ''
  });

  // 3. Liquidaciones State
  const [liquidaciones, setLiquidaciones] = useState<Liquidacion[]>([]);
  const [showModalLiquidacion, setShowModalLiquidacion] = useState(false);
  const bankAccounts = React.useMemo(() => getOperationalBankAccounts(), [showCalcModal, showModalLiquidacion, planillaSection]);
  const [selectedLiquidacion, setSelectedLiquidacion] = useState<Liquidacion | null>(null);
  const [showViewLiqModal, setShowViewLiqModal] = useState(false);
  const [liqForm, setLiqForm] = useState<{
    empleadoId: string;
    fechaSalida: string;
    motivoSalida: 'Renuncia Voluntaria' | 'Despido Injustificado' | 'Fin de Contrato' | 'Mutuo Acuerdo' | 'Jubilación';
    diasVacacionesPendientes: number;
    salarioPendiente: number;
    deducciones: number;
    origenFondos: 'CAJA' | 'BANCO';
    cuentaBancariaId: string;
  }>({
    empleadoId: '',
    fechaSalida: hoyLocal(),
    motivoSalida: 'Renuncia Voluntaria',
    diasVacacionesPendientes: 0,
    salarioPendiente: 0,
    deducciones: 0,
    origenFondos: 'CAJA',
    cuentaBancariaId: '',
  });

  // 4. Vacaciones State
  const [solicitudesVac, setSolicitudesVac] = useState<SolicitudVacaciones[]>([]);
  const [showModalVac, setShowModalVac] = useState(false);
  const [vacForm, setVacForm] = useState<{
    empleadoId: string;
    fechaInicio: string;
    fechaFin: string;
    fechaRetorno: string;
    observacion: string;
  }>({
    empleadoId: '',
    fechaInicio: hoyLocal(),
    fechaFin: hoyLocal(),
    fechaRetorno: hoyLocal(),
    observacion: ''
  });

  // 5. Aguinaldo State
  const [aguinaldos, setAguinaldos] = useState<CalculoAguinaldo[]>([]);
  const [selectedAnioAguinaldo, setSelectedAnioAguinaldo] = useState(String(new Date().getFullYear()));
  const [calculatingAguinaldo, setCalculatingAguinaldo] = useState(false);

  // -----------------------------------------------------------------
  // INITIAL FETCH & STORAGE SYNC
  // -----------------------------------------------------------------
  const loadLocalEmployees = () => {
    const local = localStorage.getItem('erp_personal_empleados');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasLegacy = parsed.some((e: any) => e.codigoEmpleado === 'EMP-001' || e.dni === '001-150890-0012K');
          if (!hasLegacy) {
            setEmpleados(parsed);
            return;
          }
        }
      } catch (e) {}
    }
    setEmpleados([]);
  };

  const loadLocalAsistencia = () => {
    const local = localStorage.getItem('erp_planilla_asistencia');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) setAsistencias(parsed);
      } catch (e) {}
    }
  };

  const loadLocalLiquidaciones = () => {
    const local = localStorage.getItem('erp_planilla_liquidaciones');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) setLiquidaciones(parsed);
      } catch (e) {}
    }
  };

  const loadLocalVacaciones = () => {
    const local = localStorage.getItem('erp_planilla_vacaciones');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) setSolicitudesVac(parsed);
      } catch (e) {}
    }
  };

  const loadLocalAguinaldo = () => {
    const local = localStorage.getItem('erp_planilla_aguinaldo');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) setAguinaldos(parsed);
      } catch (e) {}
    }
  };

  const fetchPlanillas = async () => {
    try {
      setLoadingPlanilla(true);
      const data = await safeFetchJson<Planilla[]>('/api/planillas');
      if (Array.isArray(data) && data.length > 0) {
        setPlanillas(data);
        setSelectedPlanilla(data[0]);
        return;
      }
      const local = localStorage.getItem('erp_planillas_list');
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setPlanillas(parsed);
            setSelectedPlanilla(parsed[0]);
          }
        } catch {}
      }
    } catch {
      // Graceful fallback
    } finally {
      setLoadingPlanilla(false);
    }
  };

  const fetchData = async () => {
    setLoadingEmps(true);
    try {
      const empData = await safeFetchJson<Empleado[]>('/api/personal');
      if (Array.isArray(empData) && empData.length > 0) {
        setEmpleados(empData);
        localStorage.setItem('erp_personal_empleados', JSON.stringify(empData));
      } else {
        loadLocalEmployees();
      }

      await fetchPlanillas();

      const asisData = await safeFetchJson<RegistroAsistencia[]>('/api/asistencia');
      if (Array.isArray(asisData) && asisData.length > 0) {
        setAsistencias(asisData);
      } else {
        loadLocalAsistencia();
      }

      const liqData = await safeFetchJson<Liquidacion[]>('/api/liquidaciones');
      if (Array.isArray(liqData) && liqData.length > 0) {
        setLiquidaciones(liqData);
      } else {
        loadLocalLiquidaciones();
      }

      const vacData = await safeFetchJson<SolicitudVacaciones[]>('/api/vacaciones');
      if (Array.isArray(vacData) && vacData.length > 0) {
        setSolicitudesVac(vacData);
      } else {
        loadLocalVacaciones();
      }

      const aguiData = await safeFetchJson<CalculoAguinaldo[]>('/api/aguinaldo');
      if (Array.isArray(aguiData) && aguiData.length > 0) {
        setAguinaldos(aguiData);
      } else {
        loadLocalAguinaldo();
      }
    } catch (e) {
      console.warn('Fallback loading planilla data:', e);
      loadLocalEmployees();
      loadLocalAsistencia();
      loadLocalLiquidaciones();
      loadLocalVacaciones();
      loadLocalAguinaldo();
    } finally {
      setLoadingEmps(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Sync to localStorage
  useEffect(() => {
    if (asistencias.length > 0) localStorage.setItem('erp_planilla_asistencia', JSON.stringify(asistencias));
  }, [asistencias]);

  useEffect(() => {
    if (liquidaciones.length > 0) localStorage.setItem('erp_planilla_liquidaciones', JSON.stringify(liquidaciones));
  }, [liquidaciones]);

  useEffect(() => {
    if (solicitudesVac.length > 0) localStorage.setItem('erp_planilla_vacaciones', JSON.stringify(solicitudesVac));
  }, [solicitudesVac]);

  useEffect(() => {
    if (aguinaldos.length > 0) localStorage.setItem('erp_planilla_aguinaldo', JSON.stringify(aguinaldos));
  }, [aguinaldos]);

  // -----------------------------------------------------------------
  // 1. PLANILLA ACTIONS
  // -----------------------------------------------------------------
  const activeEmpleadosList = React.useMemo(
    () => empleados.filter(e => e.estado === 'Activo' || !e.estado),
    [empleados]
  );

  const openCalcDrawer = () => {
    const habilitados = parametros.tiposPlanillaHabilitados || { semanal: true, quincenal: true, mensual: true };
    let initialCat = getCategoriaTipoPeriodo(parametros.periodicidadDefault);
    if (
      (initialCat === 'SEMANAL' && !habilitados.semanal) ||
      (initialCat === 'QUINCENAL' && !habilitados.quincenal) ||
      (initialCat === 'MENSUAL' && !habilitados.mensual)
    ) {
      initialCat = habilitados.mensual ? 'MENSUAL' : habilitados.quincenal ? 'QUINCENAL' : 'SEMANAL';
    }
    const initialPeriodo =
      getCategoriaTipoPeriodo(parametros.periodicidadDefault) === initialCat
        ? parametros.periodicidadDefault
        : getDefaultPeriodoPorCategoria(initialCat);

    const matchingIds = activeEmpleadosList
      .filter(e => normalizarPeriodoPagoEmpleado(e.periodoPago) === initialCat)
      .map(e => String(e.id));

    setCalcCategoria(initialCat);
    setTipoPeriodo(initialPeriodo);
    setSelectedEmpIdsForCalc(matchingIds);
    setCalcEmpSearch('');
    setShowOtrasPlanillasEmps(false);
    setCalcStep(1);
    setErrorMsgPlanilla('');
    setShowCalcModal(true);
  };

  const handleSelectCalcCategoria = (cat: TipoPlanillaCategoria) => {
    setCalcCategoria(cat);
    setTipoPeriodo(getDefaultPeriodoPorCategoria(cat));
    const matchingIds = activeEmpleadosList
      .filter(e => normalizarPeriodoPagoEmpleado(e.periodoPago) === cat)
      .map(e => String(e.id));
    setSelectedEmpIdsForCalc(matchingIds);
    setShowOtrasPlanillasEmps(false);
  };

  const toggleCalcEmployee = (empId: string) => {
    setSelectedEmpIdsForCalc(prev =>
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    );
  };

  useEffect(() => {
    if (!showCalcModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCalcModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCalcModal]);

  const handleProcesarPlanillaCompleta = async () => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para calcular o procesar nóminas.');
      return;
    }
    try {
      setProcessingPlanilla(true);
      setErrorMsgPlanilla('');
      setSuccessMsgPlanilla('');

      const selectedSet = new Set(selectedEmpIdsForCalc.map(String));
      const empsToProcess = activeEmpleadosList.filter(e => selectedSet.has(String(e.id)));
      if (empsToProcess.length === 0) {
        setErrorMsgPlanilla('Selecciona al menos un colaborador en el Paso 2 para procesar la planilla.');
        setProcessingPlanilla(false);
        return;
      }

      const selectedBank =
        planillaOrigenFondos === 'BANCO'
          ? bankAccounts.find((b) => b.id === planillaCuentaBancariaId) || bankAccounts[0]
          : undefined;

      // 1. Calcular mediante el motor normativo nicaragüense únicamente para los colaboradores elegidos
      const newPlanilla = payrollService.calcularPlanilla(
        empsToProcess,
        selectedPeriodo,
        tipoPeriodo,
        asistencias,
        {},
        {},
        {
          origenFondos: planillaOrigenFondos,
          cuentaBancariaId: selectedBank?.id,
          cuentaBancariaNombre: selectedBank?.nombre,
        }
      );

      // 2. Validar y registrar primero en el servidor de Planilla (nunca escribir en Contabilidad si falla)
      if (canPagar) {
        const fechaProceso = newPlanilla.fechaProceso
          ? (newPlanilla.fechaProceso.includes('T') ? newPlanilla.fechaProceso.split('T')[0] : newPlanilla.fechaProceso)
          : hoyLocal();
        if (!accountingEngine.isPeriodoAbierto(fechaProceso)) {
          setErrorMsgPlanilla(`No se puede registrar la planilla: El período contable ${fechaProceso.slice(0, 7)} se encuentra CERRADO.`);
          setProcessingPlanilla(false);
          return;
        }
      }

      try {
        const res = await fetch('/api/planillas/procesar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify({
            ...newPlanilla,
            empleadoIds: empsToProcess.map(e => String(e.id)),
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          setErrorMsgPlanilla(`No se puede registrar la planilla: ${errBody.error || `Error HTTP ${res.status}`}`);
          setProcessingPlanilla(false);
          return;
        }
      } catch (netErr: any) {
        if (netErr?.message && !String(netErr.message).includes('Failed to fetch')) {
          setErrorMsgPlanilla(`No se puede registrar la planilla: ${netErr.message}`);
          setProcessingPlanilla(false);
          return;
        }
      }

      // 3. Registrar en Contabilidad únicamente después de confirmar la planilla en su módulo de origen
      if (canPagar) {
        const accResult = payrollService.contabilizarPlanilla(newPlanilla);
        if (!accResult.success || !accResult.asientoId) {
          setErrorMsgPlanilla(`No se puede registrar la planilla: ${accResult.error || 'No se pudo generar movimiento contable.'}`);
          setProcessingPlanilla(false);
          return;
        }
        newPlanilla.asientoId = accResult.asientoId;
        newPlanilla.contabilizado = true;
      }

      // 4. Persistir en el estado local y localStorage únicamente tras éxito
      const updatedList = [
        newPlanilla,
        ...planillas.filter(
          p =>
            p.id !== newPlanilla.id &&
            !(
              p.periodo === newPlanilla.periodo &&
              (p.tipoPeriodo || 'MENSUAL') === (newPlanilla.tipoPeriodo || 'MENSUAL')
            )
        ),
      ];
      setPlanillas(updatedList);
      setSelectedPlanilla(newPlanilla);
      localStorage.setItem('erp_planillas_list', JSON.stringify(updatedList));

      setSuccessMsgPlanilla(
        canPagar
          ? `Planilla del período ${newPlanilla.periodo} calculada y contabilizada exitosamente.`
          : `Planilla del período ${newPlanilla.periodo} calculada en borrador (requiere aprobación de pago).`
      );
      setShowCalcModal(false);
    } catch (e: any) {
      setErrorMsgPlanilla(e.message || 'No se puede registrar la planilla.');
    } finally {
      setProcessingPlanilla(false);
    }
  };

  const handleRecontabilizarPlanilla = (pla: Planilla) => {
    if (!canPagar) {
      setErrorMsgPlanilla('No tiene permiso para aprobar y contabilizar el pago de planilla.');
      return;
    }
    try {
      setErrorMsgPlanilla('');
      const selectedBank =
        planillaOrigenFondos === 'BANCO'
          ? bankAccounts.find((b) => b.id === planillaCuentaBancariaId) || bankAccounts[0]
          : undefined;
      const plaConOrigen: Planilla = {
        ...pla,
        origenFondos: pla.origenFondos || planillaOrigenFondos,
        cuentaBancariaId: pla.cuentaBancariaId || (planillaOrigenFondos === 'BANCO' ? selectedBank?.id : undefined),
        cuentaBancariaNombre: pla.cuentaBancariaNombre || (planillaOrigenFondos === 'BANCO' ? selectedBank?.nombre : undefined),
      };
      const res = payrollService.contabilizarPlanilla(plaConOrigen);
      if (res.success && res.asientoId) {
        const updated = planillas.map(p => p.id === pla.id ? { ...plaConOrigen, asientoId: res.asientoId, contabilizado: true } : p);
        setPlanillas(updated);
        setSelectedPlanilla({ ...plaConOrigen, asientoId: res.asientoId, contabilizado: true });
        localStorage.setItem('erp_planillas_list', JSON.stringify(updated));
        setSuccessMsgPlanilla(`Nómina contabilizada con éxito en el asiento #${res.asientoId}`);
      } else {
        setErrorMsgPlanilla(res.error || 'Error al contabilizar la planilla');
      }
    } catch (err: any) {
      setErrorMsgPlanilla(err.message || 'Error al contabilizar la planilla');
    }
  };

  const handleExportExcel = () => {
    if (!canExportar) {
      setErrorMsgPlanilla('No tiene permiso para exportar nóminas.');
      return;
    }
    if (!selectedPlanilla) return;
    payrollService.exportarPlanillaExcel(selectedPlanilla);
  };

  const handleExportCSV = () => {
    if (!canExportar) {
      setErrorMsgPlanilla('No tiene permiso para exportar nóminas.');
      return;
    }
    if (!selectedPlanilla) return;
    const csvContent = payrollService.exportarPlanillaCSV(selectedPlanilla);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Planilla_${selectedPlanilla.periodo}_Nicaragua.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // -----------------------------------------------------------------
  // 2. ASISTENCIA HANDLERS
  // -----------------------------------------------------------------
  const handleAutoMarcarPresentes = async () => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para registrar asistencia.');
      return;
    }
    const activeEmps = empleados.filter(e => e.estado === 'Activo' || !e.estado);
    if (activeEmps.length === 0) {
      setErrorMsgPlanilla('No hay colaboradores activos registrados en el módulo de Personal.');
      return;
    }
    const newRecords: RegistroAsistencia[] = activeEmps.map(emp => {
      const empName = `${emp.nombres} ${emp.apellidos}`;
      return {
        id: `asis_${Date.now()}_${emp.id}`,
        empleadoId: emp.id,
        empleadoNombre: empName,
        fecha: fechaAsistencia,
        horaEntrada: parametros.horaEntradaEstandar || '08:00',
        horaSalida: parametros.horaSalidaEstandar || '17:00',
        estado: 'Presente',
        horasExtras: 0,
        minutosTardanza: 0,
        observacion: 'Jornada estándar'
      };
    });

    const filtered = asistencias.filter(a => a.fecha !== fechaAsistencia);
    const updatedList = [...filtered, ...newRecords];
    setAsistencias(updatedList);
    setSuccessMsgPlanilla(`Se marcaron ${newRecords.length} colaborador(es) como Presentes el ${fechaAsistencia}.`);

    for (const record of newRecords) {
      await fetch('/api/asistencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(record)
      }).catch(() => {});
    }
  };

  const handleOpenNewAsistencia = () => {
    setAsisForm({
      empleadoId: empleados.find(e => e.estado === 'Activo' || !e.estado)?.id || empleados[0]?.id || '',
      fecha: fechaAsistencia,
      horaEntrada: parametros.horaEntradaEstandar || '08:00',
      horaSalida: parametros.horaSalidaEstandar || '17:00',
      estado: 'Presente',
      horasExtras: 0,
      minutosTardanza: 0,
      observacion: ''
    });
    setShowModalAsistencia(true);
  };

  const handleEditAsistencia = (record: RegistroAsistencia) => {
    setAsisForm({ ...record });
    setShowModalAsistencia(true);
  };

  const handleDeleteAsistencia = (id: string) => {
    if (!canCalcular) return;
    const updated = asistencias.filter(a => a.id !== id);
    setAsistencias(updated);
    localStorage.setItem('erp_planilla_asistencia', JSON.stringify(updated));
  };

  const handleSaveAsistencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para registrar asistencia.');
      return;
    }
    if (!asisForm.empleadoId) return;

    const emp = empleados.find(e => String(e.id) === String(asisForm.empleadoId));
    const empName = emp ? `${emp.nombres} ${emp.apellidos}` : 'Empleado';

    const horaEntrada = asisForm.estado === 'Falta' ? '--:--' : (asisForm.horaEntrada || parametros.horaEntradaEstandar || '08:00');
    const horaSalida = asisForm.estado === 'Falta' ? '--:--' : (asisForm.horaSalida || parametros.horaSalidaEstandar || '17:00');
    const newRecord: RegistroAsistencia = {
      id: asisForm.id || `asis_${Date.now()}`,
      empleadoId: asisForm.empleadoId,
      empleadoNombre: empName,
      fecha: asisForm.fecha || fechaAsistencia,
      horaEntrada,
      horaSalida,
      estado: asisForm.estado || 'Presente',
      horasExtras: asisForm.estado === 'Falta' ? 0 : Number(asisForm.horasExtras || 0),
      minutosTardanza: asisForm.estado === 'Falta' ? 0 : Number(asisForm.minutosTardanza || 0),
      observacion: asisForm.observacion || ''
    };

    const updated = [newRecord, ...asistencias.filter(a => a.id !== newRecord.id)];
    setAsistencias(updated);
    localStorage.setItem('erp_planilla_asistencia', JSON.stringify(updated));
    setShowModalAsistencia(false);
    setSuccessMsgPlanilla(`Asistencia de ${empName} guardada (${newRecord.fecha}).`);

    await fetch('/api/asistencia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(newRecord)
    }).catch(() => {});
  };

  // -----------------------------------------------------------------
  // 2B. PARÁMETROS HANDLERS
  // -----------------------------------------------------------------
  const updateParamField = <K extends keyof PayrollParameters>(key: K, value: PayrollParameters[K]) => {
    setParamsDraft(prev => ({ ...prev, [key]: value }));
    setParamsDirty(true);
  };

  const toggleTipoPlanilla = (tipoKey: keyof TiposPlanillaHabilitados) => {
    setParamsDraft(prev => {
      const current = prev.tiposPlanillaHabilitados;
      const nextValue = !current[tipoKey];
      const nextTipos: TiposPlanillaHabilitados = { ...current, [tipoKey]: nextValue };
      // Mantener siempre al menos un tipo de planilla habilitado
      if (!nextTipos.semanal && !nextTipos.quincenal && !nextTipos.mensual) {
        return prev;
      }
      let nextDefault = prev.periodicidadDefault;
      const defaultCat = getCategoriaTipoPeriodo(nextDefault);
      const defaultStillEnabled =
        (defaultCat === 'SEMANAL' && nextTipos.semanal) ||
        (defaultCat === 'QUINCENAL' && nextTipos.quincenal) ||
        (defaultCat === 'MENSUAL' && nextTipos.mensual);

      if (!defaultStillEnabled) {
        if (nextTipos.mensual) nextDefault = 'MENSUAL';
        else if (nextTipos.quincenal) nextDefault = 'QUINCENA_1';
        else nextDefault = 'SEMANA_1';
      }

      return {
        ...prev,
        tiposPlanillaHabilitados: nextTipos,
        periodicidadDefault: nextDefault,
      };
    });
    setParamsDirty(true);
  };

  const selectPeriodicidadDefault = (cat: TipoPlanillaCategoria) => {
    setParamsDraft(prev => {
      const nextTipos: TiposPlanillaHabilitados = {
        ...prev.tiposPlanillaHabilitados,
        ...(cat === 'SEMANAL' ? { semanal: true } : {}),
        ...(cat === 'QUINCENAL' ? { quincenal: true } : {}),
        ...(cat === 'MENSUAL' ? { mensual: true } : {}),
      };
      return {
        ...prev,
        tiposPlanillaHabilitados: nextTipos,
        periodicidadDefault: getDefaultPeriodoPorCategoria(cat),
      };
    });
    setParamsDirty(true);
  };

  const opcionesPeriodoDisponibles = React.useMemo(() => {
    const habilitados = parametros.tiposPlanillaHabilitados || { semanal: true, quincenal: true, mensual: true };
    const list: { value: TipoPeriodoPlanilla; label: string; categoria: TipoPlanillaCategoria }[] = [];
    if (habilitados.semanal) {
      list.push(
        { value: 'SEMANA_1', label: 'Semanal — Semana 1 (Días 1 al 7 · 25% Salario)', categoria: 'SEMANAL' },
        { value: 'SEMANA_2', label: 'Semanal — Semana 2 (Días 8 al 14 · 25% Salario)', categoria: 'SEMANAL' },
        { value: 'SEMANA_3', label: 'Semanal — Semana 3 (Días 15 al 21 · 25% Salario)', categoria: 'SEMANAL' },
        { value: 'SEMANA_4', label: 'Semanal — Semana 4 (Días 22 al 30/31 · 25% Salario)', categoria: 'SEMANAL' }
      );
    }
    if (habilitados.quincenal) {
      list.push(
        { value: 'QUINCENA_1', label: 'Quincenal — 1ra Quincena (Días 1 al 15 · 50% Salario)', categoria: 'QUINCENAL' },
        { value: 'QUINCENA_2', label: 'Quincenal — 2da Quincena (Días 16 al 30/31 · 50% Salario)', categoria: 'QUINCENAL' }
      );
    }
    if (habilitados.mensual) {
      list.push({ value: 'MENSUAL', label: 'Mensual — Mes Completo (100% Salario)', categoria: 'MENSUAL' });
    }
    return list;
  }, [parametros.tiposPlanillaHabilitados]);

  useEffect(() => {
    if (opcionesPeriodoDisponibles.length > 0 && !opcionesPeriodoDisponibles.some(o => o.value === tipoPeriodo)) {
      setTipoPeriodo(
        opcionesPeriodoDisponibles.some(o => o.value === parametros.periodicidadDefault)
          ? parametros.periodicidadDefault
          : opcionesPeriodoDisponibles[0].value
      );
    }
  }, [opcionesPeriodoDisponibles, tipoPeriodo, parametros.periodicidadDefault]);

  const updateTramoIR = (idx: number, field: 'desde' | 'hasta' | 'impuestoBase' | 'porcentaje' | 'sobreExceso', rawValue: string) => {
    setParamsDraft(prev => {
      const nextTabla = prev.tablaIR.map((t, i) => {
        if (i !== idx) return t;
        if (field === 'hasta' && rawValue.trim() === '') {
          return { ...t, hasta: Infinity };
        }
        const numVal = Number(rawValue);
        if (!Number.isFinite(numVal)) return t;
        if (field === 'porcentaje') {
          return { ...t, porcentaje: Math.min(1, Math.max(0, numVal / 100)) };
        }
        return { ...t, [field]: Math.max(0, numVal) };
      });
      return { ...prev, tablaIR: nextTabla };
    });
    setParamsDirty(true);
  };

  const handleSaveParametros = () => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para modificar los parámetros de planilla.');
      return;
    }
    const saved = payrollService.saveParametros(paramsDraft);
    setParametros(saved);
    setParamsDraft(saved);
    setTipoPeriodo(saved.periodicidadDefault);
    setParamsDirty(false);
    setErrorMsgPlanilla('');
    setSuccessMsgPlanilla('Parámetros laborales y fiscales guardados. Se aplicarán en el próximo cálculo de nómina y asistencia.');
  };

  const handleResetParametros = () => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para restaurar los parámetros de planilla.');
      return;
    }
    const defaults = payrollService.resetParametros();
    setParametros(defaults);
    setParamsDraft(defaults);
    setTipoPeriodo(defaults.periodicidadDefault);
    setParamsDirty(false);
    setErrorMsgPlanilla('');
    setSuccessMsgPlanilla('Parámetros restaurados a los valores legales vigentes de Nicaragua (Ley 822 y Decreto 06-2019).');
  };

  // -----------------------------------------------------------------
  // 3. LIQUIDACIONES HANDLERS
  // -----------------------------------------------------------------
  const calculateLiquidacionPreview = () => {
    if (!liqForm.empleadoId) return null;
    const emp = empleados.find(e => String(e.id) === String(liqForm.empleadoId));
    if (!emp) return null;

    return payrollService.calcularLiquidacion(
      emp,
      liqForm.fechaSalida,
      liqForm.motivoSalida,
      liqForm.diasVacacionesPendientes,
      liqForm.salarioPendiente,
      liqForm.deducciones
    );
  };

  const handleSaveLiquidacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para calcular o generar liquidaciones.');
      return;
    }
    const calc = calculateLiquidacionPreview();
    if (!calc) return;

    setErrorMsgPlanilla('');
    setSuccessMsgPlanilla('');

    const selectedBank =
      liqForm.origenFondos === 'BANCO'
        ? bankAccounts.find((b) => b.id === liqForm.cuentaBancariaId) || bankAccounts[0]
        : undefined;

    const fechaLiq = calc.fechaSalida || hoyLocal();
    if (!accountingEngine.isPeriodoAbierto(fechaLiq)) {
      setErrorMsgPlanilla(`No se puede registrar la liquidación: El período contable ${fechaLiq.slice(0, 7)} se encuentra CERRADO.`);
      return;
    }

    const baseCalcToSave = {
      ...calc,
      origenFondos: liqForm.origenFondos,
      cuentaBancariaId: selectedBank?.id,
      cuentaBancariaNombre: selectedBank?.nombre,
    } as Liquidacion;

    // 1. Validar y guardar primero en el servidor de Liquidaciones (nunca escribir en Contabilidad si falla)
    try {
      const res = await fetch('/api/liquidaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(baseCalcToSave)
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setErrorMsgPlanilla(`No se puede registrar la liquidación: ${errBody.error || `Error HTTP ${res.status}`}`);
        return;
      }
    } catch (netErr: any) {
      if (netErr?.message && !String(netErr.message).includes('Failed to fetch')) {
        setErrorMsgPlanilla(`No se puede registrar la liquidación: ${netErr.message}`);
        return;
      }
    }

    // 2. Registrar en Contabilidad solo tras confirmar la liquidación en su módulo de origen
    let movLiq: { id: string; numeroAsiento: string } | null = null;
    try {
      if (Number(calc.montoNeto || 0) > 0) {
        movLiq = accountingEngine.autoAccountLiquidacion({
          id: calc.id,
          empleadoNombre: calc.empleadoNombre,
          montoNeto: Number(calc.montoNeto || 0),
          fecha: fechaLiq,
          origenFondos: liqForm.origenFondos,
          cuentaBancariaId: selectedBank?.id,
          cuentaBancariaNombre: selectedBank?.nombre,
        });
      }
    } catch (err: any) {
      setErrorMsgPlanilla(`No se puede registrar la liquidación: ${err?.message || 'Saldo insuficiente o período cerrado.'}`);
      return;
    }

    const calcToSave = {
      ...baseCalcToSave,
      asientoId: movLiq?.numeroAsiento || movLiq?.id,
    } as Liquidacion;

    const updated = [calcToSave, ...liquidaciones];
    setLiquidaciones(updated);
    localStorage.setItem('erp_planilla_liquidaciones', JSON.stringify(updated));
    setShowModalLiquidacion(false);
    setSuccessMsgPlanilla(
      movLiq
        ? `Liquidación de ${calc.empleadoNombre} registrada y contabilizada (${movLiq.numeroAsiento}).`
        : `Liquidación de ${calc.empleadoNombre} registrada.`
    );

    // Actualizar estado del colaborador a Inactivo
    const updatedEmps = empleados.map(emp => String(emp.id) === String(calc.empleadoId) ? { ...emp, estado: 'Inactivo' } : emp);
    setEmpleados(updatedEmps);
    localStorage.setItem('erp_personal_empleados', JSON.stringify(updatedEmps));
  };

  // -----------------------------------------------------------------
  // 4. VACACIONES HANDLERS
  // -----------------------------------------------------------------
  const handleSaveVacaciones = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para gestionar vacaciones.');
      return;
    }
    if (!vacForm.empleadoId) return;

    const emp = empleados.find(e => String(e.id) === String(vacForm.empleadoId));
    if (!emp) return;

    const start = new Date(vacForm.fechaInicio);
    const end = new Date(vacForm.fechaFin);
    const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 3600 * 24)) + 1);

    const newVac: SolicitudVacaciones = {
      id: `vac_${Date.now()}`,
      empleadoId: emp.id,
      empleadoNombre: `${emp.nombres} ${emp.apellidos}`,
      diasSolicitados: diffDays,
      fechaInicio: vacForm.fechaInicio,
      fechaFin: vacForm.fechaFin,
      fechaRetorno: vacForm.fechaRetorno,
      estado: 'Aprobado',
      observacion: vacForm.observacion || 'Vacaciones de ley autorizadas',
      fechaSolicitud: hoyLocal()
    };

    const updated = [newVac, ...solicitudesVac];
    setSolicitudesVac(updated);
    setShowModalVac(false);

    await fetch('/api/vacaciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(newVac)
    }).catch(() => {});
  };

  const handleUpdateVacEstado = async (id: string, nuevoEstado: 'Aprobado' | 'Rechazado' | 'Gozado') => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para actualizar solicitudes de vacaciones.');
      return;
    }
    const updated = solicitudesVac.map(v => v.id === id ? { ...v, estado: nuevoEstado } : v);
    setSolicitudesVac(updated);

    await fetch(`/api/vacaciones/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ estado: nuevoEstado })
    }).catch(() => {});
  };

  // -----------------------------------------------------------------
  // 5. AGUINALDO HANDLERS
  // -----------------------------------------------------------------
  const handleCalcularAguinaldoAnual = async () => {
    if (!canCalcular) {
      setErrorMsgPlanilla('No tiene permiso para calcular aguinaldo.');
      return;
    }
    setCalculatingAguinaldo(true);
    const resultList = payrollService.calcularAguinaldoAnual(empleados, selectedAnioAguinaldo);
    setAguinaldos(resultList);
    setCalculatingAguinaldo(false);

    for (const item of resultList) {
      await fetch('/api/aguinaldo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(item)
      }).catch(() => {});
    }
  };

  const handleMarcarAguinaldoPagado = async (id: string) => {
    if (!canPagar) {
      setErrorMsgPlanilla('No tiene permiso para marcar aguinaldos como pagados.');
      return;
    }
    const target = aguinaldos.find((a) => a.id === id);
    if (!target || target.estado === 'Pagado') return;

    setErrorMsgPlanilla('');
    setSuccessMsgPlanilla('');

    const selectedBank =
      aguinaldoOrigenFondos === 'BANCO'
        ? bankAccounts.find((b) => b.id === aguinaldoCuentaBancariaId) || bankAccounts[0]
        : undefined;

    try {
      const fechaPago = hoyLocal();
      if (!accountingEngine.isPeriodoAbierto(fechaPago)) {
        setErrorMsgPlanilla(`No se puede pagar el aguinaldo: El período contable ${fechaPago.slice(0, 7)} se encuentra CERRADO.`);
        return;
      }

      const paidPayload = {
        ...target,
        estado: 'Pagado' as const,
        fechaPago,
        origenFondos: aguinaldoOrigenFondos,
        cuentaBancariaId: selectedBank?.id,
        cuentaBancariaNombre: selectedBank?.nombre,
      };

      // 1. Validar y guardar primero el pago de aguinaldo en el servidor (nunca escribir en Contabilidad si falla)
      try {
        const res = await fetch('/api/aguinaldo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify(paidPayload),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          setErrorMsgPlanilla(`No se puede pagar el aguinaldo: ${errBody.error || `Error HTTP ${res.status}`}`);
          return;
        }
      } catch (netErr: any) {
        if (netErr?.message && !String(netErr.message).includes('Failed to fetch')) {
          setErrorMsgPlanilla(`No se puede pagar el aguinaldo: ${netErr.message}`);
          return;
        }
      }

      // 2. Registrar en Contabilidad solo tras confirmar el pago en su módulo de origen
      const mov = accountingEngine.autoAccountAguinaldo({
        id: target.id,
        empleadoNombre: target.empleadoNombre,
        periodoAnio: target.periodoAnio,
        montoAguinaldo: Number(target.montoAguinaldo || 0),
        fecha: fechaPago,
        origenFondos: aguinaldoOrigenFondos,
        cuentaBancariaId: selectedBank?.id,
        cuentaBancariaNombre: selectedBank?.nombre,
      });

      const updated = aguinaldos.map((a) =>
        a.id === id
          ? {
              ...paidPayload,
              asientoId: mov?.numeroAsiento || mov?.id,
            }
          : a
      );
      setAguinaldos(updated);
      localStorage.setItem('erp_planilla_aguinaldo', JSON.stringify(updated));
      setSuccessMsgPlanilla(
        `Aguinaldo de ${target.empleadoNombre} pagado desde ${aguinaldoOrigenFondos === 'BANCO' ? (selectedBank?.nombre || 'Banco') : 'Caja General'}${mov ? ` (${mov.numeroAsiento})` : ''}.`
      );
    } catch (err: any) {
      setErrorMsgPlanilla(`No se puede pagar el aguinaldo: ${err?.message || 'Saldo insuficiente o período cerrado.'}`);
    }
  };

  // Departamentos únicos para filtros
  const deptosList = ['Todos', ...Array.from(new Set(empleados.map(e => e.departamento).filter(Boolean)))];

  // Detalles filtrados de la planilla seleccionada
  const filteredDetalles = (selectedPlanilla?.detalles || []).filter(det => {
    const matchesSearch = det.empleadoNombre.toLowerCase().includes(searchEmp.toLowerCase()) ||
                          (det.cedula && det.cedula.toLowerCase().includes(searchEmp.toLowerCase())) ||
                          (det.cargo && det.cargo.toLowerCase().includes(searchEmp.toLowerCase()));
    const matchesDepto = filterDepto === 'Todos' || det.departamento === filterDepto;
    return matchesSearch && matchesDepto;
  });

  return (
    <div className="space-y-2.5">
      {/* HEADER PRINCIPAL COMPACTO Y NAVEGACIÓN DE SUBMÓDULOS */}
      <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h1 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-1.5 whitespace-nowrap">
              <FileSpreadsheet className="text-emerald-600 w-4.5 h-4.5 shrink-0" />
              Planilla y Nómina
            </h1>

            {/* 3 SUBMÓDULOS COMPACTOS: ASISTENCIA | PLANILLAS | PARÁMETROS */}
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/70">
              <button
                type="button"
                onClick={() => setActiveSubmodule('asistencia')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeSubmodule === 'asistencia'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <Clock size={13} />
                <span>Asistencia</span>
                <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${
                  activeSubmodule === 'asistencia' ? 'bg-white/15 text-emerald-300' : 'bg-slate-200/80 text-slate-500'
                }`}>
                  {asistencias.filter(a => a.fecha === fechaAsistencia).length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubmodule('planillas')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeSubmodule === 'planillas'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <FileSpreadsheet size={13} />
                <span>Planillas</span>
                <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${
                  activeSubmodule === 'planillas' ? 'bg-white/15 text-emerald-300' : 'bg-slate-200/80 text-slate-500'
                }`}>
                  {planillas.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubmodule('parametros')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeSubmodule === 'parametros'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <Sliders size={13} />
                <span>Parámetros</span>
                <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${
                  activeSubmodule === 'parametros'
                    ? (paramsDirty ? 'bg-amber-400/20 text-amber-300' : 'bg-white/15 text-slate-200')
                    : (paramsDirty ? 'bg-amber-100 text-amber-700' : 'bg-slate-200/80 text-slate-500')
                }`}>
                  {paramsDirty ? 'Sin guardar' : (parametros.inscritoInss ? 'INSS' : 'Sin INSS')}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSubmodule !== 'planillas' && (
              <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-slate-500 pr-1">
                <span>Nicaragua (C$)</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${parametros.inscritoInss ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {parametros.inscritoInss ? 'Inscrito INSS' : 'No inscrito en INSS'}
                </span>
              </div>
            )}

            {canCalcular && (
              <>
                {activeSubmodule === 'asistencia' && (
                  <button
                    onClick={handleOpenNewAsistencia}
                    className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Registrar Asistencia
                  </button>
                )}
                {activeSubmodule === 'planillas' && (
                  <button
                    onClick={openCalcDrawer}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    Procesar Nueva Nómina
                  </button>
                )}
                {activeSubmodule === 'parametros' && (
                  <button
                    onClick={handleSaveParametros}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {paramsDirty ? 'Guardar Cambios' : 'Guardar Parámetros'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* NOTIFICACIONES DE ESTADO */}
        {errorMsgPlanilla && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs px-3 py-2 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-rose-600 shrink-0" />
              <span>{errorMsgPlanilla}</span>
            </div>
            <button onClick={() => setErrorMsgPlanilla('')} className="text-rose-600 hover:text-rose-900 font-bold cursor-pointer">✕</button>
          </div>
        )}

        {successMsgPlanilla && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-3 py-2 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              <span>{successMsgPlanilla}</span>
            </div>
            <button onClick={() => setSuccessMsgPlanilla('')} className="text-emerald-600 hover:text-emerald-900 font-bold cursor-pointer">✕</button>
          </div>
        )}

        {/* NAVEGACIÓN SECUNDARIA INTERNA DE PLANILLAS + RÉGIMEN INLINE */}
        {activeSubmodule === 'planillas' && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {[
                { id: 'planilla' as const, label: 'Nómina del Período', icon: FileSpreadsheet },
                ...(parametros.inscritoInss
                  ? [{ id: 'retenciones' as const, label: 'Cédula DGI e INSS', icon: ShieldCheck }]
                  : []),
                { id: 'aguinaldo' as const, label: 'Aguinaldo (13° Mes)', icon: Coins },
                { id: 'vacaciones' as const, label: 'Vacaciones', icon: Palmtree },
                { id: 'liquidaciones' as const, label: 'Liquidaciones y Finiquitos', icon: FileText },
              ].map(tab => {
                const Icon = tab.icon;
                const isActive = planillaSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPlanillaSection(tab.id)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-500">
              <span>Nicaragua (C$)</span>
              <span aria-hidden="true">·</span>
              {parametros.inscritoInss ? (
                <>
                  <span className="font-semibold text-emerald-700">INSS Activo</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Lab {parametros.inssLaboralPct}% · Pat {parametros.inssPatronalMenor50Pct}% · INATEC {parametros.inatecPatronalPct}% · IR</span>
                </>
              ) : (
                <span className="font-semibold text-amber-700">No inscrito en INSS (Planilla directa)</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SUBMÓDULO 2 (PLANILLAS) → VISTA 1: NÓMINA DEL PERÍODO */}
      {/* ========================================================================= */}
      {activeSubmodule === 'planillas' && planillaSection === 'planilla' && (
        <div className="space-y-2.5">
          {/* KPI CARDS COMPACTAS */}
          {parametros.inscritoInss ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Bruto devengado</span>
                </div>
                <span className="text-sm font-black text-slate-900 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.totalRemuneraciones || selectedPlanilla?.totalBruto || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight block">Salarios, extras y bonos</span>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 block">
                  INSS laboral ({parametros.inssLaboralPct}%)
                </span>
                <span className="text-sm font-black text-rose-700 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.totalInssLaboral ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight block">Retención colaborador</span>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 block">IR salarial DGI</span>
                <span className="text-sm font-black text-indigo-700 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.totalRetencionIR ?? selectedPlanilla?.retencionIR ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight block">Ley 822 Art. 23</span>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-700 block">Aportes patronales</span>
                <span className="text-sm font-black text-amber-800 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.totalAportes ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight block">
                  INSS {parametros.inssPatronalMenor50Pct}% · INATEC {parametros.inatecPatronalPct}%
                </span>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 block">
                  Provisiones ({parametros.calcularProvisiones ? r2(parametros.provisionAguinaldoPct + parametros.provisionVacacionesPct + parametros.provisionIndemnizacionPct) : 0}%)
                </span>
                <span className="text-sm font-black text-slate-900 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.totalProvisiones ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-slate-400 leading-tight block">
                  {parametros.calcularProvisiones ? 'Aguinaldo · Vac · Indem' : 'Desactivadas'}
                </span>
              </div>

              <div className="px-3 py-2 bg-emerald-50/70 rounded-xl border border-emerald-200">
                <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800 block">Neto a desembolsar</span>
                <span className="text-sm font-black text-emerald-900 mt-0.5 block font-mono tabular-nums leading-tight">
                  C$ {Number(selectedPlanilla?.netoPagar || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-emerald-700 leading-tight block">A liquidar al personal</span>
              </div>
            </div>
          ) : (
            <div className={`grid grid-cols-1 ${parametros.calcularProvisiones ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'} gap-2`}>
              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block">Bruto devengado</span>
                  <span className="text-[10px] text-slate-400 block">Salarios y bonificaciones</span>
                </div>
                <span className="text-base font-black text-slate-900 font-mono tabular-nums">
                  C$ {Number(selectedPlanilla?.totalRemuneraciones || selectedPlanilla?.totalBruto || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 block">Deducciones</span>
                  <span className="text-[10px] text-slate-400 block">Ausencias, tardanzas u otras</span>
                </div>
                <span className="text-base font-black text-rose-700 font-mono tabular-nums">
                  C$ {Number(selectedPlanilla?.totalDeducciones ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {parametros.calcularProvisiones && (
                <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 block">
                      Provisiones ({r2(parametros.provisionAguinaldoPct + parametros.provisionVacacionesPct + parametros.provisionIndemnizacionPct)}%)
                    </span>
                    <span className="text-[10px] text-slate-400 block">Aguinaldo · Vac · Indem</span>
                  </div>
                  <span className="text-base font-black text-slate-900 font-mono tabular-nums">
                    C$ {Number(selectedPlanilla?.totalProvisiones ?? 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}

              <div className="px-3 py-2 bg-emerald-50/70 rounded-xl border border-emerald-200 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800 block">Neto a desembolsar</span>
                  <span className="text-[10px] text-emerald-700 block">A liquidar al personal</span>
                </div>
                <span className="text-base font-black text-emerald-900 font-mono tabular-nums">
                  C$ {Number(selectedPlanilla?.netoPagar || 0).toLocaleString('es-NI', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          )}

          {/* CUERPO PRINCIPAL: LISTADO Y DETALLES MAXIMIZADOS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
            
            {/* Columna Izquierda: Historial de Planillas */}
            <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200/80 p-3 shadow-xs flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2 shrink-0">
                <h2 className="font-bold text-slate-900 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  Nóminas Registradas
                </h2>
                <span className="text-[11px] font-bold text-slate-400">({planillas.length})</span>
              </div>

              <div className="space-y-1.5 max-h-[42dvh] lg:max-h-[calc(100vh-250px)] min-h-[180px] lg:min-h-[380px] overflow-y-auto pr-0.5 flex-1">
                {loadingPlanilla ? (
                  <div className="text-center py-8 text-xs text-slate-400">Cargando nóminas...</div>
                ) : planillas.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">No hay nóminas procesadas.</div>
                ) : (
                  planillas.map((p) => {
                    const isSelected = selectedPlanilla?.id === p.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedPlanilla(p)}
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/50 shadow-2xs'
                            : 'border-slate-200/90 hover:border-slate-300 bg-slate-50/40'
                        }`}
                      >
                        <div className="flex justify-between items-start gap-1">
                          <div>
                            <span className="font-extrabold text-slate-900 text-xs">Período {p.periodo}</span>
                            <span className="text-[10px] text-slate-500 block leading-tight">
                              {formatTipoPeriodoLabel(p.tipoPeriodo)}
                            </span>
                          </div>
                          <span className={`px-1.5 py-0.5 text-[9px] font-extrabold uppercase rounded ${
                            p.asientoId ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {p.asientoId ? 'Contabilizado' : 'Borrador'}
                          </span>
                        </div>

                        <div className="mt-2 pt-1.5 border-t border-slate-200/60 grid grid-cols-2 gap-1 text-[11px]">
                          <div>
                            <span className="text-slate-400 text-[9px] uppercase block leading-none">Total Bruto</span>
                            <span className="font-mono font-bold text-slate-700">
                              C$ {Number(p.totalRemuneraciones || p.totalBruto || 0).toFixed(2)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[9px] uppercase block leading-none">Neto Pagar</span>
                            <span className="font-mono font-bold text-emerald-700">
                              C$ {Number(p.netoPagar || 0).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Columna Derecha: Detalle de la Planilla Seleccionada */}
            <div className="lg:col-span-9 bg-white rounded-xl border border-slate-200/80 p-3 shadow-xs flex flex-col space-y-2.5">
              {selectedPlanilla ? (
                <>
                  {/* Barra Superior + Filtros Integrados */}
                  <div className="flex flex-col gap-2 border-b border-slate-100 pb-2 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h3 className="font-black text-slate-900 text-sm">
                          Planilla — Período {selectedPlanilla.periodo}
                        </h3>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {selectedPlanilla.asientoId ? `Asiento: ${selectedPlanilla.asientoId}` : 'Sin Asiento'}
                        </span>
                        <span className="text-[11px] text-slate-500 hidden sm:inline">
                          {formatTipoPeriodoLabel(selectedPlanilla.tipoPeriodo)} · {new Date(selectedPlanilla.fechaProceso).toLocaleDateString('es-NI')} · {selectedPlanilla.detalles?.length || 0} colab.
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!selectedPlanilla.asientoId && canPagar && (
                          <button
                            onClick={() => handleRecontabilizarPlanilla(selectedPlanilla)}
                            className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            <Send size={12} /> Contabilizar
                          </button>
                        )}

                        {canExportar && (
                          <>
                            <button
                              onClick={handleExportExcel}
                              className="flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                              title="Descargar libro Excel multi-hoja con DGI, INSS y Banco"
                            >
                              <FileSpreadsheet size={12} /> Excel
                            </button>

                            <button
                              onClick={handleExportCSV}
                              className="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                              title="Exportar CSV compatible"
                            >
                              <Download size={12} /> CSV
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => setShowBatchBoletasModal(true)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                          title="Imprimir boletas masivas para todo el personal"
                        >
                          <Printer size={12} /> Boletas
                        </button>
                      </div>
                    </div>

                    {/* Filtros compactos */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-2 text-slate-400" size={13} />
                        <input
                          type="text"
                          value={searchEmp}
                          onChange={(e) => setSearchEmp(e.target.value)}
                          placeholder="Buscar por colaborador, cédula o cargo..."
                          className="w-full pl-8 pr-3 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-emerald-500"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Depto:</span>
                        <select
                          value={filterDepto}
                          onChange={(e) => setFilterDepto(e.target.value)}
                          className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:outline-none focus:bg-white"
                        >
                          {deptosList.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Tabla de Detalle de Nómina con espacio ampliado */}
                  <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-305px)] min-h-[240px] md:min-h-[340px] border border-slate-200 rounded-xl flex-1">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-600 font-extrabold uppercase tracking-wider text-[10px]">
                        <tr>
                          <th className="py-2 px-3">Colaborador</th>
                          <th className="py-2 px-3">Cargo / Depto</th>
                          <th className="py-2 px-3 text-right">Salario Base</th>
                          <th className="py-2 px-3 text-right">H. Extras / Bonos</th>
                          <th className="py-2 px-3 text-right">Bruto Devengado</th>
                          {parametros.inscritoInss ? (
                            <>
                              <th className="py-2 px-3 text-right text-rose-700">
                                INSS Lab. ({parametros.inssLaboralPct}%)
                              </th>
                              <th className="py-2 px-3 text-right text-indigo-700">
                                IR DGI (Art 23)
                              </th>
                            </>
                          ) : (
                            <th className="py-2 px-3 text-right text-rose-700">
                              Deducciones
                            </th>
                          )}
                          <th className="py-2 px-3 text-right font-black text-emerald-800">Neto a Recibir</th>
                          <th className="py-2 px-3 text-center">Boleta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredDetalles.length === 0 ? (
                          <tr>
                            <td colSpan={parametros.inscritoInss ? 9 : 8} className="text-center py-8 text-slate-400">
                              No se encontraron registros de colaboradores con los filtros indicados.
                            </td>
                          </tr>
                        ) : (
                          filteredDetalles.map((det) => (
                            <tr key={det.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2 px-3">
                                <span className="font-bold text-slate-900 block leading-tight">{det.empleadoNombre}</span>
                                <span className="text-[10px] text-slate-500 font-mono">{det.cedula || '---'}</span>
                              </td>
                              <td className="py-2 px-3">
                                <span className="text-slate-800 block leading-tight">{det.cargo || 'General'}</span>
                                <span className="text-[10px] text-slate-400 block">{det.departamento || 'General'}</span>
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-700 font-bold">
                                C$ {Number(det.salarioBase || 0).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-emerald-600">
                                {Number(det.montoHorasExtras || 0) + Number(det.bonificaciones || 0) > 0 ? (
                                  `+ C$ ${(Number(det.montoHorasExtras || 0) + Number(det.bonificaciones || 0)).toFixed(2)}`
                                ) : (
                                  <span className="text-slate-400">0.00</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-900 font-extrabold">
                                C$ {Number(det.totalDevengado || det.salarioBase || 0).toFixed(2)}
                              </td>
                              {parametros.inscritoInss ? (
                                <>
                                  <td className="py-2 px-3 text-right font-mono text-rose-600 font-bold">
                                    - C$ {Number(det.inssLaboral || 0).toFixed(2)}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono text-indigo-600 font-bold">
                                    {Number(det.impuestoRenta || 0) > 0 ? (
                                      `- C$ ${Number(det.impuestoRenta || 0).toFixed(2)}`
                                    ) : (
                                      <span className="text-slate-400 text-[10px]">Exento</span>
                                    )}
                                  </td>
                                </>
                              ) : (
                                <td className="py-2 px-3 text-right font-mono text-rose-600 font-bold">
                                  {Number(det.otrasDeducciones || 0) > 0 ? (
                                    `- C$ ${Number(det.otrasDeducciones || 0).toFixed(2)}`
                                  ) : (
                                    <span className="text-slate-400">0.00</span>
                                  )}
                                </td>
                              )}
                              <td className="py-2 px-3 text-right font-mono font-black text-emerald-700 bg-emerald-50/40">
                                C$ {Number(det.neto || 0).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <button
                                  onClick={() => {
                                    setBoletaEmpleado({ ...det, periodo: selectedPlanilla.periodo });
                                    setShowBoletaModal(true);
                                  }}
                                  className="p-1 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                                  title="Ver e Imprimir Boleta de Pago"
                                >
                                  <Printer size={14} />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {filteredDetalles.length > 0 && (
                        <tfoot className="sticky bottom-0 z-10 bg-slate-50 border-t-2 border-slate-200 font-black text-[11px]">
                          <tr>
                            <td colSpan={2} className="py-2 px-3 text-slate-800 uppercase">Totales del Período:</td>
                            <td className="py-2 px-3 text-right font-mono text-slate-800">
                              C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.salarioBase || 0), 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-700">
                              + C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.montoHorasExtras || 0) + Number(d.bonificaciones || 0), 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-900">
                              C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.totalDevengado || d.salarioBase || 0), 0).toFixed(2)}
                            </td>
                            {parametros.inscritoInss ? (
                              <>
                                <td className="py-2 px-3 text-right font-mono text-rose-700">
                                  - C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.inssLaboral || 0), 0).toFixed(2)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-indigo-700">
                                  - C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.impuestoRenta || 0), 0).toFixed(2)}
                                </td>
                              </>
                            ) : (
                              <td className="py-2 px-3 text-right font-mono text-rose-700">
                                - C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.otrasDeducciones || 0), 0).toFixed(2)}
                              </td>
                            )}
                            <td className="py-2 px-3 text-right font-mono text-emerald-800 bg-emerald-100/50">
                              C$ {filteredDetalles.reduce((acc, d) => acc + Number(d.neto || 0), 0).toFixed(2)}
                            </td>
                            <td></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </>
              ) : (
                <div className="text-center py-20 text-slate-400 flex-1 flex flex-col items-center justify-center">
                  <FileSpreadsheet className="w-10 h-10 text-slate-300 mb-2" />
                  <p className="font-bold text-slate-600 text-sm">No hay nómina seleccionada</p>
                  <p className="text-xs">Seleccione una nómina del historial o procese un nuevo período.</p>
                </div>
              )}
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 2 (PLANILLAS) → VISTA 2: CÉDULA FISCAL DGI E INSS */}
      {/* ========================================================================= */}
      {parametros.inscritoInss && activeSubmodule === 'planillas' && planillaSection === 'retenciones' && (
        <div className="space-y-6">
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="text-indigo-600" size={20} />
                  Cédula Fiscal de Retenciones Salariales y Seguridad Social
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Resumen consolidado para la declaración mensual ante la Dirección General de Ingresos (DGI) y factura del INSS.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-600">Período:</span>
                <input
                  type="month"
                  value={selectedPeriodo}
                  onChange={(e) => setSelectedPeriodo(e.target.value)}
                  className="px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-slate-50 focus:outline-none"
                />
              </div>
            </div>

            {/* TABLA DE TRAMOS DE LA LEY 822 */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Tabla Progresiva Anual — Ley 822 de Concertación Tributaria (Art. 23)
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSubmodule('parametros')}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  Editar en Parámetros →
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
                {parametros.tablaIR.map((t, idx) => (
                  <div key={idx} className="bg-white p-2.5 rounded-lg border border-slate-200">
                    <span className="font-bold text-slate-900 block">Tramo {idx + 1}</span>
                    <span className="text-slate-500 block text-[10px] font-mono tabular-nums mt-0.5">
                      {t.hasta === Infinity ? `Desde C$ ${t.desde.toLocaleString()}` : `C$ ${t.desde.toLocaleString()} – C$ ${t.hasta.toLocaleString()}`}
                    </span>
                    <span className="font-semibold text-indigo-700 block mt-1 font-mono tabular-nums">
                      {r2(t.porcentaje * 100)}% {t.impuestoBase > 0 ? `+ C$ ${t.impuestoBase.toLocaleString()}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* RESUMEN DE RETENCIONES Y APORTES */}
            {selectedPlanilla ? (
              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Card 1: DGI Retención IR */}
                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-indigo-900 block">
                      1. Declaración DGI (Retenciones Salarios)
                    </span>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Base Gravable Devengada:</span>
                        <span className="font-mono tabular-nums font-bold">C$ {Number(selectedPlanilla.totalRemuneraciones || selectedPlanilla.totalBruto || 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Deducción INSS Laboral ({parametros.inssLaboralPct}%):</span>
                        <span className="font-mono tabular-nums font-bold">- C$ {Number(selectedPlanilla.totalInssLaboral || 0).toFixed(2)}</span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex justify-between font-bold text-indigo-950 text-sm">
                        <span>Total Retención IR a Enterar:</span>
                        <span className="font-mono tabular-nums text-indigo-700">C$ {Number(selectedPlanilla.totalRetencionIR || selectedPlanilla.retencionIR || 0).toFixed(2)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card 2: Factura INSS */}
                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-emerald-900 block">
                      2. Factura de Cotización INSS ({r2(parametros.inssLaboralPct + parametros.inssPatronalMenor50Pct)}%)
                    </span>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Aporte Laboral Retenido ({parametros.inssLaboralPct}%):</span>
                        <span className="font-mono tabular-nums font-bold">C$ {Number(selectedPlanilla.totalInssLaboral || 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Aporte Patronal Empresa ({parametros.inssPatronalMenor50Pct}%):</span>
                        <span className="font-mono tabular-nums font-bold">C$ {Number(selectedPlanilla.totalInssPatronal || (Number(selectedPlanilla.totalRemuneraciones || 0) * (parametros.inssPatronalMenor50Pct / 100))).toFixed(2)}</span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex justify-between font-bold text-emerald-950 text-sm">
                        <span>Total a Pagar en Banco / INSS:</span>
                        <span className="font-mono tabular-nums text-emerald-700">
                          C$ {(Number(selectedPlanilla.totalInssLaboral || 0) + Number(selectedPlanilla.totalInssPatronal || (Number(selectedPlanilla.totalRemuneraciones || 0) * (parametros.inssPatronalMenor50Pct / 100)))).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Factura INATEC */}
                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-amber-900 block">
                      3. Aporte Técnico INATEC ({parametros.inatecPatronalPct}%)
                    </span>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Base Total de Salarios:</span>
                        <span className="font-mono tabular-nums font-bold">C$ {Number(selectedPlanilla.totalRemuneraciones || selectedPlanilla.totalBruto || 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Tasa de Contribución:</span>
                        <span className="font-mono tabular-nums font-bold">{parametros.inatecPatronalPct.toFixed(2)}%</span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex justify-between font-bold text-amber-950 text-sm">
                        <span>Total Aporte INATEC a Pagar:</span>
                        <span className="font-mono tabular-nums text-amber-700">
                          C$ {Number(selectedPlanilla.totalInatec || (Number(selectedPlanilla.totalRemuneraciones || 0) * (parametros.inatecPatronalPct / 100))).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-10 text-slate-400 text-xs">
                Procese o seleccione una nómina en Nómina del Período para ver el desglose fiscal.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 1: ASISTENCIA, TARDANZAS Y HORAS EXTRAS */}
      {/* ========================================================================= */}
      {activeSubmodule === 'asistencia' && (() => {
        const activeEmps = empleados.filter(e => e.estado === 'Activo' || !e.estado);
        const filteredAsistencia = asistencias.filter(a => {
          const matchesDate = asistenciaVista === 'dia'
            ? a.fecha === fechaAsistencia
            : String(a.fecha || '').startsWith(asistenciaMes);
          if (!matchesDate) return false;
          if (asistenciaSearch.trim()) {
            const q = asistenciaSearch.trim().toLowerCase();
            return String(a.empleadoNombre || '').toLowerCase().includes(q)
              || String(a.observacion || '').toLowerCase().includes(q)
              || String(a.estado || '').toLowerCase().includes(q);
          }
          return true;
        });

        const totalPresentes = filteredAsistencia.filter(a => a.estado === 'Presente' || a.estado === 'Tardanza').length;
        const totalTardanzas = filteredAsistencia.filter(a => a.estado === 'Tardanza').length;
        const totalAusentes = filteredAsistencia.filter(a => a.estado === 'Falta').length;

        return (
          <div className="space-y-2.5">
            {/* KPIs Compactos de Asistencia */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 block">Personal activo</span>
                  <span className="text-[10px] text-slate-400 block">
                    Jornada {parametros.horaEntradaEstandar} – {parametros.horaSalidaEstandar}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-base font-black text-slate-900 font-mono tabular-nums">{activeEmps.length}</span>
                  <span className="text-[10px] text-slate-400 block tabular-nums">{filteredAsistencia.length} marcas</span>
                </div>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 block">Asistencia</span>
                  <span className="text-[10px] text-slate-400 block tabular-nums">
                    {totalTardanzas > 0
                      ? `${totalTardanzas} tardanza(s) · Tol. ${parametros.toleranciaTardanzaMin}m`
                      : `Tolerancia: ${parametros.toleranciaTardanzaMin} min`}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-base font-black text-emerald-700 font-mono tabular-nums">{totalPresentes}</span>
                  <span className="text-[10px] text-slate-400 block">{asistenciaVista === 'dia' ? fechaAsistencia : asistenciaMes}</span>
                </div>
              </div>

              <div className="px-3 py-2 bg-white rounded-xl border border-slate-200/90 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 block">Ausencias</span>
                  <span className="text-[10px] text-slate-400 block">
                    {parametros.descontarAusenciasInjustificadas ? 'Con descuento en nómina' : 'Sin descuento automático'}
                  </span>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <span className="text-base font-black text-rose-700">{totalAusentes}</span>
                  <span className="text-[10px] text-slate-400 block">faltas</span>
                </div>
              </div>
            </div>

            {/* Controles y Tabla de Asistencia */}
            <div className="bg-white p-3 rounded-xl border border-slate-200/90 space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setAsistenciaVista('dia')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        asistenciaVista === 'dia' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Vista por Día
                    </button>
                    <button
                      type="button"
                      onClick={() => setAsistenciaVista('mes')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        asistenciaVista === 'mes' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Acumulado Mensual
                    </button>
                  </div>

                  {asistenciaVista === 'dia' ? (
                    <input
                      type="date"
                      value={fechaAsistencia}
                      onChange={(e) => setFechaAsistencia(e.target.value)}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
                    />
                  ) : (
                    <input
                      type="month"
                      value={asistenciaMes}
                      onChange={(e) => setAsistenciaMes(e.target.value)}
                      className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-slate-400"
                    />
                  )}

                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={asistenciaSearch}
                      onChange={(e) => setAsistenciaSearch(e.target.value)}
                      placeholder="Buscar colaborador..."
                      className="pl-7 pr-3 py-1 border border-slate-200 rounded-lg text-xs text-slate-800 bg-white focus:outline-none focus:border-slate-400 w-48"
                    />
                  </div>
                </div>

                {canCalcular && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {asistenciaVista === 'dia' && (
                      <button
                        type="button"
                        onClick={handleAutoMarcarPresentes}
                        className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <UserCheck size={14} /> Marcar Todos Presentes
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenNewAsistencia}
                      className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus size={14} /> Registrar Incidencia
                    </button>
                  </div>
                )}
              </div>

              {/* Tabla de Asistencia */}
              <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-270px)] min-h-[240px] md:min-h-[360px] border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      {asistenciaVista === 'mes' && <th className="py-2 px-3">Fecha</th>}
                      <th className="py-2 px-3">Colaborador</th>
                      <th className="py-2 px-3">Entrada</th>
                      <th className="py-2 px-3">Salida</th>
                      <th className="py-2 px-3">Estado</th>
                      <th className="py-2 px-3 text-right">Tardanza</th>
                      <th className="py-2 px-3">Observación</th>
                      {canCalcular && <th className="py-2 px-3 text-right">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAsistencia.length === 0 ? (
                      <tr>
                        <td colSpan={asistenciaVista === 'mes' ? (canCalcular ? 8 : 7) : (canCalcular ? 7 : 6)} className="text-center py-10 px-4">
                          <p className="text-sm font-semibold text-slate-700">
                            No hay registros de asistencia para {asistenciaVista === 'dia' ? fechaAsistencia : asistenciaMes}
                          </p>
                          <p className="text-xs text-slate-400 mt-1">
                            Las asistencias, tardanzas y ausencias registradas aquí se integrarán automáticamente al calcular la planilla.
                          </p>
                          {canCalcular && (
                            <div className="mt-4 flex items-center justify-center gap-2">
                              {asistenciaVista === 'dia' && activeEmps.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleAutoMarcarPresentes}
                                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
                                >
                                  <UserCheck size={14} /> Marcar Todos Presentes
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={handleOpenNewAsistencia}
                                className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
                              >
                                <Plus size={14} /> Registrar Primera Marca
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ) : (
                      filteredAsistencia.map((asis) => (
                        <tr key={asis.id} className="hover:bg-slate-50/80 transition-colors">
                          {asistenciaVista === 'mes' && (
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{asis.fecha}</td>
                          )}
                          <td className="py-2 px-3 font-semibold text-slate-900">{asis.empleadoNombre}</td>
                          <td className="py-2 px-3 text-slate-600 font-mono tabular-nums">{asis.horaEntrada || parametros.horaEntradaEstandar}</td>
                          <td className="py-2 px-3 text-slate-600 font-mono tabular-nums">{asis.horaSalida || parametros.horaSalidaEstandar}</td>
                          <td className="py-2 px-3">
                            <span className={`font-semibold text-xs ${
                              asis.estado === 'Presente' ? 'text-emerald-700' :
                              asis.estado === 'Tardanza' ? 'text-amber-700' :
                              asis.estado === 'Permiso' || asis.estado === 'Licencia' ? 'text-sky-700' :
                              'text-rose-700'
                            }`}>
                              {asis.estado}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                            {asis.minutosTardanza ? `${asis.minutosTardanza} min` : '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-500 text-xs">{asis.observacion || '—'}</td>
                          {canCalcular && (
                            <td className="py-2 px-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleEditAsistencia(asis)}
                                  title="Editar registro"
                                  className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                                >
                                  <Edit3 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAsistencia(asis.id)}
                                  title="Eliminar registro"
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 2 (PLANILLAS) → VISTA 5: LIQUIDACIONES Y FINIQUITOS */}
      {/* ========================================================================= */}
      {activeSubmodule === 'planillas' && planillaSection === 'liquidaciones' && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileText size={16} className="text-emerald-600" />
                Liquidaciones y Finiquitos Laborales (Nicaragua)
              </h2>
              <p className="text-slate-500 text-[11px]">
                Indemnización según Código del Trabajo (Art. 45), Vacaciones truncas, Aguinaldo trunco y retenciones.
              </p>
            </div>

            {canCalcular && (
              <button
                onClick={() => {
                  setLiqForm({
                    empleadoId: empleados[0]?.id ? String(empleados[0].id) : '',
                    fechaSalida: hoyLocal(),
                    motivoSalida: 'Renuncia Voluntaria',
                    diasVacacionesPendientes: 0,
                    salarioPendiente: 0,
                    deducciones: 0
                  });
                  setShowModalLiquidacion(true);
                }}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer shrink-0"
              >
                <Plus size={14} /> Nueva Liquidación
              </button>
            )}
          </div>

          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[240px] md:min-h-[380px] border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-3">Colaborador</th>
                  <th className="py-2 px-3">Motivo Salida</th>
                  <th className="py-2 px-3">Fecha Salida</th>
                  <th className="py-2 px-3 text-right">Indemnización</th>
                  <th className="py-2 px-3 text-right">Vac. Truncas</th>
                  <th className="py-2 px-3 text-right">Aguinaldo Trunco</th>
                  <th className="py-2 px-3 text-right font-black text-emerald-800">Total Finiquito</th>
                  <th className="py-2 px-3 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {liquidaciones.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-slate-400">
                      No hay liquidaciones registradas en el sistema.
                    </td>
                  </tr>
                ) : (
                  liquidaciones.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">{l.empleadoNombre}</td>
                      <td className="py-2 px-3 text-slate-600">{l.motivoSalida}</td>
                      <td className="py-2 px-3 font-mono text-slate-500">{l.fechaSalida}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700">C$ {Number(l.indemnizacion || 0).toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700">C$ {Number(l.vacacionesTruncas || 0).toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700">C$ {Number(l.aguinaldoTrunco || 0).toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono font-black text-emerald-800">C$ {Number(l.montoNeto || 0).toFixed(2)}</td>
                      <td className="py-2 px-3 text-center">
                        <button
                          onClick={() => {
                            setSelectedLiquidacion(l);
                            setShowViewLiqModal(true);
                          }}
                          className="p-1 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md cursor-pointer"
                          title="Ver Finiquito para Impresión"
                        >
                          <Printer size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 2 (PLANILLAS) → VISTA 4: CONTROL DE VACACIONES */}
      {/* ========================================================================= */}
      {activeSubmodule === 'planillas' && planillaSection === 'vacaciones' && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Palmtree size={16} className="text-emerald-600" />
                Control y Solicitudes de Vacaciones
              </h2>
              <p className="text-slate-500 text-[11px]">
                Acumulación legal de 15 días semestrales (2.5 días por mes trabajado) según el Código del Trabajo.
              </p>
            </div>

            {canCalcular && (
              <button
                onClick={() => {
                  setVacForm({
                    empleadoId: empleados[0]?.id ? String(empleados[0].id) : '',
                    fechaInicio: hoyLocal(),
                    fechaFin: hoyLocal(),
                    fechaRetorno: hoyLocal(),
                    observacion: ''
                  });
                  setShowModalVac(true);
                }}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer shrink-0"
              >
                <Plus size={14} /> Nueva Solicitud
              </button>
            )}
          </div>

          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[240px] md:min-h-[380px] border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-3">Colaborador</th>
                  <th className="py-2 px-3 text-center">Días</th>
                  <th className="py-2 px-3">Desde</th>
                  <th className="py-2 px-3">Hasta</th>
                  <th className="py-2 px-3">Retorno</th>
                  <th className="py-2 px-3 text-center">Estado</th>
                  <th className="py-2 px-3">Observación</th>
                  <th className="py-2 px-3 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {solicitudesVac.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-slate-400">
                      No hay solicitudes de vacaciones registradas.
                    </td>
                  </tr>
                ) : (
                  solicitudesVac.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">{v.empleadoNombre}</td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-slate-800">{v.diasSolicitados}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{v.fechaInicio}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{v.fechaFin}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{v.fechaRetorno}</td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          v.estado === 'Aprobado' ? 'bg-emerald-100 text-emerald-800' :
                          v.estado === 'Gozado' ? 'bg-indigo-100 text-indigo-800' :
                          'bg-amber-100 text-amber-800'
                        }`}>
                          {v.estado}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-500 italic text-[11px]">{v.observacion || 'De ley'}</td>
                      <td className="py-2 px-3 text-center">
                        {v.estado === 'Aprobado' && canCalcular && (
                          <button
                            onClick={() => handleUpdateVacEstado(v.id, 'Gozado')}
                            className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md font-bold text-[10px] cursor-pointer"
                          >
                            Marcar Gozado
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 2 (PLANILLAS) → VISTA 3: AGUINALDO (13° MES) */}
      {/* ========================================================================= */}
      {activeSubmodule === 'planillas' && planillaSection === 'aguinaldo' && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Coins size={16} className="text-amber-600" />
                Aguinaldo Anual (13° Mes) — Ejercicio {selectedAnioAguinaldo}
              </h2>
              <p className="text-slate-500 text-[11px]">
                {parametros.inscritoInss
                  ? 'Período del 1 de dic. al 30 de nov. Exento de retención INSS e IR (Ley 822).'
                  : 'Período del 1 de diciembre al 30 de noviembre según el Código del Trabajo.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <select
                value={aguinaldoOrigenFondos}
                onChange={(e) => setAguinaldoOrigenFondos(e.target.value as 'CAJA' | 'BANCO')}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none"
                title="Origen de fondos para pagar aguinaldos"
              >
                <option value="CAJA">Pagar desde: Caja General</option>
                <option value="BANCO">Pagar desde: Banco</option>
              </select>

              {aguinaldoOrigenFondos === 'BANCO' && bankAccounts.length > 0 && (
                <select
                  value={aguinaldoCuentaBancariaId || bankAccounts[0]?.id || ''}
                  onChange={(e) => setAguinaldoCuentaBancariaId(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>{b.nombre}</option>
                  ))}
                </select>
              )}

              <select
                value={selectedAnioAguinaldo}
                onChange={(e) => setSelectedAnioAguinaldo(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none"
              >
                <option value="2024">Año 2024</option>
                <option value="2025">Año 2025</option>
                <option value="2026">Año 2026</option>
              </select>

              {canCalcular && (
                <button
                  onClick={handleCalcularAguinaldoAnual}
                  disabled={calculatingAguinaldo}
                  className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                >
                  <Calculator size={14} /> {calculatingAguinaldo ? 'Calculando...' : 'Calcular Aguinaldo'}
                </button>
              )}
            </div>
          </div>

          <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[240px] md:min-h-[380px] border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="py-2 px-3">Colaborador</th>
                  <th className="py-2 px-3">Fecha Ingreso</th>
                  <th className="py-2 px-3 text-center">Meses Computados</th>
                  <th className="py-2 px-3 text-right">Salario Promedio</th>
                  <th className="py-2 px-3 text-right font-black text-amber-800">Monto Aguinaldo (C$)</th>
                  <th className="py-2 px-3 text-center">Estado</th>
                  <th className="py-2 px-3 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {aguinaldos.filter(a => a.periodoAnio === selectedAnioAguinaldo).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-slate-400">
                      Presione "Calcular Aguinaldo" para generar los montos según el ciclo legal.
                    </td>
                  </tr>
                ) : (
                  aguinaldos.filter(a => a.periodoAnio === selectedAnioAguinaldo).map((agui) => (
                    <tr key={agui.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-bold text-slate-900">{agui.empleadoNombre}</td>
                      <td className="py-2 px-3 font-mono text-slate-600">{agui.fechaIngreso}</td>
                      <td className="py-2 px-3 text-center font-mono font-bold text-slate-800">{agui.mesesTrabajados} meses</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700">C$ {Number(agui.salarioPromedio).toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono font-black text-amber-700">C$ {Number(agui.montoAguinaldo).toFixed(2)}</td>
                      <td className="py-2 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          agui.estado === 'Pagado' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {agui.estado}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        {agui.estado !== 'Pagado' && canPagar && (
                          <button
                            onClick={() => handleMarcarAguinaldoPagado(agui.id)}
                            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-md font-bold text-[10px] cursor-pointer"
                          >
                            Marcar Pagado
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUBMÓDULO 3: PARÁMETROS DE PLANILLA Y ASISTENCIA */}
      {/* ========================================================================= */}
      {activeSubmodule === 'parametros' && (
        <div className="space-y-5">
          {/* 0. RÉGIMEN INSS FIJO (DEFINIDO EN PARÁMETROS GENERALES) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Régimen de Inscripción INSS</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configuración fija de la empresa administrada en <strong>Parámetros Generales → Nómina y Seguridad</strong>.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
                <Lock size={13} />
                <span>Fijo en Parámetros Generales</span>
              </span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              parametros.inscritoInss
                ? 'bg-emerald-50/70 border-emerald-200'
                : 'bg-amber-50/70 border-amber-200'
            }`}>
              <div className="space-y-1">
                <div className={`text-xs font-bold ${parametros.inscritoInss ? 'text-emerald-950' : 'text-amber-950'}`}>
                  {parametros.inscritoInss
                    ? 'Empresa inscrita en el INSS — Con obligaciones sociales y tributarias'
                    : 'Empresa NO inscrita en el INSS — Sin obligaciones sociales ni tributarias'}
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {parametros.inscritoInss
                    ? `Las planillas y liquidaciones aplican INSS Laboral (${parametros.inssLaboralPct}%), INSS Patronal (${parametros.inssPatronalMenor50Pct}%), INATEC (${parametros.inatecPatronalPct}%) y Retención IR (Ley 822).`
                    : 'Las planillas y liquidaciones se calculan sin retención de INSS Laboral, sin IR salarial y sin aportes patronales de INSS ni INATEC (C$ 0.00).'}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Para cambiar si la empresa está inscrita o no en el INSS, actualiza la opción en <strong>Parámetros Generales</strong> y guarda los cambios.
            </p>
          </div>

          {/* 1. TIPOS DE PLANILLA (SEMANAL / QUINCENAL / MENSUAL) */}
          {(() => {
            const tipos = paramsDraft.tiposPlanillaHabilitados || { semanal: true, quincenal: true, mensual: true };
            const activeCount = [tipos.semanal, tipos.quincenal, tipos.mensual].filter(Boolean).length;
            const defaultCat = getCategoriaTipoPeriodo(paramsDraft.periodicidadDefault);
            const defaultLabel = defaultCat === 'SEMANAL' ? 'Semanal' : defaultCat === 'QUINCENAL' ? 'Quincenal' : 'Mensual';

            const planillaTypes: {
              key: keyof TiposPlanillaHabilitados;
              cat: TipoPlanillaCategoria;
              title: string;
              fraction: string;
              detail: string;
            }[] = [
              {
                key: 'semanal',
                cat: 'SEMANAL',
                title: 'Semanal',
                fraction: '25% del salario mensual · 4 cortes al mes',
                detail: 'Cortes por semana (días 1–7, 8–14, 15–21 y 22–31).',
              },
              {
                key: 'quincenal',
                cat: 'QUINCENAL',
                title: 'Quincenal',
                fraction: '50% del salario mensual · 2 cortes al mes',
                detail: '1ra quincena (días 1–15) y 2da quincena (días 16–31).',
              },
              {
                key: 'mensual',
                cat: 'MENSUAL',
                title: 'Mensual',
                fraction: '100% del salario mensual · 1 corte al mes',
                detail: 'Cálculo integral del mes calendario completo.',
              },
            ];

            return (
              <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Tipos de Planilla</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Habilita las modalidades de pago que utiliza tu empresa y define cuál se selecciona por defecto al procesar nómina.
                    </p>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums shrink-0 whitespace-nowrap">
                    <span className="font-semibold text-slate-800">{activeCount}</span> {activeCount === 1 ? 'activa' : 'activas'}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>Predeterminada: <strong className="text-slate-900">{defaultLabel}</strong></span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {planillaTypes.map((item) => {
                    const enabled = tipos[item.key];
                    const isDefault = defaultCat === item.cat && enabled;
                    const isLastActive = enabled && activeCount === 1;

                    return (
                      <div
                        key={item.key}
                        className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3.5 ${
                          enabled
                            ? isDefault
                              ? 'border-slate-900 bg-slate-50/70'
                              : 'border-slate-200 bg-white'
                            : 'border-slate-200/70 bg-slate-50/40 opacity-70'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className={`flex items-center gap-2.5 text-sm font-bold text-slate-900 ${!canCalcular || isLastActive ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                              <input
                                type="checkbox"
                                checked={enabled}
                                disabled={!canCalcular || isLastActive}
                                onChange={() => toggleTipoPlanilla(item.key)}
                                className="w-4 h-4 rounded accent-emerald-600"
                              />
                              <span>{item.title}</span>
                            </label>
                            <span className={`text-[11px] font-semibold ${enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {enabled ? 'Activa' : 'Inactiva'}
                            </span>
                          </div>

                          <p className="text-xs font-medium text-slate-700 tabular-nums">
                            {item.fraction}
                          </p>
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            {item.detail}
                          </p>
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!canCalcular || !enabled}
                            onClick={() => selectPeriodicidadDefault(item.cat)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                              isDefault
                                ? 'bg-slate-900 text-white cursor-default'
                                : enabled && canCalcular
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer'
                                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            }`}
                          >
                            {isDefault && <Check size={13} />}
                            <span>{isDefault ? 'Predeterminada' : 'Usar por defecto'}</span>
                          </button>

                          {isLastActive && (
                            <span className="text-[11px] text-slate-400">Mínimo 1 activa</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          <div className={`grid grid-cols-1 ${parametros.inscritoInss ? 'lg:grid-cols-2' : ''} gap-5`}>
            {/* A. Seguridad Social y Aportes Patronales (solo si está inscrito en INSS) */}
            {parametros.inscritoInss && (
              <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-sm font-bold text-slate-900">Seguridad Social y Aportes Patronales</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Porcentajes aplicados automáticamente en cada nómina procesada (Decreto 06-2019).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">INSS Laboral (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="50"
                      value={paramsDraft.inssLaboralPct}
                      onChange={(e) => updateParamField('inssLaboralPct', Number(e.target.value))}
                      disabled={!canCalcular}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                    <span className="text-[11px] text-slate-400 mt-0.5 block">Ley vigente: 7.00%</span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">INATEC Patronal (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="20"
                      value={paramsDraft.inatecPatronalPct}
                      onChange={(e) => updateParamField('inatecPatronalPct', Number(e.target.value))}
                      disabled={!canCalcular}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                    <span className="text-[11px] text-slate-400 mt-0.5 block">Ley vigente: 2.00%</span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">INSS Patronal (&lt; 50 colaboradores) (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="60"
                      value={paramsDraft.inssPatronalMenor50Pct}
                      onChange={(e) => updateParamField('inssPatronalMenor50Pct', Number(e.target.value))}
                      disabled={!canCalcular}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                    <span className="text-[11px] text-slate-400 mt-0.5 block">Ley vigente: 21.50%</span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">INSS Patronal (≥ 50 colaboradores) (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="60"
                      value={paramsDraft.inssPatronalMayor50Pct}
                      onChange={(e) => updateParamField('inssPatronalMayor50Pct', Number(e.target.value))}
                      disabled={!canCalcular}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                    <span className="text-[11px] text-slate-400 mt-0.5 block">Ley vigente: 22.50%</span>
                  </div>
                </div>
              </div>
            )}

            {/* B. Jornada Laboral y Asistencia */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-sm font-bold text-slate-900">Jornada y Asistencia</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reglas usadas en el submódulo de Asistencia y descuentos de nómina.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Hora de entrada estándar</label>
                  <input
                    type="time"
                    value={paramsDraft.horaEntradaEstandar}
                    onChange={(e) => updateParamField('horaEntradaEstandar', e.target.value)}
                    disabled={!canCalcular}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Hora de salida estándar</label>
                  <input
                    type="time"
                    value={paramsDraft.horaSalidaEstandar}
                    onChange={(e) => updateParamField('horaSalidaEstandar', e.target.value)}
                    disabled={!canCalcular}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tolerancia de tardanza (minutos)</label>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={paramsDraft.toleranciaTardanzaMin}
                    onChange={(e) => updateParamField('toleranciaTardanzaMin', Number(e.target.value))}
                    disabled={!canCalcular}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Horas laborales al mes</label>
                  <input
                    type="number"
                    min="80"
                    max="360"
                    value={paramsDraft.horasLaboralesMes}
                    onChange={(e) => updateParamField('horasLaboralesMes', Number(e.target.value))}
                    disabled={!canCalcular}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                  <span className="text-[11px] text-slate-400 mt-0.5 block">Estándar Nicaragua: 240 hrs (30d × 8h)</span>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Factor de horas extras (x)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="4"
                    value={paramsDraft.factorHorasExtras}
                    onChange={(e) => updateParamField('factorHorasExtras', Number(e.target.value))}
                    disabled={!canCalcular}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                  <span className="text-[11px] text-slate-400 mt-0.5 block">Art. 58 Código del Trabajo: 2.0x (100% recargo)</span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paramsDraft.descontarAusenciasInjustificadas}
                      onChange={(e) => updateParamField('descontarAusenciasInjustificadas', e.target.checked)}
                      disabled={!canCalcular}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-xs text-slate-700">
                      <strong className="block text-slate-900">Descontar ausencias injustificadas</strong>
                      Deduce 1 día de salario por cada ausencia en el período.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paramsDraft.descontarTardanzas}
                      onChange={(e) => updateParamField('descontarTardanzas', e.target.checked)}
                      disabled={!canCalcular}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-xs text-slate-700">
                      <strong className="block text-slate-900">Descontar minutos de tardanza</strong>
                      Deduce proporcionalmente según valor por minuto.
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* C. Provisiones de Prestaciones Sociales */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Provisiones Mensuales de Prestaciones Sociales</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reservas patronales calculadas sobre salario ordinario (Arts. 45, 76 y 93 Código del Trabajo).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={paramsDraft.calcularProvisiones}
                  onChange={(e) => updateParamField('calcularProvisiones', e.target.checked)}
                  disabled={!canCalcular}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Calcular provisiones en planilla</span>
              </label>
            </div>

            <div className={`grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs transition-opacity ${paramsDraft.calcularProvisiones ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Provisión Aguinaldo / 13° Mes (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="30"
                  value={paramsDraft.provisionAguinaldoPct}
                  onChange={(e) => updateParamField('provisionAguinaldoPct', Number(e.target.value))}
                  disabled={!canCalcular}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                />
                <span className="text-[11px] text-slate-400 mt-0.5 block">1/12 mensual = 8.33%</span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Provisión Vacaciones (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="30"
                  value={paramsDraft.provisionVacacionesPct}
                  onChange={(e) => updateParamField('provisionVacacionesPct', Number(e.target.value))}
                  disabled={!canCalcular}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                />
                <span className="text-[11px] text-slate-400 mt-0.5 block">2.5 días/mes = 8.33%</span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Provisión Indemnización Art. 45 (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="30"
                  value={paramsDraft.provisionIndemnizacionPct}
                  onChange={(e) => updateParamField('provisionIndemnizacionPct', Number(e.target.value))}
                  disabled={!canCalcular}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                />
                <span className="text-[11px] text-slate-400 mt-0.5 block">1/12 mensual = 8.33%</span>
              </div>
            </div>
          </div>

          {/* D. Tabla Progresiva IR Salarial (Ley 822 Art. 23) — solo si está inscrito en INSS */}
          {parametros.inscritoInss ? (
            <div className="bg-white p-5 rounded-2xl border border-slate-200/90 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Tabla Progresiva de Retención IR Salarial (Ley 822 Art. 23)</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Renta neta anual proyectada en córdobas (C$). Deja el campo «Hasta» vacío en el último tramo para «En adelante».
                  </p>
                </div>
                {canCalcular && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleResetParametros}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw size={14} /> Restaurar Valores Legales
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveParametros}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Save size={14} /> Guardar Parámetros
                    </button>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Tramo</th>
                      <th className="py-2.5 px-3 text-right">Desde (C$)</th>
                      <th className="py-2.5 px-3 text-right">Hasta (C$)</th>
                      <th className="py-2.5 px-3 text-right">Impuesto Base (C$)</th>
                      <th className="py-2.5 px-3 text-right">Tasa (%)</th>
                      <th className="py-2.5 px-3 text-right">Sobre Exceso de (C$)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paramsDraft.tablaIR.map((tramo, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">Tramo {idx + 1}</td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={tramo.desde}
                            onChange={(e) => updateTramoIR(idx, 'desde', e.target.value)}
                            disabled={!canCalcular}
                            className="w-28 text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="En adelante"
                            value={tramo.hasta === Infinity ? '' : tramo.hasta}
                            onChange={(e) => updateTramoIR(idx, 'hasta', e.target.value)}
                            disabled={!canCalcular}
                            className="w-28 text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={tramo.impuestoBase}
                            onChange={(e) => updateTramoIR(idx, 'impuestoBase', e.target.value)}
                            disabled={!canCalcular}
                            className="w-24 text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="100"
                            value={r2(tramo.porcentaje * 100)}
                            onChange={(e) => updateTramoIR(idx, 'porcentaje', e.target.value)}
                            disabled={!canCalcular}
                            className="w-20 text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={tramo.sobreExceso}
                            onChange={(e) => updateTramoIR(idx, 'sobreExceso', e.target.value)}
                            disabled={!canCalcular}
                            className="w-28 text-right px-2 py-1 bg-slate-50 border border-slate-200 rounded-md font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            canCalcular && (
              <div className="bg-white p-4 rounded-2xl border border-slate-200/90 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleResetParametros}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw size={14} /> Restaurar Valores por Defecto
                </button>
                <button
                  type="button"
                  onClick={handleSaveParametros}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Save size={14} /> Guardar Parámetros
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* PANEL LATERAL DERECHO (DRAWER): PROCESAR NUEVA NÓMINA EN 2 PASOS */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {showCalcModal && (() => {
          const habilitados = parametros.tiposPlanillaHabilitados || { semanal: true, quincenal: true, mensual: true };
          const factorActual = calcCategoria === 'SEMANAL' ? 0.25 : calcCategoria === 'QUINCENAL' ? 0.5 : 1.0;
          const labelCategoria = calcCategoria === 'SEMANAL' ? 'Semanal' : calcCategoria === 'QUINCENAL' ? 'Quincenal' : 'Mensual';

          const allTipoCards: {
            cat: TipoPlanillaCategoria;
            enabled: boolean;
            title: string;
            fraction: string;
            cortes: string;
            matchingCount: number;
          }[] = [
            {
              cat: 'SEMANAL',
              enabled: habilitados.semanal,
              title: 'Semanal',
              fraction: '25% del salario mensual',
              cortes: '4 cortes por mes',
              matchingCount: activeEmpleadosList.filter(e => normalizarPeriodoPagoEmpleado(e.periodoPago) === 'SEMANAL').length,
            },
            {
              cat: 'QUINCENAL',
              enabled: habilitados.quincenal,
              title: 'Quincenal',
              fraction: '50% del salario mensual',
              cortes: '2 cortes por mes',
              matchingCount: activeEmpleadosList.filter(e => normalizarPeriodoPagoEmpleado(e.periodoPago) === 'QUINCENAL').length,
            },
            {
              cat: 'MENSUAL',
              enabled: habilitados.mensual,
              title: 'Mensual',
              fraction: '100% del salario mensual',
              cortes: '1 corte por mes',
              matchingCount: activeEmpleadosList.filter(e => normalizarPeriodoPagoEmpleado(e.periodoPago) === 'MENSUAL').length,
            },
          ];
          const tipoCards = allTipoCards.filter(item => item.enabled);

          const cortesOpciones: { value: TipoPeriodoPlanilla; label: string; rango: string }[] =
            calcCategoria === 'SEMANAL'
              ? [
                  { value: 'SEMANA_1', label: 'Semana 1', rango: 'Días 1 al 7' },
                  { value: 'SEMANA_2', label: 'Semana 2', rango: 'Días 8 al 14' },
                  { value: 'SEMANA_3', label: 'Semana 3', rango: 'Días 15 al 21' },
                  { value: 'SEMANA_4', label: 'Semana 4', rango: 'Días 22 al 30/31' },
                ]
              : calcCategoria === 'QUINCENAL'
                ? [
                    { value: 'QUINCENA_1', label: '1ra Quincena', rango: 'Días 1 al 15' },
                    { value: 'QUINCENA_2', label: '2da Quincena', rango: 'Días 16 al 30/31' },
                  ]
                : [{ value: 'MENSUAL', label: 'Mes Completo', rango: 'Mes calendario completo' }];

          const matchingEmps = activeEmpleadosList.filter(
            e => normalizarPeriodoPagoEmpleado(e.periodoPago) === calcCategoria
          );
          const baseListForStep2 = showOtrasPlanillasEmps ? activeEmpleadosList : matchingEmps;
          const q = calcEmpSearch.trim().toLowerCase();
          const visibleEmps = baseListForStep2.filter(e => {
            if (!q) return true;
            const fullName = `${e.nombres || ''} ${e.apellidos || ''}`.toLowerCase();
            return (
              fullName.includes(q) ||
              String(e.dni || '').toLowerCase().includes(q) ||
              String(e.cargo || '').toLowerCase().includes(q) ||
              String(e.departamento || '').toLowerCase().includes(q)
            );
          });

          const selectedSet = new Set(selectedEmpIdsForCalc);
          const selectedEmpsSummary = activeEmpleadosList.filter(e => selectedSet.has(String(e.id)));
          const totalBaseEstimado = r2(
            selectedEmpsSummary.reduce((acc, e) => acc + Number(e.salarioBase || 0) * factorActual, 0)
          );

          return (
            <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
              {/* Backdrop oscuro igual al panel lateral de Ventas */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                onClick={() => setShowCalcModal(false)}
                className="fixed inset-0 bg-slate-950/55 cursor-pointer"
              />

              {/* Panel Lateral Deslizante desde el costado derecho */}
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="drawer-gpu relative z-55 w-full sm:w-[560px] md:w-[660px] lg:w-[740px] h-full bg-[#f8fafc] shadow-2xl flex flex-col border-l border-slate-300 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header Oscuro estilo Ventas */}
                <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center border-b border-slate-700 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-emerald-600 text-white rounded-lg shrink-0">
                      <Play size={15} className="fill-white" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm leading-tight text-white truncate">
                        Procesar Nómina de Salarios
                      </h3>
                      <p className="text-[11px] text-slate-300 font-mono tabular-nums mt-0.5 truncate">
                        Paso {calcStep} de 2 · {calcStep === 1 ? 'Tipo de planilla y período' : `Personal de planilla ${labelCategoria}`}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCalcModal(false)}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 shrink-0 whitespace-nowrap"
                    title="Cerrar panel lateral (Escape)"
                  >
                    <span>Cerrar</span>
                    <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                    <X size={14} className="text-slate-400" />
                  </button>
                </div>

                {/* Barra de 2 Pasos */}
                <div className="px-5 py-2.5 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCalcStep(1)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      calcStep === 1
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span className="font-mono tabular-nums">1.</span>
                    <span>Tipo de Planilla</span>
                  </button>

                  <ChevronRight size={14} className="text-slate-400 shrink-0" />

                  <button
                    type="button"
                    onClick={() => setCalcStep(2)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      calcStep === 2
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span className="font-mono tabular-nums">2.</span>
                    <span>Selección de Personal</span>
                    <span className={`font-mono tabular-nums text-[11px] ${calcStep === 2 ? 'text-emerald-300' : 'text-slate-500'}`}>
                      ({selectedEmpIdsForCalc.length})
                    </span>
                  </button>
                </div>

                {/* Cuerpo con Scroll */}
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  {calcStep === 1 ? (
                    <>
                      {/* 1A. Período Fiscal y Origen de Fondos */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-800">
                            Período Fiscal (Mes y Año)
                          </label>
                          <input
                            type="month"
                            value={selectedPeriodo}
                            onChange={(e) => setSelectedPeriodo(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-800">
                            Origen de Fondos (Tesorería)
                          </label>
                          <div className="flex gap-2">
                            <select
                              value={planillaOrigenFondos}
                              onChange={(e) => setPlanillaOrigenFondos(e.target.value as 'CAJA' | 'BANCO')}
                              className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                            >
                              <option value="CAJA">Caja General</option>
                              <option value="BANCO">Banco / Transferencia</option>
                            </select>
                            {planillaOrigenFondos === 'BANCO' && bankAccounts.length > 0 && (
                              <select
                                value={planillaCuentaBancariaId || bankAccounts[0]?.id || ''}
                                onChange={(e) => setPlanillaCuentaBancariaId(e.target.value)}
                                className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                              >
                                {bankAccounts.map((b) => (
                                  <option key={b.id} value={b.id}>{b.nombre}</option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 1B. Elección del Tipo de Planilla: Semanal / Quincenal / Mensual */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-bold text-slate-900">1. Selecciona el Tipo de Planilla</h4>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              En el siguiente paso se listará automáticamente el personal con esta ficha de planilla.
                            </p>
                          </div>
                        </div>

                        <div className={`grid grid-cols-1 ${tipoCards.length === 2 ? 'sm:grid-cols-2' : tipoCards.length >= 3 ? 'sm:grid-cols-3' : ''} gap-3`}>
                          {tipoCards.map((item) => {
                            const isSelected = calcCategoria === item.cat;
                            return (
                              <button
                                key={item.cat}
                                type="button"
                                onClick={() => handleSelectCalcCategoria(item.cat)}
                                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                                  isSelected
                                    ? 'border-slate-900 bg-slate-900 text-white'
                                    : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-white hover:border-slate-300'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-bold">{item.title}</span>
                                  {isSelected && <Check size={15} className="text-emerald-400 shrink-0" />}
                                </div>
                                <div className="space-y-0.5">
                                  <div className={`text-[11px] font-medium tabular-nums ${isSelected ? 'text-slate-200' : 'text-slate-600'}`}>
                                    {item.fraction}
                                  </div>
                                  <div className={`text-[11px] tabular-nums ${isSelected ? 'text-slate-400' : 'text-slate-400'}`}>
                                    {item.cortes}
                                  </div>
                                </div>
                                <div className={`pt-2 border-t text-[11px] font-mono tabular-nums ${
                                  isSelected ? 'border-white/15 text-emerald-300' : 'border-slate-200 text-slate-600'
                                }`}>
                                  {item.matchingCount} {item.matchingCount === 1 ? 'colaborador en ficha' : 'colaboradores en ficha'}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 1C. Corte del Período */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                        <div>
                          <h4 className="text-xs font-bold text-slate-900">Corte a Procesar ({labelCategoria})</h4>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Define el rango de días del mes para filtrar asistencias y registrar el corte.
                          </p>
                        </div>

                        <div className={`grid grid-cols-1 ${cortesOpciones.length === 2 ? 'sm:grid-cols-2' : cortesOpciones.length >= 4 ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                          {cortesOpciones.map((corte) => {
                            const active = tipoPeriodo === corte.value;
                            return (
                              <button
                                key={corte.value}
                                type="button"
                                onClick={() => setTipoPeriodo(corte.value)}
                                className={`px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                  active
                                    ? 'border-emerald-600 bg-emerald-50/80 text-emerald-950'
                                    : 'border-slate-200 bg-slate-50/50 text-slate-700 hover:bg-white'
                                }`}
                              >
                                <div>
                                  <div className="text-xs font-bold">{corte.label}</div>
                                  <div className="text-[11px] text-slate-500">{corte.rango}</div>
                                </div>
                                {active && <Check size={14} className="text-emerald-600 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 1D. Resumen de Parámetros Aplicados */}
                      <div className={`p-4 rounded-xl border space-y-1 text-slate-700 text-xs ${
                        parametros.inscritoInss
                          ? 'bg-emerald-50/70 border-emerald-200/80'
                          : 'bg-amber-50/70 border-amber-200/80'
                      }`}>
                        <p className={`font-bold ${parametros.inscritoInss ? 'text-emerald-950' : 'text-amber-950'}`}>
                          Parámetros aplicados ({parametros.inscritoInss ? 'Empresa inscrita en INSS' : 'Sin inscripción INSS'})
                        </p>
                        {parametros.inscritoInss ? (
                          <p className="text-[11px] tabular-nums">
                            INSS Laboral {parametros.inssLaboralPct}% · INSS Patronal {parametros.inssPatronalMenor50Pct}% · INATEC {parametros.inatecPatronalPct}% · Retención IR Ley 822
                          </p>
                        ) : (
                          <p className="text-[11px]">
                            Cálculo directo sin retenciones de INSS Laboral ni IR Salarial y sin aportes patronales (C$ 0.00).
                          </p>
                        )}
                        <p className="text-[11px] text-slate-600">
                          Asistencia: {parametros.descontarAusenciasInjustificadas ? 'Descuento automático de ausencias' : 'Sin descuento de ausencias'}{parametros.descontarTardanzas ? ' y tardanzas' : ''} · Egreso automático en Libro de Movimientos.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* 2A. Resumen del Paso 1 + Búsqueda y Filtros */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div className="text-xs text-slate-600">
                            <span className="font-bold text-slate-900">Planilla {labelCategoria}</span>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            <span>{formatTipoPeriodoLabel(tipoPeriodo)}</span>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{selectedPeriodo}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCalcStep(1)}
                            className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                          >
                            Cambiar tipo
                          </button>
                        </div>

                        <div className="relative">
                          <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
                          <input
                            type="text"
                            value={calcEmpSearch}
                            onChange={(e) => setCalcEmpSearch(e.target.value)}
                            placeholder="Buscar colaborador por nombre, cédula, cargo o departamento..."
                            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-slate-400"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={showOtrasPlanillasEmps}
                              onChange={(e) => setShowOtrasPlanillasEmps(e.target.checked)}
                              className="w-3.5 h-3.5 rounded accent-emerald-600"
                            />
                            <span>Mostrar también personal de otras planillas ({activeEmpleadosList.length - matchingEmps.length})</span>
                          </label>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedEmpIdsForCalc(visibleEmps.map(e => String(e.id)))}
                              disabled={visibleEmps.length === 0}
                              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 disabled:text-slate-300 cursor-pointer"
                            >
                              Seleccionar todos
                            </button>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <button
                              type="button"
                              onClick={() => setSelectedEmpIdsForCalc([])}
                              disabled={selectedEmpIdsForCalc.length === 0}
                              className="text-xs font-semibold text-slate-500 hover:text-slate-800 disabled:text-slate-300 cursor-pointer"
                            >
                              Limpiar
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 2B. Lista de Colaboradores con la Ficha de Planilla */}
                      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                          <span>
                            {showOtrasPlanillasEmps
                              ? `Todo el personal activo (${visibleEmps.length})`
                              : `Personal con ficha ${labelCategoria} (${visibleEmps.length})`}
                          </span>
                          <span className="font-mono tabular-nums">Salario del corte ({Math.round(factorActual * 100)}%)</span>
                        </div>

                        {visibleEmps.length === 0 ? (
                          <div className="p-8 text-center space-y-3">
                            <Users size={28} className="mx-auto text-slate-300" />
                            <div className="space-y-1">
                              <p className="text-xs font-bold text-slate-800">
                                {activeEmpleadosList.length === 0
                                  ? 'No hay personal activo registrado'
                                  : `No hay colaboradores con ficha de planilla ${labelCategoria}`}
                              </p>
                              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                                {activeEmpleadosList.length === 0
                                  ? 'Registra primero tus colaboradores en el módulo Personal y RRHH.'
                                  : `Asigna el tipo de planilla "${labelCategoria}" en la ficha de cada colaborador en Personal y RRHH, o activa la opción para ver personal de otras planillas.`}
                              </p>
                            </div>
                            {activeEmpleadosList.length > 0 && !showOtrasPlanillasEmps && (
                              <button
                                type="button"
                                onClick={() => setShowOtrasPlanillasEmps(true)}
                                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                              >
                                Ver todo el personal activo ({activeEmpleadosList.length})
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {visibleEmps.map((emp) => {
                              const empIdStr = String(emp.id);
                              const checked = selectedSet.has(empIdStr);
                              const empCat = normalizarPeriodoPagoEmpleado(emp.periodoPago);
                              const empFichaLabel = empCat === 'SEMANAL' ? 'Semanal' : empCat === 'QUINCENAL' ? 'Quincenal' : 'Mensual';
                              const salMensual = Number(emp.salarioBase || 0);
                              const salCorte = r2(salMensual * factorActual);

                              return (
                                <label
                                  key={empIdStr}
                                  className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                                    checked ? 'bg-emerald-50/50 hover:bg-emerald-50/80' : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-start gap-3 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleCalcEmployee(empIdStr)}
                                      className="mt-0.5 w-4 h-4 rounded accent-emerald-600 shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-slate-900 truncate">
                                        {emp.nombres} {emp.apellidos}
                                      </div>
                                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                        <span>{emp.cargo || 'Colaborador'}</span>
                                        {emp.departamento && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>{emp.departamento}</span>
                                          </>
                                        )}
                                        <span aria-hidden="true">·</span>
                                        <span className={empCat === calcCategoria ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                                          Ficha: {empFichaLabel}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="text-right shrink-0">
                                    <div className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                                      C$ {salCorte.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                                      Base mes: C$ {salMensual.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Footer Fijo estilo Ventas */}
                <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  {calcStep === 1 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowCalcModal(false)}
                        className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer transition-colors whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalcStep(2)}
                        className="inline-flex items-center gap-1.5 px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <span>Siguiente: Elegir Personal ({matchingEmps.length})</span>
                        <ChevronRight size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setCalcStep(1)}
                          className="inline-flex items-center gap-1 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <ChevronLeft size={14} />
                          <span>Volver</span>
                        </button>
                        <div className="text-xs">
                          <div className="font-bold text-slate-900 tabular-nums">
                            {selectedEmpIdsForCalc.length} {selectedEmpIdsForCalc.length === 1 ? 'seleccionado' : 'seleccionados'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            Base est. C$ {totalBaseEstimado.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleProcesarPlanillaCompleta}
                        disabled={processingPlanilla || selectedEmpIdsForCalc.length === 0}
                        className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Check size={14} />
                        <span>{processingPlanilla ? 'Calculando...' : 'Calcular y Contabilizar'}</span>
                      </button>
                    </>
                  )}
                </div>
              </motion.aside>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL: BOLETA DE PAGO INDIVIDUAL */}
      {/* ========================================================================= */}
      {showBoletaModal && boletaEmpleado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-start">
              <div>
                <h3 className="font-black text-slate-900 text-base uppercase">Comprobante de Pago de Salarios</h3>
                <p className="text-xs text-slate-500">Sigma ERP S.A. • RUC: J0310000000000</p>
              </div>
              <button
                onClick={() => setShowBoletaModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer font-bold text-sm"
              >
                ✕
              </button>
            </div>

            {/* Cabecera del Empleado */}
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs grid grid-cols-2 gap-2">
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold block">Colaborador</span>
                <span className="font-extrabold text-slate-900 text-sm">{boletaEmpleado.empleadoNombre}</span>
                <span className="text-slate-600 font-mono block text-[11px]">Cédula: {boletaEmpleado.cedula || '---'}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold block">Cargo y Área</span>
                <span className="font-bold text-slate-800">{boletaEmpleado.cargo || 'General'}</span>
                <span className="text-slate-600 block text-[11px]">{boletaEmpleado.departamento || 'General'}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold block">Período de Nómina</span>
                <span className="font-bold text-slate-800">{boletaEmpleado.periodo || selectedPlanilla?.periodo}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold block">Fecha Emisión</span>
                <span className="font-bold text-slate-800">{hoyLocal()}</span>
              </div>
            </div>

            {/* Desglose de Percepciones y Deducciones */}
            <div className="grid grid-cols-2 gap-4 text-xs">
              {/* Percepciones */}
              <div className="p-3 bg-emerald-50/40 rounded-xl border border-emerald-100 space-y-2">
                <span className="font-black text-emerald-950 uppercase text-[10px] tracking-wider block border-b border-emerald-200/60 pb-1">
                  Ingresos / Devengado
                </span>
                <div className="flex justify-between text-slate-700">
                  <span>Salario Ordinario:</span>
                  <span className="font-mono font-bold">C$ {Number(boletaEmpleado.salarioBase || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Horas Extras ({boletaEmpleado.horasExtras || 0}h):</span>
                  <span className="font-mono font-bold">C$ {Number(boletaEmpleado.montoHorasExtras || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Bonos / Comisiones:</span>
                  <span className="font-mono font-bold">C$ {Number(boletaEmpleado.bonificaciones || 0).toFixed(2)}</span>
                </div>
                <div className="pt-2 border-t border-emerald-200 flex justify-between font-black text-emerald-950">
                  <span>TOTAL DEVENGADO:</span>
                  <span className="font-mono">C$ {Number(boletaEmpleado.totalDevengado || boletaEmpleado.salarioBase || 0).toFixed(2)}</span>
                </div>
              </div>

              {/* Deducciones */}
              <div className="p-3 bg-rose-50/40 rounded-xl border border-rose-100 space-y-2">
                <span className="font-black text-rose-950 uppercase text-[10px] tracking-wider block border-b border-rose-200/60 pb-1">
                  {parametros.inscritoInss ? 'Deducciones de Ley' : 'Deducciones'}
                </span>
                {parametros.inscritoInss && (
                  <>
                    <div className="flex justify-between text-slate-700">
                      <span>INSS Laboral ({parametros.inssLaboralPct}%):</span>
                      <span className="font-mono font-bold text-rose-700">- C$ {Number(boletaEmpleado.inssLaboral || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span>IR Retenido (Ley 822):</span>
                      <span className="font-mono font-bold text-rose-700">- C$ {Number(boletaEmpleado.impuestoRenta || 0).toFixed(2)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-slate-700">
                  <span>{parametros.inscritoInss ? 'Otras Deducciones:' : 'Ausencias / Otras Deducciones:'}</span>
                  <span className="font-mono font-bold text-rose-700">- C$ {Number(boletaEmpleado.otrasDeducciones || 0).toFixed(2)}</span>
                </div>
                <div className="pt-2 border-t border-rose-200 flex justify-between font-black text-rose-950">
                  <span>TOTAL DEDUCCIONES:</span>
                  <span className="font-mono">- C$ {Number(boletaEmpleado.totalDeducciones ?? boletaEmpleado.otrasDeducciones ?? 0).toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Total Neto Box */}
            <div className="p-3.5 bg-emerald-600 text-white rounded-xl flex justify-between items-center shadow-xs">
              <div>
                <span className="text-[10px] uppercase font-bold tracking-wider opacity-80 block">Neto a Recibir</span>
                <span className="text-xs opacity-90">Córdobas Netos Depositados</span>
              </div>
              <span className="font-mono text-xl font-black">
                C$ {Number(boletaEmpleado.neto || 0).toFixed(2)}
              </span>
            </div>

            {/* Firmas de Ley */}
            <div className="pt-6 grid grid-cols-2 gap-8 text-center text-xs">
              <div>
                <div className="border-t border-slate-300 pt-1">
                  <span className="font-bold text-slate-800 block">{boletaEmpleado.empleadoNombre}</span>
                  <span className="text-[10px] text-slate-400">Recibí Conforme (Colaborador)</span>
                </div>
              </div>
              <div>
                <div className="border-t border-slate-300 pt-1">
                  <span className="font-bold text-slate-800 block">Sigma ERP S.A.</span>
                  <span className="text-[10px] text-slate-400">Recursos Humanos / Gerencia</span>
                </div>
              </div>
            </div>

            <div className="pt-3 flex justify-between items-center border-t border-slate-100">
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 cursor-pointer shadow-xs"
              >
                <Printer size={14} /> Imprimir Comprobante
              </button>

              <button
                onClick={() => setShowBoletaModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: IMPRESION MASIVA DE BOLETAS */}
      {/* ========================================================================= */}
      {showBatchBoletasModal && selectedPlanilla && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-center">
              <div>
                <h3 className="font-black text-slate-900 text-base">Boletas Masivas de Nómina</h3>
                <p className="text-xs text-slate-500">Período {selectedPlanilla.periodo} • {selectedPlanilla.detalles?.length || 0} boletas preparadas</p>
              </div>
              <button onClick={() => setShowBatchBoletasModal(false)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
            </div>

            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2 divide-y divide-slate-200">
              {selectedPlanilla.detalles?.map((det, idx) => (
                <div key={det.id || idx} className="pt-3 space-y-2 text-xs">
                  <div className="flex justify-between items-center font-bold">
                    <span className="text-slate-900 text-sm">{det.empleadoNombre}</span>
                    <span className="font-mono text-emerald-700">Neto: C$ {Number(det.neto).toFixed(2)}</span>
                  </div>
                  <div className={`grid ${parametros.inscritoInss ? 'grid-cols-3' : 'grid-cols-2'} gap-2 text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg`}>
                    <div>Bruto: C$ {Number(det.totalDevengado || det.salarioBase).toFixed(2)}</div>
                    {parametros.inscritoInss ? (
                      <>
                        <div>INSS ({parametros.inssLaboralPct}%): - C$ {Number(det.inssLaboral || 0).toFixed(2)}</div>
                        <div>IR: - C$ {Number(det.impuestoRenta || 0).toFixed(2)}</div>
                      </>
                    ) : (
                      <div>Deducciones: - C$ {Number(det.otrasDeducciones || 0).toFixed(2)}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 flex justify-between items-center border-t border-slate-100">
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 cursor-pointer shadow-xs"
              >
                <Printer size={14} /> Imprimir Lote Completo
              </button>

              <button
                onClick={() => setShowBatchBoletasModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRAR / EDITAR ASISTENCIA */}
      {/* ========================================================================= */}
      {showModalAsistencia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base">
                {asisForm.id ? 'Editar Registro de Asistencia' : 'Registrar Asistencia / Incidencia'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModalAsistencia(false)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveAsistencia} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Colaborador (*)</label>
                <select
                  required
                  value={asisForm.empleadoId || ''}
                  onChange={(e) => setAsisForm({ ...asisForm, empleadoId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                >
                  <option value="">-- Seleccionar --</option>
                  {empleados.map(e => (
                    <option key={e.id} value={e.id}>{e.nombres} {e.apellidos}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha (*)</label>
                  <input
                    type="date"
                    required
                    value={asisForm.fecha || fechaAsistencia}
                    onChange={(e) => setAsisForm({ ...asisForm, fecha: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estado (*)</label>
                  <select
                    value={asisForm.estado || 'Presente'}
                    onChange={(e) => {
                      const nextEstado = e.target.value as RegistroAsistencia['estado'];
                      setAsisForm({
                        ...asisForm,
                        estado: nextEstado,
                        ...(nextEstado === 'Falta' ? { horasExtras: 0, minutosTardanza: 0 } : {})
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                  >
                    <option value="Presente">Presente</option>
                    <option value="Tardanza">Tardanza</option>
                    <option value="Falta">Falta / Ausencia</option>
                    <option value="Permiso">Permiso</option>
                    <option value="Licencia">Licencia / Vacaciones</option>
                  </select>
                </div>
              </div>

              {asisForm.estado !== 'Falta' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Hora Entrada</label>
                      <input
                        type="time"
                        value={asisForm.horaEntrada || parametros.horaEntradaEstandar}
                        onChange={(e) => {
                          const nextHora = e.target.value;
                          const minTard = calcularMinutosTardanza(nextHora, parametros.horaEntradaEstandar, parametros.toleranciaTardanzaMin);
                          setAsisForm({
                            ...asisForm,
                            horaEntrada: nextHora,
                            minutosTardanza: minTard,
                            estado: minTard > 0 ? 'Tardanza' : (asisForm.estado === 'Tardanza' ? 'Presente' : asisForm.estado)
                          });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Hora Salida</label>
                      <input
                        type="time"
                        value={asisForm.horaSalida || parametros.horaSalidaEstandar}
                        onChange={(e) => setAsisForm({ ...asisForm, horaSalida: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Tardanza (Minutos)</label>
                    <input
                      type="number"
                      min="0"
                      value={asisForm.minutosTardanza || 0}
                      onChange={(e) => setAsisForm({ ...asisForm, minutosTardanza: Math.max(0, Number(e.target.value)) })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observación</label>
                <input
                  type="text"
                  value={asisForm.observacion || ''}
                  onChange={(e) => setAsisForm({ ...asisForm, observacion: e.target.value })}
                  placeholder="Motivo o justificación..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-slate-400"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModalAsistencia(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs cursor-pointer"
                >
                  Guardar Asistencia
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: NUEVA LIQUIDACION */}
      {/* ========================================================================= */}
      {showModalLiquidacion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <h3 className="font-black text-slate-900 text-base">Nueva Liquidación / Finiquito</h3>
            <form onSubmit={handleSaveLiquidacion} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Colaborador (*)</label>
                <select
                  required
                  value={liqForm.empleadoId || ''}
                  onChange={(e) => setLiqForm({ ...liqForm, empleadoId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Seleccionar --</option>
                  {empleados.filter(e => e.estado === 'Activo' || !e.estado).map(e => (
                    <option key={e.id} value={e.id}>{e.nombres} {e.apellidos} ({e.cargo})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Salida (*)</label>
                  <input
                    type="date"
                    required
                    value={liqForm.fechaSalida || ''}
                    onChange={(e) => setLiqForm({ ...liqForm, fechaSalida: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Motivo Salida (*)</label>
                  <select
                    value={liqForm.motivoSalida || 'Renuncia Voluntaria'}
                    onChange={(e) => setLiqForm({ ...liqForm, motivoSalida: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="Renuncia Voluntaria">Renuncia Voluntaria</option>
                    <option value="Despido Injustificado">Despido Injustificado</option>
                    <option value="Fin de Contrato">Fin de Contrato</option>
                    <option value="Mutuo Acuerdo">Mutuo Acuerdo</option>
                    <option value="Jubilación">Jubilación</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Días Vacaciones Pendientes</label>
                  <input
                    type="number"
                    step="0.5"
                    value={liqForm.diasVacacionesPendientes ?? 0}
                    onChange={(e) => setLiqForm({ ...liqForm, diasVacacionesPendientes: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Salario Pendiente (C$)</label>
                  <input
                    type="number"
                    value={liqForm.salarioPendiente ?? 0}
                    onChange={(e) => setLiqForm({ ...liqForm, salarioPendiente: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Origen de Fondos (*)</label>
                  <select
                    value={liqForm.origenFondos}
                    onChange={(e) => setLiqForm({ ...liqForm, origenFondos: e.target.value as 'CAJA' | 'BANCO' })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="CAJA">Caja General</option>
                    <option value="BANCO">Banco / Transferencia</option>
                  </select>
                </div>
                {liqForm.origenFondos === 'BANCO' && bankAccounts.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Cuenta Bancaria</label>
                    <select
                      value={liqForm.cuentaBancariaId || bankAccounts[0]?.id || ''}
                      onChange={(e) => setLiqForm({ ...liqForm, cuentaBancariaId: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                    >
                      {bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>{b.nombre}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Vista Previa de la Liquidación */}
              {(() => {
                const prev = calculateLiquidacionPreview();
                if (!prev) return null;
                return (
                  <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs space-y-1">
                    <span className="font-black text-emerald-950 block">Resumen del Finiquito:</span>
                    <div className="flex justify-between text-slate-700">
                      <span>Indemnización por Antigüedad:</span>
                      <span className="font-mono font-bold">C$ {Number(prev.indemnizacion).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span>Vacaciones Truncas:</span>
                      <span className="font-mono font-bold">C$ {Number(prev.vacacionesTruncas).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span>Aguinaldo Trunco:</span>
                      <span className="font-mono font-bold">C$ {Number(prev.aguinaldoTrunco).toFixed(2)}</span>
                    </div>
                    <div className="pt-1 border-t border-emerald-200 flex justify-between font-black text-emerald-950">
                      <span>Total Neto a Pagar:</span>
                      <span className="font-mono text-emerald-800">C$ {Number(prev.montoNeto).toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModalLiquidacion(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs"
                >
                  Generar Finiquito
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: VER FINIQUITO DE LIQUIDACION */}
      {/* ========================================================================= */}
      {showViewLiqModal && selectedLiquidacion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-center">
              <div>
                <h3 className="font-black text-slate-900 text-base">Acta Oficial de Finiquito Laboral</h3>
                <p className="text-xs text-slate-500">Sigma ERP S.A. • Rescisión de Contrato</p>
              </div>
              <button onClick={() => setShowViewLiqModal(false)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <p className="font-bold text-slate-900">{selectedLiquidacion.empleadoNombre}</p>
                <p className="text-slate-500 text-[11px]">{selectedLiquidacion.cargo} • {selectedLiquidacion.departamento}</p>
                <p className="text-slate-500 text-[11px] mt-1">
                  Ingreso: {selectedLiquidacion.fechaIngreso} | Salida: {selectedLiquidacion.fechaSalida}
                </p>
                <p className="text-emerald-700 font-bold text-[11px]">Motivo: {selectedLiquidacion.motivoSalida}</p>
              </div>

              <div className="space-y-1.5 border-t border-b border-slate-100 py-3 font-mono">
                <div className="flex justify-between text-slate-700">
                  <span>Indemnización por Años de Servicio:</span>
                  <span className="font-bold">C$ {Number(selectedLiquidacion.indemnizacion).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Vacaciones Truncas:</span>
                  <span className="font-bold">C$ {Number(selectedLiquidacion.vacacionesTruncas).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Aguinaldo Trunco:</span>
                  <span className="font-bold">C$ {Number(selectedLiquidacion.aguinaldoTrunco).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Salario Pendiente:</span>
                  <span className="font-bold">C$ {Number(selectedLiquidacion.salarioPendiente).toFixed(2)}</span>
                </div>
              </div>

              <div className="flex justify-between items-center pt-2 font-black text-slate-900 text-sm bg-emerald-50 p-3 rounded-xl border border-emerald-150">
                <span>TOTAL LIQUIDACIÓN NETO:</span>
                <span className="font-mono text-emerald-800 text-base">
                  C$ {Number(selectedLiquidacion.montoNeto).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="pt-3 flex justify-between items-center border-t border-slate-100">
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 cursor-pointer shadow-xs"
              >
                <Printer size={14} /> Imprimir Finiquito
              </button>

              <button
                onClick={() => setShowViewLiqModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: SOLICITUD DE VACACIONES */}
      {/* ========================================================================= */}
      {showModalVac && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="font-black text-slate-900 text-base">Solicitud de Vacaciones</h3>
            <form onSubmit={handleSaveVacaciones} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Colaborador (*)</label>
                <select
                  required
                  value={vacForm.empleadoId || ''}
                  onChange={(e) => setVacForm({ ...vacForm, empleadoId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                >
                  <option value="">-- Seleccionar --</option>
                  {empleados.map(e => (
                    <option key={e.id} value={e.id}>{e.nombres} {e.apellidos}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Inicio (*)</label>
                  <input
                    type="date"
                    required
                    value={vacForm.fechaInicio || ''}
                    onChange={(e) => setVacForm({ ...vacForm, fechaInicio: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Fin (*)</label>
                  <input
                    type="date"
                    required
                    value={vacForm.fechaFin || ''}
                    onChange={(e) => setVacForm({ ...vacForm, fechaFin: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Retorno a Labores</label>
                <input
                  type="date"
                  required
                  value={vacForm.fechaRetorno || ''}
                  onChange={(e) => setVacForm({ ...vacForm, fechaRetorno: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModalVac(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs"
                >
                  Aprobar Vacaciones
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
