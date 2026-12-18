import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Shield,
  ShieldCheck,
  Key,
  CheckCircle,
  Edit,
  Trash2,
  KeyRound,
  LogOut,
  Mail,
  Phone,
  AlertTriangle,
  RefreshCw,
  Eye,
  EyeOff,
  Lock,
  X,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  CheckSquare,
  Square
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { SystemUser } from '../types';
import { authHeaders } from '../utils/safeFetch';
import { useUserPermissions, notifyUserPermissionsChanged } from '../hooks/useUserPermissions';
import { normalizeServerUserToSystemUser } from './LoginView';
import {
  PERMISSIONS_CATALOG,
  ALL_FUNCTION_PERMISSION_IDS,
  buildAllFunctionPermissions,
  deriveModulePermissionsFromFunctions,
  getDefaultFunctionPermissionsForRole,
  ModulePermissionKey
} from '../lib/permissionsCatalog';

interface UsuariosViewProps {
  currentUser?: SystemUser | null;
  onLogout?: () => void;
  onCurrentUserUpdated?: (user: SystemUser) => void;
}

type DrawerStep = 'credentials' | 'permissions';

const LEGACY_PRESET_USER_IDS = new Set(['usr_conta_002', 'usr_caja_003']);
const MIN_USER_PASSWORD_LENGTH = 12;
const PRIVILEGED_ADMIN_ONLY_PERMISSIONS = new Set(['sistema.usuarios', 'sistema.restaurar']);
const WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '2345', '3456', '4567', '5678', '6789', '7890', '0123',
  '9876', '8765', '7654', '6543', '5432', '4321', '3210',
  '1212', '2020', '2024', '2025', '2026', '1004', '2580', '0852', '1122', '0001'
]);

function validateClientSecurePin(pin: string): string | null {
  const clean = pin.trim();
  if (!/^\d{4}$/.test(clean)) {
    return 'El PIN POS fijo debe contener exactamente 4 dígitos numéricos.';
  }
  if (/^(\d)\1{3}$/.test(clean) || WEAK_PINS.has(clean)) {
    return 'El PIN de 4 dígitos es demasiado predecible (evite secuencias como 1234 o dígitos repetidos como 0000).';
  }
  return null;
}

function sanitizeCachedUsersList(list: any[]): SystemUser[] {
  if (!Array.isArray(list)) return [];
  return list.filter(u => u && !LEGACY_PRESET_USER_IDS.has(String(u.id || '')));
}

export default function UsuariosView({
  currentUser: propCurrentUser,
  onLogout,
  onCurrentUserUpdated
}: UsuariosViewProps) {
  const [users, setUsers] = useState<SystemUser[]>(() => {
    try {
      const saved = localStorage.getItem('erp_system_users');
      const parsed = saved ? JSON.parse(saved) : [];
      const cleaned = sanitizeCachedUsersList(parsed);
      if (Array.isArray(parsed) && cleaned.length !== parsed.length) {
        localStorage.setItem('erp_system_users', JSON.stringify(cleaned));
      }
      return cleaned;
    } catch {
      return [];
    }
  });

  const { can, isAdmin } = useUserPermissions();
  const canManageUsers = can('sistema.usuarios');

  const activeAdminsCount = useMemo(
    () => users.filter(u => u.role === 'Administrador' && u.status === 'Activo').length,
    [users]
  );

  const targetIsAdminAccount = useCallback((u: SystemUser) => {
    return u.role === 'Administrador' || u.serverRole === 'ADMINISTRADOR';
  }, []);

  const isLastActiveAdmin = useCallback((u: SystemUser) => {
    return targetIsAdminAccount(u) && u.status === 'Activo' && activeAdminsCount <= 1;
  }, [targetIsAdminAccount, activeAdminsCount]);

  const canModifyTargetUser = useCallback((u: SystemUser) => {
    return canManageUsers && (isAdmin || !targetIsAdminAccount(u));
  }, [canManageUsers, isAdmin, targetIsAdminAccount]);

  const activeUser: SystemUser | null = useMemo(() => {
    if (propCurrentUser) return propCurrentUser;
    try {
      const saved = localStorage.getItem('erp_current_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, [propCurrentUser]);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [loadErrorUnauthorized, setLoadErrorUnauthorized] = useState<boolean>(false);

  // Filters State
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('todos');
  const [statusFilter, setStatusFilter] = useState<string>('todos');

  // Lateral Drawer States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [drawerStep, setDrawerStep] = useState<DrawerStep>('credentials');
  const [editingUser, setEditingUser] = useState<SystemUser | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [inputsUnlocked, setInputsUnlocked] = useState(false);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Permissions Explorer State (Step 2)
  const [permSearchQuery, setPermSearchQuery] = useState('');
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    ventas: true,
    compras: true,
    inventario: true,
  });

  // Pin Modal State
  const [pinModalUser, setPinModalUser] = useState<SystemUser | null>(null);
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmNewPinInput, setConfirmNewPinInput] = useState('');
  const [pinModalError, setPinModalError] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  // Delete Confirmation Modal State
  const [userToDelete, setUserToDelete] = useState<SystemUser | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Toast State
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Close drawer on Escape
  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);

  const syncUsersState = (list: SystemUser[]) => {
    const cleaned = sanitizeCachedUsersList(list);
    setUsers(cleaned);
    try {
      localStorage.setItem('erp_system_users', JSON.stringify(cleaned));
    } catch {}
  };

  const fetchUsers = useCallback(async () => {
    if (!canManageUsers) return;
    setIsLoading(true);
    setLoadError('');
    setLoadErrorUnauthorized(false);
    try {
      const res = await fetch('/api/users', {
        credentials: 'same-origin',
        headers: authHeaders()
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadErrorUnauthorized(res.status === 401);
        setLoadError(data?.error || 'No se pudo cargar el listado de usuarios.');
        return;
      }
      if (Array.isArray(data)) {
        const normalized = data.map(normalizeServerUserToSystemUser);
        syncUsersState(normalized);
      }
    } catch {
      setLoadError('Error de conexión al consultar usuarios.');
    } finally {
      setIsLoading(false);
    }
  }, [canManageUsers]);

  useEffect(() => {
    if (canManageUsers) {
      fetchUsers();
    }
  }, [canManageUsers, fetchUsers]);

  // Form State
  const [formData, setFormData] = useState<{
    username: string;
    name: string;
    email: string;
    phone: string;
    role: SystemUser['role'];
    status: SystemUser['status'];
    pin: string;
    confirmPin: string;
    password: string;
    confirmPassword: string;
    functionPermissions: Record<string, boolean>;
  }>({
    username: '',
    name: '',
    email: '',
    phone: '',
    role: 'Vendedor / Cajero',
    status: 'Activo',
    pin: '',
    confirmPin: '',
    password: '',
    confirmPassword: '',
    functionPermissions: getDefaultFunctionPermissionsForRole('Vendedor / Cajero')
  });

  const isEditingProtectedAdmin = Boolean(editingUser && isLastActiveAdmin(editingUser));
  const isEditingSelf = Boolean(editingUser && activeUser && editingUser.id === activeUser.id);
  const isFormRoleAdmin = formData.role === 'Administrador';
  const arePermissionsLocked = isEditingProtectedAdmin || isFormRoleAdmin;

  const canAssignFunctionPermission = useCallback((fnId: string) => {
    if (isAdmin) return true;
    if (PRIVILEGED_ADMIN_ONLY_PERMISSIONS.has(fnId)) return false;
    return can(fnId);
  }, [isAdmin, can]);

  // Open lateral drawer for new user (starts on Step 1: Credentials)
  const handleOpenNewUser = () => {
    if (!canManageUsers) {
      showToast('No tiene permiso para crear usuarios.', 'error');
      return;
    }
    setEditingUser(null);
    setDrawerStep('credentials');
    setFormError('');
    setShowPassword(false);
    setInputsUnlocked(false);
    setPermSearchQuery('');
    setFormData({
      username: '',
      name: '',
      email: '',
      phone: '',
      role: 'Vendedor / Cajero',
      status: 'Activo',
      pin: '',
      confirmPin: '',
      password: '',
      confirmPassword: '',
      functionPermissions: getDefaultFunctionPermissionsForRole('Vendedor / Cajero')
    });
    setIsModalOpen(true);
  };

  // Open lateral drawer for editing user
  const handleOpenEditUser = (user: SystemUser) => {
    if (!canModifyTargetUser(user)) {
      showToast('Solo un Administrador puede modificar cuentas de Administrador.', 'error');
      return;
    }
    setEditingUser(user);
    setDrawerStep('credentials');
    setFormError('');
    setShowPassword(false);
    setInputsUnlocked(false);
    setPermSearchQuery('');

    const defaultRoleFn = getDefaultFunctionPermissionsForRole(user.role);
    const mergedFnPerms: Record<string, boolean> =
      user.functionPermissions && Object.keys(user.functionPermissions).length > 0
        ? { ...buildAllFunctionPermissions(false), ...user.functionPermissions }
        : defaultRoleFn;

    setFormData({
      username: user.username || '',
      name: user.name || '',
      email: user.email || '',
      phone: user.phone || '',
      role: user.role || 'Vendedor / Cajero',
      status: user.status || 'Activo',
      pin: '',
      confirmPin: '',
      password: '',
      confirmPassword: '',
      functionPermissions: mergedFnPerms
    });
    setIsModalOpen(true);
  };

  // Role change applies default granular permissions template for selected role
  const handleRoleChange = (nextRole: SystemUser['role']) => {
    if (!isAdmin && nextRole === 'Administrador') {
      return;
    }
    if (isEditingProtectedAdmin && nextRole !== 'Administrador') {
      return;
    }
    setFormData(prev => ({
      ...prev,
      role: nextRole,
      functionPermissions: getDefaultFunctionPermissionsForRole(nextRole)
    }));
  };

  // Validate Step 1 Credentials before proceeding to Step 2
  const validateCredentialsStep = (): boolean => {
    const cleanUsername = formData.username.trim().toLowerCase();
    const cleanName = formData.name.trim();
    const cleanEmail = (formData.email.trim() || `${cleanUsername}@sigmaerp.ni`).toLowerCase();
    const cleanPass = formData.password.trim();
    const cleanConfirmPass = formData.confirmPassword.trim();
    const cleanPin = formData.pin.trim();
    const cleanConfirmPin = formData.confirmPin.trim();

    if (!cleanName || !cleanUsername) {
      setFormError('Ingrese el nombre completo y el nombre de usuario.');
      return false;
    }

    if (/\s/.test(cleanUsername)) {
      setFormError('El nombre de usuario no debe contener espacios.');
      return false;
    }

    const duplicateUsername = users.find(
      u => u.username.trim().toLowerCase() === cleanUsername && u.id !== editingUser?.id
    );
    if (duplicateUsername) {
      setFormError(`El usuario "@${cleanUsername}" ya existe. Use un nombre de usuario único para no interferir con otras cuentas.`);
      return false;
    }

    const duplicateEmail = users.find(
      u => u.email.trim().toLowerCase() === cleanEmail && u.id !== editingUser?.id
    );
    if (duplicateEmail) {
      setFormError(`El correo "${cleanEmail}" ya pertenece a otra cuenta. Ingrese un correo único.`);
      return false;
    }

    if (!editingUser) {
      if (cleanPass.length < MIN_USER_PASSWORD_LENGTH) {
        setFormError(`Debe asignar una contraseña segura de al menos ${MIN_USER_PASSWORD_LENGTH} caracteres.`);
        return false;
      }
      if (cleanPass !== cleanConfirmPass) {
        setFormError('La confirmación de contraseña no coincide.');
        return false;
      }
    } else if (cleanPass.length > 0) {
      if (cleanPass.length < MIN_USER_PASSWORD_LENGTH) {
        setFormError(`La nueva contraseña debe tener al menos ${MIN_USER_PASSWORD_LENGTH} caracteres.`);
        return false;
      }
      if (cleanPass !== cleanConfirmPass) {
        setFormError('La confirmación de la nueva contraseña no coincide.');
        return false;
      }
    }

    if (cleanPin.length > 0 || cleanConfirmPin.length > 0) {
      const pinErr = validateClientSecurePin(cleanPin);
      if (pinErr) {
        setFormError(pinErr);
        return false;
      }
      if (cleanPin !== cleanConfirmPin) {
        setFormError('La confirmación del PIN de 4 dígitos no coincide.');
        return false;
      }
    }

    setFormError('');
    return true;
  };

  const handleGoToPermissionsStep = () => {
    if (validateCredentialsStep()) {
      setDrawerStep('permissions');
    }
  };

  // Toggle single function permission
  const toggleFunctionPermission = (fnId: string) => {
    if (arePermissionsLocked || !canAssignFunctionPermission(fnId)) return;
    setFormData(prev => ({
      ...prev,
      functionPermissions: {
        ...prev.functionPermissions,
        [fnId]: !prev.functionPermissions[fnId]
      }
    }));
  };

  // Toggle entire module (all its functions on/off)
  const toggleModuleAllFunctions = (moduleId: ModulePermissionKey) => {
    if (arePermissionsLocked) return;
    const mod = PERMISSIONS_CATALOG.find(m => m.id === moduleId);
    if (!mod) return;
    const assignableFns = mod.functions.filter(f => canAssignFunctionPermission(f.id));
    if (assignableFns.length === 0) return;
    const allEnabled = assignableFns.every(f => Boolean(formData.functionPermissions[f.id]));
    const nextState = !allEnabled;
    setFormData(prev => {
      const updated = { ...prev.functionPermissions };
      for (const fn of assignableFns) {
        updated[fn.id] = nextState;
      }
      return { ...prev, functionPermissions: updated };
    });
  };

  const toggleExpandModule = (moduleId: string) => {
    setExpandedModules(prev => ({
      ...prev,
      [moduleId]: !prev[moduleId]
    }));
  };

  // Global permission stats inside drawer
  const permSummary = useMemo(() => {
    const enabledFunctionsCount = ALL_FUNCTION_PERMISSION_IDS.filter(id => Boolean(formData.functionPermissions[id])).length;
    const enabledModulesCount = PERMISSIONS_CATALOG.filter(mod =>
      mod.functions.some(f => Boolean(formData.functionPermissions[f.id]))
    ).length;
    return {
      enabledFunctionsCount,
      totalFunctionsCount: ALL_FUNCTION_PERMISSION_IDS.length,
      enabledModulesCount,
      totalModulesCount: PERMISSIONS_CATALOG.length
    };
  }, [formData.functionPermissions]);

  // Filtered modules/functions in Step 2 search
  const filteredCatalog = useMemo(() => {
    const q = permSearchQuery.trim().toLowerCase();
    if (!q) return PERMISSIONS_CATALOG;
    return PERMISSIONS_CATALOG.filter(mod => {
      const matchMod = mod.label.toLowerCase().includes(q) || mod.category.toLowerCase().includes(q);
      const matchFn = mod.functions.some(f => f.label.toLowerCase().includes(q));
      return matchMod || matchFn;
    });
  }, [permSearchQuery]);

  // Save User (Create or Edit via /api/users)
  const handleSaveUser = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canManageUsers) {
      setFormError('No tiene permiso para administrar usuarios.');
      return;
    }
    if (editingUser && !canModifyTargetUser(editingUser)) {
      setFormError('Solo el Super Administrador puede modificar cuentas de Administrador.');
      return;
    }
    if (!isAdmin && formData.role === 'Administrador') {
      setFormError('Solo el Super Administrador puede asignar el rol Administrador.');
      return;
    }
    if (!validateCredentialsStep()) {
      setDrawerStep('credentials');
      return;
    }

    const cleanUsername = formData.username.trim().toLowerCase();
    const cleanName = formData.name.trim();
    const cleanPass = formData.password.trim();
    const cleanPin = formData.pin.trim();

    setIsSaving(true);
    setFormError('');
    try {
      const derivedModulePerms = deriveModulePermissionsFromFunctions(formData.functionPermissions);
      const payload: Record<string, any> = {
        username: cleanUsername,
        name: cleanName,
        email: formData.email.trim() || `${cleanUsername}@sigmaerp.ni`,
        phone: formData.phone.trim(),
        role: formData.role,
        status: formData.status,
        modulePermissions: derivedModulePerms,
        functionPermissions: formData.functionPermissions,
      };
      if (cleanPass) payload.password = cleanPass;
      if (cleanPin) payload.pin = cleanPin;

      const url = editingUser ? `/api/users/${encodeURIComponent(editingUser.id)}` : '/api/users';
      const method = editingUser ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error || 'No se pudo guardar el usuario.');
        return;
      }

      const savedUser = normalizeServerUserToSystemUser(data);
      const nextUsers = editingUser
        ? users.map(u => (u.id === savedUser.id ? savedUser : u))
        : [...users, savedUser];

      syncUsersState(nextUsers);

      if (activeUser && activeUser.id === savedUser.id) {
        try {
          localStorage.setItem('erp_current_user', JSON.stringify(savedUser));
        } catch {}
        notifyUserPermissionsChanged();
        onCurrentUserUpdated?.(savedUser);
      }

      showToast(
        editingUser
          ? `Usuario "${savedUser.name}" actualizado correctamente.`
          : `Usuario "${savedUser.name}" creado con éxito.`
      );
      setIsModalOpen(false);
    } catch {
      setFormError('Error de conexión con el servidor al guardar usuario.');
    } finally {
      setIsSaving(false);
    }
  };

  // Request Delete Confirmation
  const handleRequestDeleteUser = (user: SystemUser) => {
    if (!canModifyTargetUser(user)) {
      showToast('Solo un Administrador puede eliminar cuentas de Administrador.', 'error');
      return;
    }
    if (isLastActiveAdmin(user)) {
      showToast('El único Administrador activo no puede eliminarse.', 'error');
      return;
    }
    if (activeUser && activeUser.id === user.id) {
      showToast('No puede eliminar su propia sesión activa.', 'error');
      return;
    }
    setUserToDelete(user);
  };

  // Confirm Delete User via API
  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    if (!canModifyTargetUser(userToDelete)) {
      showToast('Acceso denegado para eliminar esta cuenta.', 'error');
      setUserToDelete(null);
      return;
    }
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userToDelete.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || 'No se pudo eliminar el usuario.', 'error');
        setUserToDelete(null);
        return;
      }

      syncUsersState(users.filter(u => u.id !== userToDelete.id));
      showToast(`Usuario "${userToDelete.name}" eliminado.`);
      setUserToDelete(null);
    } catch {
      showToast('Error de conexión al eliminar el usuario.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Toggle User Status via API
  const handleToggleStatus = async (user: SystemUser) => {
    if (!canModifyTargetUser(user)) {
      showToast('Solo un Administrador puede cambiar el estado de cuentas Administrador.', 'error');
      return;
    }
    if (activeUser && activeUser.id === user.id && user.status === 'Activo') {
      showToast('No puede desactivar su propia sesión activa.', 'error');
      return;
    }
    if (isLastActiveAdmin(user) && user.status === 'Activo') {
      showToast('Debe permanecer al menos un Administrador activo en el sistema.', 'error');
      return;
    }

    const nextStatus: SystemUser['status'] = user.status === 'Activo' ? 'Inactivo' : 'Activo';
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        showToast(data?.error || 'No se pudo cambiar el estado del usuario.', 'error');
        return;
      }
      const updatedUser = normalizeServerUserToSystemUser(data);
      syncUsersState(users.map(u => (u.id === updatedUser.id ? updatedUser : u)));
      if (activeUser && activeUser.id === updatedUser.id) {
        try {
          localStorage.setItem('erp_current_user', JSON.stringify(updatedUser));
        } catch {}
        notifyUserPermissionsChanged();
        onCurrentUserUpdated?.(updatedUser);
      }
      showToast(`Estado de ${updatedUser.name} actualizado a ${updatedUser.status}.`);
    } catch {
      showToast('Error de conexión al actualizar estado.', 'error');
    }
  };

  // Update PIN via API
  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinModalError('');
    if (!pinModalUser) return;
    if (!canModifyTargetUser(pinModalUser)) {
      setPinModalError('Solo un Administrador puede cambiar el PIN de un Administrador.');
      return;
    }
    const cleanPin = newPinInput.trim();
    const cleanConfirm = confirmNewPinInput.trim();
    const pinErr = validateClientSecurePin(cleanPin);
    if (pinErr) {
      setPinModalError(pinErr);
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setPinModalError('La confirmación del PIN de 4 dígitos no coincide.');
      return;
    }

    setIsSavingPin(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(pinModalUser.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPinModalError(data?.error || 'No se pudo actualizar el PIN.');
        return;
      }
      const updatedUser = normalizeServerUserToSystemUser(data);
      syncUsersState(users.map(u => (u.id === updatedUser.id ? updatedUser : u)));
      if (activeUser && activeUser.id === updatedUser.id) {
        try {
          localStorage.setItem('erp_current_user', JSON.stringify(updatedUser));
        } catch {}
        onCurrentUserUpdated?.(updatedUser);
      }
      showToast(`PIN fijo de 4 dígitos actualizado para ${pinModalUser.name}.`);
      setPinModalUser(null);
      setNewPinInput('');
      setConfirmNewPinInput('');
    } catch {
      setPinModalError('Error de conexión al actualizar PIN.');
    } finally {
      setIsSavingPin(false);
    }
  };

  // Filtered Users List
  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      if (roleFilter !== 'todos' && u.role !== roleFilter) return false;
      if (statusFilter !== 'todos' && u.status !== statusFilter) return false;

      if (searchTerm.trim() !== '') {
        const q = searchTerm.toLowerCase().trim();
        const matchName = u.name.toLowerCase().includes(q);
        const matchUser = u.username.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        const matchRole = u.role.toLowerCase().includes(q);
        if (!matchName && !matchUser && !matchEmail && !matchRole) return false;
      }
      return true;
    });
  }, [users, roleFilter, statusFilter, searchTerm]);

  // Metrics
  const metrics = useMemo(() => {
    const total = users.length;
    const activos = users.filter(u => u.status === 'Activo').length;
    const admins = users.filter(u => u.role === 'Administrador').length;
    const vendedores = users.filter(u => u.role === 'Vendedor / Cajero').length;
    return { total, activos, admins, vendedores };
  }, [users]);

  const formatLastLogin = (raw?: string) => {
    if (!raw) return 'Sin registro';
    const d = new Date(raw);
    if (!isNaN(d.getTime())) {
      return d.toLocaleString('es-NI', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    }
    return raw;
  };

  // Role Color Helper
  const getRoleBadge = (role: SystemUser['role']) => {
    switch (role) {
      case 'Administrador':
        return 'bg-purple-50 text-purple-800 border-purple-200';
      case 'Vendedor / Cajero':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Contador':
        return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'Supervisor de Inventario':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'Auditor':
        return 'bg-slate-100 text-slate-800 border-slate-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  const countUserEnabledFunctions = (user: SystemUser) => {
    if (user.role === 'Administrador' || user.serverRole === 'ADMINISTRADOR') {
      return { modCount: PERMISSIONS_CATALOG.length, fnCount: ALL_FUNCTION_PERMISSION_IDS.length };
    }
    const fnMap = user.functionPermissions || getDefaultFunctionPermissionsForRole(user.role);
    const fnCount = ALL_FUNCTION_PERMISSION_IDS.filter(id => Boolean(fnMap[id])).length;
    const modCount = PERMISSIONS_CATALOG.filter(m => m.functions.some(f => Boolean(fnMap[f.id]))).length;
    return { modCount, fnCount };
  };

  if (!canManageUsers) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">Acceso Restringido a Usuarios</h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Su usuario no tiene permiso para consultar ni administrar cuentas de usuario o permisos del sistema.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-slate-800 font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-2xl text-xs font-bold flex items-center gap-2 border ${
            toastMessage.type === 'error'
              ? 'bg-rose-950 text-white border-rose-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertTriangle size={16} className="text-rose-400" />
          ) : (
            <CheckCircle size={16} className="text-emerald-400" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* 1. HEADER & CURRENT LOGGED IN USER BANNER */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-emerald-100 text-emerald-800 rounded-2xl shrink-0">
            <Users size={24} />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">
              Sistema · Control de Usuarios y Accesos
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight mt-0.5">
              Gestión de Usuarios y Contraseñas
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Cree cuentas internas, asigne credenciales cifradas y defina permisos detallados por módulo y función.
            </p>
          </div>
        </div>

        {/* Current Active User Session Card */}
        {activeUser && (
          <div className="bg-slate-900 text-white p-3.5 rounded-2xl border border-slate-800 flex items-center gap-3 shrink-0 shadow-xs">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm font-mono shadow-inner shrink-0">
              {activeUser.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white leading-none truncate">{activeUser.name}</div>
              <div className="text-[11px] text-slate-400 font-mono mt-1 truncate">
                @{activeUser.username} · <span className="text-emerald-300 font-semibold">{activeUser.role}</span>
              </div>
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="ml-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                title="Cerrar sesión actual"
              >
                <LogOut size={13} className="text-rose-400" />
                <span>Cerrar Sesión</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. KPI METRICS CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 block">Total Usuarios</span>
            <div className="text-xl font-mono font-extrabold text-slate-900 mt-0.5 tabular-nums">{metrics.total}</div>
            <span className="text-[10px] text-slate-500 font-medium">Cuentas en el sistema</span>
          </div>
          <div className="p-3 bg-slate-100 text-slate-700 rounded-2xl">
            <Users size={22} />
          </div>
        </div>

        <div className="bg-white border border-emerald-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-emerald-800 block">Usuarios Activos</span>
            <div className="text-xl font-mono font-extrabold text-emerald-700 mt-0.5 tabular-nums">{metrics.activos}</div>
            <span className="text-[10px] text-emerald-600 font-medium">Con acceso habilitado</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
            <CheckCircle size={22} />
          </div>
        </div>

        <div className="bg-white border border-purple-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-purple-800 block">Administradores</span>
            <div className="text-xl font-mono font-extrabold text-purple-700 mt-0.5 tabular-nums">{metrics.admins}</div>
            <span className="text-[10px] text-purple-600 font-medium">Acceso total al sistema</span>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-2xl">
            <ShieldCheck size={22} />
          </div>
        </div>

        <div className="bg-white border border-blue-200/90 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-blue-800 block">Cajeros / Vendedores</span>
            <div className="text-xl font-mono font-extrabold text-blue-700 mt-0.5 tabular-nums">{metrics.vendedores}</div>
            <span className="text-[10px] text-blue-600 font-medium">Operación comercial y POS</span>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl">
            <KeyRound size={22} />
          </div>
        </div>
      </div>

      {/* 3. FILTERS & SEARCH BAR */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search size={15} className="text-emerald-600" />
          </div>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar usuario por nombre, correo, usuario o rol..."
            className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 font-bold text-xs cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl">
            <span className="text-slate-400 font-bold">Rol:</span>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="bg-transparent font-bold text-slate-800 focus:outline-none"
            >
              <option value="todos">Todos los Roles</option>
              <option value="Administrador">Administrador</option>
              <option value="Vendedor / Cajero">Vendedor / Cajero</option>
              <option value="Contador">Contador</option>
              <option value="Supervisor de Inventario">Supervisor de Inventario</option>
              <option value="Auditor">Auditor</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1.5 border border-slate-200 rounded-xl">
            <span className="text-slate-400 font-bold">Estado:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent font-bold text-slate-800 focus:outline-none"
            >
              <option value="todos">Todos los Estados</option>
              <option value="Activo">Activos</option>
              <option value="Inactivo">Inactivos</option>
            </select>
          </div>

          <button
            type="button"
            onClick={fetchUsers}
            disabled={isLoading}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Recargar usuarios del servidor"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            <span>Actualizar</span>
          </button>

          {canManageUsers && (
            <button
              type="button"
              onClick={handleOpenNewUser}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs active:scale-95 whitespace-nowrap shrink-0"
            >
              <UserPlus size={15} />
              <span>Nuevo Usuario</span>
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>{loadError}</span>
          </div>
          {loadErrorUnauthorized && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Cerrar sesión y volver a ingresar
            </button>
          )}
        </div>
      )}

      {/* 4. USERS TABLE DATA GRID */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100/80 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <th className="py-3 px-3">Usuario / Nombre</th>
                <th className="py-3 px-3">Contacto</th>
                <th className="py-3 px-3">Rol del Sistema</th>
                <th className="py-3 px-3 text-center">PIN POS</th>
                <th className="py-3 px-3">Alcance de Permisos</th>
                <th className="py-3 px-3 text-center">Estado</th>
                <th className="py-3 px-3 text-center">Último Acceso</th>
                <th className="py-3 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 font-sans">
                    <Users size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-sm text-slate-600">
                      {isLoading ? 'Cargando usuarios...' : 'No se encontraron usuarios'}
                    </p>
                    {!isLoading && (
                      <p className="text-xs text-slate-400 mt-1">
                        Ajuste los filtros de búsqueda o registre un nuevo usuario.
                      </p>
                    )}
                  </td>
                </tr>
              ) : (
                filteredUsers.map(user => {
                  const isCurrent = activeUser?.id === user.id;
                  const isProtectedAdmin = isLastActiveAdmin(user);
                  const canEditRow = canModifyTargetUser(user);
                  const counts = countUserEnabledFunctions(user);
                  const disableStatusToggle = !canEditRow || ((isProtectedAdmin || isCurrent) && user.status === 'Activo');

                  return (
                    <tr key={user.id} className={`hover:bg-slate-50/80 transition ${isCurrent ? 'bg-emerald-50/40' : ''}`}>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-8 h-8 rounded-xl font-bold font-mono text-xs flex items-center justify-center shrink-0 ${
                            isCurrent ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-700'
                          }`}>
                            {user.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 flex items-center gap-1.5">
                              {user.name}
                              {isCurrent && (
                                <span className="text-[10px] font-bold text-emerald-700 font-mono">
                                  · Sesión actual
                                </span>
                              )}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">@{user.username}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-[11px]">
                        <div className="flex flex-col gap-0.5 text-slate-600">
                          <span className="flex items-center gap-1" title={user.email}>
                            <Mail size={12} className="text-slate-400 shrink-0" />
                            <span className="truncate max-w-[160px]">{user.email}</span>
                          </span>
                          {user.phone && (
                            <span className="flex items-center gap-1 text-[10px] text-slate-400">
                              <Phone size={11} className="shrink-0" />
                              <span>{user.phone}</span>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border inline-block whitespace-nowrap ${getRoleBadge(user.role)}`}>
                          {user.role}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-center">
                        {canEditRow ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPinModalUser(user);
                              setNewPinInput('');
                              setConfirmNewPinInput('');
                              setPinModalError('');
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border inline-flex items-center gap-1.5 whitespace-nowrap ${
                              user.hasPin
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                            }`}
                            title={
                              user.hasPin
                                ? 'PIN fijo de 4 dígitos activo — clic para cambiar'
                                : 'Sin PIN configurado — clic para asignar PIN fijo de 4 dígitos'
                            }
                          >
                            <Key size={12} className={user.hasPin ? 'text-emerald-600' : 'text-amber-600'} />
                            <span>{user.hasPin ? 'PIN Activo ••••' : 'Sin PIN'}</span>
                          </button>
                        ) : (
                          <span
                            className="px-2.5 py-1 bg-slate-50 text-slate-400 rounded-lg text-[11px] font-bold border border-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                            title="Protegido: Solo Administrador"
                          >
                            <Lock size={11} />
                            <span>{user.hasPin ? 'PIN Activo ••••' : 'Sin PIN'}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="text-[11px] font-semibold text-slate-700 tabular-nums">
                          {counts.modCount} módulos · {counts.fnCount} funciones
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[220px]">
                          {user.permissions.sistema
                            ? 'Acceso completo y administración'
                            : [
                                user.permissions.ventas && 'Ventas',
                                user.permissions.compras && 'Compras',
                                user.permissions.inventario && 'Inventario',
                                user.permissions.caja && 'Caja',
                                user.permissions.finanzas && 'Finanzas',
                                user.permissions.reportes && 'Reportes',
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'Personalizado'}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(user)}
                          disabled={disableStatusToggle}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                            disableStatusToggle ? 'cursor-default opacity-80' : 'cursor-pointer'
                          } ${
                            user.status === 'Activo'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          {user.status}
                        </button>
                      </td>

                      <td className="py-3 px-3 text-center text-[11px] text-slate-500 font-mono tabular-nums">
                        {formatLastLogin(user.lastLogin)}
                      </td>

                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {canEditRow ? (
                            <button
                              type="button"
                              onClick={() => handleOpenEditUser(user)}
                              className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer"
                              title="Editar Usuario, Contraseña y Permisos"
                            >
                              <Edit size={13} />
                            </button>
                          ) : (
                            <span
                              className="p-1.5 bg-slate-50 text-slate-400 rounded-lg border border-slate-200"
                              title="Protegido: Solo Administrador"
                            >
                              <Lock size={13} />
                            </span>
                          )}

                          {canEditRow && !isProtectedAdmin && !isCurrent && (
                            <button
                              type="button"
                              onClick={() => handleRequestDeleteUser(user)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg transition cursor-pointer"
                              title="Eliminar Usuario"
                            >
                              <Trash2 size={13} />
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

      {/* =========================================================================
          RIGHT LATERAL DRAWER: CREATE / EDIT USER (2 STEPS: CREDENTIALS -> PERMISSIONS)
          ========================================================================= */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 flex justify-end z-50 overflow-hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setIsModalOpen(false)}
              className="fixed inset-0 bg-slate-950/55 cursor-pointer"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="drawer-gpu relative z-55 w-full md:w-1/2 lg:w-1/2 xl:w-1/2 max-w-full md:max-w-[54vw] h-full bg-[#f8fafc] shadow-2xl flex flex-col border-l border-slate-300 overflow-hidden text-slate-900"
            >
              {/* TOP DARK HEADER */}
              <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 rounded-xl shrink-0">
                    <UserPlus size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-extrabold text-white text-sm sm:text-base tracking-tight truncate">
                        {editingUser ? `Editar Usuario: ${editingUser.name}` : 'Registrar Nuevo Usuario'}
                      </h3>
                      <span className="text-[10px] font-mono uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold shrink-0">
                        Lateral
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {drawerStep === 'credentials'
                        ? 'Paso 1: Datos de identidad y credenciales de acceso'
                        : 'Paso 2: Permisos detallados por cada módulo y función'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1.5 border border-slate-700 active:scale-95 shrink-0"
                  title="Cerrar panel lateral (Escape)"
                >
                  <span>Cerrar</span>
                  <span className="bg-slate-900 text-[9px] font-mono px-1 rounded text-slate-400">esc</span>
                  <X size={14} className="text-slate-400" />
                </button>
              </div>

              {/* STEPPER BAR */}
              <div className="bg-slate-800 px-4 sm:px-6 py-2.5 border-b border-slate-700/80 flex items-center justify-between gap-2 shrink-0 flex-wrap">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDrawerStep('credentials')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                      drawerStep === 'credentials'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-bold ${
                      drawerStep === 'credentials' ? 'bg-white text-emerald-700' : 'bg-slate-600 text-white'
                    }`}>
                      1
                    </span>
                    <span>Datos y Credenciales</span>
                  </button>

                  <ChevronRight size={14} className="text-slate-500" />

                  <button
                    type="button"
                    onClick={handleGoToPermissionsStep}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                      drawerStep === 'permissions'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-bold ${
                      drawerStep === 'permissions' ? 'bg-white text-emerald-700' : 'bg-slate-600 text-white'
                    }`}>
                      2
                    </span>
                    <span>Permisos por Módulo y Función</span>
                  </button>
                </div>

                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {permSummary.enabledModulesCount}/{permSummary.totalModulesCount} mód · {permSummary.enabledFunctionsCount}/{permSummary.totalFunctionsCount} func
                </span>
              </div>

              {/* BODY CONTENT */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                {formError && (
                  <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold flex items-center gap-2">
                    <AlertTriangle size={15} className="shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {drawerStep === 'credentials' ? (
                  <form
                    autoComplete="off"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleGoToPermissionsStep();
                    }}
                    className="space-y-4"
                  >
                    {/* Context Banner: Isolated Create vs Targeted Edit */}
                    {editingUser ? (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-start gap-2">
                        <Shield size={15} className="text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">Editando cuenta existente: {editingUser.name} (@{editingUser.username}).</span>{' '}
                          Los cambios se aplicarán únicamente a este usuario. Deje la contraseña y el PIN vacíos para mantenerlos fijos e intactos.
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-[11px] text-emerald-900 flex items-start gap-2">
                        <ShieldCheck size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">Creando cuenta nueva e independiente.</span>{' '}
                          Las credenciales del administrador y de las demás cuentas existentes permanecerán completamente intactas.
                        </div>
                      </div>
                    )}

                    {/* Identidad */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                      <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <Users size={14} className="text-emerald-600" />
                        <span>Identidad del Usuario</span>
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Nombre Completo *</label>
                          <input
                            type="text"
                            name="sigma-erp-acct-fullname"
                            autoComplete="off"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            placeholder="Ej. Juan Pérez López"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Usuario (Login) *</label>
                          <input
                            type="text"
                            name="sigma-erp-acct-handle"
                            autoComplete="off"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            disabled={isEditingProtectedAdmin}
                            value={formData.username}
                            onChange={(e) => setFormData({ ...formData, username: e.target.value.replace(/\s+/g, '') })}
                            placeholder="ej. jperez"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-medium focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Correo Electrónico</label>
                          <input
                            type="email"
                            name="sigma-erp-acct-mail"
                            autoComplete="off"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            value={formData.email}
                            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                            placeholder="usuario@sigmaerp.ni"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Teléfono / Móvil</label>
                          <input
                            type="text"
                            name="sigma-erp-acct-phone"
                            autoComplete="off"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            value={formData.phone}
                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                            placeholder="+505 8888-0000"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Credenciales de Acceso */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Lock size={14} className="text-emerald-600" />
                          <span>Credenciales de Acceso</span>
                        </h4>
                        {editingUser && (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                            editingUser.hasPin
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {editingUser.hasPin ? 'PIN actual protegido (fijo)' : 'Sin PIN POS asignado'}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {editingUser ? 'Nueva Contraseña (opcional)' : 'Contraseña de Acceso *'}
                          </label>
                          <div className="relative">
                            <Lock size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                            <input
                              type={showPassword ? 'text' : 'password'}
                              name="sigma-erp-acct-secret"
                              autoComplete="new-password"
                              readOnly={!inputsUnlocked}
                              onFocus={() => setInputsUnlocked(true)}
                              onPointerDown={() => setInputsUnlocked(true)}
                              value={formData.password}
                              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                              placeholder={editingUser ? 'Vacío = conservar actual' : `Mínimo ${MIN_USER_PASSWORD_LENGTH} caracteres`}
                              className="w-full pl-8 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword(prev => !prev)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                            >
                              {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {editingUser ? 'Confirmar Nueva Contraseña' : 'Confirmar Contraseña *'}
                          </label>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            name="sigma-erp-acct-secret-confirm"
                            autoComplete="new-password"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            value={formData.confirmPassword}
                            onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                            placeholder="Repita la contraseña"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {editingUser ? 'Nuevo PIN POS Fijo (4 dígitos, opcional)' : 'PIN POS Fijo (4 dígitos, opcional)'}
                          </label>
                          <input
                            type="password"
                            name="sigma-erp-acct-pin"
                            inputMode="numeric"
                            autoComplete="new-password"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            maxLength={4}
                            value={formData.pin}
                            onChange={(e) => setFormData({ ...formData, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                            placeholder={editingUser ? 'Vacío = mantener PIN actual' : 'Ej. 4829'}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold tracking-widest focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Confirmar PIN (4 dígitos)
                          </label>
                          <input
                            type="password"
                            name="sigma-erp-acct-pin-confirm"
                            inputMode="numeric"
                            autoComplete="new-password"
                            readOnly={!inputsUnlocked}
                            onFocus={() => setInputsUnlocked(true)}
                            onPointerDown={() => setInputsUnlocked(true)}
                            maxLength={4}
                            value={formData.confirmPin}
                            onChange={(e) => setFormData({ ...formData, confirmPin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                            placeholder="Repita el PIN de 4 dígitos"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold tracking-widest focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500 leading-relaxed">
                        La contraseña debe tener al menos {MIN_USER_PASSWORD_LENGTH} caracteres. El PIN POS es fijo de 4 dígitos no triviales (evite 0000, 1111 o 1234) y se almacena cifrado de forma independiente para cada usuario.
                      </p>
                    </div>

                    {/* Rol Base y Estado */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
                      <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldCheck size={14} className="text-emerald-600" />
                        <span>Rol Base y Estado de Cuenta</span>
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Rol en el Sistema *</label>
                          <select
                            disabled={isEditingProtectedAdmin || (!isAdmin && isEditingSelf)}
                            value={formData.role}
                            onChange={(e) => handleRoleChange(e.target.value as SystemUser['role'])}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
                          >
                            {(isAdmin || isEditingProtectedAdmin) && (
                              <option value="Administrador">Administrador (Control Total)</option>
                            )}
                            <option value="Vendedor / Cajero">Vendedor / Cajero (POS & Ventas)</option>
                            <option value="Contador">Contador (Facturas, Impuestos, Libros)</option>
                            <option value="Supervisor de Inventario">Supervisor de Inventario (Kardex, Bodegas)</option>
                            <option value="Auditor">Auditor (Solo Lectura y Bitácoras)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Estado de la Cuenta</label>
                          <div className="flex flex-col gap-2 pt-1">
                            <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-800">
                              <input
                                type="radio"
                                name="userStatus"
                                checked={formData.status === 'Activo'}
                                disabled={isEditingProtectedAdmin || isEditingSelf}
                                onChange={() => setFormData({ ...formData, status: 'Activo' })}
                              />
                              <span>Activo (Permitir Ingreso)</span>
                            </label>
                            <label className={`flex items-center gap-2 font-bold text-rose-800 ${isEditingProtectedAdmin || isEditingSelf ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                              <input
                                type="radio"
                                name="userStatus"
                                checked={formData.status === 'Inactivo'}
                                disabled={isEditingProtectedAdmin || isEditingSelf}
                                onChange={() => setFormData({ ...formData, status: 'Inactivo' })}
                              />
                              <span>Inactivo (Bloquear Ingreso)</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  </form>
                ) : (
                  /* STEP 2: GRANULAR PERMISSIONS BY MODULE & FUNCTION */
                  <div className="space-y-3">
                    {/* Permissions Search & Quick Presets Toolbar */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={permSearchQuery}
                            onChange={(e) => setPermSearchQuery(e.target.value)}
                            placeholder="Filtrar módulo o función (ej. anular, conciliar, precios...)"
                            className="w-full pl-8 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-500"
                          />
                          {permSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setPermSearchQuery('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold cursor-pointer"
                            >
                              ✕
                            </button>
                          )}
                        </div>

                        {!arePermissionsLocked && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                const all = buildAllFunctionPermissions(false);
                                for (const id of ALL_FUNCTION_PERMISSION_IDS) {
                                  if (canAssignFunctionPermission(id)) {
                                    all[id] = true;
                                  }
                                }
                                setFormData(prev => ({ ...prev, functionPermissions: all }));
                              }}
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold transition cursor-pointer whitespace-nowrap"
                            >
                              Marcar Todo
                            </button>
                            <button
                              type="button"
                              onClick={() => setFormData(prev => ({ ...prev, functionPermissions: buildAllFunctionPermissions(false) }))}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg font-bold transition cursor-pointer whitespace-nowrap"
                            >
                              Limpiar Todo
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const defaults = getDefaultFunctionPermissionsForRole(formData.role);
                                const filtered: Record<string, boolean> = {};
                                for (const [k, v] of Object.entries(defaults)) {
                                  filtered[k] = Boolean(v) && canAssignFunctionPermission(k);
                                }
                                setFormData(prev => ({ ...prev, functionPermissions: filtered }));
                              }}
                              className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg font-bold transition cursor-pointer whitespace-nowrap"
                            >
                              Plantilla del Rol
                            </button>
                          </div>
                        )}
                      </div>

                      {arePermissionsLocked && (
                        <div className="text-[11px] text-purple-800 bg-purple-50 border border-purple-200 rounded-lg px-3 py-1.5 font-semibold">
                          Las cuentas con rol Administrador conservan acceso completo a todos los módulos y funciones.
                        </div>
                      )}
                    </div>

                    {/* Modules Accordion Matrix */}
                    <div className="space-y-2">
                      {filteredCatalog.map((mod) => {
                        const totalFn = mod.functions.length;
                        const enabledFn = mod.functions.filter(f => Boolean(formData.functionPermissions[f.id])).length;
                        const allChecked = enabledFn === totalFn;
                        const partialChecked = enabledFn > 0 && enabledFn < totalFn;
                        const isExpanded = Boolean(permSearchQuery.trim()) || Boolean(expandedModules[mod.id]);

                        const matchingFunctions = permSearchQuery.trim()
                          ? mod.functions.filter(f =>
                              mod.label.toLowerCase().includes(permSearchQuery.trim().toLowerCase()) ||
                              f.label.toLowerCase().includes(permSearchQuery.trim().toLowerCase())
                            )
                          : mod.functions;

                        return (
                          <div
                            key={mod.id}
                            className={`bg-white rounded-xl border transition overflow-hidden ${
                              enabledFn > 0 ? 'border-emerald-200/90' : 'border-slate-200'
                            }`}
                          >
                            {/* Module Header Row */}
                            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-slate-50/70">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <button
                                  type="button"
                                  disabled={arePermissionsLocked}
                                  onClick={() => toggleModuleAllFunctions(mod.id)}
                                  className={`p-0.5 rounded transition shrink-0 ${
                                    arePermissionsLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                                  } ${
                                    allChecked
                                      ? 'text-emerald-600'
                                      : partialChecked
                                      ? 'text-amber-600'
                                      : 'text-slate-400 hover:text-slate-600'
                                  }`}
                                  title={allChecked ? `Desactivar todo ${mod.label}` : `Activar todo ${mod.label}`}
                                >
                                  {allChecked ? (
                                    <CheckSquare size={17} />
                                  ) : partialChecked ? (
                                    <CheckSquare size={17} className="opacity-75" />
                                  ) : (
                                    <Square size={17} />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleExpandModule(mod.id)}
                                  className="flex-1 text-left min-w-0 flex items-center gap-2 cursor-pointer"
                                >
                                  <span className="text-xs font-extrabold text-slate-900 truncate">{mod.label}</span>
                                  <span className="text-[10px] text-slate-400 font-medium hidden sm:inline">
                                    · {mod.category}
                                  </span>
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleExpandModule(mod.id)}
                                className="flex items-center gap-2 text-[11px] font-mono font-bold text-slate-600 hover:text-slate-900 cursor-pointer shrink-0 tabular-nums"
                              >
                                <span className={enabledFn > 0 ? 'text-emerald-700' : 'text-slate-400'}>
                                  {enabledFn}/{totalFn}
                                </span>
                                {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                              </button>
                            </div>

                            {/* Module Functions Grid */}
                            {isExpanded && (
                              <div className="px-3.5 py-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 bg-white">
                                {matchingFunctions.map((fn) => {
                                  const checked = Boolean(formData.functionPermissions[fn.id]);
                                  const disabledFn = arePermissionsLocked || !canAssignFunctionPermission(fn.id);
                                  return (
                                    <label
                                      key={fn.id}
                                      className={`flex items-start gap-2 p-2 rounded-lg border text-xs transition ${
                                        disabledFn ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                                      } ${
                                        checked
                                          ? 'bg-emerald-50/50 border-emerald-200 text-slate-900 font-semibold'
                                          : 'bg-slate-50/50 border-slate-200/80 text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={disabledFn}
                                        checked={checked}
                                        onChange={() => toggleFunctionPermission(fn.id)}
                                        className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 shrink-0"
                                      />
                                      <span className="leading-snug text-[11px]">{fn.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {filteredCatalog.length === 0 && (
                        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                          No hay módulos o funciones que coincidan con "{permSearchQuery}".
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* STICKY FOOTER */}
              <div className="px-4 sm:px-6 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div>
                  {drawerStep === 'permissions' && (
                    <button
                      type="button"
                      onClick={() => setDrawerStep('credentials')}
                      className="px-3.5 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-100 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <ArrowLeft size={14} />
                      <span>Anterior: Credenciales</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                  >
                    Cancelar
                  </button>

                  {drawerStep === 'credentials' ? (
                    <button
                      type="button"
                      onClick={handleGoToPermissionsStep}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span>Siguiente: Permisos</span>
                      <ArrowRight size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSaveUser()}
                      disabled={isSaving}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs whitespace-nowrap"
                    >
                      {isSaving ? 'Guardando...' : editingUser ? 'Guardar Cambios' : 'Crear Usuario'}
                    </button>
                  )}
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: UPDATE PIN */}
      {pinModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-white rounded-2xl w-full max-w-xs shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-slate-900 text-white p-4 font-bold flex justify-between items-center text-xs">
              <div className="min-w-0">
                <div className="truncate">PIN POS Fijo: {pinModalUser.name}</div>
                <div className="text-[10px] font-mono text-slate-400">@{pinModalUser.username}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPinModalUser(null);
                  setNewPinInput('');
                  setConfirmNewPinInput('');
                  setPinModalError('');
                }}
                className="text-slate-400 hover:text-white cursor-pointer font-mono"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSavePin} autoComplete="off" className="p-4 space-y-3">
              {pinModalError && (
                <div role="alert" className="p-2 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-lg font-medium">
                  {pinModalError}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Nuevo PIN Fijo (4 dígitos)
                </label>
                <input
                  type="password"
                  name="sigma-erp-modal-pin"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={4}
                  required
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.3em] font-mono font-bold text-lg py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Confirmar PIN (4 dígitos)
                </label>
                <input
                  type="password"
                  name="sigma-erp-modal-pin-confirm"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={4}
                  required
                  value={confirmNewPinInput}
                  onChange={(e) => setConfirmNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.3em] font-mono font-bold text-lg py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>

              <p className="text-[10px] text-slate-500 leading-relaxed">
                Este PIN de 4 dígitos quedará fijo y cifrado únicamente para <strong>@{pinModalUser.username}</strong>. Evite secuencias simples como 1234 o 0000.
              </p>

              <button
                type="submit"
                disabled={isSavingPin || newPinInput.length !== 4 || confirmNewPinInput.length !== 4}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl transition cursor-pointer"
              >
                {isSavingPin ? 'Guardando...' : 'Fijar PIN de 4 Dígitos'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DELETE USER */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-slate-900 text-white p-4 font-bold flex items-center justify-between text-xs">
              <span className="flex items-center gap-2">
                <AlertTriangle size={15} className="text-rose-400" />
                <span>Eliminar Usuario</span>
              </span>
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="text-slate-400 hover:text-white cursor-pointer font-mono"
              >
                ✕
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 leading-relaxed">
                ¿Confirma eliminar la cuenta de <strong className="text-slate-900">{userToDelete.name}</strong> (<span className="font-mono">@{userToDelete.username}</span>)? Esta acción revocará su acceso de inmediato.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUserToDelete(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl font-bold hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteUser}
                  disabled={isDeleting}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-extrabold transition cursor-pointer"
                >
                  {isDeleting ? 'Eliminando...' : 'Eliminar Usuario'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
