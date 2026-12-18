export type ModulePermissionKey =
  | 'dashboard'
  | 'ventas'
  | 'compras'
  | 'gastos'
  | 'inventario'
  | 'clientes'
  | 'proveedores'
  | 'personal'
  | 'cuentas_por_cobrar'
  | 'cuentas_por_pagar'
  | 'planilla'
  | 'caja'
  | 'banco'
  | 'contabilidad'
  | 'activos_fijos'
  | 'finanzas'
  | 'tributos'
  | 'reportes'
  | 'productos'
  | 'fichas_productos'
  | 'colecciones'
  | 'atributos'
  | 'siro_club'
  | 'catalogo_api'
  | 'sistema';

export interface PermissionFunctionDef {
  id: string;
  label: string;
}

export interface PermissionModuleDef {
  id: ModulePermissionKey;
  label: string;
  category: string;
  summaryKey: 'ventas' | 'compras' | 'inventario' | 'clientes' | 'proveedores' | 'finanzas' | 'caja' | 'reportes' | 'sistema';
  functions: PermissionFunctionDef[];
}

export const PERMISSIONS_CATALOG: PermissionModuleDef[] = [
  {
    id: 'dashboard',
    label: 'Panel Principal',
    category: 'Inicio',
    summaryKey: 'ventas',
    functions: [
      { id: 'dashboard.ver', label: 'Ver panel e indicadores operativos' },
      { id: 'dashboard.ver_saldos', label: 'Ver totales de efectivo, bancos y utilidad' },
    ],
  },
  {
    id: 'ventas',
    label: 'Ventas y POS',
    category: 'Operaciones',
    summaryKey: 'ventas',
    functions: [
      { id: 'ventas.ver', label: 'Acceder al módulo de Ventas y POS' },
      { id: 'ventas.crear', label: 'Emitir facturas y registrar cobros' },
      { id: 'ventas.descuentos', label: 'Aplicar descuentos manuales' },
      { id: 'ventas.credito', label: 'Autorizar ventas al crédito' },
      { id: 'ventas.notas', label: 'Emitir notas de crédito y devoluciones' },
      { id: 'ventas.anular', label: 'Anular facturas emitidas' },
    ],
  },
  {
    id: 'compras',
    label: 'Compras',
    category: 'Operaciones',
    summaryKey: 'compras',
    functions: [
      { id: 'compras.ver', label: 'Ver historial de compras y órdenes' },
      { id: 'compras.crear', label: 'Registrar facturas de compra' },
      { id: 'compras.ordenes', label: 'Crear y aprobar órdenes de compra' },
      { id: 'compras.anular', label: 'Anular compras registradas' },
    ],
  },
  {
    id: 'gastos',
    label: 'Gastos Operativos',
    category: 'Operaciones',
    summaryKey: 'finanzas',
    functions: [
      { id: 'gastos.ver', label: 'Ver egresos y gastos operativos' },
      { id: 'gastos.crear', label: 'Registrar y pagar gastos' },
      { id: 'gastos.centros', label: 'Administrar centros de costo y categorías' },
      { id: 'gastos.anular', label: 'Anular gastos registrados' },
    ],
  },
  {
    id: 'inventario',
    label: 'Inventario y Almacén',
    category: 'Operaciones',
    summaryKey: 'inventario',
    functions: [
      { id: 'inventario.ver', label: 'Ver catálogo, existencias y kardex' },
      { id: 'inventario.crear', label: 'Crear y editar productos y bodegas' },
      { id: 'inventario.ajustes', label: 'Realizar ajustes manuales de inventario' },
      { id: 'inventario.costos', label: 'Modificar precios de venta y costos' },
      { id: 'inventario.importar', label: 'Importar y exportar catálogo de productos' },
    ],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    category: 'Relaciones',
    summaryKey: 'clientes',
    functions: [
      { id: 'clientes.ver', label: 'Ver directorio e historial de clientes' },
      { id: 'clientes.crear', label: 'Crear y editar fichas de clientes' },
      { id: 'clientes.credito', label: 'Asignar y modificar límites de crédito' },
      { id: 'clientes.eliminar', label: 'Eliminar registros de clientes' },
    ],
  },
  {
    id: 'proveedores',
    label: 'Proveedores',
    category: 'Relaciones',
    summaryKey: 'proveedores',
    functions: [
      { id: 'proveedores.ver', label: 'Ver directorio de proveedores' },
      { id: 'proveedores.crear', label: 'Crear y editar proveedores' },
      { id: 'proveedores.eliminar', label: 'Eliminar registros de proveedores' },
    ],
  },
  {
    id: 'personal',
    label: 'Personal',
    category: 'Relaciones',
    summaryKey: 'sistema',
    functions: [
      { id: 'personal.ver', label: 'Ver expedientes, puestos y departamentos' },
      { id: 'personal.crear', label: 'Registrar y editar colaboradores' },
      { id: 'personal.salarios', label: 'Ver y modificar salarios base' },
    ],
  },
  {
    id: 'cuentas_por_cobrar',
    label: 'Cuentas por Cobrar',
    category: 'Cartera',
    summaryKey: 'clientes',
    functions: [
      { id: 'cuentas_por_cobrar.ver', label: 'Ver cartera pendiente y antigüedad' },
      { id: 'cuentas_por_cobrar.cobrar', label: 'Registrar abonos y recibos de cobro' },
    ],
  },
  {
    id: 'cuentas_por_pagar',
    label: 'Cuentas por Pagar',
    category: 'Cartera',
    summaryKey: 'proveedores',
    functions: [
      { id: 'cuentas_por_pagar.ver', label: 'Ver obligaciones con proveedores' },
      { id: 'cuentas_por_pagar.pagar', label: 'Registrar pagos y abonos a proveedores' },
    ],
  },
  {
    id: 'planilla',
    label: 'Planilla de Salarios',
    category: 'Cartera',
    summaryKey: 'finanzas',
    functions: [
      { id: 'planilla.ver', label: 'Ver historial de nóminas y liquidaciones' },
      { id: 'planilla.calcular', label: 'Calcular nómina, INSS, INATEC e IR' },
      { id: 'planilla.pagar', label: 'Aprobar y contabilizar pago de planilla' },
    ],
  },
  {
    id: 'caja',
    label: 'Caja y Efectivo',
    category: 'Efectivo',
    summaryKey: 'caja',
    functions: [
      { id: 'caja.ver', label: 'Ver saldo y movimientos de caja' },
      { id: 'caja.apertura_cierre', label: 'Realizar apertura, arqueo y cierre de caja' },
      { id: 'caja.ingresos', label: 'Registrar ingresos manuales en efectivo' },
      { id: 'caja.egresos', label: 'Registrar salidas y vales de caja' },
    ],
  },
  {
    id: 'banco',
    label: 'Bancos y Tesorería',
    category: 'Efectivo',
    summaryKey: 'finanzas',
    functions: [
      { id: 'banco.ver', label: 'Ver cuentas bancarias y extractos' },
      { id: 'banco.crear_cuentas', label: 'Crear cuentas bancarias nuevas' },
      { id: 'banco.ingresos', label: 'Registrar depósitos e ingresos bancarios' },
      { id: 'banco.egresos', label: 'Registrar retiros y pagos bancarios' },
      { id: 'banco.traslados', label: 'Realizar traslados entre cuentas bancarias' },
      { id: 'banco.conciliar', label: 'Ejecutar conciliaciones bancarias' },
    ],
  },
  {
    id: 'contabilidad',
    label: 'Contabilidad General',
    category: 'Administración',
    summaryKey: 'finanzas',
    functions: [
      { id: 'contabilidad.ver', label: 'Ver Libro Diario, Mayor y Catálogo' },
      { id: 'contabilidad.asientos_manuales', label: 'Crear asientos contables manuales' },
      { id: 'contabilidad.importar_cuentas', label: 'Crear o importar cuentas contables' },
      { id: 'contabilidad.periodos', label: 'Cerrar y reabrir períodos contables' },
    ],
  },
  {
    id: 'activos_fijos',
    label: 'Activos Fijos',
    category: 'Administración',
    summaryKey: 'finanzas',
    functions: [
      { id: 'activos_fijos.ver', label: 'Ver fichas y cédula de depreciación' },
      { id: 'activos_fijos.crear', label: 'Registrar adquisiciones de activos fijos' },
      { id: 'activos_fijos.depreciar', label: 'Ejecutar depreciación mensual' },
      { id: 'activos_fijos.baja_venta', label: 'Registrar venta o baja de activos' },
    ],
  },
  {
    id: 'finanzas',
    label: 'Finanzas y Estados Financieros',
    category: 'Administración',
    summaryKey: 'finanzas',
    functions: [
      { id: 'finanzas.ver', label: 'Ver Balance General, Resultados y Flujo' },
      { id: 'finanzas.recalcular', label: 'Recalcular y exportar estados financieros' },
    ],
  },
  {
    id: 'tributos',
    label: 'Tributos e Impuestos',
    category: 'Administración',
    summaryKey: 'reportes',
    functions: [
      { id: 'tributos.ver', label: 'Ver liquidaciones IVA, IR e IMI' },
      { id: 'tributos.declarar', label: 'Generar borradores y cierres fiscales' },
      { id: 'tributos.configurar', label: 'Modificar parámetros y tasas tributarias' },
    ],
  },
  {
    id: 'reportes',
    label: 'Reportes y Estadísticas',
    category: 'Administración',
    summaryKey: 'reportes',
    functions: [
      { id: 'reportes.ver', label: 'Ver reportes gerenciales y gráficas' },
      { id: 'reportes.exportar', label: 'Exportar reportes en CSV, Excel y PDF' },
    ],
  },
  {
    id: 'productos',
    label: 'Perfumes y Productos SIRO',
    category: 'Catálogo SIRO',
    summaryKey: 'inventario',
    functions: [
      { id: 'productos.ver', label: 'Ver catálogo de perfumes y fichas olfativas' },
      { id: 'productos.crear', label: 'Crear y duplicar perfumes' },
      { id: 'productos.editar', label: 'Editar, archivar y gestionar imágenes de perfumes' },
      { id: 'productos.eliminar', label: 'Eliminar productos permanentemente' },
    ],
  },
  {
    id: 'fichas_productos',
    label: 'Gestor de Fichas de Productos',
    category: 'Catálogo SIRO',
    summaryKey: 'inventario',
    functions: [
      { id: 'fichas_productos.ver', label: 'Ver fichas editoriales, pirámide olfativa y vista previa del catálogo' },
      { id: 'fichas_productos.editar', label: 'Editar información olfativa, imágenes, categorías y colecciones' },
      { id: 'fichas_productos.publicar', label: 'Cambiar estado de publicación (Borrador, Publicado, Archivado)' },
    ],
  },
  {
    id: 'colecciones',
    label: 'Colecciones Visuales',
    category: 'Catálogo SIRO',
    summaryKey: 'inventario',
    functions: [
      { id: 'colecciones.ver', label: 'Ver colecciones visuales y asignaciones' },
      { id: 'colecciones.editar', label: 'Crear, ordenar y publicar colecciones' },
    ],
  },
  {
    id: 'atributos',
    label: 'Atributos y Categorías',
    category: 'Catálogo SIRO',
    summaryKey: 'inventario',
    functions: [
      { id: 'atributos.ver', label: 'Ver atributos dinámicos y categorías' },
      { id: 'atributos.editar', label: 'Crear, modificar y eliminar atributos o categorías' },
    ],
  },
  {
    id: 'siro_club',
    label: 'SIRO CLUB (Ruleta y Códigos)',
    category: 'Fidelización SIRO',
    summaryKey: 'ventas',
    functions: [
      { id: 'siro_club.ver', label: 'Consultar códigos, premios y estadísticas SIRO CLUB' },
      { id: 'siro_club.codigos', label: 'Generar, exportar y desactivar códigos SIRO CLUB' },
      { id: 'siro_club.premios', label: 'Crear, editar y activar premios de ruleta' },
      { id: 'siro_club.probabilidades', label: 'Configurar porcentajes (100%) y restaurar versiones' },
      { id: 'siro_club.canjear', label: 'Validar, girar ruleta y canjear códigos en tienda' },
    ],
  },
  {
    id: 'catalogo_api',
    label: 'API Catálogo Digital',
    category: 'Integración',
    summaryKey: 'sistema',
    functions: [
      { id: 'catalogo_api.ver', label: 'Consultar endpoints públicos, WebSockets y consola API' },
    ],
  },
  {
    id: 'sistema',
    label: 'Sistema y Seguridad',
    category: 'Sistema',
    summaryKey: 'sistema',
    functions: [
      { id: 'sistema.auditoria', label: 'Consultar bitácora de auditoría' },
      { id: 'sistema.respaldos', label: 'Generar y descargar respaldos' },
      { id: 'sistema.restaurar', label: 'Restaurar o limpiar base de datos' },
      { id: 'sistema.parametros', label: 'Modificar parámetros generales de empresa' },
      { id: 'sistema.usuarios', label: 'Crear y administrar usuarios y permisos' },
    ],
  },
];

export const ALL_FUNCTION_PERMISSION_IDS: string[] = PERMISSIONS_CATALOG.flatMap(m =>
  m.functions.map(f => f.id)
);

export function buildAllFunctionPermissions(enabled: boolean): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const id of ALL_FUNCTION_PERMISSION_IDS) {
    result[id] = enabled;
  }
  return result;
}

export function deriveModulePermissionsFromFunctions(
  fnPerms: Record<string, boolean>
): {
  ventas: boolean;
  compras: boolean;
  inventario: boolean;
  clientes: boolean;
  proveedores: boolean;
  finanzas: boolean;
  caja: boolean;
  reportes: boolean;
  sistema: boolean;
} {
  const hasModule = (moduleId: ModulePermissionKey) => {
    const mod = PERMISSIONS_CATALOG.find(m => m.id === moduleId);
    if (!mod) return false;
    return mod.functions.some(f => Boolean(fnPerms[f.id]));
  };

  return {
    ventas: hasModule('ventas') || hasModule('siro_club'),
    compras: hasModule('compras'),
    inventario: hasModule('inventario') || hasModule('productos') || hasModule('fichas_productos') || hasModule('colecciones') || hasModule('atributos'),
    clientes: hasModule('clientes') || hasModule('cuentas_por_cobrar'),
    proveedores: hasModule('proveedores') || hasModule('cuentas_por_pagar'),
    finanzas:
      hasModule('finanzas') ||
      hasModule('contabilidad') ||
      hasModule('banco') ||
      hasModule('activos_fijos') ||
      hasModule('gastos') ||
      hasModule('planilla'),
    caja: hasModule('caja'),
    reportes: hasModule('reportes') || hasModule('tributos'),
    sistema: hasModule('sistema') || hasModule('personal') || hasModule('catalogo_api'),
  };
}

export function deriveServerPermissionsFromFunctions(
  fnPerms: Record<string, boolean>
): Record<string, boolean> {
  return {
    anularDocumentos: Boolean(fnPerms['ventas.anular'] || fnPerms['compras.anular'] || fnPerms['gastos.anular']),
    cerrarPeriodos: Boolean(fnPerms['contabilidad.periodos']),
    reabrirPeriodos: Boolean(fnPerms['contabilidad.periodos'] && fnPerms['sistema.usuarios']),
    aprobarDescuentos: Boolean(fnPerms['ventas.descuentos']),
    asientosManuales: Boolean(fnPerms['contabilidad.asientos_manuales']),
    modificarPrecios: Boolean(fnPerms['inventario.costos']),
    modificarTributos: Boolean(fnPerms['tributos.configurar']),
    modificarParametros: Boolean(fnPerms['sistema.parametros']),
    importarCuentas: Boolean(fnPerms['contabilidad.importar_cuentas']),
    limpiarCatalogo: Boolean(fnPerms['sistema.restaurar']),
    restaurarRespaldos: Boolean(fnPerms['sistema.restaurar']),
    borrarDatos: Boolean(fnPerms['sistema.restaurar']),
  };
}

export function getDefaultFunctionPermissionsForRole(role: string): Record<string, boolean> {
  const normalized = String(role || '').trim().toUpperCase();
  const base = buildAllFunctionPermissions(false);

  if (normalized === 'ADMINISTRADOR' || normalized === 'ADMIN') {
    return buildAllFunctionPermissions(true);
  }

  if (normalized === 'CONTADOR') {
    for (const id of ALL_FUNCTION_PERMISSION_IDS) {
      if (
        id.startsWith('dashboard.') ||
        id.startsWith('contabilidad.') ||
        id.startsWith('finanzas.') ||
        id.startsWith('tributos.') ||
        id.startsWith('reportes.') ||
        id.startsWith('activos_fijos.') ||
        id.startsWith('banco.') ||
        id.startsWith('planilla.') ||
        id.startsWith('gastos.')
      ) {
        base[id] = true;
      }
    }
    base['ventas.ver'] = true;
    base['compras.ver'] = true;
    base['inventario.ver'] = true;
    base['clientes.ver'] = true;
    base['proveedores.ver'] = true;
    base['cuentas_por_cobrar.ver'] = true;
    base['cuentas_por_pagar.ver'] = true;
    base['caja.ver'] = true;
    base['sistema.auditoria'] = true;
    return base;
  }

  if (normalized.includes('INVENTARIO') || normalized.includes('BODEGA')) {
    for (const id of ALL_FUNCTION_PERMISSION_IDS) {
      if (
        id.startsWith('inventario.') ||
        id.startsWith('proveedores.') ||
        id.startsWith('productos.') ||
        id.startsWith('fichas_productos.') ||
        id.startsWith('colecciones.') ||
        id.startsWith('atributos.')
      ) {
        base[id] = true;
      }
    }
    base['dashboard.ver'] = true;
    base['compras.ver'] = true;
    base['compras.crear'] = true;
    base['compras.ordenes'] = true;
    base['reportes.ver'] = true;
    return base;
  }

  if (normalized.includes('AUDITOR')) {
    for (const id of ALL_FUNCTION_PERMISSION_IDS) {
      if (id.endsWith('.ver')) {
        base[id] = true;
      }
    }
    base['dashboard.ver_saldos'] = true;
    base['reportes.exportar'] = true;
    base['sistema.auditoria'] = true;
    return base;
  }

  // Vendedor / Cajero default
  base['dashboard.ver'] = true;
  base['ventas.ver'] = true;
  base['ventas.crear'] = true;
  base['inventario.ver'] = true;
  base['productos.ver'] = true;
  base['fichas_productos.ver'] = true;
  base['colecciones.ver'] = true;
  base['atributos.ver'] = true;
  base['siro_club.ver'] = true;
  base['siro_club.canjear'] = true;
  base['clientes.ver'] = true;
  base['clientes.crear'] = true;
  base['cuentas_por_cobrar.ver'] = true;
  base['cuentas_por_cobrar.cobrar'] = true;
  base['caja.ver'] = true;
  base['caja.apertura_cierre'] = true;
  base['caja.ingresos'] = true;
  return base;
}

export function hasUserFunctionPermission(
  user: {
    username?: string;
    role?: string;
    serverRole?: string;
    functionPermissions?: Record<string, boolean>;
  } | null | undefined,
  fnId: string
): boolean {
  if (!user) return false;
  const roleUpper = String(user.role || '').trim().toUpperCase();
  const serverRoleUpper = String(user.serverRole || '').trim().toUpperCase();

  if (roleUpper === 'ADMINISTRADOR' || serverRoleUpper === 'ADMINISTRADOR') {
    return true;
  }

  const fnPerms = user.functionPermissions;
  if (fnPerms && typeof fnPerms === 'object' && Object.keys(fnPerms).length > 0) {
    return Boolean(fnPerms[fnId]);
  }

  const fallbackRole = serverRoleUpper || roleUpper;
  const defaults = getDefaultFunctionPermissionsForRole(fallbackRole);
  return Boolean(defaults[fnId]);
}
