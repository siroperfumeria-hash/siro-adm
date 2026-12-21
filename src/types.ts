export type ProductTaxType = 'iva_15' | 'sin_iva' | 'exento';

export interface UnitOfMeasure {
  id: string;
  code: string;
  name: string;
  abbreviation?: string;
}

export interface ProductBrand {
  id: string;
  name: string;
  description?: string;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  price: number;
  wholesalePrice?: number;
  creditPrice?: number;
  cost: number;
  stock: number;
  minStock: number;
  unit?: string;
  brand?: string;
  category: string;
  subcategory?: string;
  description?: string;
  taxRate?: number;
  taxType?: ProductTaxType;
  bodega?: string;
  ubicacionBodega?: string;
  stockPorBodega?: Record<string, number>;
  // SIRO ADMIN - Perfumería y Catálogo Digital
  collection?: string;
  collections?: string[];
  collectionIds?: string[];
  gender?: 'Unisex' | 'Femenino' | 'Masculino' | string;
  olfactoryFamily?: string;
  topNotes?: string;
  heartNotes?: string;
  baseNotes?: string;
  mainAccords?: string[];
  recommendedSeason?: string[];
  usageOccasion?: string[];
  concentration?: string;
  size?: string;
  sizeMl?: number;
  mainImage?: string;
  galleryImages?: string[];
  categories?: string[];
  tags?: string[];
  catalogStatus?: 'borrador' | 'publicado' | 'archivado' | string;
  productStatus?: 'Activo' | 'Borrador' | 'Archivado' | 'Agotado' | 'activo' | 'borrador' | 'archivado' | 'agotado' | string;
  customAttributes?: Record<string, any>;
  archivedAt?: string;
  updatedAt?: string;
}

export interface Client {
  id: string;
  code?: string;
  name: string;
  nombreComercial?: string;
  razonSocial?: string;
  ruc: string;
  cedula?: string;
  phone: string;
  email: string;
  address: string;
  tipoCuenta?: 'Contado' | 'Crédito';
  tipoCliente?: string;
  persona?: string;
  sexo?: string;
  fechaIngreso?: string;
  pais?: string;
  ciudad?: string;
  fotoUrl?: string;
  url?: string;
  estado?: string;
  porcentajeDescuento?: number;
  limiteCredito?: number;
  porcentajeInteres?: number;
  aplicarLimiteCredito?: boolean;
  tipoCredito?: string;
  notas?: string;
  saldoCxC?: number;
}

export interface Supplier {
  id: string;
  code?: string;
  name: string;
  nombreComercial?: string;
  razonSocial?: string;
  ruc: string;
  cedula?: string;
  phone: string;
  email: string;
  address: string;
  contactName?: string;
  tipoCuenta?: 'Contado' | 'Crédito';
  tipoProveedor?: 'Proveedor' | 'Acreedor Diverso';
  tipoCategoria?: 'Nacional' | 'Extranjero';
  persona?: 'Natural' | 'Jurídica';
  fechaIngreso?: string;
  pais?: string;
  ciudad?: string;
  banco?: string;
  cuentaBancaria?: string;
  tipoCuentaBancaria?: string;
  monedaCuenta?: string;
  saldoCxP?: number;
  limiteCredito?: number;
  diasCredito?: number;
  porcentajeDescuento?: number;
  porcentajeInteres?: number;
  aplicarLimiteCredito?: boolean;
  fotoUrl?: string;
  url?: string;
  estado?: string;
  notas?: string;
  /** Categoría fiscal DGI del proveedor para control de retención en la fuente (Ley 822 / Ley 987) */
  categoriaFiscal?: 'DEMAS' | 'PRICO' | 'GRACO' | 'CUOTA_FIJA';
  /** Número oficial de Constancia de No Retención DGI vigente (aplica solo a GRACO) */
  constanciaNoRetencionNumero?: string;
  /** Fecha de vencimiento YYYY-MM-DD de la Constancia de No Retención DGI */
  constanciaNoRetencionVencimiento?: string;
}

export interface CartItem {
  id: string;
  product: Product;
  quantity: number;
  discountPercent: number;
  customPrice?: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
}

export type MetodoCosteoInventario = 'PROMEDIO_PONDERADO' | 'PEPS' | 'ULTIMO_COSTO';

export interface AutorizacionStockNegativo {
  autorizadoPor: string;
  motivo: string;
  fecha: string;
  supervisorRol?: string;
  tokenAutorizacion?: string;
}

export interface PoliticaCosteoEmpresa {
  metodo: MetodoCosteoInventario;
  permitirStockNegativo: boolean;
  cuentaInventarioPredeterminada: string;
  cuentaCostoVentasPredeterminada: string;
  cuentaMermasPredeterminada: string;
  cuentaFaltantesPredeterminada: string;
  cuentaSobrantesPredeterminada: string;
  baseLegalNicaragua: string;
}

export interface CapaInventarioPEPS {
  id: string;
  movimientoId: string;
  productId: string;
  bodegaId: string;
  fecha: string;
  cantidadOriginal: number;
  cantidadDisponible: number;
  costoUnitario: number;
}

export interface ConciliacionInventarioMayor {
  fechaCorte: string;
  bodegaId?: string;
  totalProductos: number;
  unidadesFisicasTotales: number;
  valorInventarioKardex: number;
  saldoContableMayor: number;
  diferenciaDescuadre: number;
  cuentaContableCodigo: string;
  cuentaContableNombre: string;
  estadoConciliacion: 'CUADRADO' | 'DESCUADRADO';
  detallesPorProducto: {
    productoId: string;
    codigo: string;
    nombre: string;
    bodega: string;
    stockKardex: number;
    costoUnitarioPromedio: number;
    valorTotalKardex: number;
  }[];
}

export interface InvoiceItem {
  productId: string;
  code: string;
  name: string;
  unit?: string;
  quantity: number;
  price: number;
  taxRate?: number;
  discountPercent?: number;
  subtotal: number;
  cost?: number;
  costoUnitarioCongelado?: number;
  costoTotalCongelado?: number;
  costoCongelado?: boolean;
  metodoCosteoAplicado?: MetodoCosteoInventario;
  bodegaId?: string;
  bodegaNombre?: string;
  isExempt?: boolean;
  taxType?: ProductTaxType;
  stock?: number;
}

export interface PaymentHistoryItem {
  id: string;
  date: string;
  amount: number;
  type?: 'abono' | 'nota_credito' | 'nota_debito';
  paymentMethod: string;
  reference?: string;
  receiptNumber?: string;
  bankReference?: string;
  notes?: string;
  origenFondos?: 'CAJA' | 'BANCO';
  bankAccountCodigo?: string;
  bankAccountName?: string;
  commissionAmount?: number;
  comisionMonto?: number;
  retencion1Monto?: number;
  retencion2Monto?: number;
  retencionComprobante?: string;
  retencionFechaConstancia?: string;
  retencionClienteRuc?: string;
}

export interface Invoice {
  id: string;
  number: string;
  date: string;
  client: Client;
  items: InvoiceItem[];
  subtotal: number;
  taxTotal: number;
  discountTotal?: number;
  total: number;
  paymentMethod: string;
  paymentReference?: string;
  cashAmount?: number;
  bankAmount?: number;
  cardAmount?: number;
  globalDiscountType?: 'percent' | 'amount';
  globalDiscountValue?: number;
  globalDiscountAmount?: number;
  amountPaid?: number;
  changeAmount?: number;
  sellerName?: string;
  notes?: string;
  status?: 'completada' | 'reembolsada' | 'temporal' | 'anulada';
  paymentTerm?: 'Contado' | 'Crédito';
  paymentStatus?: string;
  isExempt?: boolean;
  exchangeRate?: number;
  deliveryPhone?: string;
  deliveryAddress?: string;
  deliveryNotes?: string;
  documentType?: 'factura' | 'proforma';
  expirationDate?: string;
  payments?: PaymentHistoryItem[];
  paidUSD?: number;
  paidNIO?: number;
  exchangeRateUsed?: number;
  asientoId?: number | string;
  numeroAsiento?: string;
  applyRetencion1?: boolean;
  applyRetencion2?: boolean;
  retencion1Monto?: number;
  retencion2Monto?: number;
  totalRetenciones?: number;
  retencionComprobante?: string;
  retencionFechaConstancia?: string;
  retencionClienteRuc?: string;
  netoACobrar?: number;
  bankAccountCodigo?: string;
  bankAccountName?: string;
  creditDays?: number;
  ventasGravadas?: number;
  ventasExentas?: number;
  ventasExportacion?: number;
  costoTotalVenta?: number;
  costoCongelado?: boolean;
  bodegaId?: string;
  bodegaNombre?: string;
  metodoCosteo?: MetodoCosteoInventario;
  autorizacionStockNegativo?: AutorizacionStockNegativo;
  accountingStatus?: 'CONTABILIZADO' | 'PENDIENTE_CONTABILIZAR' | 'ERROR_CONTABILIZACION';
  accountingError?: string;
  siroClubCode?: string;
  siroClubDiscountAmount?: number;
  siroClubPrizeName?: string;
  siroClubIssuedCode?: string;
  siroClubIssuedExpiresAt?: string;
  siroClubIssuedChannel?: string;
}

export interface CreditDebitNoteItem {
  id: string;
  productId?: string;
  code?: string;
  name: string;
  description?: string;
  quantity: number;
  price: number;
  subtotal: number;
  cost?: number;
  costPrice?: number;
  costoUnitarioCongelado?: number;
  costoTotalCongelado?: number;
  bodegaId?: string;
  bodegaNombre?: string;
  unitPrice?: number;
  tax?: number;
  total?: number;
}

export interface CreditDebitNote {
  id: string;
  number: string; // e.g. "NC-000001" or "ND-000001"
  type: 'credito' | 'debito';
  date: string;
  invoiceId: string;
  invoiceNumber: string;
  client: Client;
  reason: string;
  items?: CreditDebitNoteItem[];
  subtotal: number;
  taxTotal: number;
  total: number;
  restockInventory?: boolean;
  status: 'activa' | 'anulada';
  sellerName?: string;
  notes?: string;
  refundMethod?: string;
  metodoReembolso?: string;
  origenFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
  cuentaReembolsoCodigo?: string;
  /** Concepto de Nota de Débito para direccionar ingreso contable (4101-04 vs 4201-01) */
  tipoCargo?: 'AJUSTE_PRECIO_FLETE' | 'INTERES_MORATORIO';
  asientoId?: number | string;
  numeroAsiento?: string;
  accountingStatus?: 'CONTABILIZADO' | 'PENDIENTE_CONTABILIZAR' | 'ERROR_CONTABILIZACION';
  accountingError?: string;
}

export interface GastoCompraDetalle {
  id: string;
  concepto: string;
  monto: number;
}

export interface PurchaseGastosCompra {
  total: number;
  detalle: GastoCompraDetalle[];
  metodoProrrateo: 'VALOR' | 'UNIDADES';
  formaPago: 'POR_PAGAR' | 'CAJA' | 'BANCO' | 'MISMA_FACTURA';
  cuentaPagoCodigo?: string;
  cuentaPagoNombre?: string;
  capitalizarEnInventario?: boolean;
}

export interface PurchaseItem {
  productId: string;
  code: string;
  name: string;
  unit?: string;
  quantity: number;
  cost: number;
  taxRate?: number;
  taxType?: ProductTaxType;
  subtotal: number;
  // Costeo puesto en bodega y asignación de precio de venta
  gastoAsignadoLinea?: number;
  gastoAsignadoUnitario?: number;
  costoPuestoBodega?: number;
  utilidadPorcentaje?: number;
  modoUtilidad?: 'SOBRE_COSTO' | 'MARGEN_VENTA';
  aplicaImpuestoVenta?: boolean;
  tasaImpuestoVenta?: number;
  precioVentaBase?: number;
  precioVentaFinal?: number;
  precioActualizadoEnCatalogo?: boolean;
}

export interface Purchase {
  id: string;
  number: string;
  date: string;
  supplier: Supplier;
  items: PurchaseItem[];
  subtotal: number;
  taxTotal: number;
  total: number;
  gastosCompra?: PurchaseGastosCompra;
  costoTotalBodega?: number;
  paymentTerm?: 'Contado' | 'Crédito';
  paymentStatus: 'pagado' | 'pendiente' | 'por_pagar';
  paymentMethod: string;
  origenFondos?: 'CAJA' | 'BANCO';
  notes?: string;
  payments?: PaymentHistoryItem[];
  expirationDate?: string;
  asientoId?: number | string;
  numeroAsiento?: string;
  orderNumber?: string;
  linkedOrderId?: string;
  invoiceSeries?: string;
  sucursal?: string;
  bodega?: string;
  receptionDate?: string;
  receiverName?: string;
  remisionNumber?: string;
  creditDays?: number;
  paymentReference?: string;
  discountTotal?: number;
  // Retenciones fiscales (1% Alcaldía / IMI y 2% IR en la fuente)
  applyRetencion1?: boolean;
  applyRetencion2?: boolean;
  retencion1Monto?: number;
  retencion2Monto?: number;
  tipoRetencionDgi?: 'BIENES_SERVICIOS_2' | 'BIENES_PRIMARIOS_3' | 'HONORARIOS_10' | 'ARRENDAMIENTO_12' | 'NO_RESIDENTES' | 'EXENTO';
  alicuotaRetencionIr?: number;
  totalRetenciones?: number;
  retencionComprobante?: string;
  netoAPagar?: number;
  bankAccountCodigo?: string;
  bankAccountName?: string;
  accountingStatus?: 'CONTABILIZADO' | 'PENDIENTE_CONTABILIZAR' | 'ERROR_CONTABILIZACION';
  accountingError?: string;
  status?: 'activa' | 'anulada';
  anuladaEn?: string;
  anuladaPor?: string;
  motivoAnulacion?: string;
}

export interface RetencionFiscal {
  id: string;
  comprobanteNumero: string;
  fecha: string;
  tipoRetencion?: 'EMITIDA_A_PROVEEDOR' | 'SUFRIDA_POR_CLIENTE';
  compraId?: string;
  compraNumero?: string;
  proveedorId?: string;
  proveedorNombre?: string;
  proveedorRuc?: string;
  clienteId?: string;
  clienteNombre?: string;
  clienteRuc?: string;
  ventaId?: string;
  facturaId?: string;
  ventaNumero?: string;
  subtotalBase: number;
  aplica1Porciento: boolean;
  monto1Porciento: number; // Alcaldía / IMI 1%
  aplica2Porciento: boolean;
  monto2Porciento: number; // IR en la fuente 2%
  montoPrimarios3Porciento?: number; // IR Bienes Primarios / Agropecuarios 3% (Art. 44 RLCT)
  montoHonorarios10Porciento?: number; // IR Servicios Profesionales 10%
  montoNoResidentes?: number; // IR No Residentes
  gastoId?: string | number;
  alicuotaIr?: number; // 0.02, 0.03, 0.10, etc.
  alicuotaImi?: number; // 0.01
  totalRetenido: number;
  periodo: string; // YYYY-MM
  estado: 'aplicada' | 'anulada';
  notas?: string;
}

export type PurchaseOrderStatus = 
  | 'borrador' 
  | 'solicitada' 
  | 'aprobada' 
  | 'recibida';

export interface PurchaseOrderItem {
  productId: string;
  code: string;
  name: string;
  quantity: number;
  cost: number;
  taxRate?: number;
  subtotal: number;
  receivedQuantity?: number;
}

export interface PurchaseOrder {
  id: string;
  orderNumber: string;
  date: string;
  expectedDeliveryDate?: string;
  supplier: Supplier;
  items: PurchaseOrderItem[];
  subtotal: number;
  taxTotal: number;
  total: number;
  status: PurchaseOrderStatus;
  paymentType?: 'Contado' | 'Crédito';
  paymentTerm?: string;
  creditDays?: number;
  sucursal?: string;
  bodega?: string;
  deliveryAddress?: string;
  buyerName?: string;
  notes?: string;
  linkedPurchaseId?: string;
  convertedAt?: string;
}

export interface Category {
  id: string;
  name: string;
}

// ------------------------------------------
// 15 ERP MODULE EXTENDED TYPES
// ------------------------------------------

export type CuentaTipo =
  | 'ACTIVO'
  | 'PASIVO'
  | 'PATRIMONIO'
  | 'INGRESO'
  | 'GASTO'
  | 'COSTO'
  | 'TRANSITORIA'
  | 'ORDEN';

export type CuentaNaturaleza = 'DEUDORA' | 'ACREEDORA' | 'MIXTA';

export interface CuentaContable {
  id: number | string;
  codigo: string;
  nombre: string;
  tipo: CuentaTipo;
  naturaleza: CuentaNaturaleza;
  nivel: number;
  nivelLabel?: string;
  tipoCuentaCodigo?: number;
  esCuentaPadre: boolean;
  saldoDebe: string | number;
  saldoHaber: string | number;
  aceptaDatos?: boolean;
  usaCentroCostos?: boolean;
  usaRelacionados?: boolean;
  moneda?: 'NIO' | 'USD';
  mantenimientoValor?: boolean;
  esCuentaBancaria?: boolean;
  nombreBanco?: string;
  referenciaNiif?: string;
  descripcion?: string;
  activa?: boolean;
}

export interface LineaAsiento {
  id?: number | string;
  asientoId?: number | string;
  cuentaId?: number | string;
  codigoCuenta: string;
  nombreCuenta: string;
  concepto?: string;
  debe: string | number;
  haber: string | number;
  moneda?: 'NIO' | 'USD';
  tipoCambio?: number;
  montoOriginal?: number;
  terceroId?: string;
  terceroTipo?: 'CLIENTE' | 'PROVEEDOR' | 'EMPLEADO' | 'OTRO';
  terceroNombre?: string;
  terceroRuc?: string;
  centroCostoId?: string;
  centroCostoNombre?: string;
}

export interface AsientoContable {
  id: number | string;
  numeroAsiento: string;
  fecha: string;
  glosa: string;
  modulo: string;
  referenciaId?: string;
  estado: string;
  creadoPor: string;
  totalDebe: string | number;
  totalHaber: string | number;
  lineas?: LineaAsiento[];
  moneda?: 'NIO' | 'USD';
  tipoCambio?: number;
  prevHash?: string;
  hash?: string;
  motivoAnulacion?: string;
  fechaAnulacion?: string;
  anuladoPor?: string;
  asientoReversionId?: number | string;
  asientoReversionNumero?: string;
  esReversion?: boolean;
  asientoOrigenId?: number | string;
  asientoOrigenNumero?: string;
}

export interface PeriodoSnapshotCierre {
  fechaCalculo: string;
  ventasTotales: number;
  costoMercaderiaVendida: number;
  gastosNegocio: number;
  gananciaNetaReal: number;
  dineroDisponible: number;
  valorInventario: number;
  cuentasPorCobrar: number;
  cuentasPorPagar: number;
  valorRealNegocio: number;
  totalMovimientos: number;
}

export interface PeriodoContable {
  id?: string;
  periodo: string; // YYYY-MM
  mes?: number;
  anio?: number;
  estado: 'ABIERTO' | 'CERRADO';
  fechaCierre?: string;
  cerradoPor?: string;
  notas?: string;
  reabiertoPor?: string;
  motivoReapertura?: string;
  snapshotCierre?: PeriodoSnapshotCierre;
}

export interface LogAuditoriaContable {
  id: string;
  fecha: string;
  usuario: string;
  rol?: string;
  accion: string;
  modulo?: string;
  entidad?: string;
  registroId?: string;
  descripcion?: string;
  detalle?: string;
  estadoAnterior?: string;
  estadoNuevo?: string;
  datosPrevios?: any;
  datosNuevos?: any;
}

export interface CentroCosto {
  id: string;
  codigo: string;
  nombre: string;
  departamento?: string;
  responsable?: string;
  presupuestoMensual?: number;
  presupuestoAnual?: number;
  descripcion?: string;
  color?: string;
  estado: 'Activo' | 'Inactivo';
  createdAt?: string;
}

export interface CategoriaGasto {
  id: string;
  codigo: string;
  nombre: string;
  tipoGasto: 'Operativo' | 'Administrativo' | 'Ventas' | 'Financiero';
  cuentaContable?: string;
  presupuestoMensual?: number;
  subcategorias?: string[];
  descripcion?: string;
  color?: string;
  estado: 'Activa' | 'Inactiva';
  createdAt?: string;
}

export interface TipoDocumentoGasto {
  id: string;
  codigo: string;
  nombre: string;
  prefijo?: string;
  requiereNumero: boolean;
  aplicaIva: boolean;
  aplicaRetencion: boolean;
  descripcion?: string;
  estado: 'Activo' | 'Inactivo';
  createdAt?: string;
}

export interface GastoPago {
  id: string;
  fecha: string;
  monto: number;
  metodoPago: string;
  cajaBanco?: string;
  origenFondos: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
  referencia?: string;
  notas?: string;
  asientoId?: number | string;
  creadoEn?: string;
}

export interface Gasto {
  id: number | string;
  codigo: string;
  categoria: string;
  categoriaId?: string;
  subcategoria?: string;
  concepto: string;
  centroCostoId?: string;
  centroCostoNombre?: string;
  monto: string | number;
  subtotal?: string | number;
  iva?: string | number;
  igv?: string | number;
  retencion?: string | number;
  retencionImi?: string | number;
  tipoRetencionDgi?: 'BIENES_SERVICIOS_2' | 'BIENES_PRIMARIOS_3' | 'HONORARIOS_10' | 'ARRENDAMIENTO_12' | 'NO_RESIDENTES' | 'EXENTO';
  alicuotaRetencionIr?: number;
  total: string | number;
  montoPagado?: number;
  saldoPendiente?: number;
  pagos?: GastoPago[];
  proveedor?: string;
  proveedorRuc?: string;
  comprobante?: string;
  tipoComprobante?: string;
  numeroComprobante?: string;
  fecha: string;
  fechaVencimiento?: string;
  fechaPago?: string;
  metodoPago: string;
  cajaBanco?: string;
  origenFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
  referenciaPago?: string;
  estado: string;
  tipoGasto?: string;
  cuentaContable?: string;
  cuentaContableCodigo?: string;
  creadoPor?: string;
  notas?: string;
  asientoId?: number | string;
  reversionAsientoId?: number | string;
  numeroAsiento?: string;
  motivoAnulacion?: string;
  fechaAnulacion?: string;
  anuladoPor?: string;
  moneda?: string;
  ivaAcreditable?: boolean;
  ivaRecuperable?: boolean;
  accountingStatus?: 'CONTABILIZADO' | 'PENDIENTE_CONTABILIZAR' | 'ERROR_CONTABILIZACION';
  accountingError?: string;
}

export type FrecuenciaGastoFijo =
  | 'MENSUAL'
  | 'QUINCENAL'
  | 'SEMANAL'
  | 'BIMESTRAL'
  | 'TRIMESTRAL'
  | 'ANUAL';

export interface GastoFijo {
  id: string;
  codigo: string;
  nombre: string;
  categoriaId?: string;
  categoriaNombre: string;
  centroCostoId?: string;
  centroCostoNombre?: string;
  proveedor?: string;
  proveedorRuc?: string;
  monto: number;
  frecuencia: FrecuenciaGastoFijo;
  diaVencimiento: number;
  fechaInicio?: string;
  metodoPagoPreferido?: string;
  estado: 'Activo' | 'Inactivo';
  notas?: string;
  actualizadoPor?: string;
  updatedAt?: string;
}

export interface Departamento {
  id: string | number;
  codigo: string;
  nombre: string;
  responsable?: string;
  descripcion?: string;
  presupuestoAnual?: number;
  estado: 'Activo' | 'Inactivo';
}

export interface Puesto {
  id: string | number;
  codigo: string;
  titulo: string;
  departamento: string;
  departamentoId?: string;
  salarioMin: number;
  salarioMax: number;
  nivelRequerido?: 'Junior' | 'Semi-Senior' | 'Senior' | 'Jefatura' | 'Gerencial';
  descripcion?: string;
  estado: 'Activo' | 'Inactivo';
}

export interface Empleado {
  id: number | string;
  codigoEmpleado?: string;
  dni: string;
  nombres: string;
  apellidos: string;
  cargo: string;
  departamento: string;
  departamentoId?: string;
  puestoId?: string;
  salarioBase: string | number;
  periodoPago?: 'Semanal' | 'Quincenal' | 'Mensual' | 'Por Producción' | string;
  fechaIngreso: string;
  fechaNacimiento?: string;
  estado: string; // 'Activo' | 'Inactivo' | 'En Prueba' | 'Licencia'
  ctaBancaria?: string;
  banco?: string;
  tipoCuenta?: string;
  metodoPago?: string;
  telefono?: string;
  email?: string;
  direccion?: string;
  tipoContrato?: 'Indefinido' | 'Temporal' | 'Prácticas' | 'Servicios Profesionales';
  contactoEmergencia?: string;
  telefonoEmergencia?: string;
}

export interface DetallePlanilla {
  id?: number | string;
  planillaId?: number | string;
  empleadoId: number | string;
  empleadoNombre: string;
  cargo?: string;
  departamento?: string;
  cedula?: string;
  numeroInss?: string;
  salarioBase: string | number;
  bonificaciones?: string | number;
  horasExtras?: string | number;
  montoHorasExtras?: string | number;
  totalDevengado?: string | number;
  inssLaboral?: string | number;
  inssPatronal?: string | number;
  inatec?: string | number;
  impuestoRenta?: string | number;
  otrasDeducciones?: string | number;
  totalDeducciones?: string | number;
  provAguinaldo?: string | number;
  provVacaciones?: string | number;
  provIndemnizacion?: string | number;
  neto: string | number;
}

export interface Planilla {
  id: number | string;
  periodo: string;
  tipoPeriodo?: 'MENSUAL' | 'QUINCENAL' | 'QUINCENA_1' | 'QUINCENA_2' | 'SEMANAL' | 'SEMANA_1' | 'SEMANA_2' | 'SEMANA_3' | 'SEMANA_4' | string;
  fechaProceso: string;
  totalRemuneraciones: string | number;
  totalBruto?: string | number;
  totalInssLaboral?: string | number;
  totalInssPatronal?: string | number;
  totalInatec?: string | number;
  totalRetencionIR?: string | number;
  retencionIR?: number;
  irLaboral?: number;
  totalOtrasDeducciones?: string | number;
  totalDeducciones: string | number;
  totalAportes: string | number;
  totalProvisiones?: string | number;
  netoPagar: string | number;
  estado: string;
  origenFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
  asientoId?: number | string;
  contabilizado?: boolean;
  detalles?: DetallePlanilla[];
}

export interface RegistroAsistencia {
  id: string;
  empleadoId: string | number;
  empleadoNombre: string;
  fecha: string;
  horaEntrada?: string;
  horaSalida?: string;
  estado: 'Presente' | 'Tardanza' | 'Falta' | 'Licencia' | 'Permiso';
  horasExtras?: number;
  minutosTardanza?: number;
  observacion?: string;
}

export interface Liquidacion {
  id: string;
  empleadoId: string | number;
  empleadoNombre: string;
  cargo?: string;
  departamento?: string;
  fechaIngreso: string;
  fechaSalida: string;
  motivoSalida: 'Renuncia Voluntaria' | 'Despido Injustificado' | 'Fin de Contrato' | 'Mutuo Acuerdo' | 'Jubilación';
  salarioMensual: number;
  tiempoServicioDias: number;
  indemnizacion: number;
  vacacionesTruncas: number;
  diasVacacionesPendientes: number;
  aguinaldoTrunco: number;
  salarioPendiente: number;
  baseGravableLiquidacion?: number;
  inssRetenido?: number;
  irRetenido?: number;
  montoTotal: number;
  deducciones: number;
  montoNeto: number;
  fechaCalculo: string;
  estado: 'Borrador' | 'Aprobado' | 'Pagado';
  origenFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
}

export interface SolicitudVacaciones {
  id: string;
  empleadoId: string | number;
  empleadoNombre: string;
  diasSolicitados: number;
  fechaInicio: string;
  fechaFin: string;
  fechaRetorno: string;
  estado: 'Pendiente' | 'Aprobado' | 'Rechazado' | 'Gozado';
  observacion?: string;
  fechaSolicitud: string;
}

export interface CalculoAguinaldo {
  id: string;
  periodoAnio: string; // ej: "2026"
  empleadoId: string | number;
  empleadoNombre: string;
  fechaIngreso: string;
  mesesTrabajados: number;
  salarioPromedio: number;
  montoAguinaldo: number;
  estado: 'Calculado' | 'Pagado';
  fechaPago?: string;
  origenFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
}

export interface CuentaPorCobrar {
  id: number;
  ventaId?: number;
  clienteId?: number;
  clienteNombre: string;
  fechaEmision: string;
  fechaVencimiento: string;
  montoTotal: string | number;
  montoPagado: string | number;
  saldoPendiente: string | number;
  estado: string;
}

export interface CuentaPorPagar {
  id: number;
  compraId?: number;
  proveedorId?: number;
  proveedorNombre: string;
  fechaEmision: string;
  fechaVencimiento: string;
  montoTotal: string | number;
  montoPagado: string | number;
  saldoPendiente: string | number;
  estado: string;
}

export interface Caja {
  id: number;
  codigo: string;
  nombre: string;
  cajero: string;
  saldoInicial: string | number;
  saldoActual: string | number;
  estado: string;
}

export interface MovimientoCaja {
  id: number;
  cajaId: number;
  tipo: 'INGRESO' | 'EGRESO';
  monto: string | number;
  concepto: string;
  moduloOrigen: string;
  fecha: string;
  asientoId?: number;
}

export interface CuentaBancaria {
  id: number | string;
  banco: string;
  numeroCuenta: string;
  tipoCuenta: string;
  moneda: string;
  saldo: string | number;
  cci?: string;
  estado: string;
  codigoContable?: string;
  ctaContableNombre?: string;
}

export type EstadoChequeBancario = 'EMITIDO' | 'COBRADO' | 'ANULADO';

export type SubtipoAjusteBancario =
  | 'COMISION_TRANSFERENCIA'
  | 'COMISION_POS'
  | 'MANTENIMIENTO_CUENTA'
  | 'NOTA_DEBITO'
  | 'INTERES_GANADO'
  | 'NOTA_CREDITO';

export interface ChequeTrackingMeta {
  movId: string;
  estado: EstadoChequeBancario;
  fechaCobro?: string;
  notas?: string;
  actualizadoPor?: string;
  actualizadoEn: string;
}

export interface MovimientoComprobante {
  movId: string;
  nombre: string;
  mimeType: string;
  dataUrl: string;
  subidoPor?: string;
  subidoEn: string;
}

export interface ConciliacionBancariaCerrada {
  id: string;
  cuentaCodigo: string;
  cuentaNombre: string;
  moneda: 'NIO' | 'USD';
  periodo: string; // YYYY-MM
  fechaCorte: string; // YYYY-MM-DD
  saldoLibros: number;
  saldoExtracto: number;
  ingresosEnTransito: number;
  egresosEnTransito: number;
  saldoAjustadoExtracto: number;
  diferencia: number;
  estaCuadrado: boolean;
  totalMovimientos: number;
  conciliadosCount: number;
  pendientesCount: number;
  tasaCambio: number;
  notas?: string;
  movimientosIds?: string[];
  cerradoPor: string;
  cerradoEn: string;
}

export interface MovimientoBanco {
  id: number | string;
  cuentaBancariaId?: number | string;
  codigoCuenta?: string;
  nombreBanco?: string;
  tipo: 'DEPOSITO' | 'RETIRO' | 'TRANSFERENCIA';
  monto: string | number;
  concepto: string;
  referencia?: string;
  conciliado: boolean;
  fecha: string;
  asientoId?: number | string;
  numeroAsiento?: string;
  codigoCuentaDestino?: string;
  nombreBancoDestino?: string;
  cuentaContrapartidaCodigo?: string;
  cuentaContrapartidaNombre?: string;
  origenDineroTipo?: string;
  destinoDineroTipo?: string;
  moduloOrigen?: string;
  moneda?: string;
  beneficiario?: string;
  metodoPago?: string;
  creadoPor?: string;
  subtipoBancario?: SubtipoAjusteBancario;
  estadoCheque?: EstadoChequeBancario;
  tasaCambioAplicada?: number;
  tasaCambioOficial?: number;
  montoDestino?: number;
  monedaDestino?: 'NIO' | 'USD';
  diferencialCambiarioNIO?: number;
  diferencialCambiarioTipo?: 'GANANCIA' | 'PERDIDA' | 'NEUTRO';
  documentoOrigen?: string;
  documentoOrigenId?: string;
}

export interface ResumenFinanciero {
  totalActivos: number;
  totalPasivos: number;
  totalPatrimonio: number;
  totalIngresos: number;
  totalCostos?: number;
  totalGastos: number;
  utilidadNeta: number;
}

export interface Tributo {
  id: number | string;
  periodo: string; // YYYY-MM
  baseImponibleVentas?: number;
  ivaVentas?: string | number;
  baseImponibleCompras?: number;
  ivaCompras?: string | number;
  ivaAPagar?: string | number;
  creditoFiscalRemanente?: number;
  anticipoIr?: string | number;
  impuestoRenta: string | number;
  imiAlcaldia?: string | number;
  retenciones?: string | number;
  totalTributo: string | number;
  totalTributoEstimado?: string | number;
  estado: 'BORRADOR_CALCULO' | 'DECLARADO' | 'PAGADO' | 'ANULADO' | string;
  fechaDeclaracion?: string;
  fechaCalculo?: string;
  calculadoPor?: string;
  // Campos heredados para compatibilidad
  igvVentas?: string | number;
  igvCompras?: string | number;
  igvAPagar?: string | number;
}

export type RegimenFiscalERP = 'CUOTA_FIJA';

export type RegimenMunicipalCuotaFija = 'IMI_1_PORCIENTO' | 'CUOTA_FIJA_MUNICIPAL';

export type RegimenTributario = 'CUOTA_FIJA';

export type TipoContribuyente = 'PEQUENO_MEDIANO';

export type SectorEconomico = 
  | 'COMERCIO' 
  | 'SERVICIOS' 
  | 'INDUSTRIA' 
  | 'AGROPECUARIO' 
  | 'CONSTRUCCION';

export type EntidadTributaria = 'DGI' | 'ALCALDIA' | 'INSS' | 'INATEC';

export interface ParametroFiscalOficial {
  id: string;
  codigo: string;
  nombre: string;
  entidad: EntidadTributaria;
  fuenteOficial: string; // e.g. "Ley 822 Art. 52, 61 y 127", "Ley 987", "Decreto 06-2019"
  fechaConsulta: string; // YYYY-MM-DD
  fechaVigenciaInicio: string; // YYYY-MM-DD
  fechaVigenciaFin?: string;
  valor: number | string | boolean;
  unidad: 'PORCENTAJE' | 'MONTO_CORDOBAS' | 'BOOLEANO' | 'TEXTO';
  descripcion: string;
  aplicaA: string;
  esEditable: boolean;
}

export interface PerfilContribuyente {
  razonSocial: string;
  nombreComercial: string;
  ruc: string;
  regimen: RegimenTributario;
  tipoContribuyente: TipoContribuyente;
  sectorEconomico: SectorEconomico;
  actividadEconomica: string;
  municipio: string;
  departamento: string;
  esAgenteRetencionDgi: boolean;
  esAgenteRetencionAlcaldia: boolean;
  sujetoAPagoMinimoDefinitivo: boolean;
  tasaAnticipoPropioIr: number; // Decimal (ej. 0.01 para PyME, 0.02 principal, 0.03 gran contribuyente, 0 cuota fija/zona franca)
  tasaImiPropia: number; // Decimal (0.01 general)
  sujetoAIsc: boolean;
  tasaIsc: number; // Decimal (ej. 0.09)
  categoriaEmpresaInss: 'HASTA_50_TRABAJADORES' | 'MAS_50_TRABAJADORES';
  tasaInssPatronal: number; // 0.215 o 0.225
  saldoAFavorIvaAnterior: number;
  saldoAFavorIrAnterior: number;
  saldoAFavorImiAnterior: number;
  /** Monto mensual parametrizado según Constancia DGI de Cuota Fija (Ley 822 Art. 251) */
  cuotaFijaMensualDGI?: number;
  /** Modalidad municipal en Cuota Fija: IMI 1% sobre ingresos brutos o cuota fija municipal */
  regimenMunicipal?: RegimenMunicipalCuotaFija;
  /** Monto fijo mensual de Alcaldía cuando regimenMunicipal === 'CUOTA_FIJA_MUNICIPAL' */
  cuotaFijaMunicipal?: number;
  /** Naturaleza jurídica para validación legal de Cuota Fija (Ley 822 Art. 245 reserva a Persona Natural) */
  tipoPersona?: 'PERSONA_NATURAL' | 'PERSONA_JURIDICA';
  ultimaActualizacion: string;
  actualizadoPor?: string;
}

export interface AlertaExclusionCuotaFija {
  codigo:
    | 'TOPE_VENTAS_MENSUAL_PREVENTIVO'
    | 'TOPE_VENTAS_MENSUAL'
    | 'TOPE_VENTAS_ANUAL'
    | 'PROMEDIO_MOVIL_6_MESES_TRASLADO'
    | 'TOPE_INVENTARIO_PREVENTIVO'
    | 'TOPE_INVENTARIO_CRITICO'
    | 'PERSONA_JURIDICA_NO_ELEGIBLE'
    | 'IMPORTACION_EXPORTACION_EXCLUIDA';
  severidad: 'PREVENTIVA' | 'CRITICA';
  criterio: 'VENTAS_MES' | 'VENTAS_ANIO' | 'PROMEDIO_6_MESES' | 'INVENTARIO' | 'PERSONA_JURIDICA' | 'IMPORTACION_EXPORTACION';
  valorActual: number;
  topeLegal: number;
  porcentajeUso: number;
  mensaje: string;
  baseLegal: string;
}

export interface DetalleObligacionFiscal {
  codigo: string;
  nombre: string;
  entidad: EntidadTributaria;
  baseImponible: number;
  tasaAplicada: number;
  tasaPorcentajeTexto: string;
  impuestoBruto: number;
  creditoRetencionAplicada: number;
  saldoFavorAnteriorAplicado: number;
  saldoNetoAPagar: number;
  saldoFavorResultante: number;
  formulaExplicativa: string;
  baseLegal: string;
  cuentaContablePorPagar: string;
  esRetencionTerceros: boolean;
}

export interface ConciliacionTributariaPeriodo {
  totalVentasBrutas: number;
  ventasGravadasIva: number;
  ventasExentasIva: number;
  debitoFiscalIva: number;
  ajusteNcVentas: number;
  ajusteNdVentas: number;
  totalComprasBrutas: number;
  comprasGravadasIva: number;
  comprasExentasIva: number;
  creditoFiscalIvaCompras: number;
  factorProrrateoIva: number;
  creditoFiscalIvaAcreditable: number;
  ajusteNcCompras: number;
  ajusteNdCompras: number;
  retencionesIrEmitidasCompras: number;
  retencionesImiEmitidasCompras: number;
  retencionesIrSufridasVentas: number;
  retencionesImiSufridasVentas: number;
  retencionesIr2Porciento?: number;
  retencionesIr3Porciento?: number;
  retencionesIr10Porciento?: number;
  retencionesIrNoResidentes?: number;
  retencionesIrGastos?: number;
  retencionesImiGastos?: number;
  totalSalariosNomina: number;
  inssLaboralNomina: number;
  inssPatronalNomina: number;
  inatecNomina: number;
  irSalarialNomina: number;
  documentosValidosVentasCount: number;
  documentosValidosComprasCount: number;
  documentosValidosGastosCount?: number;
  documentosExcluidosCount: number;
}

export interface BorradorLiquidacionFiscal {
  id: string;
  periodo: string; // YYYY-MM
  fechaGeneracion: string;
  generadoPor: string;
  perfilAplicado: PerfilContribuyente;
  esBorradorPreliminar: boolean;
  advertenciaLegal: string;
  obligaciones: DetalleObligacionFiscal[];
  totalBrutoDGI: number;
  totalNetoDGI: number;
  totalBrutoAlcaldia: number;
  totalNetoAlcaldia: number;
  totalNominaSeguridadSocial: number;
  granTotalNetoAPagar: number;
  totalSaldosAFavorGenerados: number;
  conciliacion: ConciliacionTributariaPeriodo;
  alertasExclusionCuotaFija?: AlertaExclusionCuotaFija[];
}

export interface LogAuditoria {
  id: number | string;
  fecha: string;
  usuario: string;
  accion: string;
  modulo: string;
  tabla: string;
  registroId?: string;
  detalleJson?: any;
  ipOrigen?: string;
  prevHash?: string;
  hash?: string;
}

export interface Subcategory {
  id: string;
  categoryName: string;
  name: string;
  description?: string;
}

export interface InventoryMovement {
  id: string;
  date: string;
  productId: string;
  productName: string;
  productCode: string;
  type: 'entrada' | 'salida' | 'ajuste_entrada' | 'ajuste_salida' | 'venta' | 'compra' | 'devolucion_venta' | 'devolucion_compra' | 'merma';
  quantity: number;
  previousStock: number;
  newStock: number;
  unitCost: number;
  totalValue: number;
  concept: string;
  reference?: string;
  user?: string;
  bodegaId?: string;
  bodegaNombre?: string;
  saldoCostoUnitario?: number;
  saldoValorTotal?: number;
  costoCongelado?: boolean;
  metodoCosteo?: MetodoCosteoInventario;
  autorizacionStockNegativo?: AutorizacionStockNegativo;
}

export interface InventoryAdjustment {
  id: string;
  date: string;
  code: string;
  productId: string;
  productName: string;
  productCode: string;
  type: 'entrada' | 'salida';
  reason: 'material_danado' | 'robo' | 'perdida' | 'sobrante' | 'vencimiento' | 'consumo_interno' | 'otro';
  quantity: number;
  unitCost: number;
  totalCost: number;
  notes?: string;
  user?: string;
  bodegaId?: string;
  bodegaNombre?: string;
  costoCongelado?: boolean;
  autorizacionStockNegativo?: AutorizacionStockNegativo;
}

export interface Bodega {
  id: string;
  code: string;
  name: string;
  location?: string;
  description?: string;
  capacity?: number;
  manager?: string;
  isDefault?: boolean;
  status?: 'Activa' | 'Inactiva' | 'Mantenimiento';
}

export interface SystemUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: 'Administrador' | 'Vendedor / Cajero' | 'Contador' | 'Supervisor de Inventario' | 'Auditor';
  serverRole?: string;
  status: 'Activo' | 'Inactivo';
  pin?: string;
  hasPin?: boolean;
  avatarUrl?: string;
  lastLogin?: string;
  createdAt: string;
  phone?: string;
  permissions: {
    ventas: boolean;
    compras: boolean;
    inventario: boolean;
    clientes: boolean;
    proveedores: boolean;
    finanzas: boolean;
    caja: boolean;
    reportes: boolean;
    sistema: boolean;
  };
  functionPermissions?: Record<string, boolean>;
}

export type CategoriaActivoFijo = 
  | 'EDIFICIOS'
  | 'MAQUINARIA'
  | 'VEHICULOS'
  | 'COMPUTO'
  | 'MOBILIARIO'
  | 'TERRENOS'
  | 'OTROS';

export interface ActivoFijo {
  id: string;
  codigo: string; // ej: ACT-001
  nombre: string;
  descripcion?: string;
  categoria: CategoriaActivoFijo;
  numeroSerie?: string;
  placa?: string;
  marca?: string;
  modelo?: string;
  fechaAdquisicion: string; // YYYY-MM-DD
  fechaDisponibilidadUso?: string; // YYYY-MM-DD - Fecha real de puesta en marcha / servicio
  costoAdquisicion: number;
  valorResidual: number; // Valor de rescate/salvamento contable (C$)
  vidaUtilAnios: number; // Vida útil contable estimada (años)
  porcentajeAnual: number; // Porcentaje anual contable
  metodoDepreciacion: 'LINEA_RECTA' | 'UNIDADES_PRODUCCION' | 'SALDOS_DECRECIENTES';

  // --- SEPARACIÓN CONTABLE (NIIF / POLÍTICA EMPRESA) ---
  vidaUtilContableAnios?: number;
  porcentajeContableAnual?: number;
  valorResidualContable?: number;
  depreciacionContableAcumulada?: number;
  cuotaContableMensual?: number;

  // --- SEPARACIÓN FISCAL (LEY 822 ART. 44 & 45 DGI NICARAGUA) ---
  vidaUtilFiscalAnios?: number;
  porcentajeFiscalAnual?: number;
  valorResidualFiscal?: number;
  depreciacionFiscalAcumulada?: number;
  cuotaFiscalMensual?: number;
  diferenciaTemporalAcumulada?: number; // NIC 12 / Conciliación IR DGI
  depreciacionAceleradaAutorizada?: boolean;
  resolucionDgiAutorizacion?: string;

  ubicacion?: string;
  custodioNombre?: string;
  custodioId?: string | number;
  proveedor?: string;
  facturaReferencia?: string;
  estado: 'ACTIVO' | 'EN_MANTENIMIENTO' | 'TOTALMENTE_DEPRECIADO' | 'DADO_DE_BAJA' | 'VENDIDO';
  cuentaActivoCodigo: string; // ej: 1201-04
  cuentaActivoNombre?: string;
  cuentaDeprecAcumCodigo: string; // ej: 1202-04
  cuentaDeprecAcumNombre?: string;
  cuentaGastoDeprecCodigo: string; // ej: 6101-06-0003
  cuentaGastoDeprecNombre?: string;
  depreciacionAcumuladaInicial?: number;
  asientosDepreciacionIds?: (string | number)[];
  ultimoPeriodoDepreciado?: string; // YYYY-MM
  fechaBaja?: string;
  motivoBaja?: string;
  precioVenta?: number;
  cuentaCobroVentaCodigo?: string;
  cuentaCobroVentaNombre?: string;
  metodoCobroVenta?: 'EFECTIVO' | 'BANCO' | 'CREDITO';
  notas?: string;
  asientoId?: number | string;
  numeroAsiento?: string;
  accountingStatus?: 'CONTABILIZADO' | 'PENDIENTE_CONTABILIZAR' | 'ERROR_CONTABILIZACION';
  accountingError?: string;
}

export interface CorridaDepreciacion {
  periodo: string; // YYYY-MM
  fechaEjecucion: string;
  ejecutadoPor: string;
  asientoId?: string | number;
  numeroAsiento?: string;
  totalDepreciado: number;
  totalActivos: number;
  detalles: {
    activoId: string;
    activoCodigo: string;
    activoNombre: string;
    categoria: string;
    cuotaMensual: number;
    cuentaGasto: string;
    cuentaDeprecAcum: string;
  }[];
}

export interface PlantillaAsientoLinea {
  codigoCuenta: string;
  nombreCuenta?: string;
  concepto?: string;
  debe: number;
  haber: number;
  moneda?: 'NIO' | 'USD';
  tipoCambio?: number;
  terceroId?: string;
  terceroTipo?: 'CLIENTE' | 'PROVEEDOR' | 'EMPLEADO' | 'OTRO';
  terceroNombre?: string;
  terceroRuc?: string;
}

export interface PlantillaAsientoContable {
  id: string;
  nombre: string;
  descripcion?: string;
  modulo: string;
  glosaBase: string;
  esRecurrente: boolean;
  frecuencia?: 'MENSUAL' | 'QUINCENAL' | 'ANUAL';
  diaEjecucion?: number;
  ultimaEjecucionPeriodo?: string; // YYYY-MM
  ultimaEjecucionFecha?: string;
  activa: boolean;
  lineas: PlantillaAsientoLinea[];
  creadoPor?: string;
  createdAt?: string;
}

export interface MayorTerceroEntry {
  asientoId: number | string;
  numeroAsiento: string;
  fecha: string;
  modulo: string;
  glosa: string;
  codigoCuenta: string;
  nombreCuenta: string;
  concepto: string;
  debe: number;
  haber: number;
  saldoAcumulado: number;
  terceroId?: string;
  terceroTipo: 'CLIENTE' | 'PROVEEDOR' | 'EMPLEADO' | 'OTRO';
  terceroNombre: string;
  terceroRuc?: string;
}

export interface MayorTerceroResumen {
  terceroKey: string;
  terceroId?: string;
  terceroTipo: 'CLIENTE' | 'PROVEEDOR' | 'EMPLEADO' | 'OTRO';
  terceroNombre: string;
  terceroRuc?: string;
  totalDebe: number;
  totalHaber: number;
  saldoNeto: number;
  cantidadMovimientos: number;
}

export interface SubmayorDetalleItem {
  id: string;
  referencia: string;
  nombre: string;
  detalleExtra?: string;
  saldoAuxiliar: number;
}

export interface SubmayorConciliacionItem {
  modulo: 'CXC' | 'CXP' | 'INVENTARIO' | 'ACTIVOS_FIJOS';
  titulo: string;
  cuentaControlCodigo: string;
  cuentaControlNombre: string;
  saldoAuxiliar: number;
  saldoMayor: number;
  diferencia: number;
  estado: 'CUADRADO' | 'DESCUADRADO';
  cantidadRegistros: number;
  asientosManualesEnCuentaControl: Array<{
    numeroAsiento: string;
    fecha: string;
    modulo: string;
    glosa: string;
    monto: number;
  }>;
  detallesAuxiliar: SubmayorDetalleItem[];
  observacion?: string;
}

export interface ConciliacionSubmayoresReport {
  fechaCorte: string;
  totalModulosCuadrados: number;
  totalModulosDescuadrados: number;
  estadoGeneral: 'CUADRADO' | 'CON_DIFERENCIAS';
  submayores: SubmayorConciliacionItem[];
}

export interface ResultadoCentroCostoItem {
  centroCostoId: string;
  codigo: string;
  nombre: string;
  ingresos: number;
  costos: number;
  gastos: number;
  resultadoNeto: number;
  margenNetoPct: number;
  cantidadLineas: number;
}

export interface PresupuestoCuenta {
  id: string;
  anio: number;
  mes?: number;
  codigoCuenta: string;
  nombreCuenta: string;
  tipoCuenta: 'INGRESO' | 'COSTO' | 'GASTO';
  montoPresupuestado: number;
  centroCostoId?: string;
  centroCostoNombre?: string;
  notas?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EjecucionPresupuestariaItem {
  id: string;
  anio: number;
  mes?: number;
  codigoCuenta: string;
  nombreCuenta: string;
  tipoCuenta: 'INGRESO' | 'COSTO' | 'GASTO';
  centroCostoId?: string;
  centroCostoNombre?: string;
  presupuestado: number;
  ejecutado: number;
  variacion: number;
  porcentajeEjecucion: number;
  estado: 'DENTRO' | 'EN_RIESGO' | 'EXCEDIDO';
}

export interface RatioFinancieroItem {
  clave: string;
  categoria: 'LIQUIDEZ' | 'SOLVENCIA' | 'RENTABILIDAD' | 'ACTIVIDAD';
  nombre: string;
  formula: string;
  valor: number;
  unidad: 'VECES' | 'PORCENTAJE' | 'MONEDA' | 'DIAS';
  interpretacion: string;
  estado: 'OPTIMO' | 'ACEPTABLE' | 'ALERTA';
}

export interface NotaRevelatoriaItem {
  numero: string;
  titulo: string;
  seccionNiif: string;
  contenido: string;
  detalleCifras?: Array<{ concepto: string; monto: number }>;
}

export interface NotasYRatiosReport {
  fechaCorte: string;
  fechaInicio: string;
  ratios: RatioFinancieroItem[];
  notas: NotaRevelatoriaItem[];
}

export interface ChecklistPreCierreItem {
  clave: string;
  titulo: string;
  descripcion: string;
  estado: 'OK' | 'ADVERTENCIA' | 'BLOQUEANTE';
  cantidad?: number;
  accionSugerida?: string;
}

export interface ChecklistPreCierreReport {
  periodo: string;
  puedeCerrarConAdvertencias: boolean;
  tieneBloqueantes: boolean;
  totalOk: number;
  totalAdvertencias: number;
  totalBloqueantes: number;
  items: ChecklistPreCierreItem[];
}

export interface IntegridadLedgerResult {
  valido: boolean;
  cadenaIntacta: boolean;
  origen: 'POSTGRESQL' | 'LOCAL_ENGINE';
  totalAsientos: number;
  asientosVerificados: number;
  primerAsiento: string | null;
  ultimoAsiento: string | null;
  ultimoHash: string | null;
  alterados: Array<{
    id: number | string;
    numeroAsiento: string;
    fecha?: string;
    glosa?: string;
    motivo: string;
    hashGuardado?: string;
    hashCalculado?: string;
    prevHashGuardado?: string;
    prevHashEsperado?: string;
    totalDebe?: number;
    totalHaber?: number;
  }>;
  fechaVerificacion: string;
  mensaje?: string;
}

export interface SaldoInicialLineaInput {
  codigoCuenta: string;
  concepto?: string;
  debe: number;
  haber: number;
  moneda?: 'NIO' | 'USD';
  tipoCambio?: number;
  montoOriginal?: number;
  terceroId?: string;
  terceroTipo?: 'CLIENTE' | 'PROVEEDOR' | 'EMPLEADO' | 'OTRO';
  terceroNombre?: string;
  terceroRuc?: string;
  centroCostoId?: string;
  centroCostoNombre?: string;
}

export interface AntiguedadTerceroItem {
  terceroKey: string;
  terceroId?: string;
  terceroNombre: string;
  terceroRuc?: string;
  documentosCount: number;
  corriente: number;
  dias1a30: number;
  dias31a60: number;
  dias61a90: number;
  masDe90: number;
  totalPendiente: number;
  maxDiasVencido: number;
  documentos: Array<{
    id: string;
    numero: string;
    fecha: string;
    fechaVencimiento: string;
    diasVencido: number;
    saldo: number;
    bucket: 'CORRIENTE' | '1_30' | '31_60' | '61_90' | 'MAS_90';
  }>;
}

export interface AntiguedadSaldosReport {
  tipo: 'CXC' | 'CXP';
  fechaCorte: string;
  cuentaControlCodigo: string;
  totalCorriente: number;
  total1a30: number;
  total31a60: number;
  total61a90: number;
  totalMasDe90: number;
  totalGeneral: number;
  saldoMayorControl: number;
  diferenciaControl: number;
  terceros: AntiguedadTerceroItem[];
}

// =========================================================================
// CONTABILIDAD INVISIBLE SIN CATÁLOGO DE CUENTAS (RÉGIMEN CUOTA FIJA)
// =========================================================================

export type RubroSistema =
  // Balance · Lo que tengo (Activos)
  | 'CAJA'
  | 'BANCO'
  | 'INVENTARIO'
  | 'CXC'
  | 'RETENCIONES_A_FAVOR'
  | 'ACTIVOS_FIJOS'
  // Balance · Lo que debo (Pasivos)
  | 'CXP'
  | 'PLANILLA_POR_PAGAR'
  | 'PRESTAMOS_POR_PAGAR'
  | 'CUOTA_FIJA_POR_PAGAR'
  // Balance · Valor del negocio (Patrimonio)
  | 'CAPITAL_APORTADO'
  | 'RETIROS_DUENO'
  | 'UTILIDAD_ACUMULADA'
  // Resultados · Ganancias y Pérdidas
  | 'VENTAS'
  | 'COSTO_VENTA'
  | 'GASTOS_OPERATIVOS'
  | 'GASTOS_PLANILLA'
  | 'AJUSTES_INVENTARIO'
  | 'OTROS_INGRESOS'
  | 'OTROS_GASTOS';

export interface PartidaRubro {
  rubro: RubroSistema;
  etiqueta: string;
  direccion: 'AUMENTA' | 'DISMINUYE';
  debe: number;
  haber: number;
  monto: number;
}

export type SubtipoCapital =
  | 'APORTE_DUENO'
  | 'RETIRO_DUENO'
  | 'PRESTAMO_RECIBIDO'
  | 'PAGO_PRESTAMO'
  | 'PAGO_CUOTA_FIJA';

export type TipoMovimientoFinanciero = 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA' | 'AJUSTE';

export type MedioPagoFinanciero = 'CAJA' | 'BANCO' | 'CREDITO' | 'OTRO';

export interface CategoriaFinanciera {
  id: string;
  nombre: string;
  tipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA';
  descripcion?: string;
  esSistema?: boolean;
  activa: boolean;
}

export interface MovimientoFinanciero {
  id: string;
  numero: string;
  fecha: string; // YYYY-MM-DD
  periodo: string; // YYYY-MM
  tipo: TipoMovimientoFinanciero;
  categoriaId: string;
  categoriaNombre: string;
  concepto: string;
  monto: number;
  moneda: 'NIO' | 'USD';
  medioPago: MedioPagoFinanciero;
  origenFondos?: 'CAJA' | 'BANCO';
  destinoFondos?: 'CAJA' | 'BANCO';
  cuentaBancariaId?: string;
  cuentaBancariaNombre?: string;
  cuentaDestinoId?: string;
  cuentaDestinoNombre?: string;
  terceroNombre?: string;
  terceroRuc?: string;
  moduloOrigen:
    | 'MANUAL'
    | 'CAPITAL'
    | 'VENTAS'
    | 'COMPRAS'
    | 'GASTOS'
    | 'CAJA'
    | 'BANCOS'
    | 'CXC'
    | 'CXP'
    | 'PLANILLA'
    | 'TRIBUTOS'
    | 'ACTIVOS_FIJOS'
    | 'INVENTARIO'
    | 'NOTAS';
  referenciaId?: string;
  estado: 'ACTIVO' | 'ANULADO';
  motivoAnulacion?: string;
  fechaAnulacion?: string;
  anuladoPor?: string;
  usuario: string;
  creadoEn: string;
  notas?: string;
  /** Partida doble interna oculta al usuario (cuadra internamente Debe === Haber) */
  partidas?: PartidaRubro[];
  /** True para traslados internos Caja ↔ Banco (neutros en flujo de efectivo operativo) */
  esTrasladoInterno?: boolean;
  subtipoCapital?: SubtipoCapital;
  montoCapital?: number;
  montoInteres?: number;
  retencionMonto?: number;
  costoVentaAsociado?: number;
}

export interface ResumenCategoriaFinanciera {
  categoriaId: string;
  categoriaNombre: string;
  tipo: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA';
  total: number;
  cantidad: number;
  porcentaje: number;
}

export interface ResultadoPeriodoSimple {
  fechaInicio: string;
  fechaFin: string;
  totalIngresosVentas: number;
  otrosIngresos: number;
  totalIngresos: number;
  costoMercaderiaVendida: number;
  utilidadBruta: number;
  margenBrutoPct: number;
  gastosOperativos: number;
  gastosPlanilla: number;
  impuestosCuotaFijaYImi: number;
  otrosEgresos: number;
  totalEgresosOperativos: number;
  utilidadNeta: number;
  margenNetoPct: number;
  desgloseIngresos: ResumenCategoriaFinanciera[];
  desgloseEgresos: ResumenCategoriaFinanciera[];
}

export interface PosicionOperativaSimple {
  fechaCorte: string;
  efectivoCaja: number;
  saldosBancos: number;
  liquidezTotal: number;
  inventarioAlCosto: number;
  cuentasPorCobrar: number;
  activosFijosNetos: number;
  totalRecursos: number;
  cuentasPorPagar: number;
  patrimonioOperativoNeto: number;
}

export interface DesgloseGastoNegocio {
  categoria: string;
  monto: number;
  cantidad: number;
  porcentajeSobreVentas: number;
  porcentajeSobreGastos: number;
}

export interface EstadoResultadosNegocio {
  fechaInicio: string;
  fechaFin: string;
  ventasTotales: number;
  costoMercaderiaVendida: number;
  gananciaBruta: number;
  margenBrutoPct: number;
  gastosOperativos: number;
  gastosPlanilla: number;
  gastosImpuestos: number;
  interesesYOtrosGastos: number;
  ajustesInventario: number;
  totalGastosNegocio: number;
  otrosIngresos: number;
  gananciaNetaReal: number;
  margenNetoPct: number;
  desgloseGastos: DesgloseGastoNegocio[];
}

export interface BalanceNegocio {
  fechaCorte: string;
  dineroEnCaja: number;
  dineroEnBanco: number;
  valorInventario: number;
  cuentasPorCobrar: number;
  retencionesAFavor: number;
  equiposYActivos: number;
  totalLoQueTengo: number;
  cuentasPorPagar: number;
  gastosPendientesPago: number;
  planillaPendiente: number;
  prestamosPorPagar: number;
  cuotaFijaPendiente: number;
  totalLoQueDebo: number;
  capitalAportado: number;
  gananciaAcumulada: number;
  retirosDueno: number;
  valorRealNegocio: number;
  cuadra: boolean;
}

export interface FlujoDineroNegocio {
  fechaInicio: string;
  fechaFin: string;
  saldoInicialEfectivo: number;
  entradas: {
    ventasContado: number;
    cobrosCxC: number;
    aportesYPrestamos: number;
    otrosIngresosEfectivo: number;
    totalEntradas: number;
  };
  salidas: {
    comprasContado: number;
    pagosCxP: number;
    gastosPagados: number;
    planillaPagada: number;
    retirosYCuotasPrestamo: number;
    impuestosPagados: number;
    otrosEgresosEfectivo: number;
    totalSalidas: number;
  };
  variacionNeta: number;
  saldoFinalEfectivo: number;
  trasladosInternosExcluidos: number;
  montoTrasladosInternos: number;
  gananciaEnPapel: number;
  diferenciaGananciaVsEfectivo: number;
  explicacionDiferencia: string;
}

export interface ChecklistItemCierre {
  id: string;
  titulo: string;
  descripcion: string;
  estado: 'OK' | 'ADVERTENCIA' | 'PENDIENTE';
  bloqueante?: boolean;
}

export interface ResumenCuotaFijaNicaragua {
  periodo: string;
  ventasMes: number;
  limiteVentasMensuales: number;
  porcentajeLimiteVentas: number;
  estadoVentas: 'SEGURO' | 'ALERTA' | 'EXCEDIDO';
  valorInventarioActual: number;
  limiteInventario: number;
  porcentajeLimiteInventario: number;
  estadoInventario: 'SEGURO' | 'ALERTA' | 'EXCEDIDO';
  cuotaFijaPagadaMes: number;
  retencionesMes: number;
  recomendacion: string;
}

// =====================================================================
// SIRO ADMIN — COLECCIONES, ATRIBUTOS, CATEGORÍAS Y SIRO CLUB
// =====================================================================

export interface SiroCollection {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverImage?: string;
  category?: string;
  displayOrder: number;
  isActive: boolean;
  productIds: string[];
  visualConfig?: {
    accentColor?: string;
    layout?: 'grid' | 'editorial' | 'carousel';
    subtitle?: string;
    featured?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export type SiroAttributeFieldType =
  | 'texto'
  | 'numero'
  | 'precio'
  | 'imagen'
  | 'seleccion_unica'
  | 'seleccion_multiple'
  | 'fecha'
  | 'descripcion';

export interface SiroAttribute {
  id: string;
  name: string;
  key: string;
  fieldType: SiroAttributeFieldType;
  required: boolean;
  options: string[];
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiroCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
  displayOrder: number;
  isActive: boolean;
  parentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type SiroClubCodeStatus =
  | 'DISPONIBLE'
  | 'HABILITADO'
  | 'RECLAMADO'
  | 'UTILIZADO'
  | 'VENCIDO'
  | 'DESACTIVADO';

export interface SiroClubCodeHistoryEntry {
  action: string;
  at: string;
  actor: string;
  details?: string;
  prizeId?: string;
  prizeName?: string;
  orderRef?: string;
}

export interface SiroClubCode {
  id: string;
  code: string;
  status: SiroClubCodeStatus;
  batchId?: string;
  prizeId?: string;
  prizeName?: string;
  prizeType?: string;
  discountPercent?: number;
  discountAmount?: number;
  issuedAt: string;
  expiresAt?: string;
  claimedAt?: string;
  redeemedAt?: string;
  orderRef?: string;
  channel?: string;
  notes?: string;
  createdBy?: string;
  history: SiroClubCodeHistoryEntry[];
}

export type SiroClubPrizeType =
  | 'descuento_porcentaje'
  | 'descuento_fijo'
  | 'producto_gratis'
  | 'muestra_gratis'
  | 'envio_gratis'
  | 'regalo_especial'
  | 'sin_premio'
  | 'otro';

export interface SiroClubPrize {
  id: string;
  name: string;
  description?: string;
  prizeType: SiroClubPrizeType;
  discountPercent: number;
  imageOrIcon?: string;
  probability: number;
  availableQty: number;
  claimedQty: number;
  status: 'ACTIVO' | 'INACTIVO';
  startsAt?: string;
  endsAt?: string;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SiroClubProbabilityVersion {
  id: string;
  versionNumber: number;
  label: string;
  totalProbability: number;
  snapshot: Array<{
    prizeId: string;
    name: string;
    probability: number;
    status: string;
  }>;
  createdBy: string;
  notes?: string;
  createdAt: string;
}

export interface SiroClubActivation {
  id: string;
  codeId: string;
  code: string;
  action: 'GENERADO' | 'HABILITADO' | 'VALIDADO' | 'RECLAMADO' | 'CANJEADO' | 'DESACTIVADO' | 'RECHAZADO';
  prizeId?: string;
  prizeName?: string;
  discountPercent?: number;
  orderRef?: string;
  ipAddress?: string;
  actor?: string;
  details?: string;
  createdAt: string;
}

export interface SiroClubStats {
  totalGenerated: number;
  available: number;
  enabled: number;
  claimed: number;
  redeemed: number;
  expired: number;
  deactivated: number;
  totalPrizesAwarded: number;
  totalDiscountDelivered: number;
  redemptionRate: number;
  claimRate: number;
  topPrizes: Array<{
    prizeId: string;
    prizeName: string;
    count: number;
    redeemedCount: number;
  }>;
}


