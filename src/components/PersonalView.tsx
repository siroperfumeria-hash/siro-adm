import React, { useState, useEffect } from 'react';
import { 
  Users, UserPlus, Lock, Search, Briefcase, Building2, Award, Plus, 
  Edit3, Trash2, Eye, Printer, FileText, CheckCircle2, AlertCircle, 
  DollarSign, UserCheck, X, ChevronRight, Filter, 
  Grid, List, Phone, Mail, MapPin, Calendar, CreditCard, Building
} from 'lucide-react';
import { Empleado, Departamento, Puesto } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { safeFetchJson, authHeaders } from '../utils/safeFetch';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import { escapeHtml } from '../utils/sanitizeExport';

// Default initial datasets completely clean for real operations
const DEFAULT_DEPARTAMENTOS: Departamento[] = [];

const DEFAULT_PUESTOS: Puesto[] = [];

export const DEFAULT_EMPLEADOS: Empleado[] = [];


export default function PersonalView() {
  const { can } = useUserPermissions();
  const canCrear = can('personal.crear');
  const canSalarios = can('personal.salarios');

  // Main Navigation Sub-Module Tab
  const [subTab, setSubTab] = useState<'empleados' | 'departamentos' | 'puestos'>('empleados');

  // Datasets
  const [personal, setPersonal] = useState<Empleado[]>([]);
  const [departamentos, setDepartamentos] = useState<Departamento[]>([]);
  const [puestos, setPuestos] = useState<Puesto[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDepartment, setFilterDepartment] = useState('todos');
  const [filterStatus, setFilterStatus] = useState('todos');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modals state
  const [showEmployeeModal, setShowEmployeeModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Empleado | null>(null);
  const [viewingEmployee, setViewingEmployee] = useState<Empleado | null>(null);

  const [showDeptModal, setShowDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<Departamento | null>(null);

  const [showPuestoModal, setShowPuestoModal] = useState(false);
  const [editingPuesto, setEditingPuesto] = useState<Puesto | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showPersonalToast = (text: string, type: 'success' | 'error' = 'error') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(prev => (prev?.text === text ? null : prev)), 5000);
  };
  const [confirmConfig, setConfirmConfig] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'warning' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // -----------------------------------------------------------------
  // FORM STATES: EMPLEADO
  // -----------------------------------------------------------------
  const [empForm, setEmpForm] = useState<Partial<Empleado>>({
    codigoEmpleado: '',
    dni: '',
    nombres: '',
    apellidos: '',
    cargo: '',
    departamento: '',
    salarioBase: '',
    periodoPago: 'Mensual',
    fechaIngreso: new Date().toISOString().split('T')[0],
    fechaNacimiento: '',
    estado: 'Activo',
    telefono: '',
    email: '',
    direccion: '',
    tipoContrato: 'Indefinido',
    banco: 'BAC Credomatic',
    tipoCuenta: 'Ahorros',
    ctaBancaria: '',
    metodoPago: 'Transferencia Bancaria',
    contactoEmergencia: '',
    telefonoEmergencia: ''
  });

  // -----------------------------------------------------------------
  // FORM STATES: DEPARTAMENTO
  // -----------------------------------------------------------------
  const [deptForm, setDeptForm] = useState<Partial<Departamento>>({
    codigo: '',
    nombre: '',
    responsable: '',
    presupuestoAnual: 0,
    descripcion: '',
    estado: 'Activo'
  });

  // -----------------------------------------------------------------
  // FORM STATES: PUESTO
  // -----------------------------------------------------------------
  const [puestoForm, setPuestoForm] = useState<Partial<Puesto>>({
    codigo: '',
    titulo: '',
    departamento: '',
    salarioMin: 15000,
    salarioMax: 30000,
    nivelRequerido: 'Semi-Senior',
    descripcion: '',
    estado: 'Activo'
  });

  // -----------------------------------------------------------------
  // INITIAL DATA FETCH & LOCAL STORAGE FALLBACK
  // -----------------------------------------------------------------
  const loadInitialData = async () => {
    setLoading(true);
    try {
      // 1. Fetch Personal
      let empData: Empleado[] = [];
      const jsonEmp = await safeFetchJson<Empleado[]>('/api/personal');
      if (Array.isArray(jsonEmp) && jsonEmp.length > 0) {
        empData = jsonEmp;
      }
      if (empData.length === 0) {
        const local = localStorage.getItem('erp_personal_empleados');
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              // Discard legacy demo data
              const hasLegacy = parsed.some((e: any) => e.codigoEmpleado === 'EMP-001' || e.dni === '001-150890-0012K');
              if (!hasLegacy) {
                empData = parsed;
              }
            }
          } catch {}
        }
      }
      setPersonal(empData);
      localStorage.setItem('erp_personal_empleados', JSON.stringify(empData));

      // 2. Fetch Departamentos
      let deptData: Departamento[] = [];
      const jsonDept = await safeFetchJson<Departamento[]>('/api/personal/departamentos');
      if (Array.isArray(jsonDept) && jsonDept.length > 0) {
        deptData = jsonDept;
      }
      if (deptData.length === 0) {
        const local = localStorage.getItem('erp_personal_departamentos');
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              const hasLegacy = parsed.some((d: any) => d.id === 'dept_1' || d.codigo === 'DEP-ADM');
              if (!hasLegacy) {
                deptData = parsed;
              }
            }
          } catch {}
        }
      }
      setDepartamentos(deptData);
      localStorage.setItem('erp_personal_departamentos', JSON.stringify(deptData));

      // 3. Fetch Puestos
      let puestoData: Puesto[] = [];
      const jsonPuesto = await safeFetchJson<Puesto[]>('/api/personal/puestos');
      if (Array.isArray(jsonPuesto) && jsonPuesto.length > 0) {
        puestoData = jsonPuesto;
      }
      if (puestoData.length === 0) {
        const local = localStorage.getItem('erp_personal_puestos');
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              const hasLegacy = parsed.some((p: any) => p.id === 'pst_1' || p.codigo === 'PST-CONT');
              if (!hasLegacy) {
                puestoData = parsed;
              }
            }
          } catch {}
        }
      }
      setPuestos(puestoData);
      localStorage.setItem('erp_personal_puestos', JSON.stringify(puestoData));

    } catch (e) {
      console.warn('Fallback loading Personal module data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  // Sync helpers to API and LocalStorage
  const saveEmployeesList = async (newList: Empleado[]) => {
    setPersonal(newList);
    localStorage.setItem('erp_personal_empleados', JSON.stringify(newList));
  };

  const saveDepartmentsList = async (newList: Departamento[]) => {
    setDepartamentos(newList);
    localStorage.setItem('erp_personal_departamentos', JSON.stringify(newList));
  };

  const savePuestosList = async (newList: Puesto[]) => {
    setPuestos(newList);
    localStorage.setItem('erp_personal_puestos', JSON.stringify(newList));
  };

  // Helper for generating consecutive employee code (e.g. EMP-001, EMP-002, ...)
  const generateConsecutiveCode = (list: Empleado[]) => {
    let maxVal = 0;
    list.forEach(e => {
      if (e.codigoEmpleado) {
        const match = e.codigoEmpleado.match(/\d+/);
        if (match) {
          const val = parseInt(match[0], 10);
          if (val > maxVal) maxVal = val;
        }
      }
    });
    return `EMP-${(maxVal + 1).toString().padStart(3, '0')}`;
  };

  // -----------------------------------------------------------------
  // HANDLERS: EMPLEADO (Ingresar / Editar / Eliminar)
  // -----------------------------------------------------------------
  const handleOpenNewEmployee = () => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para registrar colaboradores.');
      return;
    }
    setEditingEmployee(null);
    const autoCode = generateConsecutiveCode(personal);
    setEmpForm({
      codigoEmpleado: autoCode,
      dni: '',
      nombres: '',
      apellidos: '',
      cargo: puestos.length > 0 ? puestos[0].titulo : 'Auxiliar',
      departamento: departamentos.length > 0 ? departamentos[0].nombre : 'Administración y Finanzas',
      salarioBase: canSalarios ? (puestos.length > 0 ? puestos[0].salarioMin : 15000) : 0,
      periodoPago: 'Mensual',
      fechaIngreso: new Date().toISOString().split('T')[0],
      fechaNacimiento: '',
      estado: 'Activo',
      telefono: '',
      email: '',
      direccion: '',
      tipoContrato: 'Indefinido',
      banco: 'BAC Credomatic',
      tipoCuenta: 'Ahorros Cordobas',
      ctaBancaria: '',
      metodoPago: 'Transferencia Bancaria',
      contactoEmergencia: '',
      telefonoEmergencia: ''
    });
    setErrorMsg('');
    setShowEmployeeModal(true);
  };

  const handleOpenEditEmployee = (emp: Empleado) => {
    if (!canCrear && !canSalarios) return;
    setEditingEmployee(emp);
    setEmpForm({
      ...emp,
      periodoPago: emp.periodoPago || 'Mensual'
    });
    setErrorMsg('');
    setShowEmployeeModal(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee && !canCrear) {
      setErrorMsg('No tiene permiso para registrar nuevos colaboradores.');
      return;
    }
    if (editingEmployee && !canCrear && !canSalarios) {
      setErrorMsg('No tiene permiso para modificar expedientes.');
      return;
    }
    if (!empForm.dni || !empForm.nombres || !empForm.apellidos || (canSalarios && !empForm.salarioBase && empForm.salarioBase !== 0)) {
      setErrorMsg('Por favor complete los campos obligatorios (*)');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      const empId = editingEmployee ? editingEmployee.id : `emp_${Date.now()}`;
      const autoCode = generateConsecutiveCode(personal);
      const effectiveSalary = canSalarios
        ? Number(empForm.salarioBase || 0)
        : Number(editingEmployee?.salarioBase || 0);

      const updatedEmp: Empleado = {
        id: empId,
        codigoEmpleado: empForm.codigoEmpleado ? empForm.codigoEmpleado.trim() : autoCode,
        dni: empForm.dni.trim(),
        nombres: empForm.nombres.trim(),
        apellidos: empForm.apellidos.trim(),
        cargo: empForm.cargo || 'Auxiliar',
        departamento: empForm.departamento || 'General',
        salarioBase: effectiveSalary,
        periodoPago: empForm.periodoPago || 'Mensual',
        fechaIngreso: empForm.fechaIngreso || new Date().toISOString().split('T')[0],
        fechaNacimiento: empForm.fechaNacimiento || '',
        estado: empForm.estado || 'Activo',
        telefono: empForm.telefono || '',
        email: empForm.email || '',
        direccion: empForm.direccion || '',
        tipoContrato: empForm.tipoContrato || 'Indefinido',
        banco: empForm.banco || '',
        tipoCuenta: empForm.tipoCuenta || '',
        ctaBancaria: empForm.ctaBancaria || '',
        metodoPago: empForm.metodoPago || 'Transferencia Bancaria',
        contactoEmergencia: empForm.contactoEmergencia || '',
        telefonoEmergencia: empForm.telefonoEmergencia || ''
      };

      // Try API request first
      fetch('/api/personal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(updatedEmp)
      }).catch(err => console.log('Backend sync offline:', err));

      let newList: Empleado[];
      if (editingEmployee) {
        newList = personal.map(p => p.id === editingEmployee.id ? updatedEmp : p);
      } else {
        newList = [updatedEmp, ...personal];
      }

      await saveEmployeesList(newList);
      setShowEmployeeModal(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al guardar colaborador');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEmployee = (empId: string | number) => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para eliminar colaboradores.');
      return;
    }
    setConfirmConfig({
      title: 'Eliminar Colaborador',
      message: '¿Está seguro de eliminar el expediente de este colaborador?',
      confirmLabel: 'Eliminar Expediente',
      variant: 'danger',
      onConfirm: async () => {
        const newList = personal.filter(p => p.id !== empId);
        await saveEmployeesList(newList);
        fetch(`/api/personal/${empId}`, { method: 'DELETE', headers: authHeaders() }).catch(() => {});
        showPersonalToast('Expediente de colaborador eliminado.', 'success');
      }
    });
  };

  // -----------------------------------------------------------------
  // HANDLERS: DEPARTAMENTO (Crear / Editar / Eliminar)
  // -----------------------------------------------------------------
  const handleOpenNewDept = () => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para crear departamentos.');
      return;
    }
    setEditingDept(null);
    const nextCode = `DEP-${(departamentos.length + 1).toString().padStart(2, '0')}`;
    setDeptForm({
      codigo: nextCode,
      nombre: '',
      responsable: '',
      presupuestoAnual: 100000,
      descripcion: '',
      estado: 'Activo'
    });
    setErrorMsg('');
    setShowDeptModal(true);
  };

  const handleOpenEditDept = (dept: Departamento) => {
    if (!canCrear) return;
    setEditingDept(dept);
    setDeptForm({ ...dept });
    setErrorMsg('');
    setShowDeptModal(true);
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrear) {
      setErrorMsg('No tiene permiso para gestionar departamentos.');
      return;
    }
    if (!deptForm.nombre || !deptForm.codigo) {
      setErrorMsg('El código y nombre del departamento son obligatorios.');
      return;
    }

    try {
      setSubmitting(true);
      const deptId = editingDept ? editingDept.id : `dept_${Date.now()}`;
      const newDept: Departamento = {
        id: deptId,
        codigo: deptForm.codigo.trim().toUpperCase(),
        nombre: deptForm.nombre.trim(),
        responsable: deptForm.responsable || 'No asignado',
        presupuestoAnual: Number(deptForm.presupuestoAnual || 0),
        descripcion: deptForm.descripcion || '',
        estado: deptForm.estado || 'Activo'
      };

      fetch('/api/personal/departamentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(newDept)
      }).catch(() => {});

      let newList: Departamento[];
      if (editingDept) {
        newList = departamentos.map(d => d.id === editingDept.id ? newDept : d);
      } else {
        newList = [...departamentos, newDept];
      }

      await saveDepartmentsList(newList);
      setShowDeptModal(false);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDept = (deptId: string | number) => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para eliminar departamentos.');
      return;
    }
    const deptObj = departamentos.find(d => d.id === deptId);
    if (deptObj) {
      const assignedCount = personal.filter(p => p.departamento === deptObj.nombre).length;
      if (assignedCount > 0) {
        showPersonalToast(`No se puede eliminar el departamento "${deptObj.nombre}" porque tiene ${assignedCount} colaborador(es) asignado(s).`);
        return;
      }
    }

    setConfirmConfig({
      title: 'Eliminar Departamento',
      message: '¿Está seguro de eliminar este departamento?',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        const newList = departamentos.filter(d => d.id !== deptId);
        await saveDepartmentsList(newList);
        fetch(`/api/personal/departamentos/${deptId}`, { method: 'DELETE', headers: authHeaders() }).catch(() => {});
        showPersonalToast('Departamento eliminado correctamente.', 'success');
      }
    });
  };

  // -----------------------------------------------------------------
  // HANDLERS: PUESTO (Crear / Editar / Eliminar)
  // -----------------------------------------------------------------
  const handleOpenNewPuesto = () => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para crear puestos laborales.');
      return;
    }
    setEditingPuesto(null);
    const nextCode = `PST-${(puestos.length + 1).toString().padStart(3, '0')}`;
    setPuestoForm({
      codigo: nextCode,
      titulo: '',
      departamento: departamentos.length > 0 ? departamentos[0].nombre : 'Administración y Finanzas',
      salarioMin: 15000,
      salarioMax: 25000,
      nivelRequerido: 'Semi-Senior',
      descripcion: '',
      estado: 'Activo'
    });
    setErrorMsg('');
    setShowPuestoModal(true);
  };

  const handleOpenEditPuesto = (pst: Puesto) => {
    if (!canCrear) return;
    setEditingPuesto(pst);
    setPuestoForm({ ...pst });
    setErrorMsg('');
    setShowPuestoModal(true);
  };

  const handleSavePuesto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCrear) {
      setErrorMsg('No tiene permiso para gestionar puestos laborales.');
      return;
    }
    if (!puestoForm.titulo || !puestoForm.codigo || !puestoForm.departamento) {
      setErrorMsg('Complete el título, código y departamento del puesto.');
      return;
    }

    try {
      setSubmitting(true);
      const pstId = editingPuesto ? editingPuesto.id : `puesto_${Date.now()}`;
      const newPuesto: Puesto = {
        id: pstId,
        codigo: puestoForm.codigo.trim().toUpperCase(),
        titulo: puestoForm.titulo.trim(),
        departamento: puestoForm.departamento,
        salarioMin: Number(puestoForm.salarioMin || 0),
        salarioMax: Number(puestoForm.salarioMax || 0),
        nivelRequerido: puestoForm.nivelRequerido || 'Semi-Senior',
        descripcion: puestoForm.descripcion || '',
        estado: puestoForm.estado || 'Activo'
      };

      fetch('/api/personal/puestos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(newPuesto)
      }).catch(() => {});

      let newList: Puesto[];
      if (editingPuesto) {
        newList = puestos.map(p => p.id === editingPuesto.id ? newPuesto : p);
      } else {
        newList = [...puestos, newPuesto];
      }

      await savePuestosList(newList);
      setShowPuestoModal(false);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePuesto = (pstId: string | number) => {
    if (!canCrear) {
      showPersonalToast('No tiene permiso para eliminar puestos laborales.');
      return;
    }
    const pstObj = puestos.find(p => p.id === pstId);
    if (pstObj) {
      const assignedCount = personal.filter(p => p.cargo === pstObj.titulo).length;
      if (assignedCount > 0) {
        showPersonalToast(`No se puede eliminar el puesto "${pstObj.titulo}" porque hay ${assignedCount} colaborador(es) en este cargo.`);
        return;
      }
    }

    setConfirmConfig({
      title: 'Eliminar Puesto Laboral',
      message: '¿Desea eliminar este puesto laboral?',
      confirmLabel: 'Eliminar',
      variant: 'danger',
      onConfirm: async () => {
        const newList = puestos.filter(p => p.id !== pstId);
        await savePuestosList(newList);
        fetch(`/api/personal/puestos/${pstId}`, { method: 'DELETE', headers: authHeaders() }).catch(() => {});
        showPersonalToast('Puesto laboral eliminado correctamente.', 'success');
      }
    });
  };

  // -----------------------------------------------------------------
  // PRINT FICHA DE EMPLEADO (PDF GENERATOR)
  // -----------------------------------------------------------------
  const handlePrintEmployeeProfile = (emp: Empleado) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>Ficha de Empleado - ${escapeHtml(emp.nombres)} ${escapeHtml(emp.apellidos)}</title>
        <style>
          body { font-family: system-ui, -apple-system, sans-serif; padding: 30px; color: #0f172a; font-size: 12px; }
          .header { border-b: 2px solid #3b82f6; padding-bottom: 15px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; }
          .title { font-size: 20px; font-weight: 800; color: #1e3a8a; margin: 0; }
          .subtitle { font-size: 11px; color: #64748b; margin-top: 4px; font-weight: bold; }
          .badge { padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 10px; text-transform: uppercase; background: #dcfce7; color: #15803d; }
          .section-title { font-size: 13px; font-weight: bold; text-transform: uppercase; color: #1e40af; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-top: 20px; margin-bottom: 12px; }
          .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
          .field { background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #f1f5f9; }
          .label { font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase; display: block; }
          .value { font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; }
          .footer { margin-top: 40px; pt: 20px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; }
          .sig-box { width: 40%; text-align: center; border-top: 1px solid #94a3b8; padding-top: 6px; font-size: 11px; font-weight: bold; color: #475569; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">EXPEDIENTE OFICIAL DE EMPLEADO</h1>
            <div class="subtitle">SIGMA ERP • DEPARTAMENTO DE RECURSOS HUMANOS & PERSONAL</div>
          </div>
          <span class="badge">${escapeHtml(emp.estado)}</span>
        </div>

        <div class="section-title">1. Identificación y Datos Personales</div>
        <div class="grid">
          <div class="field"><span class="label">Código de Empleado</span><div class="value">${escapeHtml(emp.codigoEmpleado || 'EMP-000')}</div></div>
          <div class="field"><span class="label">Cédula de Identidad</span><div class="value">${escapeHtml(emp.dni)}</div></div>
          <div class="field"><span class="label">Nombres Completos</span><div class="value">${escapeHtml(emp.nombres)}</div></div>
          <div class="field"><span class="label">Apellidos Completos</span><div class="value">${escapeHtml(emp.apellidos)}</div></div>
          <div class="field"><span class="label">Teléfono Móvil</span><div class="value">${escapeHtml(emp.telefono || 'No registrado')}</div></div>
          <div class="field"><span class="label">Correo Electrónico</span><div class="value">${escapeHtml(emp.email || 'No registrado')}</div></div>
          <div class="field" style="grid-column: span 2;"><span class="label">Dirección Domiciliar</span><div class="value">${escapeHtml(emp.direccion || 'No registrada')}</div></div>
        </div>

        <div class="section-title">2. Estructura Laboral y Puesto</div>
        <div class="grid">
          <div class="field"><span class="label">Departamento Asignado</span><div class="value">${escapeHtml(emp.departamento)}</div></div>
          <div class="field"><span class="label">Cargo / Puesto Laboral</span><div class="value">${escapeHtml(emp.cargo)}</div></div>
          <div class="field"><span class="label">Tipo de Contrato</span><div class="value">${escapeHtml(emp.tipoContrato || 'Indefinido')}</div></div>
          <div class="field"><span class="label">Fecha de Ingreso</span><div class="value">${escapeHtml(emp.fechaIngreso)}</div></div>
        </div>

        <div class="section-title">3. Compensación, Periodo de Pago y Datos Bancarios</div>
        <div class="grid">
          <div class="field"><span class="label">Salario Base / Remuneración</span><div class="value" style="color: #2563eb;">${canSalarios ? `C$ ${Number(emp.salarioBase).toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'Restringido (Sin permiso)'}</div></div>
          <div class="field"><span class="label">Periodo de Pago</span><div class="value" style="color: #4f46e5;">${escapeHtml(emp.periodoPago || 'Mensual')}</div></div>
          <div class="field"><span class="label">Método de Pago</span><div class="value">${escapeHtml(emp.metodoPago || 'Transferencia Bancaria')}</div></div>
          <div class="field"><span class="label">Institución Bancaria</span><div class="value">${escapeHtml(emp.banco || 'BAC Credomatic')}</div></div>
          <div class="field" style="grid-column: span 2;"><span class="label">Número de Cuenta / CCI</span><div class="value">${escapeHtml(emp.ctaBancaria || 'No configurada')}</div></div>
        </div>

        <div class="section-title">4. Contacto de Emergencia</div>
        <div class="grid">
          <div class="field"><span class="label">Nombre Contacto</span><div class="value">${escapeHtml(emp.contactoEmergencia || 'No registrado')}</div></div>
          <div class="field"><span class="label">Teléfono Emergencia</span><div class="value">${escapeHtml(emp.telefonoEmergencia || 'No registrado')}</div></div>
        </div>

        <div class="footer">
          <div class="sig-box">Firma Colaborador</div>
          <div class="sig-box">Firma y Sello Recursos Humanos</div>
        </div>

        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  // -----------------------------------------------------------------
  // FILTERED EMPLOYEES COMPUTATION
  // -----------------------------------------------------------------
  const filteredEmployees = personal.filter(e => {
    const search = searchTerm.toLowerCase();
    const matchesSearch = 
      e.nombres.toLowerCase().includes(search) ||
      e.apellidos.toLowerCase().includes(search) ||
      e.dni.toLowerCase().includes(search) ||
      (e.codigoEmpleado && e.codigoEmpleado.toLowerCase().includes(search)) ||
      e.cargo.toLowerCase().includes(search) ||
      e.departamento.toLowerCase().includes(search);

    const matchesDept = filterDepartment === 'todos' || e.departamento === filterDepartment;
    const matchesStatus = filterStatus === 'todos' || e.estado === filterStatus;

    return matchesSearch && matchesDept && matchesStatus;
  });

  // KPI Calculations
  const totalEmployees = personal.length;
  const activeEmployees = personal.filter(e => e.estado === 'Activo').length;
  const totalPayroll = personal.filter(e => e.estado === 'Activo').reduce((sum, e) => sum + Number(e.salarioBase || 0), 0);
  const activeDepartmentsCount = departamentos.filter(d => d.estado === 'Activo').length;

  return (
    <div className="space-y-2.5 pb-4">
      {toastMsg && (
        <div className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 shadow-xs ${
          toastMsg.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{toastMsg.text}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="opacity-70 hover:opacity-100 cursor-pointer"><X size={14} /></button>
        </div>
      )}

      {/* HEADER COMPACTO + PESTAÑAS + ACCIÓN PRINCIPAL EN UNA SOLA FILA */}
      <div className="bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
            <Users size={17} />
          </div>
          <h1 className="text-base font-black text-slate-900 tracking-tight truncate">
            Gestión de Personal
          </h1>
        </div>

        {/* SUB-MODULE NAVIGATION TABS INTEGRADAS */}
        <div className="flex flex-wrap items-center gap-1 bg-slate-100/90 p-1 rounded-lg border border-slate-200/70">
          <button
            type="button"
            onClick={() => setSubTab('empleados')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === 'empleados'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            <Users size={13} />
            <span>Directorio ({personal.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('departamentos')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === 'departamentos'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            <Building2 size={13} />
            <span>Departamentos ({departamentos.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('puestos')}
            className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === 'puestos'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            <Briefcase size={13} />
            <span>Puestos y Cargos ({puestos.length})</span>
          </button>
        </div>

        {/* TOP ACTION BUTTON DEPENDING ON ACTIVE SUBTAB */}
        {canCrear && (
          <div className="flex items-center gap-2 shrink-0">
            {subTab === 'empleados' && (
              <button
                type="button"
                onClick={handleOpenNewEmployee}
                className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs px-3.5 py-1.5 rounded-lg shadow-2xs transition cursor-pointer active:scale-[0.98]"
              >
                <UserPlus className="w-3.5 h-3.5" /> Ingresar Empleado
              </button>
            )}

            {subTab === 'departamentos' && (
              <button
                type="button"
                onClick={handleOpenNewDept}
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-1.5 rounded-lg shadow-2xs transition cursor-pointer active:scale-[0.98]"
              >
                <Plus className="w-3.5 h-3.5" /> Nuevo Departamento
              </button>
            )}

            {subTab === 'puestos' && (
              <button
                type="button"
                onClick={handleOpenNewPuesto}
                className="flex items-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-3.5 py-1.5 rounded-lg shadow-2xs transition cursor-pointer active:scale-[0.98]"
              >
                <Briefcase className="w-3.5 h-3.5" /> Nuevo Puesto
              </button>
            )}
          </div>
        )}
      </div>

      {/* SUMMARY KPI STRIP COMPACTO */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div className="bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
          <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
            <Users size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[9.5px] uppercase font-bold text-slate-400 tracking-wider truncate">Total Colaboradores</p>
            <p className="text-base sm:text-lg font-black text-slate-900 leading-tight font-mono">{totalEmployees}</p>
          </div>
        </div>

        <div className="bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
          <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
            <UserCheck size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[9.5px] uppercase font-bold text-slate-400 tracking-wider truncate">Empleados Activos</p>
            <p className="text-base sm:text-lg font-black text-emerald-600 leading-tight font-mono">{activeEmployees}</p>
          </div>
        </div>

        <div className="bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
          <div className="p-2 bg-blue-50 text-blue-600 rounded-lg shrink-0">
            <DollarSign size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[9.5px] uppercase font-bold text-slate-400 tracking-wider truncate">Masa Salarial Mensual</p>
            <p className="text-base sm:text-lg font-black text-blue-700 leading-tight font-mono truncate">
              {canSalarios ? `C$ ${totalPayroll.toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
            </p>
          </div>
        </div>

        <div className="bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-2.5">
          <div className="p-2 bg-purple-50 text-purple-600 rounded-lg shrink-0">
            <Building2 size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[9.5px] uppercase font-bold text-slate-400 tracking-wider truncate">Departamentos Activos</p>
            <p className="text-base sm:text-lg font-black text-slate-900 leading-tight font-mono">{activeDepartmentsCount}</p>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SUB-MODULO 1: EMPLEADOS / DIRECTORIO                                      */}
      {/* ========================================================================= */}
      {subTab === 'empleados' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
          {/* SEARCH & FILTERS BAR INTEGRADA */}
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/40 flex flex-col md:flex-row gap-2 items-center justify-between">
            <div className="relative flex-1 w-full">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por código, Cédula, nombres, apellidos o puesto..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
              <div className="hidden lg:flex items-center gap-1 text-[11px] text-slate-400 font-bold">
                <Filter size={13} />
              </div>

              <select
                value={filterDepartment}
                onChange={(e) => setFilterDepartment(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="todos">Todos los Departamentos</option>
                {departamentos.map(d => (
                  <option key={d.id} value={d.nombre}>{d.nombre}</option>
                ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="todos">Todos los Estados</option>
                <option value="Activo">Activos</option>
                <option value="En Prueba">En Prueba</option>
                <option value="Inactivo">Inactivos</option>
              </select>

              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-md transition cursor-pointer ${viewMode === 'grid' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400'}`}
                  title="Vista en Tarjetas"
                >
                  <Grid size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-md transition cursor-pointer ${viewMode === 'table' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400'}`}
                  title="Vista en Tabla"
                >
                  <List size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* CONTENT: GRID VIEW OR TABLE VIEW */}
          {loading ? (
            <div className="p-12 text-center text-slate-400 text-xs font-medium">
              Cargando catálogo y expedientes de personal...
            </div>
          ) : filteredEmployees.length === 0 ? (
            <div className="p-12 text-center space-y-2.5">
              <Users className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-slate-600 text-sm font-bold">No se encontraron colaboradores registrados.</p>
              <p className="text-slate-400 text-xs">Ajuste sus filtros de búsqueda o registre un nuevo colaborador.</p>
              {canCrear && (
                <button
                  type="button"
                  onClick={handleOpenNewEmployee}
                  className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs px-3.5 py-2 rounded-lg shadow-xs transition cursor-pointer"
                >
                  <UserPlus size={14} /> Ingresar Empleado
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            /* CARDS GRID COMPACTO */
            <div className="p-3 overflow-y-auto max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[260px] md:min-h-[420px]">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
                {filteredEmployees.map((emp) => (
                  <div
                    key={emp.id}
                    className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-2xs hover:border-indigo-300 transition-all flex flex-col justify-between space-y-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-sm shrink-0">
                          {emp.nombres[0]}{emp.apellidos[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                              {emp.codigoEmpleado || 'EMP'}
                            </span>
                            <span className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded-full ${
                              emp.estado === 'Activo' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' :
                              emp.estado === 'En Prueba' ? 'bg-amber-50 text-amber-700 border border-amber-200/60' :
                              'bg-rose-50 text-rose-700 border border-rose-200/60'
                            }`}>
                              {emp.estado}
                            </span>
                          </div>
                          <h3 className="font-bold text-slate-900 leading-snug text-sm mt-0.5 truncate">
                            {emp.nombres} {emp.apellidos}
                          </h3>
                        </div>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-slate-400 font-medium">Cargo:</span>
                          <span className="font-bold text-slate-800 text-right truncate">{emp.cargo}</span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-slate-400 font-medium">Depto.:</span>
                          <span className="font-medium text-slate-700 text-right truncate">{emp.departamento}</span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-slate-400 font-medium">Cédula:</span>
                          <span className="font-mono text-slate-800">{emp.dni}</span>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-slate-400 font-medium">Ingreso:</span>
                          <span className="font-mono text-slate-700">{emp.fechaIngreso}</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 bg-slate-50/70 px-2.5 py-2 rounded-lg flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[9px] uppercase font-bold text-slate-400">Salario / Periodo</p>
                        <p className="font-mono font-black text-indigo-700 text-xs truncate">
                          {canSalarios ? `C$ ${Number(emp.salarioBase || 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
                          <span className="text-[10px] font-bold text-slate-500 ml-1">/ {emp.periodoPago || 'Mensual'}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setViewingEmployee(emp)}
                          className="p-1 bg-white hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-md border border-slate-200 transition cursor-pointer"
                          title="Ver Expediente Completo"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintEmployeeProfile(emp)}
                          className="p-1 bg-white hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-md border border-slate-200 transition cursor-pointer"
                          title="Imprimir Ficha PDF"
                        >
                          <Printer size={14} />
                        </button>
                        {(canCrear || canSalarios) && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditEmployee(emp)}
                            className="p-1 bg-white hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-md border border-slate-200 transition cursor-pointer"
                            title="Editar Empleado"
                          >
                            <Edit3 size={14} />
                          </button>
                        )}
                        {canCrear && (
                          <button
                            type="button"
                            onClick={() => handleDeleteEmployee(emp.id)}
                            className="p-1 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-md border border-slate-200 transition cursor-pointer"
                            title="Eliminar Expediente"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* TABLE VIEW MAXIMIZADA CON ENCABEZADO FIJO */
            <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-250px)] min-h-[260px] md:min-h-[420px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2 px-3.5">Código</th>
                    <th className="py-2 px-3.5">Empleado</th>
                    <th className="py-2 px-3.5">Cédula de Identidad</th>
                    <th className="py-2 px-3.5">Departamento</th>
                    <th className="py-2 px-3.5">Cargo / Puesto</th>
                    <th className="py-2 px-3.5">Contrato</th>
                    <th className="py-2 px-3.5 text-right">Salario Base</th>
                    <th className="py-2 px-3.5 text-center">Estado</th>
                    <th className="py-2 px-3.5 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50 transition">
                      <td className="py-2 px-3.5 font-mono font-bold text-slate-500 whitespace-nowrap">{emp.codigoEmpleado || 'EMP'}</td>
                      <td className="py-2 px-3.5">
                        <div className="font-bold text-slate-900">{emp.nombres} {emp.apellidos}</div>
                        <div className="text-[10.5px] text-slate-400 font-mono">{emp.email || emp.telefono || 'Sin correo'}</div>
                      </td>
                      <td className="py-2 px-3.5 font-mono text-slate-700 whitespace-nowrap">{emp.dni}</td>
                      <td className="py-2 px-3.5 font-medium text-slate-700">{emp.departamento}</td>
                      <td className="py-2 px-3.5 font-bold text-indigo-700">{emp.cargo}</td>
                      <td className="py-2 px-3.5 text-slate-600">{emp.tipoContrato || 'Indefinido'}</td>
                      <td className="py-2 px-3.5 text-right font-mono whitespace-nowrap">
                        <div className="font-black text-slate-900">
                          {canSalarios ? `C$ ${Number(emp.salarioBase || 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
                        </div>
                        <div className="text-[9.5px] font-bold text-indigo-600">
                          {emp.periodoPago || 'Mensual'}
                        </div>
                      </td>
                      <td className="py-2 px-3.5 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full ${
                          emp.estado === 'Activo' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                          emp.estado === 'En Prueba' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                          'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {emp.estado}
                        </span>
                      </td>
                      <td className="py-2 px-3.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingEmployee(emp)}
                            className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition cursor-pointer"
                            title="Ver Ficha"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintEmployeeProfile(emp)}
                            className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition cursor-pointer"
                            title="Imprimir PDF"
                          >
                            <Printer size={14} />
                          </button>
                          {(canCrear || canSalarios) && (
                            <button
                              type="button"
                              onClick={() => handleOpenEditEmployee(emp)}
                              className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition cursor-pointer"
                              title="Editar"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          {canCrear && (
                            <button
                              type="button"
                              onClick={() => handleDeleteEmployee(emp.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-MODULO 2: DEPARTAMENTOS                                                */}
      {/* ========================================================================= */}
      {subTab === 'departamentos' && (
        <div className="space-y-2.5">
          {departamentos.length === 0 ? (
            <div className="bg-white p-12 rounded-xl border border-slate-200 text-center space-y-2.5">
              <Building2 className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-slate-600 text-sm font-bold">No se registran departamentos o áreas en la empresa.</p>
              <p className="text-slate-400 text-xs">Cree su primer departamento para organizar el personal y centros de responsabilidad.</p>
              {canCrear && (
                <button
                  type="button"
                  onClick={handleOpenNewDept}
                  className="mt-1 inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-2 rounded-lg transition cursor-pointer"
                >
                  <Plus size={14} /> Registrar Primer Departamento
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
              {departamentos.map((d) => {
                const empCount = personal.filter(e => e.departamento === d.nombre).length;
                const deptSalaryTotal = personal
                  .filter(e => e.departamento === d.nombre && e.estado === 'Activo')
                  .reduce((sum, e) => sum + Number(e.salarioBase || 0), 0);

                return (
                  <div key={d.id} className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-2xs flex flex-col justify-between space-y-2.5 hover:border-blue-300 transition">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-black text-sm shrink-0">
                            <Building2 size={18} />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono font-bold text-slate-400">{d.codigo}</span>
                            <h3 className="font-bold text-slate-900 text-sm leading-tight truncate">{d.nombre}</h3>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full shrink-0 ${
                          d.estado === 'Activo' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {d.estado}
                        </span>
                      </div>

                      <p className="text-[11.5px] text-slate-500 mt-2 line-clamp-2">{d.descripcion || 'Sin descripción detallada.'}</p>

                      <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Responsable:</span>
                          <span className="font-bold text-slate-800 truncate">{d.responsable || 'No asignado'}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Personal:</span>
                          <span className="font-mono font-bold text-indigo-600">{empCount} colab.</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Carga Mensual:</span>
                          <span className="font-mono font-bold text-slate-900">
                            {canSalarios ? `C$ ${deptSalaryTotal.toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">Presupuesto Anual</span>
                        <span className="font-mono font-bold text-blue-700 text-xs">
                          {canSalarios ? `C$ ${Number(d.presupuestoAnual || 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
                        </span>
                      </div>

                      {canCrear && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEditDept(d)}
                            className="p-1 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md border border-slate-200 transition cursor-pointer"
                            title="Editar Departamento"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDept(d.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md border border-slate-200 transition cursor-pointer"
                            title="Eliminar Departamento"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUB-MODULO 3: PUESTOS Y CARGOS                                            */}
      {/* ========================================================================= */}
      {subTab === 'puestos' && (
        <div className="space-y-2.5">
          {puestos.length === 0 ? (
            <div className="bg-white p-12 rounded-xl border border-slate-200 text-center space-y-2.5">
              <Briefcase className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-slate-600 text-sm font-bold">No se registran puestos ni cargos laborales.</p>
              <p className="text-slate-400 text-xs">Defina los puestos para asignarlos a los expedientes de personal.</p>
              {canCrear && (
                <button
                  type="button"
                  onClick={handleOpenNewPuesto}
                  className="mt-1 inline-flex items-center gap-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-3.5 py-2 rounded-lg transition cursor-pointer"
                >
                  <Plus size={14} /> Registrar Primer Puesto
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="overflow-auto overscroll-x-contain max-h-[65dvh] md:max-h-[calc(100vh-215px)] min-h-[260px] md:min-h-[420px]">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 text-slate-500 font-mono text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2 px-3.5">Código</th>
                      <th className="py-2 px-3.5">Título del Puesto</th>
                      <th className="py-2 px-3.5">Departamento</th>
                      <th className="py-2 px-3.5">Nivel / Jerarquía</th>
                      <th className="py-2 px-3.5 text-right">Escala Salarial (Min - Max)</th>
                      <th className="py-2 px-3.5 text-center">Colaboradores</th>
                      <th className="py-2 px-3.5 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {puestos.map((pst) => {
                      const empCount = personal.filter(e => e.cargo === pst.titulo).length;
                      return (
                        <tr key={pst.id} className="hover:bg-slate-50 transition">
                          <td className="py-2 px-3.5 font-mono font-bold text-slate-500 whitespace-nowrap">{pst.codigo}</td>
                          <td className="py-2 px-3.5 font-bold text-slate-900">
                            {pst.titulo}
                            {pst.descripcion && <p className="text-[10.5px] font-normal text-slate-400 line-clamp-1">{pst.descripcion}</p>}
                          </td>
                          <td className="py-2 px-3.5 font-medium text-slate-700">{pst.departamento}</td>
                          <td className="py-2 px-3.5 whitespace-nowrap">
                            <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full ${
                              pst.nivelRequerido === 'Gerencial' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                              pst.nivelRequerido === 'Jefatura' ? 'bg-indigo-100 text-indigo-800 border border-indigo-200' :
                              pst.nivelRequerido === 'Senior' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                              'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}>
                              {pst.nivelRequerido || 'General'}
                            </span>
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                            {canSalarios ? `C$ ${Number(pst.salarioMin).toLocaleString('es-ES')} - C$ ${Number(pst.salarioMax).toLocaleString('es-ES')}` : 'C$ •••• - C$ ••••'}
                          </td>
                          <td className="py-2 px-3.5 text-center whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 font-mono font-bold text-slate-700 text-xs">
                              {empCount} emp
                            </span>
                          </td>
                          <td className="py-2 px-3.5 text-center whitespace-nowrap">
                            {canCrear ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditPuesto(pst)}
                                  className="p-1 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-md transition cursor-pointer"
                                  title="Editar Puesto"
                                >
                                  <Edit3 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePuesto(pst.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                                  title="Eliminar Puesto"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-semibold">Solo lectura</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* DRAWER LATERAL DERECHO: INGRESAR / EDITAR EMPLEADO                        */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {showEmployeeModal && (
          <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setShowEmployeeModal(false)}
              className="fixed inset-0 bg-slate-950/55 cursor-pointer"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="employee-drawer-title"
              className="drawer-gpu relative z-55 w-full md:w-[620px] lg:w-[680px] max-w-full h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden text-slate-900"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center justify-center shrink-0">
                    <UserPlus size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 id="employee-drawer-title" className="text-base font-extrabold text-white tracking-tight truncate">
                      {editingEmployee ? 'Editar Expediente de Colaborador' : 'Ingresar Nuevo Empleado'}
                    </h3>
                    <p className="text-xs text-slate-300 truncate">
                      Formulario completo de onboarding y datos encriptados
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEmployeeModal(false)}
                  aria-label="Cerrar panel"
                  className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveEmployee} className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-6">
                  {errorMsg && (
                    <div className="bg-rose-50 text-rose-700 text-xs p-3 rounded-xl border border-rose-200 font-bold flex items-center gap-2">
                      <AlertCircle size={16} /> {errorMsg}
                    </div>
                  )}
              {/* SECTION 1: DATOS PERSONALES */}
              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-indigo-700 bg-indigo-50/80 px-3 py-1.5 rounded-lg border border-indigo-100 flex items-center gap-2">
                  <Users size={14} /> 1. Datos Personales de Identificación
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Código Consecutivo (*)</label>
                    <input
                      type="text"
                      required
                      value={empForm.codigoEmpleado || ''}
                      onChange={(e) => setEmpForm({ ...empForm, codigoEmpleado: e.target.value })}
                      placeholder="EMP-001"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Cédula de Identidad (*)</label>
                    <input
                      type="text"
                      required
                      value={empForm.dni || ''}
                      onChange={(e) => setEmpForm({ ...empForm, dni: e.target.value })}
                      placeholder="001-150890-0012K"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Fecha Nacimiento</label>
                    <input
                      type="date"
                      value={empForm.fechaNacimiento || ''}
                      onChange={(e) => setEmpForm({ ...empForm, fechaNacimiento: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Nombres Completos (*)</label>
                    <input
                      type="text"
                      required
                      value={empForm.nombres || ''}
                      onChange={(e) => setEmpForm({ ...empForm, nombres: e.target.value })}
                      placeholder="Ej: María Alejandra"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Apellidos Completos (*)</label>
                    <input
                      type="text"
                      required
                      value={empForm.apellidos || ''}
                      onChange={(e) => setEmpForm({ ...empForm, apellidos: e.target.value })}
                      placeholder="Ej: López Ramos"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Teléfono Móvil</label>
                    <input
                      type="text"
                      value={empForm.telefono || ''}
                      onChange={(e) => setEmpForm({ ...empForm, telefono: e.target.value })}
                      placeholder="+505 8892-1029"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Correo Electrónico</label>
                    <input
                      type="email"
                      value={empForm.email || ''}
                      onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                      placeholder="empleado@empresa.com"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Dirección Domiciliar</label>
                  <input
                    type="text"
                    value={empForm.direccion || ''}
                    onChange={(e) => setEmpForm({ ...empForm, direccion: e.target.value })}
                    placeholder="Reparto o Barrio, de la iglesia 2c al lago..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              {/* SECTION 2: DATOS LABORALES & PUESTO */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-blue-700 bg-blue-50/80 px-3 py-1.5 rounded-lg border border-blue-100 flex items-center gap-2">
                  <Briefcase size={14} /> 2. Estructura Laboral y Contrato
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Departamento (*)</label>
                    <select
                      value={empForm.departamento || ''}
                      onChange={(e) => setEmpForm({ ...empForm, departamento: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      {departamentos.map(d => (
                        <option key={d.id} value={d.nombre}>{d.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Puesto / Cargo (*)</label>
                    <select
                      value={empForm.cargo || ''}
                      onChange={(e) => {
                        const selectedPuesto = puestos.find(p => p.titulo === e.target.value);
                        setEmpForm({
                          ...empForm,
                          cargo: e.target.value,
                          salarioBase: selectedPuesto ? selectedPuesto.salarioMin : empForm.salarioBase
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      {puestos.map(p => (
                        <option key={p.id} value={p.titulo}>{p.titulo} ({p.departamento})</option>
                      ))}
                      {!puestos.some(p => p.titulo === empForm.cargo) && (
                        <option value={empForm.cargo || 'Auxiliar'}>{empForm.cargo || 'Auxiliar'}</option>
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Contrato</label>
                    <select
                      value={empForm.tipoContrato || 'Indefinido'}
                      onChange={(e) => setEmpForm({ ...empForm, tipoContrato: e.target.value as any })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none"
                    >
                      <option value="Indefinido">Contrato Indefinido</option>
                      <option value="Temporal">Contrato Temporal</option>
                      <option value="Prácticas">Período de Prueba</option>
                      <option value="Servicios Profesionales">Servicios Profesionales</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Fecha de Ingreso</label>
                    <input
                      type="date"
                      value={empForm.fechaIngreso || ''}
                      onChange={(e) => setEmpForm({ ...empForm, fechaIngreso: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Estatus Laboral</label>
                    <select
                      value={empForm.estado || 'Activo'}
                      onChange={(e) => setEmpForm({ ...empForm, estado: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
                    >
                      <option value="Activo">Activo</option>
                      <option value="En Prueba">En Prueba</option>
                      <option value="Inactivo">Inactivo / Cesado</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Salario (C$) (*)</label>
                    {canSalarios ? (
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={empForm.salarioBase || ''}
                        onChange={(e) => setEmpForm({ ...empForm, salarioBase: e.target.value })}
                        placeholder="25000.00"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                    ) : (
                      <div className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-400 flex items-center gap-1.5">
                        <Lock size={12} /> C$ •••••• (Sin permiso salarial)
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Planilla / Periodo de Pago (*)</label>
                    <select
                      required
                      value={empForm.periodoPago || 'Mensual'}
                      onChange={(e) => setEmpForm({ ...empForm, periodoPago: e.target.value as any })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="Semanal">Semanal</option>
                      <option value="Quincenal">Quincenal</option>
                      <option value="Mensual">Mensual</option>
                      <option value="Por Producción">Por Producción</option>
                    </select>
                  </div>
                </div>
              </div>

                </div>

                {/* DRAWER FOOTER BUTTONS */}
                <div className="px-6 py-4 flex justify-end gap-3 border-t border-slate-200 bg-slate-50 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowEmployeeModal(false)}
                    className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-100 cursor-pointer transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer active:scale-[0.98] transition"
                  >
                    {submitting ? 'Guardando...' : editingEmployee ? 'Actualizar Empleado' : 'Guardar e Ingresar Empleado'}
                  </button>
                </div>
              </form>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* MODAL: FICHA COMPLETA (VIEW EMPLOYEES)                                    */}
      {/* ========================================================================= */}
      {viewingEmployee && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="drawer-gpu bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black">
                  {viewingEmployee.nombres[0]}{viewingEmployee.apellidos[0]}
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 leading-tight">
                    {viewingEmployee.nombres} {viewingEmployee.apellidos}
                  </h3>
                  <p className="text-xs text-indigo-600 font-bold">{viewingEmployee.cargo} • {viewingEmployee.departamento}</p>
                </div>
              </div>
              <button onClick={() => setViewingEmployee(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-400">Código de Empleado:</span>
                  <span className="font-mono font-bold text-slate-800">{viewingEmployee.codigoEmpleado || 'N/A'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Cédula de Identidad:</span>
                  <span className="font-mono font-bold text-slate-800">{viewingEmployee.dni}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Estatus en Empresa:</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">{viewingEmployee.estado}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Fecha de Ingreso:</span>
                  <span className="font-mono text-slate-800">{viewingEmployee.fechaIngreso}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-150">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Contacto Directo</span>
                  <p className="font-medium text-slate-800 flex items-center gap-1.5"><Phone size={12} className="text-indigo-500" /> {viewingEmployee.telefono || 'Sin teléfono'}</p>
                  <p className="font-medium text-slate-700 flex items-center gap-1.5 mt-1"><Mail size={12} className="text-indigo-500" /> {viewingEmployee.email || 'Sin correo'}</p>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-150">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Pago y Periodo</span>
                  <p className="font-mono font-black text-indigo-700">
                    {canSalarios ? `C$ ${Number(viewingEmployee.salarioBase).toLocaleString('es-ES', { minimumFractionDigits: 2 })}` : 'C$ ••••••'}
                    <span className="text-xs font-bold text-slate-500 ml-1">({viewingEmployee.periodoPago || 'Mensual'})</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">{viewingEmployee.banco || 'BAC'} - {viewingEmployee.ctaBancaria || 'Sin cuenta'}</p>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-between items-center">
              <button
                onClick={() => handlePrintEmployeeProfile(viewingEmployee)}
                className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs px-3.5 py-2 rounded-xl transition"
              >
                <Printer size={15} /> Imprimir Ficha PDF
              </button>

              <button
                onClick={() => setViewingEmployee(null)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl"
              >
                Cerrar
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DEPARTAMENTO (CREAR / EDITAR)                                      */}
      {/* ========================================================================= */}
      {showDeptModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="drawer-gpu bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingDept ? 'Editar Departamento' : 'Nuevo Departamento'}
              </h3>
              <button onClick={() => setShowDeptModal(false)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 text-rose-700 text-xs p-3 rounded-xl border border-rose-200 font-bold">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSaveDept} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Código Departamento (*)</label>
                <input
                  type="text"
                  required
                  value={deptForm.codigo || ''}
                  onChange={(e) => setDeptForm({ ...deptForm, codigo: e.target.value })}
                  placeholder="DEP-ADM"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nombre del Departamento (*)</label>
                <input
                  type="text"
                  required
                  value={deptForm.nombre || ''}
                  onChange={(e) => setDeptForm({ ...deptForm, nombre: e.target.value })}
                  placeholder="Administración y Finanzas"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Director / Responsable</label>
                <input
                  type="text"
                  value={deptForm.responsable || ''}
                  onChange={(e) => setDeptForm({ ...deptForm, responsable: e.target.value })}
                  placeholder="Lic. Claudia Ruiz"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Presupuesto Anual (C$)</label>
                <input
                  type="number"
                  value={deptForm.presupuestoAnual || 0}
                  onChange={(e) => setDeptForm({ ...deptForm, presupuestoAnual: Number(e.target.value) })}
                  placeholder="120000"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Descripción</label>
                <textarea
                  rows={2}
                  value={deptForm.descripcion || ''}
                  onChange={(e) => setDeptForm({ ...deptForm, descripcion: e.target.value })}
                  placeholder="Breve función operativa..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDeptModal(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 font-bold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs"
                >
                  {submitting ? 'Guardando...' : 'Guardar Departamento'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PUESTO LABORAL (CREAR / EDITAR)                                    */}
      {/* ========================================================================= */}
      {showPuestoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="drawer-gpu bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingPuesto ? 'Editar Puesto Laboral' : 'Nuevo Puesto Laboral'}
              </h3>
              <button onClick={() => setShowPuestoModal(false)} className="text-slate-400 hover:text-slate-600">
                <X size={18} />
              </button>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 text-rose-700 text-xs p-3 rounded-xl border border-rose-200 font-bold">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSavePuesto} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Código (*)</label>
                  <input
                    type="text"
                    required
                    value={puestoForm.codigo || ''}
                    onChange={(e) => setPuestoForm({ ...puestoForm, codigo: e.target.value })}
                    placeholder="PST-CONT"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nivel Jerárquico</label>
                  <select
                    value={puestoForm.nivelRequerido || 'Semi-Senior'}
                    onChange={(e) => setPuestoForm({ ...puestoForm, nivelRequerido: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
                  >
                    <option value="Junior">Junior</option>
                    <option value="Semi-Senior">Semi-Senior</option>
                    <option value="Senior">Senior</option>
                    <option value="Jefatura">Jefatura</option>
                    <option value="Gerencial">Gerencial</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Título del Puesto (*)</label>
                <input
                  type="text"
                  required
                  value={puestoForm.titulo || ''}
                  onChange={(e) => setPuestoForm({ ...puestoForm, titulo: e.target.value })}
                  placeholder="Contador Senior"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Departamento Asignado (*)</label>
                <select
                  value={puestoForm.departamento || ''}
                  onChange={(e) => setPuestoForm({ ...puestoForm, departamento: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
                >
                  {departamentos.map(d => (
                    <option key={d.id} value={d.nombre}>{d.nombre}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Salario Mínimo (C$)</label>
                  <input
                    type="number"
                    value={puestoForm.salarioMin || 0}
                    onChange={(e) => setPuestoForm({ ...puestoForm, salarioMin: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Salario Máximo (C$)</label>
                  <input
                    type="number"
                    value={puestoForm.salarioMax || 0}
                    onChange={(e) => setPuestoForm({ ...puestoForm, salarioMax: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Descripción y Funciones</label>
                <textarea
                  rows={2}
                  value={puestoForm.descripcion || ''}
                  onChange={(e) => setPuestoForm({ ...puestoForm, descripcion: e.target.value })}
                  placeholder="Descripción de responsabilidades..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowPuestoModal(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 font-bold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl shadow-xs"
                >
                  {submitting ? 'Guardando...' : 'Guardar Puesto'}
                </button>
              </div>
            </form>
          </motion.div>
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
