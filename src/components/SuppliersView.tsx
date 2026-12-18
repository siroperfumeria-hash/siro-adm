import React, { useState, useMemo, useRef } from 'react';
import { 
  Truck, 
  Search, 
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
  Image as ImageIcon,
  StickyNote,
  Banknote,
  CreditCard,
  Building2,
  Briefcase,
  Building,
  Globe,
  Clock,
  Percent,
  AlertTriangle
} from 'lucide-react';
import { motion } from 'motion/react';
import { Supplier, Purchase, PurchaseOrder } from '../types';
import { formatNicaraguaRuc, validateNicaraguaRuc } from '../utils/nicaraguaRucValidator';
import { validateSupplierDeletion } from '../utils/entityDeletionValidation';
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

interface SuppliersViewProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  purchaseOrders?: PurchaseOrder[];
  onAddSupplier: (supplier: Supplier) => void;
  onUpdateSupplier: (supplier: Supplier) => void;
  onDeleteSupplier: (supplierId: string) => void;
}

export default function SuppliersView({
  suppliers,
  purchases,
  purchaseOrders = [],
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier
}: SuppliersViewProps) {
  const { can } = useUserPermissions();
  const canCrear = can('proveedores.crear');
  const canEliminar = can('proveedores.eliminar');
  
  // Subtabs state: 'list' | 'details'
  const [activeTab, setActiveTab] = useState<'list' | 'details'>('list');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTipoCuenta, setFilterTipoCuenta] = useState<'Todos' | 'Contado' | 'Crédito' | 'Acreedores' | 'Proveedores'>('Todos');

  // Selected supplier for popup profile view
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  // Edit/Form state
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);

  // Form Fields matching ERP Supplier structure
  const [tipoCuenta, setTipoCuenta] = useState<'Contado' | 'Crédito'>('Contado');
  const [tipoProveedor, setTipoProveedor] = useState<'Proveedor' | 'Acreedor Diverso'>('Proveedor');
  const [code, setCode] = useState('PROV-001');
  const [tipoCategoria, setTipoCategoria] = useState<'Nacional' | 'Extranjero'>('Nacional');
  const [persona, setPersona] = useState<'Natural' | 'Jurídica'>('Jurídica');
  const [nombreComercial, setNombreComercial] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [ruc, setRuc] = useState('');
  const [cedula, setCedula] = useState('');
  const [categoriaFiscal, setCategoriaFiscal] = useState<'DEMAS' | 'PRICO' | 'GRACO' | 'CUOTA_FIJA'>('DEMAS');
  const [constanciaNoRetencionNumero, setConstanciaNoRetencionNumero] = useState('');
  const [constanciaNoRetencionVencimiento, setConstanciaNoRetencionVencimiento] = useState('');
  const [contactName, setContactName] = useState('');
  const [fechaIngreso, setFechaIngreso] = useState(() => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  });
  const [pais, setPais] = useState('Nicaragua');
  const [ciudad, setCiudad] = useState('Managua');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  // Right column / Financial form fields
  const [fotoUrl, setFotoUrl] = useState<string>('');
  const [email, setEmail] = useState('');
  const [url, setUrl] = useState('');
  const [estado, setEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [banco, setBanco] = useState('');
  const [cuentaBancaria, setCuentaBancaria] = useState('');
  const [tipoCuentaBancaria, setTipoCuentaBancaria] = useState('Corriente');
  const [limiteCredito, setLimiteCredito] = useState<number>(0);
  const [diasCredito, setDiasCredito] = useState<number>(30);
  const [porcentajeDescuento, setPorcentajeDescuento] = useState<number>(0);
  const [porcentajeInteres, setPorcentajeInteres] = useState<number>(0);
  const [aplicarLimiteCredito, setAplicarLimiteCredito] = useState<boolean>(false);
  const [notas, setNotas] = useState('');

  // Hidden file input for Photo/Logo Upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Toast notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [supplierToDelete, setSupplierToDelete] = useState<{ id: string; name: string } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ message: msg, type });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Reset form fields
  const resetForm = (initialTipoAccount: 'Contado' | 'Crédito' = 'Contado', initialTipoProv: 'Proveedor' | 'Acreedor Diverso' = 'Proveedor') => {
    const prefix = initialTipoProv === 'Acreedor Diverso' ? 'ACR' : 'PROV';
    const nextNum = (suppliers.length + 1).toString().padStart(3, '0');
    setEditingSupplierId(null);
    setCode(`${prefix}-${nextNum}`);
    setTipoCuenta(initialTipoAccount);
    setTipoProveedor(initialTipoProv);
    setTipoCategoria('Nacional');
    setPersona('Jurídica');
    setCategoriaFiscal('DEMAS');
    setConstanciaNoRetencionNumero('');
    setConstanciaNoRetencionVencimiento('');
    setNombreComercial('');
    setRazonSocial('');
    setRuc('');
    setCedula('');
    setContactName('');
    setFechaIngreso(new Date().toISOString().split('T')[0]);
    setPais('Nicaragua');
    setCiudad('Managua');
    setAddress('');
    setPhone('');
    setFotoUrl('');
    setEmail('');
    setUrl('');
    setEstado('Activo');
    setBanco('');
    setCuentaBancaria('');
    setTipoCuentaBancaria('Corriente');
    setLimiteCredito(0);
    setDiasCredito(30);
    setPorcentajeDescuento(0);
    setPorcentajeInteres(0);
    setAplicarLimiteCredito(false);
    setNotas('');
  };

  // Calculate supplier stats
  const supplierStats = useMemo(() => {
    const statsMap: Record<string, { count: number; total: number }> = {};
    
    purchases.forEach(pur => {
      if (pur.status === 'anulada') return;
      const key = pur.supplier.id;
      if (!statsMap[key]) {
        statsMap[key] = { count: 0, total: 0 };
      }
      statsMap[key].count += 1;
      statsMap[key].total += pur.total;
    });

    return statsMap;
  }, [purchases]);

  // Counts for Contado, Crédito, Acreedores, Proveedores
  const contadoCount = useMemo(() => {
    return suppliers.filter(s => (s.tipoCuenta || 'Contado') === 'Contado').length;
  }, [suppliers]);

  const creditoCount = useMemo(() => {
    return suppliers.filter(s => s.tipoCuenta === 'Crédito').length;
  }, [suppliers]);

  const acreedoresCount = useMemo(() => {
    return suppliers.filter(s => s.tipoProveedor === 'Acreedor Diverso').length;
  }, [suppliers]);

  const proveedoresDirectosCount = useMemo(() => {
    return suppliers.filter(s => (s.tipoProveedor || 'Proveedor') === 'Proveedor').length;
  }, [suppliers]);

  // Filter suppliers for list tab
  const filteredSuppliers = useMemo(() => {
    return suppliers.filter(s => {
      const accountTipo = s.tipoCuenta || 'Contado';
      const provTipo = s.tipoProveedor || 'Proveedor';

      if (filterTipoCuenta === 'Contado' && accountTipo !== 'Contado') return false;
      if (filterTipoCuenta === 'Crédito' && accountTipo !== 'Crédito') return false;
      if (filterTipoCuenta === 'Acreedores' && provTipo !== 'Acreedor Diverso') return false;
      if (filterTipoCuenta === 'Proveedores' && provTipo !== 'Proveedor') return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const nameMatch = (s.nombreComercial?.toLowerCase() || '').includes(q) || s.name.toLowerCase().includes(q);
      const razonMatch = (s.razonSocial?.toLowerCase() || '').includes(q);
      const rucMatch = s.ruc.toLowerCase().includes(q);
      const codeMatch = (s.code?.toLowerCase() || '').includes(q);
      const contactMatch = (s.contactName?.toLowerCase() || '').includes(q);
      const phoneMatch = s.phone.toLowerCase().includes(q);
      const emailMatch = s.email.toLowerCase().includes(q);
      const addressMatch = s.address.toLowerCase().includes(q);

      return nameMatch || razonMatch || rucMatch || codeMatch || contactMatch || phoneMatch || emailMatch || addressMatch;
    });
  }, [suppliers, searchQuery, filterTipoCuenta]);

  // Open create form in "Datos del Proveedor" tab
  const handleOpenCreate = (
    initialType: 'Contado' | 'Crédito' = 'Contado', 
    initialTipoProv: 'Proveedor' | 'Acreedor Diverso' = 'Proveedor'
  ) => {
    if (!canCrear) {
      showToast('No tiene permiso para crear proveedores.', 'error');
      return;
    }
    resetForm(initialType, initialTipoProv);
    setActiveTab('details');
  };

  // Open edit form in "Datos del Proveedor" tab
  const handleOpenEdit = (sup: Supplier) => {
    if (!canCrear) {
      showToast('No tiene permiso para editar proveedores.', 'error');
      return;
    }
    setEditingSupplierId(sup.id);
    setCode(sup.code || sup.id);
    setTipoCuenta(sup.tipoCuenta || 'Contado');
    setTipoProveedor(sup.tipoProveedor || 'Proveedor');
    setTipoCategoria(sup.tipoCategoria || 'Nacional');
    setPersona(sup.persona || 'Jurídica');
    setNombreComercial(sup.nombreComercial || sup.name || '');
    setRazonSocial(sup.razonSocial || '');
    setRuc(sup.ruc || '');
    setCedula(sup.cedula || '');
    setCategoriaFiscal(sup.categoriaFiscal || 'DEMAS');
    setConstanciaNoRetencionNumero(sup.constanciaNoRetencionNumero || '');
    setConstanciaNoRetencionVencimiento(sup.constanciaNoRetencionVencimiento || '');
    setContactName(sup.contactName || '');
    setFechaIngreso(sup.fechaIngreso || new Date().toISOString().split('T')[0]);
    setPais(sup.pais || 'Nicaragua');
    setCiudad(sup.ciudad || 'Managua');
    setAddress(sup.address || '');
    setPhone(sup.phone || '');
    setFotoUrl(sup.fotoUrl || '');
    setEmail(sup.email || '');
    setUrl(sup.url || '');
    setEstado(sup.estado || 'Activo');
    setBanco(sup.banco || '');
    setCuentaBancaria(sup.cuentaBancaria || '');
    setTipoCuentaBancaria(sup.tipoCuentaBancaria || 'Corriente');
    setLimiteCredito(sup.limiteCredito || 0);
    setDiasCredito(sup.diasCredito || 30);
    setPorcentajeDescuento(sup.porcentajeDescuento || 0);
    setPorcentajeInteres(sup.porcentajeInteres || 0);
    setAplicarLimiteCredito(sup.aplicarLimiteCredito || false);
    setNotas(sup.notas || '');
    setActiveTab('details');
  };

  // Save form
  const handleSaveSupplier = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canCrear) {
      showToast('No tiene permiso para crear o editar proveedores.', 'error');
      return;
    }

    // Validation
    const finalNombreComercial = nombreComercial.trim() || razonSocial.trim();
    if (!finalNombreComercial) {
      showToast('El Nombre Comercial o Razón Social del Proveedor es obligatorio.', 'error');
      return;
    }

    const finalRuc = ruc.trim() || `RUC-${Date.now().toString().slice(-6)}`;

    // Validación integral para proveedores habilitados a CRÉDITO
    if (tipoCuenta === 'Crédito') {
      const missing: string[] = [];
      if (!ruc.trim() && !cedula.trim()) missing.push('RUC o Cédula');
      if (!phone.trim()) missing.push('Teléfono');
      if (!address.trim()) missing.push('Dirección');
      if (!(Number(diasCredito) > 0)) missing.push('Días de Crédito (> 0)');
      if (!(Number(limiteCredito) > 0)) missing.push('Límite de Crédito (> C$ 0)');
      if (missing.length > 0) {
        showToast(
          `Para habilitar este proveedor en CRÉDITO debe completar: ${missing.join(', ')}.`,
          'error'
        );
        return;
      }
    }

    // Duplicate RUC check for distinct suppliers
    const duplicate = suppliers.find(s => s.ruc.trim().toLowerCase() === finalRuc.toLowerCase() && s.id !== editingSupplierId);
    if (duplicate) {
      showToast(`Ya existe el proveedor "${duplicate.nombreComercial || duplicate.name}" con la identificación RUC ${finalRuc}.`, 'error');
      return;
    }

    const supplierPayload: Supplier = {
      id: editingSupplierId || `sup-${Date.now()}`,
      code: code || `PROV-${(suppliers.length + 1).toString().padStart(3, '0')}`,
      name: finalNombreComercial,
      nombreComercial: finalNombreComercial,
      razonSocial: razonSocial.trim(),
      ruc: finalRuc,
      cedula: cedula.trim(),
      phone: phone.trim() || 'Sin teléfono',
      email: email.trim(),
      address: address.trim() || 'Dirección no provista',
      contactName: contactName.trim(),
      tipoCuenta,
      tipoProveedor,
      tipoCategoria,
      persona,
      categoriaFiscal,
      constanciaNoRetencionNumero: constanciaNoRetencionNumero.trim() || undefined,
      constanciaNoRetencionVencimiento: constanciaNoRetencionVencimiento.trim() || undefined,
      fechaIngreso,
      pais,
      ciudad,
      fotoUrl,
      url,
      estado,
      banco: banco.trim(),
      cuentaBancaria: cuentaBancaria.trim(),
      tipoCuentaBancaria,
      limiteCredito: Number(limiteCredito) || 0,
      diasCredito: Number(diasCredito) || 0,
      porcentajeDescuento: Number(porcentajeDescuento) || 0,
      porcentajeInteres: Number(porcentajeInteres) || 0,
      aplicarLimiteCredito,
      notas
    };

    if (editingSupplierId) {
      onUpdateSupplier(supplierPayload);
      showToast(`Proveedor/Acreedor "${finalNombreComercial}" actualizado correctamente.`);
    } else {
      onAddSupplier(supplierPayload);
      showToast(`Proveedor/Acreedor "${finalNombreComercial}" registrado exitosamente.`);
    }

    resetForm();
    setActiveTab('list');
  };

  // Handle delete (via in-app confirmation modal)
  const handleDeleteCheck = (id: string, supplierName: string) => {
    if (!canEliminar) {
      showToast('No tiene permiso para eliminar proveedores.', 'error');
      return;
    }
    const supplierObj = suppliers.find(s => s.id === id);
    const deletionCheck = validateSupplierDeletion(supplierObj, { purchases, purchaseOrders });
    if (!deletionCheck.canDelete) {
      showToast(deletionCheck.summaryMessage, 'error');
      return;
    }
    setSupplierToDelete({ id, name: supplierName });
  };

  const confirmDeleteSupplier = () => {
    if (!supplierToDelete) return;
    const { id, name } = supplierToDelete;
    const supplierObj = suppliers.find(s => s.id === id);
    const deletionCheck = validateSupplierDeletion(supplierObj, { purchases, purchaseOrders });
    if (!deletionCheck.canDelete) {
      showToast(deletionCheck.summaryMessage, 'error');
      setSupplierToDelete(null);
      return;
    }
    onDeleteSupplier(id);
    showToast(`Proveedor "${name}" eliminado.`);
    if (editingSupplierId === id) {
      resetForm();
      setActiveTab('list');
    }
    if (selectedSupplier?.id === id) {
      setSelectedSupplier(null);
      setShowDetailsModal(false);
    }
    setSupplierToDelete(null);
  };

  // Photo/Logo upload handler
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

  // Selected supplier purchases
  const selectedSupplierPurchases = useMemo(() => {
    if (!selectedSupplier) return [];
    return purchases.filter(p => p.supplier.id === selectedSupplier.id || p.supplier.ruc === selectedSupplier.ruc);
  }, [selectedSupplier, purchases]);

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
            <Truck size={14} className={activeTab === 'list' ? 'text-blue-600' : 'text-slate-400'} />
            <span>Listado de Proveedores</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-700 font-mono">
              {suppliers.length}
            </span>
          </button>

          {canCrear && (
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
              <span>Datos del Proveedor</span>
              {editingSupplierId && (
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" title="Modificando registro" />
              )}
            </button>
          )}
        </div>

        {activeTab === 'list' && canCrear && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleOpenCreate('Crédito', 'Proveedor')}
              className="mb-1 py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              title="Registrar nuevo proveedor comercial"
            >
              <Truck size={14} />
              <span>+ Proveedor</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenCreate('Crédito', 'Acreedor Diverso')}
              className="mb-1 py-1.5 px-3 bg-purple-700 hover:bg-purple-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              title="Registrar acreedor diverso"
            >
              <Briefcase size={14} />
              <span>+ Acreedor Diverso</span>
            </button>
          </div>
        )}
      </div>

      {/* =========================================================================
          TAB 1: LISTADO DE PROVEEDORES
          ========================================================================= */}
      {activeTab === 'list' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          
          {/* SEARCH BAR & CONDICIÓN / TIPO FILTERS */}
          <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col lg:flex-row items-center justify-between gap-3 shadow-2xs">
            {/* Search Input */}
            <div className="relative w-full lg:w-80">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
              <input
                type="text"
                placeholder="Buscar por proveedor, RUC, teléfono, contacto..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 rounded-lg text-xs border border-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800"
              />
            </div>

            {/* Filter Buttons: Todos, Proveedores, Acreedor Diverso */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 w-full lg:w-auto justify-center">
              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Todos')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Todos'
                    ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Todos</span>
                <span className="px-1.5 py-0.2 text-[10px] bg-slate-200 text-slate-700 rounded-full font-mono">
                  {suppliers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Proveedores')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Proveedores'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-blue-700 hover:bg-slate-200/60'
                }`}
              >
                <Truck size={13} />
                <span>Proveedores</span>
                <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                  filterTipoCuenta === 'Proveedores' ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-800'
                }`}>
                  {proveedoresDirectosCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilterTipoCuenta('Acreedores')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  filterTipoCuenta === 'Acreedores'
                    ? 'bg-purple-700 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-purple-700 hover:bg-slate-200/60'
                }`}
              >
                <Briefcase size={13} />
                <span>Acreedor Diverso</span>
                <span className={`px-1.5 py-0.2 text-[10px] rounded-full font-mono ${
                  filterTipoCuenta === 'Acreedores' ? 'bg-purple-900 text-white' : 'bg-purple-100 text-purple-800'
                }`}>
                  {acreedoresCount}
                </span>
              </button>
            </div>

            <div className="text-xs text-slate-500 font-medium hidden xl:block">
              Registros: <strong className="text-slate-800 font-mono">{filteredSuppliers.length}</strong> de <strong className="text-slate-800 font-mono">{suppliers.length}</strong>
            </div>
          </div>

          {/* TABLE */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-mono text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2.5 px-4">Código</th>
                    <th className="py-2.5 px-4">Nombre Comercial / Proveedor</th>
                    <th className="py-2.5 px-4 text-center">Tipo Cuenta & Clase</th>
                    <th className="py-2.5 px-4 hidden sm:table-cell">RUC / Cédula</th>
                    <th className="py-2.5 px-4 hidden md:table-cell">Contacto / Dirección</th>
                    <th className="py-2.5 px-4 text-right">Compras</th>
                    <th className="py-2.5 px-4 text-right">Total Comprado</th>
                    <th className="py-2.5 px-4 text-center w-28">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {filteredSuppliers.map(s => {
                    const stats = supplierStats[s.id] || { count: 0, total: 0 };
                    const displayName = s.nombreComercial || s.name;
                    const isCredito = s.tipoCuenta === 'Crédito';
                    const isAcreedor = s.tipoProveedor === 'Acreedor Diverso';

                    return (
                      <tr 
                        key={s.id} 
                        onDoubleClick={() => handleOpenEdit(s)}
                        className="hover:bg-blue-50/40 transition cursor-pointer group"
                      >
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-500">
                          {s.code || s.id}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2.5">
                            {s.fotoUrl ? (
                              <img src={s.fotoUrl} alt={displayName} className="w-7 h-7 rounded-full object-cover border border-slate-200" />
                            ) : (
                              <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] uppercase shrink-0 ${
                                isAcreedor 
                                  ? 'bg-purple-100 text-purple-700' 
                                  : isCredito 
                                    ? 'bg-blue-100 text-blue-700' 
                                    : 'bg-emerald-100 text-emerald-700'
                              }`}>
                                {displayName.slice(0, 2)}
                              </div>
                            )}
                            <div>
                              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                <span>{displayName}</span>
                              </div>
                              {s.razonSocial && s.razonSocial !== displayName && (
                                <div className="text-[10px] text-slate-400 font-normal">
                                  Razón Social: <span className="text-slate-600 font-medium">{s.razonSocial}</span>
                                </div>
                              )}
                              <span className="text-[10px] text-slate-400 block sm:hidden">RUC: {s.ruc}</span>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase font-mono inline-flex items-center gap-1 ${
                              isCredito
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                              {isCredito ? <CreditCard size={10} /> : <Banknote size={10} />}
                              <span>{s.tipoCuenta || 'Contado'}</span>
                            </span>

                            <span className={`px-2 py-0.2 rounded text-[8px] font-semibold uppercase tracking-wider ${
                              isAcreedor 
                                ? 'bg-purple-100 text-purple-800 border border-purple-200' 
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}>
                              {s.tipoProveedor || 'Proveedor'}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600 hidden sm:table-cell">
                          {s.ruc} {s.cedula ? ` / ${s.cedula}` : ''}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 hidden md:table-cell space-y-0.5">
                          {s.contactName && <div className="font-semibold text-slate-700">{s.contactName}</div>}
                          {s.phone && <div className="flex items-center gap-1 font-mono text-[11px]"><Phone size={10} className="text-slate-400" /> {s.phone}</div>}
                          {s.address && <div className="flex items-center gap-1 text-[11px] truncate max-w-xs"><MapPin size={10} className="text-slate-400 shrink-0" /> <span className="truncate">{s.address}</span></div>}
                          {!s.contactName && !s.phone && !s.address && <span className="text-slate-300 italic">Sin contacto</span>}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-600">{stats.count}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-blue-600">C$ {stats.total.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSupplier(s);
                                setShowDetailsModal(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition cursor-pointer"
                              title="Ver Ficha e Historial"
                            >
                              <FileText size={14} />
                            </button>
                            {canCrear && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEdit(s);
                                }}
                                className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded transition cursor-pointer"
                                title="Editar Ficha"
                              >
                                <Edit2 size={13} />
                              </button>
                            )}
                            {canEliminar && (() => {
                              const delCheck = validateSupplierDeletion(s, { purchases, purchaseOrders });
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteCheck(s.id, displayName);
                                  }}
                                  className={`p-1.5 rounded transition cursor-pointer ${
                                    delCheck.canDelete
                                      ? 'text-rose-500 hover:text-rose-700 hover:bg-rose-50'
                                      : 'text-slate-300 hover:text-amber-600 hover:bg-amber-50'
                                  }`}
                                  title={delCheck.canDelete ? 'Eliminar Registro' : delCheck.summaryMessage}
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
            {filteredSuppliers.length === 0 && (
              <div className="py-12 text-center text-slate-400 text-xs">
                No se encontraron proveedores o acreedores registrados con ese criterio.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: DATOS DEL PROVEEDOR (EXACT DESKTOP ERP FORM LAYOUT)
          ========================================================================= */}
      {activeTab === 'details' && (
        <div className="bg-slate-100 rounded-xl border border-slate-300 p-4 shadow-xs animate-in fade-in duration-150 text-slate-800 text-xs space-y-4">
          
          {/* TOP ACTION TOOLBAR (Save, Cancel & Mode Indicator) */}
          <div className="flex items-center justify-between gap-2 p-2 bg-slate-200/60 rounded-lg border border-slate-300/80">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveSupplier()}
                className="p-2 bg-amber-400 hover:bg-amber-500 text-slate-900 rounded transition flex items-center gap-1.5 font-bold text-xs cursor-pointer shadow-2xs border border-amber-500"
                title="Guardar Datos del Proveedor"
              >
                <Save size={15} />
                <span>Guardar Proveedor</span>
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
              {editingSupplierId ? `Editando Ficha: ${code}` : 'Nuevo Registro de Proveedor / Acreedor'}
            </div>
          </div>



          {/* FORM BODY */}
          <form onSubmit={handleSaveSupplier} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            
            {/* LEFT COLUMN: DATOS DEL PROVEEDOR */}
            <div className="bg-white p-4 rounded-xl border border-slate-300 shadow-2xs space-y-3">
              <h3 className="font-bold text-slate-900 border-b pb-2 flex items-center justify-between text-xs uppercase tracking-wide">
                <span>Datos de Identificación Fiscal</span>
                <span className="text-[10px] text-slate-400 font-mono font-normal">Identificador: {code}</span>
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Tipo de Registro <span className="text-blue-600 font-bold">*</span>
                  </label>
                  <select
                    value={tipoProveedor}
                    onChange={(e) => {
                      const val = e.target.value as 'Proveedor' | 'Acreedor Diverso';
                      setTipoProveedor(val);
                      if (!editingSupplierId) {
                        const count = suppliers.filter(s => (s.tipoProveedor || 'Proveedor') === val).length + 1;
                        const prefix = val === 'Acreedor Diverso' ? 'ACR' : 'PROV';
                        setCode(`${prefix}-${String(count).padStart(3, '0')}`);
                      }
                    }}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-bold text-slate-800"
                  >
                    <option value="Proveedor">Proveedor</option>
                    <option value="Acreedor Diverso">Acreedor Diverso</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Código Registro</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full p-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Categoría Fiscal</label>
                  <select
                    value={tipoCategoria}
                    onChange={(e) => setTipoCategoria(e.target.value as any)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-medium text-slate-800"
                  >
                    <option value="Nacional">Nacional</option>
                    <option value="Extranjero">Extranjero</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tipo de Persona</label>
                  <select
                    value={persona}
                    onChange={(e) => setPersona(e.target.value as any)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-medium text-slate-800"
                  >
                    <option value="Jurídica">Jurídica (Empresa / S.A.)</option>
                    <option value="Natural">Natural (Persona / Profesional)</option>
                  </select>
                </div>
              </div>

              <div className="p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-lg text-[11px] text-emerald-900">
                <div className="font-semibold">Régimen Cuota Fija — Compras sin retención</div>
                <p className="text-[10.5px] text-emerald-800 mt-0.5">
                  No se practican retenciones a proveedores; el costo total de la factura se integra directamente al inventario o gasto.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Fecha de Ingreso</label>
                <input
                  type="date"
                  value={fechaIngreso}
                  onChange={(e) => setFechaIngreso(e.target.value)}
                  className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Nombre Comercial / Nombre Proveedor <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ej: Distribuidora Tech Global"
                  value={nombreComercial}
                  onChange={(e) => setNombreComercial(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded font-bold text-slate-900 focus:ring-1 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Razón Social (Fiscal)
                </label>
                <input
                  type="text"
                  placeholder="Ej: Distribuidora Tech Global Ltda"
                  value={razonSocial}
                  onChange={(e) => setRazonSocial(e.target.value)}
                  className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Identificación / RUC <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    placeholder={persona === 'Jurídica' ? 'J031-000000-0000' : '001-280490-0004Y'}
                    value={ruc}
                    onChange={(e) => setRuc(formatNicaraguaRuc(e.target.value))}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800"
                  />
                  {ruc ? (() => {
                    const v = validateNicaraguaRuc(ruc);
                    return v.valido ? (
                      <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5">
                        <Check size={11} /> RUC Válido ({v.tipo === 'JURIDICA' ? 'Persona Jurídica' : `${v.departamento || 'Natural'}`})
                      </span>
                    ) : (
                      <span className="text-[10px] text-amber-600 font-normal flex items-center gap-1 mt-0.5">
                        {v.error}
                      </span>
                    );
                  })() : null}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Cédula (Si es Natural)</label>
                  <input
                    type="text"
                    placeholder="001-000000-0000A"
                    value={cedula}
                    onChange={(e) => setCedula(formatNicaraguaRuc(e.target.value))}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800"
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Representante / Contacto</label>
                  <input
                    type="text"
                    placeholder="Ej: Lic. Carlos Duarte"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Teléfono Directo</label>
                  <input
                    type="text"
                    placeholder="+505 2200 1122"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">País</label>
                  <input
                    type="text"
                    value={pais}
                    onChange={(e) => setPais(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Ciudad / Municipio</label>
                  <input
                    type="text"
                    value={ciudad}
                    onChange={(e) => setCiudad(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Dirección Física / Fiscal</label>
                <textarea
                  rows={2}
                  placeholder="Dirección exacta para despacho o recepción de facturas..."
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800 resize-none text-xs"
                />
              </div>
            </div>

            {/* RIGHT COLUMN: CONDICIONES COMERCIALES Y BANCOS */}
            <div className="bg-white p-4 rounded-xl border border-slate-300 shadow-2xs space-y-3">
              <h3 className="font-bold text-slate-900 border-b pb-2 text-xs uppercase tracking-wide flex items-center justify-between">
                <span>Condiciones Financieras y Pago</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  estado === 'Activo' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                }`}>
                  {estado}
                </span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Condición de Cuenta *</label>
                  <select
                    value={tipoCuenta}
                    onChange={(e) => {
                      const val = e.target.value as 'Contado' | 'Crédito';
                      setTipoCuenta(val);
                      if (val === 'Crédito' && (!diasCredito || diasCredito <= 0)) {
                        setDiasCredito(30);
                      }
                    }}
                    className={`w-full p-1.5 border rounded font-bold text-xs ${
                      tipoCuenta === 'Crédito'
                        ? 'bg-blue-50 border-blue-400 text-blue-900'
                        : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    <option value="Contado">Contado</option>
                    <option value="Crédito">Crédito</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Correo Electrónico</label>
                  <input
                    type="email"
                    placeholder="proveedor@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Estado de la Ficha</label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value as any)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded font-bold text-slate-800"
                  >
                    <option value="Activo">Activo</option>
                    <option value="Inactivo">Inactivo / Suspendido</option>
                  </select>
                </div>
              </div>

              {/* BANCO Y CUENTA BANCARIA (Oculto en Acreedor Diverso) */}
              {tipoProveedor !== 'Acreedor Diverso' && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                  <span className="font-bold text-slate-700 text-[11px] block flex items-center gap-1">
                    <Building size={13} className="text-blue-600" />
                    <span>Datos Bancarios para Transferencias de Pago</span>
                  </span>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">Banco Principal</label>
                      <input
                        type="text"
                        placeholder="Ej: BAC Credomatic / Lafise"
                        value={banco}
                        onChange={(e) => setBanco(e.target.value)}
                        className="w-full p-1.5 bg-white border border-slate-300 rounded text-xs font-medium text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-slate-600 mb-1">Tipo de Cuenta</label>
                      <select
                        value={tipoCuentaBancaria}
                        onChange={(e) => setTipoCuentaBancaria(e.target.value)}
                        className="w-full p-1.5 bg-white border border-slate-300 rounded text-xs font-medium text-slate-800"
                      >
                        <option value="Corriente">Corriente</option>
                        <option value="Ahorros">Ahorros</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-medium text-slate-600 mb-1">Número de Cuenta / IBAN / CCI</label>
                    <input
                      type="text"
                      placeholder="900-123456-7"
                      value={cuentaBancaria}
                      onChange={(e) => setCuentaBancaria(e.target.value)}
                      className="w-full p-1.5 bg-white border border-slate-300 rounded text-xs font-mono font-semibold text-slate-800"
                    />
                  </div>
                </div>
              )}

              {/* PARAMETROS DE CRÉDITO Y PLAZO */}
              <div className={`p-3 rounded-lg space-y-2.5 border ${
                tipoCuenta === 'Crédito' ? 'bg-blue-50/70 border-blue-300' : 'bg-blue-50/30 border-blue-200'
              }`}>
                <span className="font-bold text-blue-900 text-[11px] block flex items-center justify-between gap-2 flex-wrap">
                  <span className="flex items-center gap-1">
                    <Clock size={13} className="text-blue-600" />
                    <span>Plazo de Crédito y Límites Otorgados</span>
                  </span>
                  {tipoCuenta === 'Crédito' ? (
                    <span className="text-[10px] font-bold text-blue-700">Obligatorio para operar al Crédito en Compras</span>
                  ) : (
                    <span className="text-[10px] font-normal text-slate-500 italic">Cambie la condición a Crédito para habilitar compras a plazo</span>
                  )}
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                      Límite de Crédito Otorgado (C$) {tipoCuenta === 'Crédito' && <span className="text-rose-500">*</span>}
                    </label>
                        <input
                          type="number"
                          min="0"
                          step="500"
                          value={limiteCredito}
                          onChange={(e) => setLimiteCredito(parseFloat(e.target.value) || 0)}
                          className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono font-bold text-slate-800 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">Días de Crédito (Plazo)</label>
                        <input
                          type="number"
                          min="0"
                          max="180"
                          value={diasCredito}
                          onChange={(e) => setDiasCredito(parseInt(e.target.value) || 0)}
                          className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono font-bold text-slate-800 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">% Descuento Pronto Pago</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={porcentajeDescuento}
                          onChange={(e) => setPorcentajeDescuento(parseFloat(e.target.value) || 0)}
                          className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">% Interés Moratorio</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={porcentajeInteres}
                          onChange={(e) => setPorcentajeInteres(parseFloat(e.target.value) || 0)}
                          className="w-full p-1.5 bg-white border border-slate-300 rounded font-mono text-slate-800 text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="aplicarLimiteCredito"
                        checked={aplicarLimiteCredito}
                        onChange={(e) => setAplicarLimiteCredito(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <label htmlFor="aplicarLimiteCredito" className="text-[11px] font-medium text-slate-800 cursor-pointer">
                        Restringir Compras y Órdenes al superar Límite de Crédito
                      </label>
                    </div>
                  </div>

              {/* LOGO & URL */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Logotipo / Imagen URL</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="https://..."
                      value={fotoUrl}
                      onChange={(e) => setFotoUrl(e.target.value)}
                      className="w-full p-1.5 bg-white border border-slate-300 rounded text-xs font-mono"
                    />
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handlePhotoUpload}
                      accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded transition shrink-0 cursor-pointer"
                      title="Subir Logotipo desde PC"
                    >
                      <ImageIcon size={14} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Sitio Web / Catálogo</label>
                  <input
                    type="text"
                    placeholder="www.proveedor.com"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="w-full p-1.5 bg-white border border-slate-300 rounded text-xs font-mono"
                  />
                </div>
              </div>

              {/* NOTAS */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Notas Internas y Condiciones de Recepción</label>
                <textarea
                  rows={2}
                  placeholder="Horarios de recepción de mercancía, política de devoluciones, condiciones especiales..."
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full p-1.5 bg-white border border-slate-300 rounded text-slate-800 resize-none text-xs"
                />
              </div>

            </div>

            {/* FORM FOOTER BUTTONS */}
            <div className="lg:col-span-2 flex items-center justify-between bg-white p-3 rounded-xl border border-slate-300 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setActiveTab('list');
                }}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg transition text-xs cursor-pointer"
              >
                Cancelar / Volver al Listado
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold rounded-lg transition text-xs cursor-pointer"
                >
                  Limpiar Formulario
                </button>

                <button
                  type="submit"
                  className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition text-xs cursor-pointer shadow-sm flex items-center gap-2"
                >
                  <Save size={15} />
                  <span>Guardar Proveedor</span>
                </button>
              </div>
            </div>

          </form>
        </div>
      )}

      {/* =========================================================================
          PANEL LATERAL: FICHA Y HISTORIAL DE PROVEEDOR / ACREEDOR
          ========================================================================= */}
      {showDetailsModal && selectedSupplier && (
        <div 
          onClick={() => {
            setSelectedSupplier(null);
            setShowDetailsModal(false);
          }}
          className="fixed inset-0 bg-slate-950/55 z-50 flex justify-end"
        >
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="drawer-gpu w-full max-w-2xl sm:max-w-3xl h-full bg-white shadow-2xl flex flex-col border-l border-slate-300 select-none overflow-hidden"
          >
            {/* Header Lateral */}
            <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-3">
                {selectedSupplier.fotoUrl ? (
                  <img src={selectedSupplier.fotoUrl} alt={selectedSupplier.name} className="w-10 h-10 rounded-lg object-cover border border-slate-700" />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-blue-600 text-white font-bold text-sm flex items-center justify-center">
                    {selectedSupplier.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-sm text-white flex items-center gap-2">
                    <span>{selectedSupplier.nombreComercial || selectedSupplier.name}</span>
                    <span className="text-[10px] px-2 py-0.5 bg-slate-800 text-blue-400 font-mono rounded font-normal border border-slate-700">
                      {selectedSupplier.code || selectedSupplier.id}
                    </span>
                    <span className="bg-blue-950 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-blue-800">
                      Lateral
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 font-mono">
                    RUC: {selectedSupplier.ruc} {selectedSupplier.razonSocial ? `• ${selectedSupplier.razonSocial}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setSelectedSupplier(null);
                    setShowDetailsModal(false);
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

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs custom-scrollbar">
              
              {/* Stat Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-semibold block uppercase">Tipo Cuenta</span>
                  <span className="font-bold text-slate-800 text-xs block mt-0.5 font-mono">
                    {selectedSupplier.tipoCuenta || 'Contado'}
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-semibold block uppercase">Categoría</span>
                  <span className="font-bold text-slate-800 text-xs block mt-0.5">
                    {selectedSupplier.tipoProveedor || 'Proveedor'}
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-semibold block uppercase">Compras Emitidas</span>
                  <span className="font-bold text-slate-800 text-xs block mt-0.5 font-mono">
                    {selectedSupplierPurchases.length} órdenes
                  </span>
                </div>

                <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200">
                  <span className="text-[10px] text-blue-700 font-semibold block uppercase">Total Comprado</span>
                  <span className="font-extrabold text-blue-900 text-xs block mt-0.5 font-mono">
                    C$ {selectedSupplierPurchases.reduce((acc, curr) => acc + curr.total, 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              {/* Contact & Bank Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-slate-700">
                <div className="space-y-1.5">
                  <span className="font-bold text-slate-900 block text-xs border-b pb-1">Información de Contacto</span>
                  {selectedSupplier.contactName && <div><strong className="text-slate-800">Contacto:</strong> {selectedSupplier.contactName}</div>}
                  <div className="flex items-center gap-1.5"><Phone size={12} className="text-slate-400" /> <span>{selectedSupplier.phone || 'Sin teléfono'}</span></div>
                  <div className="flex items-center gap-1.5"><Mail size={12} className="text-slate-400" /> <span>{selectedSupplier.email || 'Sin correo registrado'}</span></div>
                  <div className="flex items-center gap-1.5"><MapPin size={12} className="text-slate-400 shrink-0" /> <span className="truncate">{selectedSupplier.address}</span></div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-bold text-slate-900 block text-xs border-b pb-1">Condiciones Bancarias y Crédito</span>
                  <div><strong className="text-slate-800">Banco:</strong> {selectedSupplier.banco || 'No registrado'}</div>
                  <div className="font-mono"><strong className="font-sans text-slate-800">Cuenta:</strong> {selectedSupplier.cuentaBancaria || 'No indicada'} ({selectedSupplier.tipoCuentaBancaria || 'Corriente'})</div>
                  <div><strong className="text-slate-800">Límite Crédito:</strong> C$ {(selectedSupplier.limiteCredito || 0).toLocaleString('es-ES')}</div>
                  <div><strong className="text-slate-800">Días de Crédito:</strong> {selectedSupplier.diasCredito || 30} días</div>
                </div>
              </div>

              {/* Historical Purchases */}
              <div>
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2 flex items-center justify-between">
                  <span>Historial de Compras y Órdenes</span>
                  <span className="text-[10px] font-mono text-slate-500">{selectedSupplierPurchases.length} registros</span>
                </h4>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-mono text-[10px] uppercase font-bold">
                        <th className="py-2 px-3">N° Orden</th>
                        <th className="py-2 px-3">Fecha</th>
                        <th className="py-2 px-3 text-right">Items</th>
                        <th className="py-2 px-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedSupplierPurchases.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-slate-400 italic">
                            No se han registrado facturas ni compras aún para este proveedor.
                          </td>
                        </tr>
                      ) : (
                        selectedSupplierPurchases.map(p => (
                          <tr key={p.id} className="hover:bg-slate-50 transition">
                            <td className="py-2 px-3 font-mono font-bold text-slate-800">{p.number}</td>
                            <td className="py-2 px-3 font-mono text-slate-500">{new Date(p.date).toLocaleDateString()}</td>
                            <td className="py-2 px-3 text-right font-mono text-slate-600">{p.items.length}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-blue-700">C$ {p.total.toFixed(2)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedSupplier.notas && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
                  <span className="font-bold block text-[10px] uppercase tracking-wider text-amber-700 mb-1">Notas e Instrucciones Internas:</span>
                  <p className="text-xs leading-relaxed">{selectedSupplier.notas}</p>
                </div>
              )}

            </div>

            {/* Footer Lateral */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-white flex items-center justify-between shrink-0">
              {canCrear ? (
                <button
                  onClick={() => {
                    const s = selectedSupplier;
                    setSelectedSupplier(null);
                    setShowDetailsModal(false);
                    handleOpenEdit(s);
                  }}
                  className="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-slate-900 font-bold rounded-xl transition text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Edit2 size={13} />
                  <span>Editar Ficha Completa</span>
                </button>
              ) : <div />}

              <button
                onClick={() => {
                  setSelectedSupplier(null);
                  setShowDetailsModal(false);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl transition text-xs cursor-pointer border border-slate-200"
              >
                Cerrar Ficha
              </button>
            </div>

          </motion.div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(supplierToDelete)}
        title="Confirmar Eliminación de Proveedor"
        message={supplierToDelete ? `¿Está seguro de que desea eliminar al proveedor/acreedor "${supplierToDelete.name}"?` : ''}
        confirmLabel="Sí, Eliminar"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmDeleteSupplier}
        onCancel={() => setSupplierToDelete(null)}
      />

    </div>
  );
}
