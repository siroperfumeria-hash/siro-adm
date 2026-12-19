export type InvoiceTemplateStyle = 'clasico' | 'moderno' | 'minimalista' | 'ejecutivo';
export type InvoiceLogoSize = 'sm' | 'md' | 'lg';
export type InvoiceHeaderAlign = 'center' | 'left';

export interface InvoiceFormatConfig {
  nombreComercial: string;
  marcaSecundaria: string;
  eslogan: string;
  razonSocial: string;
  sucursal: string;
  ruc: string;
  telefono: string;
  whatsapp: string;
  email: string;
  direccion: string;
  sitioWeb: string;
  redesSociales: string;
  tituloFactura: string;
  tituloProforma: string;

  logoPrincipalUrl: string;
  logoSecundarioUrl: string;
  logoSize: InvoiceLogoSize;
  logoSizePx: number;
  headerAlign: InvoiceHeaderAlign;
  templateStyle: InvoiceTemplateStyle;
  accentColor: string;

  mostrarLogoPrincipal: boolean;
  mostrarLogoSecundario: boolean;
  mostrarMarcaSecundaria: boolean;
  mostrarRazonSocial: boolean;
  mostrarRuc: boolean;
  mostrarDireccion: boolean;
  mostrarEmail: boolean;
  mostrarSitioWeb: boolean;
  mostrarRedesSociales: boolean;
  mostrarRegimen: boolean;
  mostrarCodigoBarras: boolean;
  mostrarSiroClub: boolean;
  mostrarLeyendaLegal: boolean;

  mensajeGracias: string;
  piePersonalizado: string;
}

export const INVOICE_FORMAT_STORAGE_KEY = 'erp_invoice_format_config';
export const INVOICE_FORMAT_EVENT = 'erp_invoice_format_updated';
export const MIN_LOGO_SIZE_PX = 24;
export const MAX_LOGO_SIZE_PX = 120;

export function clampLogoSizePx(value: unknown, fallbackSize: InvoiceLogoSize = 'md'): number {
  const num = Number(value);
  if (Number.isFinite(num) && num > 0) {
    return Math.min(MAX_LOGO_SIZE_PX, Math.max(MIN_LOGO_SIZE_PX, Math.round(num)));
  }
  return fallbackSize === 'sm' ? 32 : fallbackSize === 'lg' ? 68 : 48;
}

export function getBaseCompanyDefaults(): InvoiceFormatConfig {
  const defaults: InvoiceFormatConfig = {
    nombreComercial: 'SIGMA COMERCIAL S.A.',
    marcaSecundaria: '',
    eslogan: '',
    razonSocial: 'SIGMA COMERCIAL S.A.',
    sucursal: '',
    ruc: 'J0310000000000',
    telefono: '+505 2222-3333',
    whatsapp: '',
    email: 'contacto@sigma.com.ni',
    direccion: 'Pista Jean Paul Genie, Managua, Nicaragua',
    sitioWeb: 'https://sigma.com.ni',
    redesSociales: '',
    tituloFactura: 'FACTURA COMERCIAL',
    tituloProforma: 'PROFORMA / COTIZACIÓN',

    logoPrincipalUrl: '',
    logoSecundarioUrl: '',
    logoSize: 'md',
    logoSizePx: 48,
    headerAlign: 'center',
    templateStyle: 'clasico',
    accentColor: '#0f172a',

    mostrarLogoPrincipal: true,
    mostrarLogoSecundario: true,
    mostrarMarcaSecundaria: true,
    mostrarRazonSocial: false,
    mostrarRuc: true,
    mostrarDireccion: true,
    mostrarEmail: true,
    mostrarSitioWeb: true,
    mostrarRedesSociales: true,
    mostrarRegimen: true,
    mostrarCodigoBarras: true,
    mostrarSiroClub: true,
    mostrarLeyendaLegal: true,

    mensajeGracias: '¡Gracias por su preferencia!',
    piePersonalizado: '',
  };

  if (typeof localStorage === 'undefined') return defaults;

  try {
    const raw =
      localStorage.getItem('erp_parametros_generales') ||
      localStorage.getItem('erp_parametros_empresa');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    return {
      ...defaults,
      nombreComercial: String(parsed.nombreComercial || parsed.razonSocial || defaults.nombreComercial).trim(),
      razonSocial: String(parsed.razonSocial || parsed.nombreComercial || defaults.razonSocial).trim(),
      ruc: String(parsed.ruc || defaults.ruc).trim(),
      direccion: String(parsed.direccion || defaults.direccion).trim(),
      telefono: String(parsed.telefono || defaults.telefono).trim(),
      email: String(parsed.email || defaults.email).trim(),
      sitioWeb: String(parsed.sitioWeb || '').trim(),
      redesSociales: String(parsed.redesSociales || '').trim(),
      logoPrincipalUrl: String(parsed.logoUrl || '').trim(),
      mensajeGracias: String(parsed.facturacionDgiConfig?.leyendaLegal || defaults.mensajeGracias).trim() || defaults.mensajeGracias,
    };
  } catch {
    return defaults;
  }
}

export function getInvoiceFormatConfig(): InvoiceFormatConfig {
  const base = getBaseCompanyDefaults();
  if (typeof localStorage === 'undefined') return base;

  try {
    const raw = localStorage.getItem(INVOICE_FORMAT_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;

    const validTemplate: InvoiceTemplateStyle = ['clasico', 'moderno', 'minimalista', 'ejecutivo'].includes(parsed.templateStyle)
      ? parsed.templateStyle
      : base.templateStyle;
    const validSize: InvoiceLogoSize = ['sm', 'md', 'lg'].includes(parsed.logoSize)
      ? parsed.logoSize
      : base.logoSize;
    const resolvedPx = clampLogoSizePx(parsed.logoSizePx, validSize);
    const derivedSize: InvoiceLogoSize = resolvedPx < 40 ? 'sm' : resolvedPx > 60 ? 'lg' : 'md';
    const validAlign: InvoiceHeaderAlign = ['center', 'left'].includes(parsed.headerAlign)
      ? parsed.headerAlign
      : base.headerAlign;

    return {
      ...base,
      ...parsed,
      templateStyle: validTemplate,
      logoSize: derivedSize,
      logoSizePx: resolvedPx,
      headerAlign: validAlign,
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(parsed.accentColor || ''))
        ? String(parsed.accentColor)
        : base.accentColor,
      nombreComercial: String(parsed.nombreComercial ?? base.nombreComercial).trim() || base.nombreComercial,
      razonSocial: String(parsed.razonSocial ?? base.razonSocial).trim(),
      marcaSecundaria: String(parsed.marcaSecundaria ?? '').trim(),
      eslogan: String(parsed.eslogan ?? '').trim(),
      sucursal: String(parsed.sucursal ?? '').trim(),
      ruc: String(parsed.ruc ?? base.ruc).trim(),
      telefono: String(parsed.telefono ?? base.telefono).trim(),
      whatsapp: String(parsed.whatsapp ?? '').trim(),
      email: String(parsed.email ?? base.email).trim(),
      direccion: String(parsed.direccion ?? base.direccion).trim(),
      sitioWeb: String(parsed.sitioWeb ?? base.sitioWeb).trim(),
      redesSociales: String(parsed.redesSociales ?? base.redesSociales).trim(),
      tituloFactura: String(parsed.tituloFactura ?? base.tituloFactura).trim() || base.tituloFactura,
      tituloProforma: String(parsed.tituloProforma ?? base.tituloProforma).trim() || base.tituloProforma,
      logoPrincipalUrl: String(parsed.logoPrincipalUrl ?? base.logoPrincipalUrl).trim(),
      logoSecundarioUrl: String(parsed.logoSecundarioUrl ?? '').trim(),
      mensajeGracias: String(parsed.mensajeGracias ?? base.mensajeGracias).trim() || base.mensajeGracias,
      piePersonalizado: String(parsed.piePersonalizado ?? '').trim(),
      mostrarLogoPrincipal: parsed.mostrarLogoPrincipal !== false,
      mostrarLogoSecundario: parsed.mostrarLogoSecundario !== false,
      mostrarMarcaSecundaria: parsed.mostrarMarcaSecundaria !== false,
      mostrarRazonSocial: Boolean(parsed.mostrarRazonSocial),
      mostrarRuc: parsed.mostrarRuc !== false,
      mostrarDireccion: parsed.mostrarDireccion !== false,
      mostrarEmail: parsed.mostrarEmail !== false,
      mostrarSitioWeb: parsed.mostrarSitioWeb !== false,
      mostrarRedesSociales: parsed.mostrarRedesSociales !== false,
      mostrarRegimen: parsed.mostrarRegimen !== false,
      mostrarCodigoBarras: parsed.mostrarCodigoBarras !== false,
      mostrarSiroClub: parsed.mostrarSiroClub !== false,
      mostrarLeyendaLegal: parsed.mostrarLeyendaLegal !== false,
    };
  } catch {
    return base;
  }
}

export function saveInvoiceFormatConfig(config: InvoiceFormatConfig): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(INVOICE_FORMAT_STORAGE_KEY, JSON.stringify(config));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(INVOICE_FORMAT_EVENT));
  }
}

export function resetInvoiceFormatConfig(): InvoiceFormatConfig {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(INVOICE_FORMAT_STORAGE_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(INVOICE_FORMAT_EVENT));
    }
  }
  return getBaseCompanyDefaults();
}
