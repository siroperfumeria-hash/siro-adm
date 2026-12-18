import React, { useState, useMemo, useRef } from 'react';
import { 
  Users, 
  Search, 
  Plus, 
  Edit2, 
  Trash2, 
  Phone, 
  Mail, 
  MapPin, 
  FileText, 
  Check, 
  X,
  UserPlus,
  Save,
  FileCode,
  Image as ImageIcon,
  StickyNote,
  Banknote,
  CreditCard
} from 'lucide-react';
import { Client, CreditDebitNote, Invoice } from '../types';
import { isDefaultGenericClient } from '../initialData';
import { formatNicaraguaRuc, validateNicaraguaRuc } from '../utils/nicaraguaRucValidator';
import { validateClientDeletion } from '../utils/entityDeletionValidation';
import { useUserPermissions } from '../hooks/useUserPermissions';
import ConfirmDialog from './ConfirmDialog';
import {
  IMAGE_ALLOWED_EXTENSIONS,
  IMAGE_ALLOWED_MIMES,
  MAX_IMAGE_FILE_BYTES,
  hasValidBinaryMagicBytes,
  isSafeRasterImageDataUrl,
  validateUploadedFile
} from '../utils/fileValidation';

interface ClientsViewProps {
  clients: Client[];
  invoices: Invoice[];
  creditDebitNotes?: CreditDebitNote[];
  onAddClient: (client: Client) => void;
  onUpdateClient: (client: Client) => void;
  onDeleteClient: (clientId: string) => void;
}

export default function ClientsView({
  clients,
  invoices,
  creditDebitNotes = [],
  onAddClient,
  onUpdateClient,
  onDeleteClient
}: ClientsViewProps) {
  const { can } = useUserPermissions();
  const canCrear = can('clientes.crear');
  const canCredito = can('clientes.credito');
  const canEliminar = can('clientes.eliminar');
  const canEditarFicha = canCrear || canCredito;
  
  // Subtabs state: 'list' | 'details'
  const [activeTab, setActiveTab] = useState<'list' | 'details'>('list');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTipoCuenta, setFilterTipoCuenta] = useState<'Todos' | 'Contado' | 'Crédito'>('Todos');

  // Selected client for popup profile view
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  // Notes Modal state
  const [showNotesModal, setShowNotesModal] = useState(false);

  // Edit/Form state
  const [editingClientId, setEditingClientId] = useState<string | null>(null);

  // Form Fields matching screenshot "Datos del Cliente"
  const [tipoCuenta, setTipoCuenta] = useState<'Contado' | 'Crédito'>('Contado');
  const [code, setCode] = useState('CLI-001');
  const [tipoCliente, setTipoCliente] = useState<'Nacional' | 'Extranjero'>('Nacional');
  const [persona, setPersona] = useState<'Natural' | 'Jurídica'>('Natural');
  const [nombreComercial, setNombreComercial] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [ruc, setRuc] = useState('');
  const [cedula, setCedula] = useState('');
  const [sexo, setSexo] = useState<'Masculino' | 'Femenino' | 'Otro'>('Masculino');
  const [fechaIngreso, setFechaIngreso] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [pais, setPais] = useState('Nicaragua');
  const [ciudad, setCiudad] = useState('Managua');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  // Right column form fields
  const [fotoUrl, setFotoUrl] = useState<string>('');
  const [email, setEmail] = useState('');
  const [url, setUrl] = useState('');
  const [estado, setEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [porcentajeDescuento, setPorcentajeDescuento] = useState<number>(0);
  const [limiteCredito, setLimiteCredito] = useState<number>(0);
  const [porcentajeInteres, setPorcentajeInteres] = useState<number>(0);
  const [aplicarLimiteCredito, setAplicarLimiteCredito] = useState<boolean>(false);
  const [tipoCredito, setTipoCredito] = useState('C');
  const [notas, setNotas] = useState('');

  // Hidden file input for Photo Upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Toast notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [clientToDelete, setClientToDelete] = useState<{ id: string; name: string; invoiceCount: number } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ message: msg, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Reset form fields
  const resetForm = () => {
    const nextNum = (clients.length + 1).toString().padStart(3, '0');
    setEditingClientId(null);
    setCode(`CLI-${nextNum}`);
    setTipoCuenta('Contado');
    setTipoCliente('Nacional');
    setPersona('Natural');
    setNombreComercial('');
    setRazonSocial('');
    setRuc('');
    setCedula('');
    setSexo('Masculino');
    setFechaIngreso(new Date().toISOString().split('T')[0]);
    setPais('Nicaragua');
    setCiudad('Managua');
    setAddress('');
    setPhone('');
    setFotoUrl('');
    setEmail('');
    setUrl('');
    setEstado('Activo');
    setPorcentajeDescuento(0);
    setLimiteCredito(0);
    setPorcentajeInteres(0);
    setAplicarLimiteCredito(false);
    setTipoCredito('C');
    setNotas('');
  };

  const isInvoiceForClient = (inv: Invoice, client: Client) => {
    if (inv.client?.id && inv.client.id === client.id) return true;
    const invRuc = (inv.client?.ruc || '').trim().toLowerCase();
    const cliRuc = (client.ruc || '').trim().toLowerCase();
    if (invRuc && cliRuc && invRuc === cliRuc && !['cf', 'c/f', '9999999999'].includes(cliRuc)) {
      return true;
    }
    const invName = (inv.client?.name || '').trim().toLowerCase();
    const cliName = (client.nombreComercial || client.name || '').trim().toLowerCase();
    return Boolean(!inv.client?.id && invName && cliName && invName === cliName);
  };

  // Calculate client stats (excluyendo proformas y facturas anuladas/reembolsadas)
  const clientStats = useMemo(() => {
    const statsMap: Record<string, { count: number; total: number }> = {};

    clients.forEach(c => {
      statsMap[c.id] = { count: 0, total: 0 };
    });

    invoices.forEach(inv => {
      if (inv.documentType === 'proforma' || inv.status === 'reembolsada') return;
      const matched = clients.find(c => isInvoiceForClient(inv, c));
      if (matched) {
        statsMap[matched.id].count += 1;
        statsMap[matched.id].total += Number(inv.total || 0);
      }
    });

    return statsMap;
  }, [clients, invoices]);

  const selectedClientInvoices = useMemo(() => {
    if (!selectedClient) return [];
    return invoices.filter(inv => inv.documentType !== 'proforma' && isInvoiceForClient(inv, selectedClient));
  }, [selectedClient, invoices]);

  // Counts for Contado vs Crédito
  const contadoCount = useMemo(() => {
    return clients.filter(c => (c.tipoCuenta || 'Contado') === 'Contado').length;
  }, [clients]);

  const creditoCount = useMemo(() => {
    return clients.filter(c => c.tipoCuenta === 'Crédito').length;
  }, [clients]);

  // Filter clients for list tab
  const filteredClients = useMemo(() => {
    return clients.filter(c => {
      const clientTipo = c.tipoCuenta || 'Contado';
      if (filterTipoCuenta !== 'Todos' && clientTipo !== filterTipoCuenta) {
        return false;
      }

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const nameMatch = c.nombreComercial?.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
      const razonMatch = c.razonSocial?.toLowerCase().includes(q);
      const rucMatch = c.ruc.toLowerCase().includes(q);
      const cedulaMatch = c.cedula && c.cedula.toLowerCase().includes(q);
      const phoneMatch = c.phone.toLowerCase().includes(q);
      const emailMatch = c.email.toLowerCase().includes(q);
      const addressMatch = c.address.toLowerCase().includes(q);
      return nameMatch || razonMatch || rucMatch || cedulaMatch || phoneMatch || emailMatch || addressMatch;
    });
  }, [clients, searchQuery, filterTipoCuenta]);

  // Open create form in "Datos del Cliente" tab
  const handleOpenCreate = (initialType: 'Contado' | 'Crédito' = 'Contado') => {
    if (!canCrear) {
      showToast('No tiene permiso para crear clientes.', 'error');
      return;
    }
    if (initialType === 'Crédito' && !canCredito) {
      showToast('No tiene permiso para asignar cuentas de crédito a clientes.', 'error');
      return;
    }
    resetForm();
    setTipoCuenta(initialType);
    setActiveTab('details');
  };

  // Open edit form in "Datos del Cliente" tab
  const handleOpenEdit = (client: Client) => {
    if (!canEditarFicha) {
      showToast('No tiene permiso para editar clientes.', 'error');
      return;
    }
    setEditingClientId(client.id);
    setCode(client.code || client.id);
    setTipoCuenta(client.tipoCuenta || 'Contado');
    setTipoCliente(client.tipoCliente || 'Nacional');
    setPersona(client.persona || 'Natural');
    setNombreComercial(client.nombreComercial || client.name || '');
    setRazonSocial(client.razonSocial || '');
    setRuc(client.ruc || '');
    setCedula(client.cedula || '');
    setSexo(client.sexo || 'Masculino');
    setFechaIngreso(client.fechaIngreso || new Date().toISOString().split('T')[0]);
    setPais(client.pais || 'Nicaragua');
    setCiudad(client.ciudad || 'Managua');
    setAddress(client.address || '');
    setPhone(client.phone || '');
    setFotoUrl(client.fotoUrl || '');
    setEmail(client.email || '');
    setUrl(client.url || '');
    setEstado(client.estado || 'Activo');
    setPorcentajeDescuento(client.porcentajeDescuento || 0);
    setLimiteCredito(client.limiteCredito || 0);
    setPorcentajeInteres(client.porcentajeInteres || 0);
    setAplicarLimiteCredito(client.aplicarLimiteCredito || false);
    setTipoCredito(client.tipoCredito || 'C');
    setNotas(client.notas || '');
    setActiveTab('details');
  };

  // Save form
  const handleSaveClient = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingClientId && !canCrear) {
      showToast('No tiene permiso para crear nuevos clientes.', 'error');
      return;
    }
    if (editingClientId && !canEditarFicha) {
      showToast('No tiene permiso para editar clientes.', 'error');
      return;
    }

    const existingClient = editingClientId ? clients.find(c => c.id === editingClientId) : undefined;
    const effectiveTipoCuenta = !canCredito
      ? (existingClient?.tipoCuenta || 'Contado')
      : tipoCuenta;

    // FOR CONTADO CLIENTS: ONLY Nombre, Dirección, Número de Teléfono
    if (effectiveTipoCuenta === 'Contado') {
      const finalNombre = nombreComercial.trim();
      if (!finalNombre) {
        showToast('El Nombre del cliente de Contado es requerido.', 'error');
        return;
      }

      const finalRuc = ruc.trim() || existingClient?.ruc || `CF-${Date.now().toString().slice(-6)}`;

      if (editingClientId) {
        const updatedClient: Client = {
          ...(existingClient || {}),
          id: editingClientId,
          code,
          name: finalNombre,
          nombreComercial: finalNombre,
          tipoCuenta: 'Contado',
          address: address.trim() || 'Sin dirección provista',
          phone: phone.trim() || 'Sin teléfono',
          ruc: finalRuc,
          email: email.trim(),
          estado: estado || 'Activo'
        };
        onUpdateClient(updatedClient);
        showToast(`Cliente de Contado "${finalNombre}" actualizado correctamente.`);
      } else {
        const newClient: Client = {
          id: `cli-${Date.now()}`,
          code: code || `CLI-${(clients.length + 1).toString().padStart(3, '0')}`,
          name: finalNombre,
          nombreComercial: finalNombre,
          tipoCuenta: 'Contado',
          address: address.trim() || 'Sin dirección provista',
          phone: phone.trim() || 'Sin teléfono',
          ruc: finalRuc,
          email: email.trim(),
          estado: 'Activo'
        };
        onAddClient(newClient);
        showToast(`Cliente de Contado "${finalNombre}" registrado exitosamente.`);
      }

      resetForm();
      setActiveTab('list');
      return;
    }

    // FOR CRÉDITO CLIENTS: Full details required
    const finalNombreComercial = nombreComercial.trim() || razonSocial.trim();
    if (!finalNombreComercial || !ruc.trim()) {
      showToast('Nombre Comercial e Identificación (RUC) son requeridos para Clientes de Crédito.', 'error');
      return;
    }

    const duplicate = clients.find(c => c.ruc.trim().toLowerCase() === ruc.trim().toLowerCase() && c.id !== editingClientId);
    if (duplicate) {
      showToast(`Ya existe el cliente "${duplicate.nombreComercial || duplicate.name}" registrado con el RUC ${ruc}.`, 'error');
      return;
    }

    if (editingClientId) {
      const updatedClient: Client = {
        id: editingClientId,
        code,
        name: finalNombreComercial,
        nombreComercial: finalNombreComercial,
        razonSocial: razonSocial.trim(),
        tipoCuenta: 'Crédito',
        ruc: ruc.trim(),
        cedula: cedula.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        tipoCliente,
        persona,
        sexo,
        fechaIngreso,
        pais,
        ciudad,
        fotoUrl,
        url,
        estado,
        porcentajeDescuento: canCredito ? (Number(porcentajeDescuento) || 0) : (existingClient?.porcentajeDescuento || 0),
        limiteCredito: canCredito ? (Number(limiteCredito) || 0) : (existingClient?.limiteCredito || 0),
        porcentajeInteres: canCredito ? (Number(porcentajeInteres) || 0) : (existingClient?.porcentajeInteres || 0),
        aplicarLimiteCredito: canCredito ? aplicarLimiteCredito : (existingClient?.aplicarLimiteCredito || false),
        tipoCredito: canCredito ? tipoCredito : (existingClient?.tipoCredito || 'C'),
        notas
      };
      onUpdateClient(updatedClient);
      showToast(`Cliente de Crédito "${updatedClient.nombreComercial}" actualizado correctamente.`);
    } else {
      const newClient: Client = {
        id: `cli-${Date.now()}`,
        code: code || `CLI-${(clients.length + 1).toString().padStart(3, '0')}`,
        name: finalNombreComercial,
        nombreComercial: finalNombreComercial,
        razonSocial: razonSocial.trim(),
        tipoCuenta: 'Crédito',
        ruc: ruc.trim(),
        cedula: cedula.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim() || 'Dirección no provista',
        tipoCliente,
        persona,
        sexo,
        fechaIngreso,
        pais,
        ciudad,
        fotoUrl,
        url,
        estado,
        porcentajeDescuento: Number(porcentajeDescuento) || 0,
        limiteCredito: Number(limiteCredito) || 0,
        porcentajeInteres: Number(porcentajeInteres) || 0,
        aplicarLimiteCredito,
        tipoCredito,
        notas
      };
      onAddClient(newClient);
      showToast(`Cliente de Crédito "${newClient.nombreComercial}" registrado exitosamente.`);
    }

    resetForm();
    setActiveTab('list');
  };

  // Handle delete (via in-app confirmation modal, compatible con iframe)
  const handleDeleteCheck = (id: string, clientName: string) => {
    if (!canEliminar) {
      showToast('No tiene permiso para eliminar clientes.', 'error');
      return;
    }
    const clientObj = clients.find(c => c.id === id);
    if (isDefaultGenericClient(clientObj || { id })) {
      showToast('El cliente "CLIENTES VARIOS" (CN-0000001) es de uso exclusivo del sistema y no se puede eliminar.', 'error');
      return;
    }
    const deletionCheck = validateClientDeletion(clientObj, { invoices, creditDebitNotes });
    if (!deletionCheck.canDelete) {
      showToast(deletionCheck.summaryMessage, 'error');
      return;
    }
    const invoiceCount = clientStats[id]?.count || 0;
    setClientToDelete({ id, name: clientName, invoiceCount });
  };

  const confirmDeleteClient = () => {
    if (!clientToDelete) return;
    const { id, name } = clientToDelete;
    const clientObj = clients.find(c => c.id === id);
    const deletionCheck = validateClientDeletion(clientObj, { invoices, creditDebitNotes });
    if (!deletionCheck.canDelete) {
      showToast(deletionCheck.summaryMessage, 'error');
      setClientToDelete(null);
      return;
    }
    onDeleteClient(id);
    showToast(`Cliente "${name}" eliminado.`);
    if (editingClientId === id) {
      resetForm();
      setActiveTab('list');
    }
    if (selectedClient?.id === id) {
      setSelectedClient(null);
      setShowDetailsModal(false);
    }
    setClientToDelete(null);
  };

  // Photo upload handler
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateUploadedFile(file, {
      allowedExtensions: IMAGE_ALLOWED_EXTENSIONS,
      allowedMimeTypes: IMAGE_ALLOWED_MIMES,
      maxBytes: MAX_IMAGE_FILE_BYTES,
      requireMime: true
    });
    if (!validation.ok) {
      showToast(validation.error || 'Imagen no permitida.', 'error');
      e.target.value = '';
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      if (!hasValidBinaryMagicBytes(buf, validation.extension || '')) {
        showToast('El contenido real del archivo no corresponde a una imagen PNG, JPG o WEBP válida.', 'error');
        e.target.value = '';
        return;
      }
    } catch {
      showToast('No se pudo verificar la integridad de la imagen.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const result = uploadEvent.target?.result;
      if (typeof result === 'string' && isSafeRasterImageDataUrl(result)) {
        setFotoUrl(result);
      } else {
        showToast('Formato de imagen rechazado por seguridad.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-4">
      
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-5 right-5 z-[90] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-5 border text-xs font-semibold ${
          toast.type === 'error'
            ? 'bg-rose-950 text-white border-rose-700'
            : 'bg-slate-900 text-white border-slate-700'
        }`}>
          <div className={`p-1 rounded-lg ${toast.type === 'error' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-400'}`}>
            {toast.type === 'error' ? <X size={16} /> : <Check size={16} />}
          </div>
          <span>{toast.message}</span>
        </div>
      )}

      {/* WINDOW BAR TABS LIKE ERP SOFTWARE */}
      <div className="bg-slate-200/80 border-b border-slate-300 px-2 pt-2 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`py-2 px-4 rounded-t-lg text-xs font-semibold flex items-center gap-2 border-t border-x transition cursor-pointer ${
              activeTab === 'list'
                ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs -mb-px z-10'
                : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <Users size={14} className={activeTab === 'list' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Listado de Clientes</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-700 font-mono">
              {clients.length}
            </span>
          </button>

          {(canCrear || (editingClientId && canEditarFicha)) && (
            <button
              type="button"
              onClick={() => setActiveTab('details')}
              className={`py-2 px-4 rounded-t-lg text-xs font-semibold flex items-center gap-2 border-t border-x transition cursor-pointer ${
                activeTab === 'details'
                  ? 'bg-white border-slate-300 text-slate-900 font-bold shadow-2xs -mb-px z-10'
                  : 'bg-slate-100/70 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
              }`}
            >
              <UserPlus size={14} className={activeTab === 'details' ? 'text-blue-600' : 'text-slate-400'} />
              <span>Datos del Cliente</span>
              {editingClientId && (
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" title="Modificando registro" />
              )}
            </button>
          )}
        </div>

        {activeTab === 'list' && canCrear && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleOpenCreate('Contado')}
              className="mb-1 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              title="Registrar nuevo cliente de contado"
            >
              <Banknote size={14} />
              <span>+ Nuevo Contado</span>
            </button>

            {canCredito && (
              <button
                type="button"
                onClick={() => handleOpenCreate('Crédito')}
                className="mb-1 py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                title="Registrar nuevo cliente de crédito"
              >
                <CreditCard size={14} />
                <span>+ Nuevo Crédito</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          TAB 1: LISTADO DE CLIENTES
          ========================================================================= */}
      {activeTab === 'list' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          
          {/* SEARCH BAR & CONDICIÓN FILTERS */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col md:flex-row items-center justify-between gap-3 shadow-2xs">
            {/* Search Input */}
            <div className="relative w-full md:w-80">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
              <input
                type="text"
                placeholder="Buscar por cliente, RUC, dirección, teléfono..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 rounded-lg text-xs border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
              />
            </div>

            {/* Filter Buttons: Todos, Contado, Crédito */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 w-full md:w-auto justify-center">
              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Todos')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Todos'
                    ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Todos</span>
                <span className="px-1.5 py-0.2 text-[10px] bg-slate-200 text-slate-700 rounded-full font-mono">
                  {clients.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Contado')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Contado'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-emerald-700 hover:bg-slate-200/60'
                }`}
              >
                <Banknote size={13} />
                <span>Contado</span>
                <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                  filterTipoCuenta === 'Contado' ? 'bg-emerald-700 text-white' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {contadoCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Crédito')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Crédito'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-blue-700 hover:bg-slate-200/60'
                }`}
              >
                <CreditCard size={13} />
                <span>Crédito</span>
                <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                  filterTipoCuenta === 'Crédito' ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-800'
                }`}>
                  {creditoCount}
                </span>
              </button>
            </div>

            <div className="text-xs text-slate-500 font-medium hidden lg:block">
              Registros: <strong className="text-slate-800 font-mono">{filteredClients.length}</strong> de <strong className="text-slate-800 font-mono">{clients.length}</strong>
            </div>
          </div>

          {/* TABLE */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-mono text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2.5 px-4">Código</th>
                    <th className="py-2.5 px-4">Nombre Comercial / Cliente</th>
                    <th className="py-2.5 px-4 text-center">Tipo Cuenta</th>
                    <th className="py-2.5 px-4 hidden sm:table-cell">RUC / Cédula</th>
                    <th className="py-2.5 px-4 hidden md:table-cell">Teléfono / Dirección</th>
                    <th className="py-2.5 px-4 text-right">Facturas</th>
                    <th className="py-2.5 px-4 text-right">Total Compras</th>
                    <th className="py-2.5 px-4 text-center w-28">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {filteredClients.map(c => {
                    const stats = clientStats[c.id] || { count: 0, total: 0 };
                    const isGeneric = isDefaultGenericClient(c);
                    const displayName = c.nombreComercial || c.name;
                    const isCredito = c.tipoCuenta === 'Crédito';

                    return (
                      <tr 
                        key={c.id} 
                        onDoubleClick={() => handleOpenEdit(c)}
                        className={`hover:bg-blue-50/40 transition cursor-pointer group ${
                          isGeneric ? 'bg-blue-50/10' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-500">
                          {c.code || c.id}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {c.fotoUrl ? (
                              <img src={c.fotoUrl} alt={displayName} className="w-7 h-7 rounded-full object-cover border border-slate-200" />
                            ) : (
                              <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] uppercase shrink-0 ${
                                isGeneric ? 'bg-blue-100 text-blue-700' : isCredito ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {displayName.slice(0, 2)}
                              </div>
                            )}
                            <div>
                              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                <span>{displayName}</span>
                                {isGeneric && (
                                  <span className="px-1.5 py-0.2 bg-blue-100 text-blue-700 rounded text-[8px] font-bold uppercase font-mono">
                                    Default
                                  </span>
                                )}
                              </div>
                              {c.razonSocial && (
                                <div className="text-[10px] text-slate-400 font-normal">
                                  Razón Social: <span className="text-slate-600 font-medium">{c.razonSocial}</span>
                                </div>
                              )}
                              <span className="text-[10px] text-slate-400 block sm:hidden">RUC: {c.ruc}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase font-mono inline-flex items-center gap-1.5 shadow-2xs ${
                            isCredito
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}>
                            {isCredito ? <CreditCard size={11} /> : <Banknote size={11} />}
                            <span>{c.tipoCuenta || 'Contado'}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600 hidden sm:table-cell">
                          {c.ruc} {c.cedula ? ` / ${c.cedula}` : ''}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 hidden md:table-cell space-y-0.5">
                          {c.phone && <div className="flex items-center gap-1 font-mono"><Phone size={10} className="text-slate-400" /> {c.phone}</div>}
                          {c.address && <div className="flex items-center gap-1 text-[11px] truncate max-w-xs"><MapPin size={10} className="text-slate-400 shrink-0" /> <span className="truncate">{c.address}</span></div>}
                          {!c.phone && !c.address && <span className="text-slate-300 italic">Sin datos</span>}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-600">{stats.count}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-600">C$ {stats.total.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedClient(c);
                                setShowDetailsModal(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition cursor-pointer"
                              title="Ver Ficha Completa"
                            >
                              <FileText size={14} />
                            </button>
                            {canEditarFicha && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEdit(c);
                                }}
                                className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded transition cursor-pointer"
                                title="Editar Ficha"
                              >
                                <Edit2 size={13} />
                              </button>
                            )}
                            {!isGeneric && canEliminar && (() => {
                              const delCheck = validateClientDeletion(c, { invoices, creditDebitNotes });
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteCheck(c.id, displayName);
                                  }}
                                  className={`p-1.5 rounded transition cursor-pointer ${
                                    delCheck.canDelete
                                      ? 'text-rose-500 hover:text-rose-700 hover:bg-rose-50'
                                      : 'text-slate-300 hover:text-amber-600 hover:bg-amber-50'
                                  }`}
                                  title={delCheck.canDelete ? 'Eliminar Cliente' : delCheck.summaryMessage}
                                >
                                  <Trash2 size={13} />
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredClients.length === 0 && (
              <div className="py-12 text-center text-slate-400 text-xs">
                No se encontraron clientes registrados con ese criterio.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: DATOS DEL CLIENTE (EXACT DESKTOP ERP FORM LAYOUT)
          ========================================================================= */}
      {activeTab === 'details' && (
        <div className="bg-slate-100 rounded-xl border border-slate-300 p-4 shadow-xs animate-in fade-in duration-150 text-slate-800 text-xs space-y-4">
          
          {/* TOP ACTION TOOLBAR (Save, Cancel & Mode Indicator) */}
          <div className="flex items-center justify-between gap-2 p-2 bg-slate-200/60 rounded-lg border border-slate-300/80">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveClient()}
                className="p-2 bg-amber-400 hover:bg-amber-500 text-slate-900 rounded transition flex items-center gap-1.5 font-bold text-xs cursor-pointer shadow-2xs border border-amber-500"
                title="Guardar Datos del Cliente"
              >
                <Save size={15} />
                <span>Guardar Cliente</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setActiveTab('list');
                }}
                className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded transition flex items-center gap-1.5 font-semibold text-xs cursor-pointer border border-slate-300"
                title="Cancelar y volver al listado"
              >
                <X size={14} />
                <span>Cancelar</span>
              </button>
            </div>

            <div className="text-[11px] font-mono text-slate-500">
              {editingClientId ? `Editando Ficha: ${code}` : 'Nuevo Registro'}
            </div>
          </div>

          {/* TIPO DE CUENTA SELECTOR (CONTADO VS CREDITO) */}
          <div className="bg-white p-3 rounded-xl border border-slate-300 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <span className="font-bold text-slate-800 text-xs block">Tipo de Cuenta del Cliente</span>
              <span className="text-[11px] text-slate-500 block">Seleccione el esquema de venta correspondiente</span>
            </div>
            <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-300 gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setTipoCuenta('Contado')}
                className={`flex-1 sm:flex-initial px-5 py-2 rounded-md text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                  tipoCuenta === 'Contado'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <Banknote size={15} />
                <span>CLIENTE DE CONTADO</span>
              </button>
              {canCredito && (
                <button
                  type="button"
                  onClick={() => setTipoCuenta('Crédito')}
                  className={`flex-1 sm:flex-initial px-5 py-2 rounded-md text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                    tipoCuenta === 'Crédito'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  <CreditCard size={15} />
                  <span>CLIENTE DE CRÉDITO</span>
                </button>
              )}
            </div>
          </div>

          {/* FORMULARIO CLIENTE DE CONTADO (SIMPLIFICADO: NOMBRE, DIRECCIÓN Y TELÉFONO) */}
          {tipoCuenta === 'Contado' ? (
            <form onSubmit={handleSaveClient} className="bg-white rounded-xl border border-slate-300 p-6 shadow-2xs space-y-5 max-w-2xl mx-auto">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
                <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
                  <Banknote size={22} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">Registro de Cliente de Contado</h3>
                  <p className="text-xs text-slate-500">Ingrese los datos básicos obligatorios del cliente para ventas directas</p>
                </div>
              </div>

              <div className="space-y-4 pt-1">
                {/* Código (Auto) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                  <label className="text-slate-700 font-semibold text-xs">Código asignado:</label>
                  <input
                    type="text"
                    value={code}
                    readOnly
                    className="sm:col-span-2 px-3 py-1.5 bg-slate-100 border border-slate-300 rounded-lg text-slate-600 font-mono text-xs focus:outline-none"
                  />
                </div>

                {/* NOMBRE (Nombre Comercial / Nombre Completo) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                  <label className="text-slate-800 font-bold text-xs">
                    Nombre del Cliente: <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Juan Pérez / Comercial El Sol"
                    value={nombreComercial}
                    onChange={(e) => setNombreComercial(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {/* DIRECCIÓN */}
                <div className="grid grid-cols-1 sm:grid-cols-3 items-start gap-2">
                  <label className="text-slate-800 font-semibold text-xs pt-2">
                    Dirección de Entrega:
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Ej. Barrio Central, de la iglesia 1 c. al sur"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y"
                  />
                </div>

                {/* NÚMERO DE TELÉFONO */}
                <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                  <label className="text-slate-800 font-semibold text-xs">
                    Número de Teléfono:
                  </label>
                  <input
                    type="tel"
                    placeholder="Ej. +505 8888-8888"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-2 shadow-2xs transition cursor-pointer"
                >
                  <Save size={15} />
                  <span>Guardar Cliente de Contado</span>
                </button>
              </div>
            </form>
          ) : (
            /* FORMULARIO COMPLETO PARA CLIENTES DE CRÉDITO */
            <form onSubmit={handleSaveClient} className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              
              {/* LEFT COLUMN FORM FIELDS */}
              <div className="space-y-3 sm:space-y-2.5">
                
                {/* Código */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Código:</label>
                  <input
                    type="text"
                    value={code}
                    readOnly
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-slate-200/80 border border-slate-300 rounded text-slate-600 font-mono text-xs focus:outline-none"
                  />
                </div>

                {/* Tipo de Cliente */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Tipo de Cliente:</label>
                  <select
                    value={tipoCliente}
                    onChange={(e) => setTipoCliente(e.target.value as 'Nacional' | 'Extranjero')}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  >
                    <option value="Nacional">Nacional</option>
                    <option value="Extranjero">Extranjero</option>
                  </select>
                </div>

                {/* Persona */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Persona:</label>
                  <select
                    value={persona}
                    onChange={(e) => setPersona(e.target.value as 'Natural' | 'Jurídica')}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  >
                    <option value="Natural">Natural</option>
                    <option value="Jurídica">Jurídica</option>
                  </select>
                </div>

                {/* Nombre Comercial */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Nombre Comercial: <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    required
                    placeholder="Nombre Comercial o de Fantasía"
                    value={nombreComercial}
                    onChange={(e) => setNombreComercial(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-bold"
                  />
                </div>

                {/* Razón Social */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Razón Social:</label>
                  <input
                    type="text"
                    placeholder="Nombre Fiscal o Razón Social Legal"
                    value={razonSocial}
                    onChange={(e) => setRazonSocial(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-medium"
                  />
                </div>

                {/* Nº RUC */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-start gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px] sm:pt-1.5">Nº RUC: <span className="text-rose-500">*</span></label>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      required
                      placeholder={persona === 'Jurídica' ? 'J031-000000-0000' : '001-280490-0004Y'}
                      value={ruc}
                      onChange={(e) => setRuc(formatNicaraguaRuc(e.target.value))}
                      className="w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 font-mono text-xs focus:outline-none focus:border-blue-500"
                    />
                    {ruc ? (() => {
                      const v = validateNicaraguaRuc(ruc);
                      return v.valido ? (
                        <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5">
                          <Check size={11} /> RUC DGI Válido ({v.tipo === 'JURIDICA' ? 'Persona Jurídica' : `${v.departamento || 'Natural'}`})
                        </span>
                      ) : (
                        <span className="text-[10px] text-amber-600 font-normal flex items-center gap-1 mt-0.5">
                          {v.error}
                        </span>
                      );
                    })() : null}
                  </div>
                </div>

                {/* Cédula */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-start gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px] sm:pt-1.5">Cédula:</label>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      placeholder="001-000000-0000A"
                      value={cedula}
                      onChange={(e) => setCedula(formatNicaraguaRuc(e.target.value))}
                      className="w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 font-mono text-xs focus:outline-none focus:border-blue-500"
                    />
                    {cedula ? (() => {
                      const v = validateNicaraguaRuc(cedula);
                      return v.valido ? (
                        <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5">
                          <Check size={11} /> Cédula Válida ({v.departamento || 'Nicaragua'})
                        </span>
                      ) : (
                        <span className="text-[10px] text-amber-600 font-normal flex items-center gap-1 mt-0.5">
                          {v.error}
                        </span>
                      );
                    })() : null}
                  </div>
                </div>

                {/* Sexo */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Sexo:</label>
                  <select
                    value={sexo}
                    onChange={(e) => setSexo(e.target.value as 'Masculino' | 'Femenino' | 'Otro')}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  >
                    <option value="Masculino">Masculino</option>
                    <option value="Femenino">Femenino</option>
                    <option value="Otro">Otro / Empresa</option>
                  </select>
                </div>

                {/* Fecha de Ingreso */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Fecha de Ingreso:</label>
                  <input
                    type="date"
                    value={fechaIngreso}
                    onChange={(e) => setFechaIngreso(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* País */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">País:</label>
                  <select
                    value={pais}
                    onChange={(e) => setPais(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  >
                    <option value="Nicaragua">Nicaragua</option>
                    <option value="Costa Rica">Costa Rica</option>
                    <option value="Honduras">Honduras</option>
                    <option value="El Salvador">El Salvador</option>
                    <option value="Guatemala">Guatemala</option>
                    <option value="Panamá">Panamá</option>
                    <option value="EE.UU.">EE.UU.</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>

                {/* Ciudad */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Ciudad:</label>
                  <input
                    type="text"
                    placeholder="Ej: Managua"
                    value={ciudad}
                    onChange={(e) => setCiudad(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* Dirección */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-start gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px] sm:pt-1">Dirección:</label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Dirección exacta de entrega o fiscal"
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 resize-y"
                  />
                </div>

                {/* Teléfono(s) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Teléfono(s):</label>
                  <input
                    type="tel"
                    placeholder="Ej: +505 8888 9999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 font-mono text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

              </div>

              {/* RIGHT COLUMN FORM FIELDS & PHOTO */}
              <div className="space-y-3">
                
                {/* FIELDSET: FOTOGRAFÍA */}
                <fieldset className="border border-slate-300 rounded-lg p-3 bg-white/50 relative">
                  <legend className="px-2 text-[11px] font-semibold text-slate-700">Fotografía</legend>
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    
                    {/* Photo Display Box */}
                    <div className="w-32 h-32 bg-white border-2 border-slate-300 rounded flex items-center justify-center relative overflow-hidden shrink-0 shadow-2xs">
                      {fotoUrl ? (
                        <img src={fotoUrl} alt="Foto Cliente" className="w-full h-full object-cover" />
                      ) : (
                        <X size={36} className="text-slate-300 stroke-1" />
                      )}
                    </div>

                    {/* Photo Actions Buttons */}
                    <div className="space-y-2 flex-1 w-full sm:w-auto">
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handlePhotoUpload}
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        className="hidden"
                      />

                      <button
                        type="button"
                        onClick={() => setFotoUrl('')}
                        disabled={!fotoUrl}
                        className="w-full py-1.5 px-3 bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
                      >
                        <span>Eliminar Foto</span>
                        <div className="w-4 h-4 bg-rose-500 text-white rounded-full flex items-center justify-center text-[9px] font-bold">
                          ✕
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full py-1.5 px-3 bg-white border border-slate-300 rounded hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer shadow-2xs"
                      >
                        <span>Buscar Foto</span>
                        <div className="w-5 h-5 bg-cyan-500 text-white rounded-full flex items-center justify-center">
                          <ImageIcon size={11} />
                        </div>
                      </button>
                    </div>

                  </div>
                </fieldset>

                {/* Email */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Email:</label>
                  <input
                    type="email"
                    placeholder="ejemplo@correo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* URL */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">URL:</label>
                  <input
                    type="text"
                    placeholder="www.empresa.com"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* Estado */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Estado:</label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value as 'Activo' | 'Inactivo')}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-medium"
                  >
                    <option value="Activo">Activo</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                </div>

                {/* Porcentaje de descuento */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Porcentaje de descuento:</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    disabled={!canCredito}
                    value={porcentajeDescuento}
                    onChange={(e) => setPorcentajeDescuento(parseFloat(e.target.value) || 0)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-mono disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>

                {/* Límite Crédito */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Límite Crédito:</label>
                  <input
                    type="number"
                    min="0"
                    disabled={!canCredito}
                    value={limiteCredito}
                    onChange={(e) => setLimiteCredito(parseFloat(e.target.value) || 0)}
                    className="sm:col-span-2 w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-mono font-bold text-blue-700 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>

                {/* Porcentaje de Interés */}
                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1 sm:gap-2">
                  <label className="text-slate-700 font-medium text-[11px]">Porcentaje de Interés:</label>
                  <div className="sm:col-span-2 flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      disabled={!canCredito}
                      value={porcentajeInteres}
                      onChange={(e) => setPorcentajeInteres(parseFloat(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 sm:py-1 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none focus:border-blue-500 font-mono disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    <span className="font-bold text-slate-600">%</span>
                  </div>
                </div>

                {/* Aplicar límite de crédito & Tipo */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-700 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canCredito}
                      checked={aplicarLimiteCredito}
                      onChange={(e) => setAplicarLimiteCredito(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-0 disabled:opacity-50"
                    />
                    <span>Aplicar límite de crédito</span>
                  </label>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-700 font-medium">Tipo:</span>
                    <select
                      disabled={!canCredito}
                      value={tipoCredito}
                      onChange={(e) => setTipoCredito(e.target.value)}
                      className="px-2 py-0.5 bg-white border border-slate-300 rounded text-slate-800 text-xs focus:outline-none font-mono disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                      <option value="D">D</option>
                    </select>
                  </div>
                </div>

                {/* Notes Button at Bottom Right */}
                <div className="pt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowNotesModal(true)}
                    className="py-2 px-4 bg-white border border-slate-300 hover:border-slate-400 rounded-lg text-slate-800 font-bold text-xs flex items-center gap-2 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
                  >
                    <div className="p-1 bg-slate-100 rounded text-slate-700">
                      <StickyNote size={15} />
                    </div>
                    <span>Notas {notas ? '(*)' : ''}</span>
                  </button>
                </div>

              </div>

            </form>
          )}

        </div>
      )}

      {/* =========================================================================
          MODAL: NOTAS DE CLIENTE
          ========================================================================= */}
      {showNotesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-xs">
              <div className="flex items-center gap-2">
                <StickyNote size={16} className="text-amber-400" />
                <span>Notas Internas del Cliente</span>
              </div>
              <button 
                type="button"
                onClick={() => setShowNotesModal(false)} 
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-600">
                Observaciones especiales, preferencias de crédito o acuerdos comerciales:
              </label>
              <textarea
                rows={5}
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Escriba aquí cualquier nota relevante sobre este cliente..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowNotesModal(false)}
                  className="py-2 px-4 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
                >
                  Aceptar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: CLIENT PROFILE DETAILS POPUP
          ========================================================================= */}
      {showDetailsModal && selectedClient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setShowDetailsModal(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 border border-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                {selectedClient.fotoUrl ? (
                  <img src={selectedClient.fotoUrl} alt={selectedClient.nombreComercial || selectedClient.name} className="w-11 h-11 rounded-full object-cover border border-slate-700" />
                ) : (
                  <div className="p-2.5 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/20 font-bold">
                    {(selectedClient.nombreComercial || selectedClient.name).slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-base text-white tracking-tight">{selectedClient.nombreComercial || selectedClient.name}</h3>
                  {selectedClient.razonSocial && (
                    <div className="text-xs text-slate-300">Razón Social: {selectedClient.razonSocial}</div>
                  )}
                  <span className="text-[11px] font-mono text-slate-400">
                    RUC/NIT/ID: {selectedClient.ruc}{selectedClient.cedula ? ` · Cédula: ${selectedClient.cedula}` : ''}
                  </span>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowDetailsModal(false)} 
                className="text-slate-400 hover:text-white cursor-pointer p-1"
                title="Cerrar ficha"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {/* Resumen de cuenta y compras */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-slate-400 text-[10px] uppercase font-bold block">Tipo Cuenta</span>
                  <span className="font-mono font-bold text-slate-800">{selectedClient.tipoCuenta || 'Contado'}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-slate-400 text-[10px] uppercase font-bold block">Estado</span>
                  <span className={`font-bold ${selectedClient.estado === 'Inactivo' ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {selectedClient.estado || 'Activo'}
                  </span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-slate-400 text-[10px] uppercase font-bold block">Facturas</span>
                  <span className="font-mono font-bold text-slate-800">
                    {(clientStats[selectedClient.id]?.count || 0)} emitidas
                  </span>
                </div>
                <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200">
                  <span className="text-emerald-700 text-[10px] uppercase font-bold block">Total Compras</span>
                  <span className="font-mono font-extrabold text-emerald-800">
                    C$ {(clientStats[selectedClient.id]?.total || 0).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="space-y-1.5">
                  <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1">Información de Contacto</span>
                  <div><strong className="text-slate-700">Código:</strong> <span className="font-mono">{selectedClient.code || selectedClient.id}</span></div>
                  <div><strong className="text-slate-700">Teléfono:</strong> <span className="font-mono">{selectedClient.phone || 'N/A'}</span></div>
                  <div><strong className="text-slate-700">Email:</strong> {selectedClient.email || 'N/A'}</div>
                  <div><strong className="text-slate-700">Dirección:</strong> {selectedClient.address || 'Sin dirección registrada'}</div>
                </div>
                <div className="space-y-1.5">
                  <span className="font-bold text-slate-900 block border-b border-slate-200 pb-1">Condiciones Comerciales</span>
                  <div><strong className="text-slate-700">Clasificación:</strong> {selectedClient.persona || 'Natural'} ({selectedClient.tipoCliente || 'Nacional'})</div>
                  <div><strong className="text-slate-700">Límite Crédito:</strong> <span className="font-mono">C$ {Number(selectedClient.limiteCredito || 0).toFixed(2)}</span></div>
                  <div><strong className="text-slate-700">Descuento:</strong> <span className="font-mono">{Number(selectedClient.porcentajeDescuento || 0)}%</span></div>
                  <div><strong className="text-slate-700">Ciudad / País:</strong> {[selectedClient.ciudad, selectedClient.pais].filter(Boolean).join(', ') || 'Managua, Nicaragua'}</div>
                </div>
              </div>

              {selectedClient.notas && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
                  <span className="font-bold block text-[10px] uppercase tracking-wider text-amber-700 mb-1">Notas Internas</span>
                  <p className="text-xs leading-relaxed">{selectedClient.notas}</p>
                </div>
              )}

              {/* Historial de Facturas del Cliente */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">Historial de Facturas</h4>
                  <span className="text-[10px] font-mono text-slate-500">{selectedClientInvoices.length} registros</span>
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-mono text-[10px] uppercase font-bold">
                        <th className="py-2 px-3">N° Factura</th>
                        <th className="py-2 px-3">Fecha</th>
                        <th className="py-2 px-3">Condición</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedClientInvoices.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-5 text-center text-slate-400 italic">
                            Este cliente aún no registra facturas emitidas.
                          </td>
                        </tr>
                      ) : (
                        selectedClientInvoices.map(inv => (
                          <tr key={inv.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono font-bold text-slate-800">{inv.number}</td>
                            <td className="py-2 px-3 font-mono text-slate-500">{inv.date}</td>
                            <td className="py-2 px-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                inv.status === 'reembolsada'
                                  ? 'bg-rose-100 text-rose-700'
                                  : inv.paymentStatus === 'pendiente' || inv.paymentStatus === 'pendiente_y_envio'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {inv.status === 'reembolsada' ? 'Anulada' : inv.paymentTerm || 'Contado'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                              C$ {Number(inv.total || 0).toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                {!isDefaultGenericClient(selectedClient) && canEliminar && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCheck(selectedClient.id, selectedClient.nombreComercial || selectedClient.name)}
                    className="py-2 px-3.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 size={13} />
                    <span>Eliminar</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {canEditarFicha && (
                  <button
                    type="button"
                    onClick={() => {
                      const cli = selectedClient;
                      setShowDetailsModal(false);
                      handleOpenEdit(cli);
                    }}
                    className="py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Edit2 size={13} />
                    <span>Editar Cliente</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowDetailsModal(false)}
                  className="py-2 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL DE CONFIRMACIÓN PARA ELIMINAR CLIENTE
          ========================================================================= */}
      <ConfirmDialog
        isOpen={Boolean(clientToDelete)}
        title="Confirmar Eliminación de Cliente"
        message={
          clientToDelete
            ? clientToDelete.invoiceCount > 0
              ? `¿Está seguro de que desea eliminar al cliente "${clientToDelete.name}"?\n\nNota: Este cliente tiene ${clientToDelete.invoiceCount} factura(s) registrada(s); el historial de facturación previo se conservará.`
              : `¿Está seguro de que desea eliminar permanentemente al cliente "${clientToDelete.name}"?`
            : ''
        }
        confirmLabel="Sí, Eliminar Cliente"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmDeleteClient}
        onCancel={() => setClientToDelete(null)}
      />

    </div>
  );
}
