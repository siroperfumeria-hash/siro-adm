import React, { useState, useRef, useEffect } from 'react';
import { Building2, Eye, EyeOff, AlertCircle, ShieldCheck, KeyRound, CheckCircle2 } from 'lucide-react';
import { SystemUser } from '../types';
import { setSessionAuthenticated } from '../utils/safeFetch';
import { notifyUserPermissionsChanged } from '../hooks/useUserPermissions';
import loginArchBackdrop from '../assets/images/login_arch_backdrop_1795037151981.jpg';

interface LoginViewProps {
  onLoginSuccess: (user: SystemUser) => void;
}

export function normalizeServerUserToSystemUser(raw: any): SystemUser {
  const defaultPerms = {
    ventas: false,
    compras: false,
    inventario: false,
    clientes: false,
    proveedores: false,
    finanzas: false,
    caja: false,
    reportes: false,
    sistema: false,
  };

  const modulePerms = raw?.modulePermissions && typeof raw.modulePermissions === 'object'
    ? raw.modulePermissions
    : raw?.permissions && 'ventas' in raw.permissions
    ? raw.permissions
    : defaultPerms;

  const uiRole: SystemUser['role'] =
    raw?.uiRole ||
    (raw?.role === 'ADMINISTRADOR'
      ? 'Administrador'
      : raw?.role === 'CONTADOR'
      ? 'Contador'
      : raw?.role === 'BODEGA'
      ? 'Supervisor de Inventario'
      : raw?.role === 'AUDITOR'
      ? 'Auditor'
      : 'Vendedor / Cajero');

  return {
    id: String(raw?.id || raw?.uid || ''),
    username: String(raw?.username || (raw?.email ? String(raw.email).split('@')[0] : '')).toLowerCase(),
    name: String(raw?.name || raw?.username || 'Usuario ERP'),
    email: String(raw?.email || ''),
    phone: raw?.phone ? String(raw.phone) : '',
    role: uiRole,
    serverRole: raw?.role ? String(raw.role) : undefined,
    status: raw?.status === 'Inactivo' ? 'Inactivo' : 'Activo',
    hasPin: Boolean(raw?.hasPin),
    createdAt: raw?.createdAt ? String(raw.createdAt) : new Date().toISOString(),
    lastLogin: raw?.lastLogin ? String(raw.lastLogin) : undefined,
    permissions: {
      ventas: Boolean(modulePerms.ventas),
      compras: Boolean(modulePerms.compras),
      inventario: Boolean(modulePerms.inventario),
      clientes: Boolean(modulePerms.clientes),
      proveedores: Boolean(modulePerms.proveedores),
      finanzas: Boolean(modulePerms.finanzas),
      caja: Boolean(modulePerms.caja),
      reportes: Boolean(modulePerms.reportes),
      sistema: Boolean(modulePerms.sistema),
    },
    functionPermissions:
      raw?.functionPermissions && typeof raw?.functionPermissions === 'object'
        ? raw.functionPermissions
        : undefined,
  };
}

export default function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [needsSetup, setNeedsSetup] = useState<boolean>(false);
  const [storageMode, setStorageMode] = useState<'postgresql' | 'local' | null>(null);
  const [setupTokenConfigured, setSetupTokenConfigured] = useState<boolean | null>(null);
  const [requiresSetupToken, setRequiresSetupToken] = useState<boolean>(true);
  const [localPreviewClaimMode, setLocalPreviewClaimMode] = useState<boolean>(false);
  const [bootstrapWarning, setBootstrapWarning] = useState<string>('');
  const [checkingSetup, setCheckingSetup] = useState<boolean>(true);
  const [setupBanner, setSetupBanner] = useState<string>('');

  // Login fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const formRenderedAtRef = useRef<number>(Date.now());

  const [setupStatusError, setSetupStatusError] = useState<string>('');
  const [showSetupToken, setShowSetupToken] = useState(false);

  // Initial setup wizard fields
  const [setupToken, setSetupToken] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [showLocalAdvanced, setShowLocalAdvanced] = useState(false);

  const fetchSetupStatus = async (): Promise<{
    needsSetup: boolean;
    storageMode: 'postgresql' | 'local' | null;
    setupTokenConfigured: boolean | null;
    requiresSetupToken: boolean;
    localPreviewClaimMode: boolean;
    bootstrapWarning: string;
    serverError?: string;
  } | null> => {
    try {
      const r = await fetch('/api/auth/setup-status', { credentials: 'same-origin' });
      const rawText = await r.text().catch(() => '');
      let data: any = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
      }
      if (!r.ok) {
        const msg =
          typeof data?.error === 'string' && data.error.trim().length > 0
            ? data.error
            : `No se pudo verificar el estado del backend (HTTP ${r.status}).`;
        return {
          needsSetup: false,
          storageMode: null,
          setupTokenConfigured: null,
          requiresSetupToken: true,
          localPreviewClaimMode: false,
          bootstrapWarning: '',
          serverError: msg,
        };
      }
      const nextNeedsSetup = Boolean(data?.needsSetup);
      const nextStorageMode: 'postgresql' | 'local' | null =
        data?.storageMode === 'postgresql' || data?.storageMode === 'local'
          ? data.storageMode
          : null;
      const nextTokenConfigured =
        typeof data?.setupTokenConfigured === 'boolean' ? data.setupTokenConfigured : null;
      const nextLocalPreviewClaim = Boolean(data?.localPreviewClaimMode);
      const nextRequiresSetupToken =
        typeof data?.requiresSetupToken === 'boolean' ? data.requiresSetupToken : !nextLocalPreviewClaim;
      const nextBootstrapWarning =
        typeof data?.bootstrapWarning === 'string' ? data.bootstrapWarning : '';
      return {
        needsSetup: nextNeedsSetup,
        storageMode: nextStorageMode,
        setupTokenConfigured: nextTokenConfigured,
        requiresSetupToken: nextRequiresSetupToken,
        localPreviewClaimMode: nextLocalPreviewClaim,
        bootstrapWarning: nextBootstrapWarning
      };
    } catch {
      return {
        needsSetup: false,
        storageMode: null,
        setupTokenConfigured: null,
        requiresSetupToken: true,
        localPreviewClaimMode: false,
        bootstrapWarning: '',
        serverError: 'No se pudo conectar con /api/auth/setup-status. Verifique que el backend serverless esté activo.',
      };
    }
  };

  const loadSetupStatus = () => {
    setCheckingSetup(true);
    setSetupStatusError('');
    return fetchSetupStatus()
      .then(status => {
        setNeedsSetup(Boolean(status?.needsSetup));
        setStorageMode(status ? status.storageMode : null);
        setSetupTokenConfigured(status ? status.setupTokenConfigured : null);
        setRequiresSetupToken(status ? status.requiresSetupToken : true);
        setLocalPreviewClaimMode(Boolean(status?.localPreviewClaimMode));
        setBootstrapWarning(status ? status.bootstrapWarning : '');
        setSetupStatusError(status?.serverError || '');
      })
      .finally(() => {
        setCheckingSetup(false);
      });
  };

  useEffect(() => {
    let active = true;
    fetchSetupStatus()
      .then(status => {
        if (!active) return;
        setNeedsSetup(Boolean(status?.needsSetup));
        setStorageMode(status ? status.storageMode : null);
        setSetupTokenConfigured(status ? status.setupTokenConfigured : null);
        setRequiresSetupToken(status ? status.requiresSetupToken : true);
        setLocalPreviewClaimMode(Boolean(status?.localPreviewClaimMode));
        setBootstrapWarning(status ? status.bootstrapWarning : '');
        setSetupStatusError(status?.serverError || '');
      })
      .finally(() => {
        if (active) setCheckingSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanToken = setupToken.trim();
    const cleanEmail = (setupEmail.trim() || (localPreviewClaimMode ? 'admin@sigmaerp.local' : '')).toLowerCase();
    const cleanUsername = (setupUsername.trim() || (localPreviewClaimMode ? 'admin' : '')).toLowerCase();
    const cleanName = setupName.trim() || (localPreviewClaimMode ? 'Administrador Local' : 'Administrador General');

    if (requiresSetupToken && !cleanToken) {
      setError('Ingrese el token de configuración inicial (SETUP_TOKEN del servidor).');
      return;
    }
    if (!localPreviewClaimMode) {
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setError('Ingrese un correo electrónico válido para el administrador.');
        return;
      }
      if (setupPassword.trim().length < 12) {
        setError('La contraseña del administrador debe tener al menos 12 caracteres.');
        return;
      }
      if (setupPassword !== setupConfirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    } else {
      if (setupPassword.trim().length < 8) {
        setError('Ingresa una contraseña local de al menos 8 caracteres.');
        return;
      }
    }
    if (setupPin.trim() && !/^\d{4}$/.test(setupPin.trim())) {
      setError('El PIN opcional debe contener exactamente 4 dígitos numéricos.');
      return;
    }

    setIsSubmitting(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (requiresSetupToken) {
        headers['X-Setup-Token'] = cleanToken;
      }
      const res = await fetch('/api/auth/setup-initial-admin', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          username: cleanUsername || undefined,
          name: cleanName,
          email: cleanEmail,
          password: setupPassword,
          pin: setupPin.trim() || undefined,
          website: websiteTrap,
          _t: formRenderedAtRef.current,
        }),
      });

      const rawText = await res.text().catch(() => '');
      let data: any = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
      }

      if (!res.ok || !data?.success) {
        if (typeof data?.error === 'string' && data.error.trim().length > 0) {
          setError(data.error);
          return;
        }

        // Si un proxy inverso (ej. nginx) reemplaza el cuerpo JSON de 403 con HTML genérico,
        // consultamos /api/auth/setup-status para mostrar la causa real al usuario.
        if (res.status === 403) {
          const freshStatus = await fetchSetupStatus();
          if (freshStatus && !freshStatus.serverError) {
            setNeedsSetup(freshStatus.needsSetup);
            setSetupTokenConfigured(freshStatus.setupTokenConfigured);
            if (!freshStatus.needsSetup) {
              setError('No se puede completar: ya existe un usuario ADMINISTRADOR registrado en esta instancia.');
              return;
            }
            if (freshStatus.setupTokenConfigured === false) {
              setError('No se puede completar porque la variable de entorno SETUP_TOKEN (>= 16 caracteres) no está configurada en el servidor. Defínela en las variables de entorno o en el archivo .env y reinicia el servidor.');
              return;
            }
          } else if (setupTokenConfigured === false) {
            setError('No se puede completar porque la variable de entorno SETUP_TOKEN (>= 16 caracteres) no está configurada en el servidor. Defínela en las variables de entorno o en el archivo .env y reinicia el servidor.');
            return;
          }
          setError('Acceso denegado (HTTP 403): el Token de Instalación (X-Setup-Token) no coincide con el SETUP_TOKEN configurado en el servidor o el origen fue rechazado.');
          return;
        }

        if (res.status === 429) {
          setError('Demasiados intentos en poco tiempo (HTTP 429). Espera unos segundos antes de volver a intentarlo.');
          return;
        }
        if (res.status === 400) {
          setError('Datos inválidos (HTTP 400): revisa el correo, la contraseña (mínimo 12 caracteres y sin contraseñas comunes) y el PIN opcional (4 a 6 dígitos).');
          return;
        }

        setError(`No se pudo completar la configuración inicial (HTTP ${res.status}).`);
        return;
      }

      if (data?.autoSignedIn && data?.user) {
        setSessionAuthenticated(true);
        const normalized = normalizeServerUserToSystemUser(data.user);
        try {
          localStorage.setItem('erp_current_user', JSON.stringify(normalized));
        } catch {}
        notifyUserPermissionsChanged();
        onLoginSuccess(normalized);
        return;
      }

      setNeedsSetup(false);
      setSetupBanner('Administrador inicial creado correctamente. Inicia sesión con tus nuevas credenciales.');
      setUsername(cleanUsername || cleanEmail);
      setPassword('');
      setSetupToken('');
      setSetupPassword('');
      setSetupConfirmPassword('');
      setSetupPin('');
      formRenderedAtRef.current = Date.now();
    } catch {
      setError('No se pudo conectar con el servidor para completar la configuración inicial.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUser = username.trim();
    const cleanPass = password;

    if (!cleanUser || !cleanPass) {
      setError('Ingrese usuario y contraseña.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          password: cleanPass,
          website: websiteTrap,
          _t: formRenderedAtRef.current
        }),
      });

      const rawText = await res.text().catch(() => '');
      let data: any = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
      }
      if (!res.ok || !data?.user) {
        if (typeof data?.error === 'string' && data.error.trim().length > 0) {
          setError(data.error);
          return;
        }
        if (res.status === 429) {
          setError('Demasiados intentos fallidos (HTTP 429). Espera unos segundos antes de reintentar.');
          return;
        }
        if (res.status === 403) {
          setError('Acceso denegado por el servidor (HTTP 403). Verifica el origen permitido o el estado de la sesión.');
          return;
        }
        setError('Usuario o contraseña incorrectos.');
        return;
      }

      setSessionAuthenticated(true);
      const normalized = normalizeServerUserToSystemUser(data.user);
      try {
        localStorage.setItem('erp_current_user', JSON.stringify(normalized));
      } catch {}
      notifyUserPermissionsChanged();

      onLoginSuccess(normalized);
    } catch {
      setError('No se pudo conectar con el servidor de autenticación.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-slate-950 overflow-hidden flex flex-col lg:flex-row antialiased">
      {/* Fondo arquitectónico oscuro a pantalla completa con fallback resiliente */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-br from-slate-950 via-[#0d1f38] to-slate-900"
      >
        {!backdropFailed && (
          <img
            src={loginArchBackdrop}
            alt="Fachada arquitectónica corporativa"
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="w-full h-full object-cover object-center opacity-90"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/55" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/75 via-slate-950/20 to-slate-950/40" />
      </div>

      {/* Columna izquierda: Identidad de marca y mensaje editorial */}
      <section className="hidden lg:flex lg:flex-1 relative z-10 flex-col justify-between p-10 xl:p-14">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white text-slate-950 flex items-center justify-center shadow-sm shrink-0">
            <Building2 size={18} strokeWidth={2.2} />
          </div>
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            SIRO ADMIN
          </span>
        </div>

        <div className="max-w-xl">
          <h2 className="text-4xl xl:text-[2.75rem] font-bold tracking-tight text-white leading-[1.12] text-balance">
            Esencia precisa.
            <br />
            Catálogo vivo.
            <br />
            Control total.
          </h2>
          <p className="mt-4 text-sm xl:text-[15px] leading-relaxed text-slate-200/85 max-w-md">
            Administra perfumería, inventario centralizado, ventas, colecciones digitales y SIRO CLUB desde una plataforma unificada.
          </p>
        </div>
      </section>

      {/* Columna derecha: Panel blanco limpio flotante con el formulario */}
      <main className="relative z-10 w-full lg:w-[46%] xl:w-[44%] min-h-screen flex items-center justify-center p-4 sm:p-5 lg:p-5">
        <div className="w-full lg:min-h-[calc(100vh-2.5rem)] bg-white rounded-3xl shadow-2xl px-6 py-10 sm:px-10 md:px-12 flex flex-col justify-center">
          <div className="w-full max-w-[380px] mx-auto">
            {/* Marca compacta solo en pantallas pequeñas/medianas */}
            <div className="flex lg:hidden items-center gap-2.5 mb-8">
              <div className="w-8 h-8 rounded-lg bg-slate-950 text-white flex items-center justify-center shrink-0">
                <Building2 size={16} strokeWidth={2.2} />
              </div>
              <span className="text-base font-bold tracking-tight text-slate-950 whitespace-nowrap">
                SIRO ADMIN
              </span>
            </div>

            {checkingSetup ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Verificando estado de instalación...
              </div>
            ) : needsSetup ? (
              <>
                <div className="mb-6">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 mb-2">
                    <ShieldCheck size={15} />
                    <span>{localPreviewClaimMode ? 'Vista Previa Local · Acceso Rápido' : 'Asistente de Configuración Inicial'}</span>
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                    {localPreviewClaimMode ? 'Entrar como Administrador' : 'Crear Administrador'}
                  </h1>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                    {localPreviewClaimMode
                      ? 'Define una clave temporal para entrar directo como usuario admin en esta vista previa (no afecta Vercel, GitHub ni Supabase).'
                      : <>Esta instancia aún no tiene usuarios. Ingresa el token de instalación del servidor (<code className="font-mono text-slate-700">SETUP_TOKEN</code>) y define la cuenta de Administrador inicial.</>}
                  </p>
                </div>

                <form onSubmit={handleSetupSubmit} className="space-y-3.5">
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="setup-website-hp">Sitio web</label>
                    <input
                      id="setup-website-hp"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={websiteTrap}
                      onChange={(e) => setWebsiteTrap(e.target.value)}
                    />
                  </div>

                  {localPreviewClaimMode && !bootstrapWarning && (
                    <div
                      role="status"
                      className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs leading-relaxed text-sky-900 flex items-start gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-sky-600 mt-0.5" />
                      <span>
                        <strong>Para evitar este paso al reiniciar AI Studio:</strong> guarda <code className="font-mono font-semibold">ADMIN_INITIAL_PASSWORD</code> una sola vez en <strong>Settings → Secrets</strong> de AI Studio. No afecta tu despliegue en Vercel, GitHub ni Supabase.
                      </span>
                    </div>
                  )}

                  {storageMode === 'local' && !localPreviewClaimMode && !bootstrapWarning && (
                    <div
                      role="status"
                      className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs leading-relaxed text-sky-900 flex items-start gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-sky-600 mt-0.5" />
                      <span>
                        Modo local sin base de datos externa: para evitar que el administrador se reinicie al cerrar el contenedor, configura <code className="font-mono font-semibold">DATABASE_URL</code> (PostgreSQL) o <code className="font-mono font-semibold">ADMIN_INITIAL_PASSWORD</code> en los Secretos del servidor.
                      </span>
                    </div>
                  )}

                  {bootstrapWarning && (
                    <div
                      role="status"
                      className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs leading-relaxed text-amber-900 flex items-start gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-amber-600 mt-0.5" />
                      <span>{bootstrapWarning}</span>
                    </div>
                  )}

                  {requiresSetupToken && setupTokenConfigured === false && (
                    <div
                      role="status"
                      className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs leading-relaxed text-amber-900 flex items-start gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-amber-600 mt-0.5" />
                      <div>
                        <p className="font-semibold">Asistente bloqueado: falta <code className="font-mono">SETUP_TOKEN</code> en el servidor</p>
                        <p className="mt-0.5 text-amber-800">
                          La variable de entorno <code className="font-mono">SETUP_TOKEN</code> (mínimo 16 caracteres) no está configurada en el servidor. Defínela en las variables de entorno o en <code className="font-mono">.env</code> y reinicia el servidor antes de continuar.
                        </p>
                      </div>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium text-rose-700 flex items-start gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-rose-600 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  {requiresSetupToken && (
                    <div>
                      <label htmlFor="setup-token" className="block text-xs font-medium text-slate-700 mb-1">
                        Token de configuración (X-Setup-Token)
                      </label>
                      <div className="relative">
                        <KeyRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          id="setup-token"
                          type={showSetupToken ? 'text' : 'password'}
                          autoComplete="off"
                          value={setupToken}
                          onChange={(e) => {
                            setSetupToken(e.target.value);
                            if (error) setError('');
                          }}
                          placeholder="Pega el SETUP_TOKEN del servidor"
                          className="w-full h-10 pl-9 pr-10 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSetupToken(prev => !prev)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer transition-colors"
                          aria-label={showSetupToken ? 'Ocultar token' : 'Ver token'}
                        >
                          {showSetupToken ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                  )}

                  {(!localPreviewClaimMode || showLocalAdvanced) && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="setup-name" className="block text-xs font-medium text-slate-700 mb-1">
                            Nombre completo
                          </label>
                          <input
                            id="setup-name"
                            type="text"
                            value={setupName}
                            onChange={(e) => setSetupName(e.target.value)}
                            placeholder={localPreviewClaimMode ? 'Administrador Local' : 'Ej. María López'}
                            className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                          />
                        </div>
                        <div>
                          <label htmlFor="setup-username" className="block text-xs font-medium text-slate-700 mb-1">
                            Usuario
                          </label>
                          <input
                            id="setup-username"
                            type="text"
                            value={setupUsername}
                            onChange={(e) => setSetupUsername(e.target.value)}
                            placeholder={localPreviewClaimMode ? 'admin' : 'Ej. mlopez'}
                            className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="setup-email" className="block text-xs font-medium text-slate-700 mb-1">
                          Correo electrónico
                        </label>
                        <input
                          id="setup-email"
                          type="email"
                          autoComplete="email"
                          value={setupEmail}
                          onChange={(e) => setSetupEmail(e.target.value)}
                          placeholder={localPreviewClaimMode ? 'admin@sigmaerp.local' : 'admin@miempresa.com'}
                          className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label htmlFor="setup-password" className="block text-xs font-medium text-slate-700 mb-1">
                      {localPreviewClaimMode
                        ? 'Contraseña local para entrar como admin (mínimo 8 caracteres)'
                        : 'Contraseña (mínimo 12 caracteres)'}
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        autoFocus={localPreviewClaimMode}
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder={localPreviewClaimMode ? 'Escribe una clave (mín. 8 caracteres)' : 'Mínimo 12 caracteres seguros'}
                        className="w-full h-10 pl-3 pr-10 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(prev => !prev)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer transition-colors"
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {!localPreviewClaimMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="setup-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                          Confirmar contraseña
                        </label>
                        <input
                          id="setup-confirm"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={setupConfirmPassword}
                          onChange={(e) => setSetupConfirmPassword(e.target.value)}
                          placeholder="Repite contraseña"
                          className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                        />
                      </div>
                      <div>
                        <label htmlFor="setup-pin" className="block text-xs font-medium text-slate-700 mb-1">
                          PIN desbloqueo (4 dígitos, opcional)
                        </label>
                        <input
                          id="setup-pin"
                          type="password"
                          inputMode="numeric"
                          autoComplete="new-password"
                          maxLength={4}
                          value={setupPin}
                          onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="4 dígitos"
                          className="w-full h-10 px-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950"
                        />
                      </div>
                    </div>
                  )}

                  {localPreviewClaimMode && (
                    <button
                      type="button"
                      onClick={() => setShowLocalAdvanced(prev => !prev)}
                      className="text-xs font-medium text-slate-500 hover:text-slate-800 underline cursor-pointer"
                    >
                      {showLocalAdvanced ? 'Ocultar datos opcionales (usar admin por defecto)' : 'Personalizar nombre, usuario o correo (opcional)'}
                    </button>
                  )}

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isSubmitting || (requiresSetupToken && setupTokenConfigured === false)}
                      className="w-full h-11 px-6 bg-slate-950 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
                    >
                      {isSubmitting
                        ? 'Ingresando...'
                        : localPreviewClaimMode
                          ? 'Entrar como Administrador'
                          : 'Completar Configuración Inicial'}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="mb-7">
                  <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-950">
                    Bienvenido
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500">
                    Inicia sesión con tu usuario y contraseña
                  </p>
                </div>

                {setupStatusError && (
                  <div
                    role="alert"
                    className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs leading-relaxed text-amber-900 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle size={15} className="shrink-0 text-amber-600 mt-0.5" />
                      <span>{setupStatusError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadSetupStatus()}
                      className="text-xs font-semibold text-amber-900 underline hover:text-amber-700 cursor-pointer"
                    >
                      Reintentar verificación del servidor
                    </button>
                  </div>
                )}

                {setupBanner && (
                  <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                    <span>{setupBanner}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Campo trampa anti-bots oculto fuera de flujo visual */}
                  <div className="sr-only" aria-hidden="true">
                    <label htmlFor="login-website-hp">Sitio web</label>
                    <input
                      id="login-website-hp"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={websiteTrap}
                      onChange={(e) => setWebsiteTrap(e.target.value)}
                    />
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium text-rose-700 flex items-center gap-2"
                    >
                      <AlertCircle size={15} className="shrink-0 text-rose-600" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div>
                    <label htmlFor="login-username" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Usuario
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      autoFocus
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="Ingresa tu usuario"
                      className="w-full h-11 px-3.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950 transition-colors"
                    />
                  </div>

                  <div>
                    <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Contraseña
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="Ingresa tu contraseña"
                        className="w-full h-11 pl-3.5 pr-11 bg-white border border-slate-200 rounded-xl text-sm text-slate-950 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-950/10 focus:border-slate-950 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(prev => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950/20"
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-11 px-6 bg-slate-950 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-full transition-colors cursor-pointer active:scale-[0.99] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950 focus-visible:ring-offset-2"
                    >
                      {isSubmitting ? 'Verificando...' : 'Ingresar'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
