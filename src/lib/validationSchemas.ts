import { z } from 'zod';
import { validateNicaraguaRuc } from '../utils/nicaraguaRucValidator';

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidCalendarDate(dateStr: string): boolean {
  const clean = String(dateStr || '').trim().slice(0, 10);
  if (!ISO_DATE_RE.test(clean)) return false;
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const isoDateSchema = z
  .string({ message: 'La fecha debe ser una cadena válida.' })
  .trim()
  .transform((v) => v.slice(0, 10))
  .refine(isValidCalendarDate, {
    message: 'Fecha inválida. Use el formato calendario real YYYY-MM-DD.'
  });

export const optionalIsoDateSchema = z
  .union([z.string().trim(), z.null()])
  .transform((v) => (v ? String(v).trim().slice(0, 10) : undefined))
  .refine((v) => v === undefined || v === '' || isValidCalendarDate(v), {
    message: 'Fecha inválida. Use el formato calendario real YYYY-MM-DD.'
  })
  .optional();

export const periodoSchema = z
  .string({ message: 'El período es requerido.' })
  .trim()
  .regex(PERIODO_RE, { message: 'Formato de período inválido. Debe ser YYYY-MM.' });

export const finiteMoneySchema = z.coerce
  .number({ message: 'El importe debe ser numérico.' })
  .refine((n) => Number.isFinite(n) && n >= 0 && n <= 1_000_000_000, {
    message: 'El monto debe ser finito, no negativo y dentro de rango operativo.'
  });

export const positiveMoneySchema = z.coerce
  .number({ message: 'El importe debe ser numérico.' })
  .refine((n) => Number.isFinite(n) && n > 0 && n <= 1_000_000_000, {
    message: 'El monto debe ser estrictamente mayor a 0.'
  });

/**
 * Valida RUC/Cédula de Nicaragua.
 * Rechaza identificaciones malformadas cuando tienen formato Nicaragua o longitud inválida.
 * Permite 'CF' (Consumidor Final) cuando se habilita explícitamente.
 */
export function isAcceptableTaxId(raw: string, allowConsumidorFinal = false): { ok: boolean; error?: string } {
  const clean = String(raw || '').trim();
  if (!clean) return { ok: true };

  if (allowConsumidorFinal && ['CF', 'C/F', 'CONSUMIDOR FINAL', '000000000'].includes(clean.toUpperCase())) {
    return { ok: true };
  }

  const compact = clean.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (compact.length < 5 || compact.length > 20) {
    return { ok: false, error: 'El RUC/Cédula debe tener entre 5 y 20 caracteres alfanuméricos válidos.' };
  }

  // Si inicia con J (persona jurídica) o tiene 14 caracteres tipo cédula Nicaragua, aplicar validador oficial completo
  if (compact.startsWith('J') || (/^\d{13}[A-Z]$/.test(compact) && compact.length === 14)) {
    const res = validateNicaraguaRuc(clean);
    if (!res.valido) {
      return { ok: false, error: res.error || 'RUC o Cédula de Nicaragua inválida.' };
    }
  }

  return { ok: true };
}

export const nicaraguaRucStrictSchema = z
  .string()
  .trim()
  .superRefine((val, ctx) => {
    if (!val) return;
    const res = validateNicaraguaRuc(val);
    if (!res.valido) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: res.error || 'Formato oficial de RUC/Cédula de Nicaragua inválido.'
      });
    }
  });

export const flexibleRucSchema = (allowConsumidorFinal = false) =>
  z
    .union([z.string(), z.null()])
    .transform((v) => (v === null ? '' : String(v).trim()))
    .superRefine((val, ctx) => {
      if (!val) return;
      const check = isAcceptableTaxId(val, allowConsumidorFinal);
      if (!check.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: check.error || 'Identificación fiscal inválida.'
        });
      }
    })
    .optional();

// ========================
// AUTH & USER SCHEMAS
// ========================
export const loginPayloadSchema = z.object({
  username: z.string().trim().min(1).max(128).optional(),
  email: z.string().trim().min(1).max(128).optional(),
  password: z.string().min(1).max(256).optional(),
  pin: z.string().max(32).optional(),
  website: z.string().max(128).optional(),
  _t: z.coerce.number().optional()
}).superRefine((data, ctx) => {
  if (data.pin !== undefined && String(data.pin).trim() !== '') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'El PIN no puede utilizarse para iniciar sesión. Ingrese su usuario y contraseña.'
    });
  }
  if (!data.username && !data.email) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ingrese un usuario o correo válido.' });
  }
  if (!data.password || !data.password.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ingrese su contraseña.' });
  }
});

export const verifyPinPayloadSchema = z.object({
  pin: z.string({ message: 'PIN requerido.' }).trim().regex(/^\d{4}$/, {
    message: 'El PIN debe contener exactamente 4 dígitos numéricos.'
  })
});

export const setupAdminPayloadSchema = z.object({
  username: z.string().trim().min(2, 'Usuario demasiado corto.').max(64).regex(/^[a-zA-Z0-9._-]+$/, 'El usuario no admite espacios ni caracteres especiales.').optional(),
  email: z.string({ message: 'Correo requerido.' }).trim().email({ message: 'Correo electrónico inválido.' }).max(128),
  password: z.string({ message: 'Contraseña requerida.' }).min(12, { message: 'La contraseña inicial debe tener al menos 12 caracteres.' }).max(128),
  name: z.string().trim().min(2).max(120).optional(),
  pin: z.string().trim().regex(/^\d{4}$/, { message: 'El PIN debe contener exactamente 4 dígitos numéricos.' }).optional().or(z.literal(''))
});

export const createUserPayloadSchema = z.object({
  username: z.string().trim().min(2, 'Usuario demasiado corto.').max(64).regex(/^[a-zA-Z0-9._-]+$/, 'El nombre de usuario no admite espacios ni caracteres especiales.'),
  name: z.string().trim().min(2, 'Nombre completo obligatorio.').max(120),
  email: z.string().trim().email('Correo electrónico inválido.').max(128).optional().or(z.literal('')),
  phone: z.string().trim().max(32).optional(),
  role: z.string().trim().min(2).max(64),
  status: z.enum(['Activo', 'Inactivo']).optional(),
  password: z.string().trim().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(128),
  pin: z.string().trim().regex(/^\d{4}$/, 'El PIN debe contener exactamente 4 dígitos numéricos.').optional().or(z.literal('')),
  modulePermissions: z.record(z.string(), z.boolean()).optional(),
  functionPermissions: z.record(z.string(), z.boolean()).optional()
});

export const updateUserPayloadSchema = z.object({
  username: z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9._-]+$/, 'El usuario no admite espacios ni caracteres especiales.').optional(),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email('Correo inválido.').max(128).optional().or(z.literal('')),
  phone: z.string().trim().max(32).optional(),
  role: z.string().trim().min(2).max(64).optional(),
  status: z.enum(['Activo', 'Inactivo']).optional(),
  password: z.string().trim().min(12, 'La nueva contraseña debe tener al menos 12 caracteres.').max(128).optional().or(z.literal('')),
  pin: z.string().trim().regex(/^\d{4}$/, 'El PIN debe contener exactamente 4 dígitos numéricos.').optional().or(z.literal('')),
  modulePermissions: z.record(z.string(), z.boolean()).optional(),
  functionPermissions: z.record(z.string(), z.boolean()).optional()
});

// ========================
// CATALOG & MASTER SCHEMAS
// ========================
export const productPayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  code: z.string().trim().max(64).optional(),
  codigo: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1, 'El nombre del producto es obligatorio.').max(200).optional(),
  nombre: z.string().trim().min(1).max(200).optional(),
  price: finiteMoneySchema.optional(),
  precioVenta: finiteMoneySchema.optional(),
  cost: finiteMoneySchema.optional(),
  costoUnitario: finiteMoneySchema.optional(),
  stock: z.coerce.number().finite().min(-1000000).max(100000000).optional(),
  stockActual: z.coerce.number().finite().min(-1000000).max(100000000).optional(),
  taxRate: z.coerce.number().finite().min(0).max(50).optional()
}).passthrough().superRefine((data, ctx) => {
  if (!data.name && !data.nombre) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El nombre del producto es requerido.' });
  }
});

export const clientPayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  name: z.string().trim().max(200).optional(),
  razonSocial: z.string().trim().max(200).optional(),
  nombreComercial: z.string().trim().max(200).optional(),
  ruc: flexibleRucSchema(true).optional(),
  rucDni: flexibleRucSchema(true).optional(),
  cedula: flexibleRucSchema(true).optional(),
  email: z.string().trim().email('Correo del cliente inválido.').max(128).optional().or(z.literal('')),
  limiteCredito: finiteMoneySchema.optional(),
  saldoCxC: finiteMoneySchema.optional()
}).passthrough().superRefine((data, ctx) => {
  if (!data.name && !data.razonSocial && !data.nombreComercial) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El nombre o razón social del cliente es obligatorio.' });
  }
});

export const supplierPayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  name: z.string().trim().max(200).optional(),
  razonSocial: z.string().trim().max(200).optional(),
  ruc: flexibleRucSchema(false).optional(),
  rucDni: flexibleRucSchema(false).optional(),
  email: z.string().trim().email('Correo del proveedor inválido.').max(128).optional().or(z.literal('')),
  saldoCxP: finiteMoneySchema.optional()
}).passthrough().superRefine((data, ctx) => {
  if (!data.name && !data.razonSocial) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El nombre o razón social del proveedor es obligatorio.' });
  }
});

// ========================
// VENTAS / COMPRAS / GASTOS
// ========================
const lineItemSchema = z.object({
  quantity: z.coerce.number().finite().positive('La cantidad debe ser mayor a 0.').max(1_000_000).optional(),
  cantidad: z.coerce.number().finite().positive('La cantidad debe ser mayor a 0.').max(1_000_000).optional(),
  price: finiteMoneySchema.optional(),
  unitPrice: finiteMoneySchema.optional(),
  precio: finiteMoneySchema.optional(),
  cost: finiteMoneySchema.optional(),
  costo: finiteMoneySchema.optional(),
  discount: finiteMoneySchema.optional(),
  descuento: finiteMoneySchema.optional(),
  ivaRate: z.coerce.number().finite().min(0).max(50).optional()
}).passthrough();

export const salePayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  date: optionalIsoDateSchema,
  fecha: optionalIsoDateSchema,
  clientRuc: flexibleRucSchema(true).optional(),
  items: z.array(lineItemSchema).max(500).optional(),
  discount: finiteMoneySchema.optional(),
  descuento: finiteMoneySchema.optional(),
  subtotal: finiteMoneySchema.optional(),
  ivaRate: z.coerce.number().finite().min(0).max(50).optional(),
  retencionIrPct: z.coerce.number().finite().min(0).max(30).optional(),
  retencionImiPct: z.coerce.number().finite().min(0).max(10).optional()
}).passthrough().superRefine((data, ctx) => {
  if (!data.items?.length && data.subtotal === undefined && (data as any).total === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'La venta debe incluir ítems o importes válidos.' });
  }
});

export const purchasePayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  date: optionalIsoDateSchema,
  fecha: optionalIsoDateSchema,
  supplierRuc: flexibleRucSchema(false).optional(),
  items: z.array(lineItemSchema).max(500).optional(),
  discount: finiteMoneySchema.optional(),
  descuento: finiteMoneySchema.optional(),
  subtotal: finiteMoneySchema.optional(),
  ivaRate: z.coerce.number().finite().min(0).max(50).optional(),
  retencionIrPct: z.coerce.number().finite().min(0).max(30).optional(),
  retencionImiPct: z.coerce.number().finite().min(0).max(10).optional()
}).passthrough();

export const expensePayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  fecha: optionalIsoDateSchema,
  date: optionalIsoDateSchema,
  concepto: z.string().trim().min(2, 'El concepto del gasto es obligatorio.').max(300),
  categoria: z.string().trim().min(1, 'La categoría es obligatoria.').max(120).optional(),
  monto: positiveMoneySchema.optional(),
  subtotal: positiveMoneySchema.optional(),
  rucProveedor: flexibleRucSchema(false).optional(),
  ruc: flexibleRucSchema(false).optional(),
  tasaIva: z.coerce.number().finite().min(0).max(50).optional(),
  tasaRetencionIr: z.coerce.number().finite().min(0).max(35).optional(),
  tasaRetencionImi: z.coerce.number().finite().min(0).max(10).optional()
}).passthrough().superRefine((data, ctx) => {
  if (data.monto === undefined && data.subtotal === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Debe indicar el monto base del gasto mayor a 0.' });
  }
});

// ========================
// CONTABILIDAD: REGISTRO OPERATIVO SIMPLIFICADO (SIN CATÁLOGO CONTABLE)
// ========================
export const asientoLineSchema = z.object({
  codigoCuenta: z.string().trim().min(1, 'Código vacío.').max(64).optional(),
  nombreCuenta: z.string().trim().max(200).optional(),
  concepto: z.string().trim().max(300).optional(),
  debe: finiteMoneySchema.default(0),
  haber: finiteMoneySchema.default(0)
}).passthrough();

export const asientoPayloadSchema = z.object({
  id: z.union([z.string().trim().max(128), z.number()]).optional(),
  numeroAsiento: z.string().trim().max(64).optional(),
  glosa: z.string().trim().max(500).optional(),
  concepto: z.string().trim().max(500).optional(),
  modulo: z.string().trim().max(64).optional(),
  referenciaId: z.union([z.string().trim().max(128), z.number()]).nullable().optional(),
  fecha: optionalIsoDateSchema,
  monto: finiteMoneySchema.optional(),
  moneda: z.enum(['NIO', 'USD']).optional(),
  tipoCambio: z.coerce.number().finite().positive('Tipo de cambio debe ser mayor a 0.').max(1000).optional(),
  estado: z.string().trim().max(32).optional(),
  lineas: z.array(asientoLineSchema).max(500).optional(),
  documentoOrigen: z.any().optional()
}).passthrough().superRefine((data, ctx) => {
  const hasLines = Array.isArray(data.lineas) && data.lineas.length > 0;
  if (hasLines) {
    const totalDebe = Number(data.lineas!.reduce((acc, l) => acc + Number(l.debe || 0), 0).toFixed(2));
    const totalHaber = Number(data.lineas!.reduce((acc, l) => acc + Number(l.haber || 0), 0).toFixed(2));
    if (Math.abs(totalDebe - totalHaber) > 0.005 || totalDebe <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Importes desbalanceados: Total Debe (C$ ${totalDebe.toFixed(2)}) !== Total Haber (C$ ${totalHaber.toFixed(2)}).`
      });
    }
  }
});

// ========================
// CAJA, BANCOS, RETENCIONES, PERSONAL, TRIBUTOS
// ========================
export const retencionPayloadSchema = z.object({
  fecha: optionalIsoDateSchema,
  tipo: z.enum(['COMPRA', 'VENTA']).optional(),
  proveedorCliente: z.string().trim().min(1, 'El nombre del sujeto retenido es obligatorio.').max(200).optional(),
  rucCedula: flexibleRucSchema(false).optional(),
  ruc: flexibleRucSchema(false).optional(),
  baseImponible: positiveMoneySchema,
  porcentaje: z.coerce.number().finite().min(0, 'Porcentaje inválido.').max(35, 'El porcentaje máximo de retención es 35%.').optional(),
  tipoRetencion: z.string().trim().max(64).optional()
}).passthrough();

export const cajaAperturaPayloadSchema = z.object({
  cajaId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  montoInicial: finiteMoneySchema.optional(),
  turno: z.string().trim().min(1).max(64).optional(),
  notas: z.string().trim().max(500).optional(),
  cuentaOrigenCodigo: z.string().trim().max(64).optional()
}).passthrough();

export const cajaMovimientoPayloadSchema = z.object({
  cajaId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  tipo: z.enum(['INGRESO', 'EGRESO']),
  monto: positiveMoneySchema,
  concepto: z.string().trim().min(2, 'El concepto es requerido.').max(300),
  categoria: z.string().trim().max(120).optional(),
  comprobante: z.string().trim().max(120).optional(),
  fecha: optionalIsoDateSchema
}).passthrough();

export const cajaCierrePayloadSchema = z.object({
  cajaId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  efectivoRealContado: finiteMoneySchema,
  notas: z.string().trim().max(500).optional(),
  desgloseBilletes: z.record(z.string(), z.coerce.number().finite().min(0).max(100000)).optional()
}).passthrough();

export const bancoMovimientoPayloadSchema = z.object({
  cuentaBancariaId: z.union([z.string().trim().max(64), z.number().int().positive()]).optional(),
  codigoCuenta: z.string().trim().max(64).optional(),
  tipo: z.string().trim().min(2).max(40).optional(),
  monto: positiveMoneySchema,
  concepto: z.string().trim().min(2, 'El concepto del movimiento bancario es obligatorio.').max(300),
  referencia: z.string().trim().max(120).optional(),
  fecha: optionalIsoDateSchema
}).passthrough();

export const personalPayloadSchema = z.object({
  id: z.string().trim().max(128).optional(),
  nombres: z.string().trim().min(1, 'El nombre es obligatorio.').max(120).optional(),
  apellidos: z.string().trim().max(120).optional(),
  name: z.string().trim().max(200).optional(),
  dni: flexibleRucSchema(false).optional(),
  cedula: flexibleRucSchema(false).optional(),
  salarioBase: finiteMoneySchema.optional(),
  fechaIngreso: optionalIsoDateSchema,
  email: z.string().trim().email('Correo electrónico inválido.').max(128).optional().or(z.literal(''))
}).passthrough().superRefine((data, ctx) => {
  if (!data.nombres && !data.name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El nombre del colaborador es obligatorio.' });
  }
});

export const periodoActionPayloadSchema = z.object({
  periodo: periodoSchema,
  motivo: z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres.').max(400).optional(),
  notas: z.string().trim().max(400).optional()
}).passthrough();

export const tributoCalculoPayloadSchema = z.object({
  periodo: periodoSchema.optional(),
  perfilOverride: z.any().optional()
}).passthrough();

export const taxProfilePayloadSchema = z.object({
  ruc: flexibleRucSchema(false).optional(),
  razonSocial: z.string().trim().min(2).max(200).optional(),
  tasaIva: z.coerce.number().finite().min(0).max(30).optional(),
  tasaAnticipoPropioIr: z.coerce.number().finite().min(0).max(10).optional(),
  tasaImiMunicipal: z.coerce.number().finite().min(0).max(5).optional()
}).passthrough();

export const parametrosGeneralesPayloadSchema = z.object({
  ruc: flexibleRucSchema(false).optional(),
  monedaPrincipal: z.enum(['NIO', 'USD']).optional(),
  tipoCambio: z.coerce.number().finite().positive('Tipo de cambio inválido.').max(1000).optional(),
  ivaRate: z.coerce.number().finite().min(0).max(50).optional()
}).passthrough();

// ========================
// PUSH / FCM SCHEMAS
// ========================
export const pushAlertCategorySchema = z.enum(['facturas', 'stock']);

export const pushSubscribePayloadSchema = z.object({
  token: z
    .string({ message: 'El token de registro FCM es requerido.' })
    .trim()
    .min(20, 'Token de registro FCM inválido.')
    .max(4096, 'Token de registro FCM excede la longitud permitida.'),
  deviceLabel: z.string().trim().max(120).optional(),
  categories: z.array(pushAlertCategorySchema).min(1).max(2).optional()
});

export const pushUnsubscribePayloadSchema = z.object({
  token: z.string().trim().min(20).max(4096).optional()
});

export const pushPreferencesPayloadSchema = z.object({
  categories: z
    .array(pushAlertCategorySchema)
    .min(1, 'Seleccione al menos una categoría de alerta.')
    .max(2),
  token: z.string().trim().min(20).max(4096).optional()
});

export const pushTestPayloadSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  body: z.string().trim().min(2).max(280).optional(),
  category: pushAlertCategorySchema.optional(),
  targetTab: z
    .enum(['dashboard', 'cuentas_por_cobrar', 'cuentas_por_pagar', 'ventas', 'compras', 'inventario'])
    .optional()
});

/**
 * Helper unificado de validación Zod para rutas Express.
 */
export function validatePayload<T>(
  schema: z.ZodType<T>,
  payload: unknown
): { ok: true; data: T; error?: never; issues?: never } | { ok: false; data?: never; error: string; issues: string[] } {
  const result = schema.safeParse(payload);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  const issues = result.error.issues.map((i) => i.message);
  return {
    ok: false,
    error: issues[0] || 'Datos de entrada inválidos.',
    issues
  };
}
