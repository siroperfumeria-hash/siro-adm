import { Product, Client, Supplier, Purchase, PurchaseOrder, CuentaContable } from './types';

// Sin catálogo de cuentas en esta versión exclusiva de Cuota Fija
export const INITIAL_CATALOGO_CUENTAS: CuentaContable[] = [];
export const getInitialCatalogoCuentas = (): CuentaContable[] => [];

// Categorías limpias por defecto
export const INITIAL_CATEGORIES = [
  'General'
];

// Base de datos limpia por defecto (sin productos ficticios)
export const INITIAL_PRODUCTS: Product[] = [];

// Clientes limpios por defecto
export const INITIAL_CLIENTS: Client[] = [];


// Proveedores limpios por defecto
export const INITIAL_SUPPLIERS: Supplier[] = [];

// Compras limpias por defecto
export const INITIAL_PURCHASES: Purchase[] = [];

// Órdenes de compra limpias por defecto
export const INITIAL_PURCHASE_ORDERS: PurchaseOrder[] = [];

// =====================================================================
// DATOS DE DEMOSTRACIÓN (OPCIONALES PARA PRUEBAS O CAPACITACIÓN)
// =====================================================================
export const DEMO_CATEGORIES = [
  'Electrónica',
  'Hogar y Oficina',
  'Papelería',
  'Accesorios',
  'Cafetería y Alimentos'
];

export const DEMO_PRODUCTS: Product[] = [
  {
    id: 'prod-1',
    code: '75010001',
    name: 'Mouse Inalámbrico Ergonómico',
    price: 35.00,
    cost: 15.00,
    stock: 25,
    minStock: 5,
    category: 'Electrónica',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-2',
    code: '75010002',
    name: 'Teclado Mecánico RGB Pro',
    price: 89.00,
    cost: 40.00,
    stock: 12,
    minStock: 4,
    category: 'Electrónica',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-3',
    code: '75010003',
    name: 'Cargador Rápido GaN 65W',
    price: 29.99,
    cost: 12.00,
    stock: 3, // Low stock alert!
    minStock: 8,
    category: 'Electrónica',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-4',
    code: '75010004',
    name: 'Auriculares ANC Bluetooth',
    price: 119.50,
    cost: 55.00,
    stock: 15,
    minStock: 3,
    category: 'Electrónica',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-5',
    code: '75010005',
    name: 'Hub Multiport USB-C 8-en-1',
    price: 45.00,
    cost: 18.00,
    stock: 0, // Out of stock!
    minStock: 5,
    category: 'Electrónica',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-6',
    code: '75020001',
    name: 'Lámpara de Escritorio LED Inteligente',
    price: 49.90,
    cost: 20.00,
    stock: 14,
    minStock: 3,
    category: 'Hogar y Oficina',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-7',
    code: '75020002',
    name: 'Termo Térmico Acero 1 Litro',
    price: 24.50,
    cost: 9.50,
    stock: 18,
    minStock: 5,
    category: 'Hogar y Oficina',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-8',
    code: '75030001',
    name: 'Cuaderno Cuero punteado A5',
    price: 14.99,
    cost: 4.50,
    stock: 45,
    minStock: 10,
    category: 'Papelería',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-9',
    code: '75030002',
    name: 'Bolígrafo Gel Premium Negro (x12)',
    price: 8.50,
    cost: 2.80,
    stock: 8, // Low Stock Alert
    minStock: 15,
    category: 'Papelería',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-10',
    code: '75040001',
    name: 'Mochila Antirrobo para Notebook 15.6"',
    price: 79.90,
    cost: 32.00,
    stock: 7,
    minStock: 2,
    category: 'Accesorios',
    taxRate: 0,
    taxType: 'sin_iva'
  },
  {
    id: 'prod-11',
    code: '75050001',
    name: 'Café de Especialidad Grano Colombiano 250g',
    price: 12.00,
    cost: 5.00,
    stock: 30,
    minStock: 10,
    category: 'Cafetería y Alimentos',
    taxRate: 0, // Exempt of tax
    taxType: 'exento'
  }
];

export const DEFAULT_GENERIC_CLIENT: Client = {
  id: 'cli-generic',
  code: 'CN-0000001',
  name: 'CLIENTES VARIOS',
  nombreComercial: 'CLIENTES VARIOS',
  razonSocial: 'Consumidor Final',
  tipoCuenta: 'Contado',
  tipoCliente: 'Nacional',
  persona: 'Natural',
  ruc: '2222222222',
  phone: '',
  email: '',
  address: 'Ventas de Mostrador',
  estado: 'Activo'
};

export const isDefaultGenericClient = (client?: Partial<Client> | null): boolean => {
  if (!client) return false;
  const code = (client.code || '').trim().toUpperCase();
  const name = (client.name || '').trim().toUpperCase();
  const razon = (client.razonSocial || '').trim().toUpperCase();
  const ruc = (client.ruc || '').trim();
  return (
    client.id === 'cli-generic' ||
    code === 'CN-0000001' ||
    name === 'CLIENTES VARIOS' ||
    name === 'CONSUMIDOR FINAL' ||
    razon === 'CONSUMIDOR FINAL' ||
    ruc === '2222222222'
  );
};

export const ensureDefaultGenericClient = (clientsList: Client[]): Client[] => {
  const existingIdx = clientsList.findIndex(c => isDefaultGenericClient(c));
  if (existingIdx >= 0) {
    const existing = clientsList[existingIdx];
    const isLegacyName = !existing.name || existing.name.trim().toLowerCase() === 'cliente varios';
    const isLegacyCommercial = !existing.nombreComercial || existing.nombreComercial.trim().toLowerCase() === 'cliente varios';
    const normalized: Client = {
      ...DEFAULT_GENERIC_CLIENT,
      ...existing,
      code: existing.code?.trim() || 'CN-0000001',
      name: isLegacyName ? 'CLIENTES VARIOS' : existing.name,
      nombreComercial: isLegacyCommercial ? 'CLIENTES VARIOS' : existing.nombreComercial,
      tipoCuenta: existing.tipoCuenta || 'Contado'
    };
    if (
      normalized.code === existing.code &&
      normalized.name === existing.name &&
      normalized.nombreComercial === existing.nombreComercial
    ) {
      return clientsList;
    }
    return clientsList.map((c, idx) => (idx === existingIdx ? normalized : c));
  }
  return [DEFAULT_GENERIC_CLIENT, ...clientsList];
};

export const DEMO_CLIENTS: Client[] = [
  DEFAULT_GENERIC_CLIENT,
  {
    id: 'cli-1',
    name: 'Comercial Alejandro',
    nombreComercial: 'Comercial Alejandro',
    razonSocial: 'Alejandro Pérez Ramos',
    tipoCuenta: 'Contado',
    ruc: '1029485736',
    phone: '+57 320 456 7890',
    email: 'alejandro.perez@gmail.com',
    address: 'Av. Siempre Viva 742, Bogotá'
  },
  {
    id: 'cli-2',
    name: 'Boutique Ana María',
    nombreComercial: 'Boutique Ana María',
    razonSocial: 'Ana María Gómez',
    tipoCuenta: 'Contado',
    ruc: '3495810234',
    phone: '+57 311 987 6543',
    email: 'anamgomez@outlook.com',
    address: 'Calle 100 #15-32, Medellín'
  },
  {
    id: 'cli-3',
    name: 'Soluciones Tech',
    nombreComercial: 'Soluciones Tech',
    razonSocial: 'Soluciones Tecnológicas S.A.S.',
    tipoCuenta: 'Crédito',
    ruc: '900123456-7',
    phone: '+57 1 601 2345',
    email: 'compras@soluciones-tech.co',
    address: 'Cra 15 #93-45 Of 201, Bogotá'
  },
  {
    id: 'cli-4',
    name: 'Inversiones Gómez S.A.',
    nombreComercial: 'Inversiones Gómez',
    razonSocial: 'Inversiones Gómez S.A.',
    tipoCuenta: 'Crédito',
    limiteCredito: 10000,
    ruc: '800555333-1',
    phone: '+57 315 222 3344',
    email: 'creditos@inversionesgomez.com',
    address: 'Zona Franca Bodega 12, Managua'
  }
];

export const DEMO_SUPPLIERS: Supplier[] = [
  {
    id: 'sup-1',
    code: 'PROV-001',
    name: 'Distribuidora Tech Global Ltda',
    nombreComercial: 'Distribuidora Tech Global',
    razonSocial: 'Distribuidora Tech Global Ltda',
    ruc: '860124355-1',
    phone: '+57 1 455 8899',
    email: 'ventas@techglobal.com.co',
    address: 'Parque Industrial Almax, Bodega 4, Funza',
    contactName: 'Carlos Mario Duarte',
    tipoCuenta: 'Crédito',
    tipoProveedor: 'Proveedor',
    tipoCategoria: 'Nacional',
    persona: 'Jurídica',
    banco: 'BAC Credomatic',
    cuentaBancaria: '900-123456-7',
    limiteCredito: 15000,
    diasCredito: 30,
    estado: 'Activo'
  },
  {
    id: 'sup-2',
    code: 'PROV-002',
    name: 'Editorial y Papeles del Norte S.A.',
    nombreComercial: 'Editorial Papeles del Norte',
    razonSocial: 'Editorial y Papeles del Norte S.A.',
    ruc: '800543210-9',
    phone: '+57 1 744 1234',
    email: 'pedidos@papelesdelnorte.com',
    address: 'Calle 80 #69-21, Bogotá',
    contactName: 'Martha Lucía Gómez',
    tipoCuenta: 'Contado',
    tipoProveedor: 'Proveedor',
    tipoCategoria: 'Nacional',
    persona: 'Jurídica',
    estado: 'Activo'
  },
  {
    id: 'sup-3',
    code: 'PROV-003',
    name: 'Cafés & Granos Gourmet de Colombia',
    nombreComercial: 'Cafés & Granos Gourmet',
    razonSocial: 'Cafés & Granos Gourmet de Colombia S.A.S.',
    ruc: '901235478-4',
    phone: '+57 6 749 5500',
    email: 'comercial@cafegourmet.co',
    address: 'Finca El Agrado, Chinchiná, Caldas',
    contactName: 'Juan Fernando Restrepo',
    tipoCuenta: 'Contado',
    tipoProveedor: 'Proveedor',
    tipoCategoria: 'Nacional',
    persona: 'Jurídica',
    estado: 'Activo'
  },
  {
    id: 'sup-4',
    code: 'ACR-001',
    name: 'Inmobiliaria y Arriendos Corporativos S.A.',
    nombreComercial: 'Inmobiliaria Corporativa',
    razonSocial: 'Inmobiliaria y Arriendos Corporativos S.A.',
    ruc: '900888777-2',
    phone: '+505 2278 9900',
    email: 'cobros@inmobcorporativa.com',
    address: 'Edificio Plaza España, Piso 4, Managua',
    contactName: 'Lic. Roberto Mendoza',
    tipoCuenta: 'Crédito',
    tipoProveedor: 'Acreedor Diverso',
    tipoCategoria: 'Nacional',
    persona: 'Jurídica',
    banco: 'Banco Lafise Bancentro',
    cuentaBancaria: '102-998877-1',
    limiteCredito: 25000,
    diasCredito: 15,
    estado: 'Activo'
  },
  {
    id: 'sup-5',
    code: 'ACR-002',
    name: 'Servicios Eléctricos y Mantenimiento Industrial',
    nombreComercial: 'ElectroServicios Managua',
    razonSocial: 'Servicios Eléctricos y Mantenimiento Industrial Cía Ltda',
    ruc: '102938475-0',
    phone: '+505 8822 3344',
    email: 'soporte@electroservicios.com',
    address: 'Semaforos del Zumen 2c al Sur, Managua',
    contactName: 'Ing. Javier Altamirano',
    tipoCuenta: 'Contado',
    tipoProveedor: 'Acreedor Diverso',
    tipoCategoria: 'Nacional',
    persona: 'Natural',
    estado: 'Activo'
  }
];

export const DEMO_PURCHASES: Purchase[] = [
  {
    id: 'pur-1',
    number: 'OC-2026-0001',
    date: '2026-07-01T10:00:00-05:00',
    supplier: {
      id: 'sup-1',
      name: 'Distribuidora Tech Global Ltda',
      ruc: '860124355-1',
      phone: '+57 1 455 8899',
      email: 'ventas@techglobal.com.co',
      address: 'Parque Industrial Almax, Bodega 4, Funza',
      contactName: 'Carlos Mario Duarte'
    },
    items: [
      {
        productId: 'prod-1',
        code: '75010001',
        name: 'Mouse Inalámbrico Ergonómico',
        quantity: 20,
        cost: 15.00,
        taxRate: 15,
        subtotal: 300.00
      },
      {
        productId: 'prod-2',
        code: '75010002',
        name: 'Teclado Mecánico RGB Pro',
        quantity: 10,
        cost: 40.00,
        taxRate: 15,
        subtotal: 400.00
      }
    ],
    subtotal: 700.00,
    taxTotal: 105.00,
    total: 805.00,
    paymentStatus: 'pagado',
    paymentMethod: 'Transferencia',
    notes: 'Abastecimiento de periféricos para stock mensual',
    payments: [
      {
        id: 'pay-pur-1-1',
        date: '2026-07-01T10:05:00-05:00',
        amount: 805.00,
        paymentMethod: 'Transferencia',
        reference: 'TX-948572'
      }
    ]
  },
  {
    id: 'pur-2',
    number: 'OC-2026-0002',
    date: '2026-07-10T14:30:00-05:00',
    supplier: {
      id: 'sup-2',
      name: 'Editorial y Papeles del Norte S.A.',
      ruc: '800543210-9',
      phone: '+57 1 744 1234',
      email: 'pedidos@papelesdelnorte.com',
      address: 'Calle 80 #69-21, Bogotá',
      contactName: 'Martha Lucía Gómez'
    },
    items: [
      {
        productId: 'prod-8',
        code: '75030001',
        name: 'Cuaderno Cuero punteado A5',
        quantity: 30,
        cost: 4.50,
        taxRate: 15,
        subtotal: 135.00
      }
    ],
    subtotal: 135.00,
    taxTotal: 20.25,
    total: 155.25,
    paymentStatus: 'pendiente',
    paymentMethod: 'Crédito',
    notes: 'Compra a crédito de papelería, 30 días de plazo',
    expirationDate: '2026-08-10',
    payments: []
  }
];

export const DEMO_PURCHASE_ORDERS: PurchaseOrder[] = [
  {
    id: 'po-1',
    orderNumber: 'OC-2026-0001',
    date: '2026-09-15T09:00:00-05:00',
    expectedDeliveryDate: '2026-09-25',
    supplier: {
      id: 'sup-1',
      name: 'Distribuidora Global Tech S.A.S',
      ruc: '900123456-1',
      phone: '+57 1 312 9988',
      email: 'ventas@globaltech.com',
      address: 'Zona Industrial Montevideo, Calle 19 #68-45',
      contactName: 'Carlos Ramírez',
      tipoCuenta: 'Crédito',
      diasCredito: 30
    },
    items: [
      {
        productId: 'prod-1',
        code: '75010001',
        name: 'Mouse Inalámbrico Ergonómico',
        quantity: 20,
        cost: 15.00,
        taxRate: 15,
        subtotal: 300.00
      },
      {
        productId: 'prod-2',
        code: '75010002',
        name: 'Teclado Mecánico RGB Pro',
        quantity: 10,
        cost: 40.00,
        taxRate: 15,
        subtotal: 400.00
      }
    ],
    subtotal: 700.00,
    taxTotal: 105.00,
    total: 805.00,
    status: 'recibida',
    paymentTerm: 'Crédito 30 días',
    deliveryAddress: 'Bodega Principal - Av. Central #102',
    buyerName: 'Ing. Rodrigo Mendoza (Compras)',
    notes: 'Pedido de reposición mensual de periféricos. Factura de recepción ya ingresada.',
    linkedPurchaseId: 'pur-1',
    convertedAt: '2026-07-01T10:00:00-05:00'
  },
  {
    id: 'po-2',
    orderNumber: 'OC-2026-0002',
    date: '2026-10-02T11:20:00-05:00',
    expectedDeliveryDate: '2026-10-12',
    supplier: {
      id: 'sup-2',
      name: 'Editorial y Papeles del Norte S.A.',
      ruc: '800543210-9',
      phone: '+57 1 744 1234',
      email: 'pedidos@papelesdelnorte.com',
      address: 'Calle 80 #69-21, Bogotá',
      contactName: 'Martha Lucía Gómez',
      tipoCuenta: 'Crédito',
      diasCredito: 15
    },
    items: [
      {
        productId: 'prod-8',
        code: '75030001',
        name: 'Cuaderno Cuero punteado A5',
        quantity: 50,
        cost: 4.50,
        taxRate: 15,
        subtotal: 225.00
      }
    ],
    subtotal: 225.00,
    taxTotal: 33.75,
    total: 258.75,
    status: 'aprobada',
    paymentTerm: 'Crédito 15 días',
    deliveryAddress: 'Bodega Principal - Av. Central #102',
    buyerName: 'Lic. Laura Benítez (Compras)',
    notes: 'Orden aprobada por gerencia de compras. En espera de despacho del transportista.'
  },
  {
    id: 'po-3',
    orderNumber: 'OC-2026-0003',
    date: '2026-10-06T15:45:00-05:00',
    expectedDeliveryDate: '2026-10-18',
    supplier: {
      id: 'sup-1',
      name: 'Distribuidora Global Tech S.A.S',
      ruc: '900123456-1',
      phone: '+57 1 312 9988',
      email: 'ventas@globaltech.com',
      address: 'Zona Industrial Montevideo, Calle 19 #68-45',
      contactName: 'Carlos Ramírez',
      tipoCuenta: 'Crédito',
      diasCredito: 30
    },
    items: [
      {
        productId: 'prod-3',
        code: '75010003',
        name: 'Monitor LED 24 Pulgadas FHD',
        quantity: 8,
        cost: 110.00,
        taxRate: 15,
        subtotal: 880.00
      }
    ],
    subtotal: 880.00,
    taxTotal: 132.00,
    total: 1012.00,
    status: 'solicitada',
    paymentTerm: 'Transferencia bancaria previa',
    deliveryAddress: 'Bodega Principal - Av. Central #102',
    buyerName: 'Ing. Rodrigo Mendoza (Compras)',
    notes: 'Cotización enviada al proveedor. Pendiente confirmación de fecha de embarque.'
  }
];


