import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import net from 'net';
import { spawn, type ChildProcess } from 'child_process';
import { WebSocket } from 'ws';
import {
  computeEffectiveCodeStatus,
  executeAtomicRedeem,
  executeAtomicSpin,
  generateClubCodes,
  issueClubCodeForSale,
  isValidSiroCodeFormat,
  restoreProbabilityVersion,
  validateAndSaveProbabilities,
  type SiroClubStoreAdapter,
} from '../services/siroClubService';
import type { SiroClubPrize } from '../types';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

function createMemoryStore(): SiroClubStoreAdapter {
  const cols = new Map<string, Map<string, any>>();
  const ensureCol = (name: string) => {
    let m = cols.get(name);
    if (!m) {
      m = new Map();
      cols.set(name, m);
    }
    return m;
  };
  return {
    getCollection: async (name) => Array.from(ensureCol(name).values()),
    setDoc: async (name, id, data) => {
      ensureCol(name).set(id, JSON.parse(JSON.stringify(data)));
      return data;
    },
    getDoc: async (name, id) => {
      const val = ensureCol(name).get(id);
      return val ? JSON.parse(JSON.stringify(val)) : null;
    },
    deleteDoc: async (name, id) => {
      ensureCol(name).delete(id);
    },
    getPool: () => null,
  };
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServerHealth(baseUrl: string, timeoutMs = 15000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function extractSetCookies(res: Response): string[] {
  const headersAny = res.headers as any;
  if (typeof headersAny.getSetCookie === 'function') {
    return headersAny.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function parseCookieMap(setCookieHeaders: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of setCookieHeaders) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      out[firstPart.slice(0, eqIdx).trim()] = firstPart.slice(eqIdx + 1).trim();
    }
  }
  return out;
}

async function runUnitTests() {
  console.log('\n--- SIRO CLUB Service Unit Tests ---');
  const store = createMemoryStore();

  // 1. Seed 2 prizes summing to 100%
  const nowIso = new Date().toISOString();
  const p1: SiroClubPrize = {
    id: 'p_10',
    name: '10% Descuento SIRO',
    prizeType: 'descuento_porcentaje',
    discountPercent: 10,
    availableQty: 50,
    claimedQty: 0,
    probability: 70,
    status: 'ACTIVO',
    displayOrder: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const p2: SiroClubPrize = {
    id: 'p_25',
    name: '25% Descuento VIP',
    prizeType: 'descuento_porcentaje',
    discountPercent: 25,
    availableQty: 20,
    claimedQty: 0,
    probability: 30,
    status: 'ACTIVO',
    displayOrder: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await store.setDoc('siro_club_prizes', p1.id, p1);
  await store.setDoc('siro_club_prizes', p2.id, p2);

  // 2. Probability validation != 100 must throw
  let rejectedBadProb = false;
  try {
    await validateAndSaveProbabilities(store, {
      allocations: [
        { prizeId: 'p_10', probability: 50 },
        { prizeId: 'p_25', probability: 40 },
      ],
      label: 'Inválida',
      actor: 'tester',
    });
  } catch {
    rejectedBadProb = true;
  }
  assert(rejectedBadProb, 'validateAndSaveProbabilities rechaza sumas distintas de 100%');

  // 3. Valid probability save creates version v1, then v2, then restores v1
  const v1Save = await validateAndSaveProbabilities(store, {
    allocations: [
      { prizeId: 'p_10', probability: 80 },
      { prizeId: 'p_25', probability: 20 },
    ],
    label: 'Configuración base 80/20',
    actor: 'tester',
  });
  assert(v1Save.version.versionNumber === 1, 'Guarda versión #1 cuando suma 100.00%');

  await validateAndSaveProbabilities(store, {
    allocations: [
      { prizeId: 'p_10', probability: 60 },
      { prizeId: 'p_25', probability: 40 },
    ],
    label: 'Campaña 60/40',
    actor: 'tester',
  });
  const restored = await restoreProbabilityVersion(store, v1Save.version.id, 'tester');
  const restoredP1 = restored.prizes.find((x) => x.id === 'p_10');
  assert(restoredP1?.probability === 80, 'restoreProbabilityVersion restaura exactamente la distribución 80/20');

  // 4. Generate unique SIRO-XXXX-XXXX codes without PII & test expiration
  const gen = await generateClubCodes(store, {
    quantity: 5,
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    actor: 'tester',
  });
  const uniqueSet = new Set(gen.codes.map((c) => c.code));
  assert(
    gen.codes.length === 5 &&
      uniqueSet.size === 5 &&
      gen.codes.every((c) => isValidSiroCodeFormat(c.code) && !(c as any).customerEmail && !(c as any).customerPhone),
    'generateClubCodes genera códigos únicos SIRO-XXXX-XXXX sin PII'
  );

  const expiredGen = await generateClubCodes(store, {
    quantity: 1,
    expiresAt: new Date(Date.now() - 60000).toISOString(),
    actor: 'tester',
  });
  assert(
    computeEffectiveCodeStatus(expiredGen.codes[0]) === 'VENCIDO',
    'computeEffectiveCodeStatus detecta automáticamente códigos expirados como VENCIDO'
  );

  // 5. Atomic spin + double-spin rejection + atomic redeem + double-redeem rejection
  const activeCode = gen.codes[0].code;
  const spinRes = await executeAtomicSpin(store, activeCode, { actor: 'tester' });
  assert(
    spinRes.code.status === 'RECLAMADO' && Boolean(spinRes.prize?.id),
    'executeAtomicSpin transiciona DISPONIBLE -> RECLAMADO y asigna premio'
  );

  let blockedSecondSpin = false;
  try {
    await executeAtomicSpin(store, activeCode, { actor: 'tester' });
  } catch {
    blockedSecondSpin = true;
  }
  assert(blockedSecondSpin, 'executeAtomicSpin bloquea segundo giro del mismo código');

  const redeemRes = await executeAtomicRedeem(store, {
    code: activeCode,
    orderRef: 'FAC-TEST-001',
    saleSubtotal: 1000,
    actor: 'tester',
  });
  assert(
    redeemRes.code.status === 'UTILIZADO' && redeemRes.discountAmount > 0,
    'executeAtomicRedeem transiciona RECLAMADO -> UTILIZADO y calcula descuento'
  );

  let blockedSecondRedeem = false;
  try {
    await executeAtomicRedeem(store, {
      code: activeCode,
      orderRef: 'FAC-TEST-002',
      saleSubtotal: 500,
      actor: 'tester',
    });
  } catch {
    blockedSecondRedeem = true;
  }
  assert(blockedSecondRedeem, 'executeAtomicRedeem impide doble canje del código utilizado');

  // 6. Expired code cannot spin or redeem
  let blockedExpiredSpin = false;
  try {
    await executeAtomicSpin(store, expiredGen.codes[0].code, { actor: 'tester' });
  } catch {
    blockedExpiredSpin = true;
  }
  assert(blockedExpiredSpin, 'executeAtomicSpin rechaza códigos vencidos');

  // 7. issueClubCodeForSale reuses existing DISPONIBLE codes, marks HABILITADO, never repeats, and fails when pool is empty
  const poolCodes = gen.codes.slice(1).map((c) => c.code);
  const firstAssigned = await issueClubCodeForSale(store, {
    orderRef: 'FAC-VOUCHER-01',
    clientName: 'Cliente Uno',
    actor: 'tester',
  });
  assert(
    poolCodes.includes(firstAssigned.code) &&
      firstAssigned.status === 'HABILITADO' &&
      firstAssigned.orderRef === 'FAC-VOUCHER-01',
    'issueClubCodeForSale reutiliza un código existente y lo marca como HABILITADO'
  );

  const sameInvoiceAgain = await issueClubCodeForSale(store, {
    orderRef: 'FAC-VOUCHER-01',
    actor: 'tester',
  });
  assert(
    sameInvoiceAgain.code === firstAssigned.code,
    'issueClubCodeForSale es idempotente para la misma factura'
  );

  let blockedReuse = false;
  try {
    await issueClubCodeForSale(store, {
      orderRef: 'FAC-VOUCHER-99',
      code: firstAssigned.code,
      actor: 'tester',
    });
  } catch {
    blockedReuse = true;
  }
  assert(blockedReuse, 'issueClubCodeForSale impide repetir un código ya habilitado en otra factura');

  // Spin & redeem directly on a HABILITADO code
  const enabledSpin = await executeAtomicSpin(store, firstAssigned.code, { actor: 'tester' });
  assert(
    enabledSpin.code.status === 'RECLAMADO',
    'executeAtomicSpin permite girar la ruleta con un código HABILITADO'
  );
  const enabledRedeem = await executeAtomicRedeem(store, {
    code: firstAssigned.code,
    orderRef: 'FAC-REDEEM-01',
    saleSubtotal: 500,
    actor: 'tester',
  });
  assert(
    enabledRedeem.code.status === 'UTILIZADO',
    'executeAtomicRedeem permite canjear un código previamente HABILITADO'
  );

  // Consume remaining 3 available codes and verify 5th call rejects (never invents)
  const assignedSet = new Set<string>([firstAssigned.code]);
  for (let idx = 2; idx <= 4; idx++) {
    const nextAssigned = await issueClubCodeForSale(store, {
      orderRef: `FAC-VOUCHER-0${idx}`,
      actor: 'tester',
    });
    assert(
      !assignedSet.has(nextAssigned.code) && poolCodes.includes(nextAssigned.code),
      `issueClubCodeForSale asigna código único existente #${idx}`
    );
    assignedSet.add(nextAssigned.code);
  }

  let blockedEmptyPool = false;
  try {
    await issueClubCodeForSale(store, {
      orderRef: 'FAC-VOUCHER-EMPTY',
      actor: 'tester',
    });
  } catch {
    blockedEmptyPool = true;
  }
  assert(blockedEmptyPool, 'issueClubCodeForSale no inventa códigos cuando el pool está vacío');
}

async function runLiveApiAndWsTests() {
  console.log('\n--- SIRO ADMIN Live REST API & WebSocket Tests ---');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siro-admin-test-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const setupToken = crypto.randomBytes(24).toString('hex');
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encKey = crypto.randomBytes(32).toString('hex');

  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child: ChildProcess = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      SIGMA_DATA_DIR: tmpDir,
      SETUP_TOKEN: setupToken,
      SESSION_SECRET: sessionSecret,
      ENCRYPTION_KEY: encKey,
      ADMIN_PASSWORD: '',
      BOOTSTRAP_ADMIN_PASSWORD: '',
    },
    stdio: ['ignore', 'ignore', 'ignore'],
  });

  try {
    const ready = await waitForServerHealth(baseUrl, 20000);
    assert(ready, 'Servidor Express SIRO ADMIN levanta y responde /api/health');
    if (!ready) return;

    const adminPass = 'SiroAdminSegura#2026!';
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Setup-Token': setupToken,
      },
      body: JSON.stringify({
        username: 'siroadmin',
        name: 'Administrador SIRO',
        email: 'admin@siro.local',
        password: adminPass,
        pin: '4829',
      }),
    });
    assert(setupRes.status === 201, 'Setup inicial de administrador SIRO exitoso');

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'siroadmin', password: adminPass }),
    });
    const setCookies = extractSetCookies(loginRes);
    const cookieMap = parseCookieMap(setCookies);
    const cookieHeader = Object.entries(cookieMap)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    assert(loginRes.status === 200 && Boolean(cookieMap.sigma_erp_csrf), 'Login admin emite sesión y cookie CSRF');

    const authJsonHeaders = {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
      'X-CSRF-Token': cookieMap.sigma_erp_csrf,
    };

    // Connect WebSocket client on /ws
    const wsConnected = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          Origin: baseUrl,
          Cookie: cookieHeader,
        },
      });
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        resolve(false);
      }, 4000);
      ws.on('message', (raw) => {
        try {
          const parsed = JSON.parse(String(raw));
          if (parsed?.type === 'siro:connected') {
            clearTimeout(timer);
            ws.close();
            resolve(true);
          }
        } catch {}
      });
      ws.on('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    assert(wsConnected, 'WebSocket /ws conecta y entrega handshake siro:connected');

    // Create perfume product with internal cost
    const prodRes = await fetch(`${baseUrl}/api/siro/products`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        name: 'SIRO Oud Nocturne 100ml',
        brand: 'SIRO',
        category: 'Perfumería Nicho',
        collection: 'Noir Reserve',
        price: 3200,
        cost: 1250,
        stock: 10,
        minStock: 3,
        gender: 'Unisex',
        olfactoryFamily: 'Amaderada Oriental',
        topNotes: 'Bergamota, Azafrán',
        heartNotes: 'Rosa de Damasco, Oud',
        baseNotes: 'Ámbar gris, Vainilla',
        size: '100 ml',
      }),
    });
    const createdProd = await prodRes.json();
    assert(prodRes.status === 201 && createdProd?.id, 'POST /api/siro/products crea perfume con ficha olfativa');

    // Verify public catalog omits cost!
    const pubCatRes = await fetch(`${baseUrl}/api/catalog/v1/products`);
    const pubCatData = await pubCatRes.json();
    const pubItem = Array.isArray(pubCatData?.products)
      ? pubCatData.products.find((p: any) => p.id === createdProd.id)
      : null;
    assert(
      pubCatRes.status === 200 && Boolean(pubItem) && pubItem.cost === undefined && pubItem.price === 3200,
      'GET /api/catalog/v1/products expone precio público y omite costo interno'
    );

    // Prevent negative stock via /api/siro/inventory/adjust
    const negRes = await fetch(`${baseUrl}/api/siro/inventory/adjust`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        productId: createdProd.id,
        type: 'salida',
        quantity: 99,
        reason: 'Prueba stock negativo',
      }),
    });
    assert(negRes.status === 400, 'POST /api/siro/inventory/adjust bloquea salidas superiores al stock (400)');

    // Create storage space
    const spaceRes = await fetch(`${baseUrl}/api/siro/spaces`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        name: 'Vitrina Boutique Principal',
        code: 'VIT-01',
        location: 'Tienda Centro',
        capacity: 150,
        status: 'ACTIVO',
      }),
    });
    assert(spaceRes.status === 201, 'POST /api/siro/spaces crea espacio de almacenamiento');

    // Verify SIRO returns (sellable restocks + damaged logs loss without restocking)
    const saleRes = await fetch(`${baseUrl}/api/ventas`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        number: 'FAC-SIRO-001',
        date: new Date().toISOString().slice(0, 10),
        client: { id: 'cli-1', name: 'Cliente Prueba', ruc: 'CF' },
        items: [{ productId: createdProd.id, name: createdProd.name, quantity: 3, price: 3200, subtotal: 9600 }],
        subtotal: 9600,
        taxTotal: 0,
        discountTotal: 0,
        total: 9600,
        status: 'completada',
      }),
    });
    const createdSale = await saleRes.json();
    const saleId = String(createdSale?.id || '');
    assert(saleRes.ok && Boolean(saleId), 'POST /api/ventas crea factura origen para prueba de devoluciones');

    const retSellableRes = await fetch(`${baseUrl}/api/siro/returns`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        invoiceId: saleId,
        condition: 'sellable',
        reason: 'Cambio de fragancia sellada',
        items: [{ productId: createdProd.id, quantity: 2, price: 3200 }],
      }),
    });
    assert(retSellableRes.status === 201, 'POST /api/siro/returns (sellable) registra nota de crédito');

    const afterSellableRes = await fetch(`${baseUrl}/api/siro/products`, { headers: { Cookie: cookieHeader } });
    const afterSellableData = await afterSellableRes.json();
    const afterProd1 = afterSellableData.products.find((p: any) => p.id === createdProd.id);
    assert(Number(afterProd1?.stock) === 12, 'Devolución vendible incrementa el stock de 10 -> 12');

    const retDamagedRes = await fetch(`${baseUrl}/api/siro/returns`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        invoiceId: saleId,
        condition: 'damaged',
        reason: 'Frasco roto',
        items: [{ productId: createdProd.id, quantity: 1, price: 3200 }],
      }),
    });
    assert(retDamagedRes.status === 201, 'POST /api/siro/returns (damaged) registra devolución dañada');

    const afterDamagedRes = await fetch(`${baseUrl}/api/siro/products`, { headers: { Cookie: cookieHeader } });
    const afterDamagedData = await afterDamagedRes.json();
    const afterProd2 = afterDamagedData.products.find((p: any) => p.id === createdProd.id);
    assert(Number(afterProd2?.stock) === 12, 'Devolución dañada NO incrementa existencias vendibles (permanece en 12)');

    // -----------------------------------------------------------------------
    // Gestor de fichas de productos: separación ERP vs ficha, colecciones
    // múltiples y control de publicación (borrador / publicado / archivado)
    // -----------------------------------------------------------------------
    const colARes = await fetch(`${baseUrl}/api/siro/collections`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({ name: 'Noches de Ámbar', isActive: true }),
    });
    const colA = await colARes.json();
    const colBRes = await fetch(`${baseUrl}/api/siro/collections`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({ name: 'Lujo Nicho', isActive: true }),
    });
    const colB = await colBRes.json();
    assert(colARes.status === 201 && colBRes.status === 201, 'Crea colecciones múltiples para pruebas de ficha');

    const sheetPutRes = await fetch(`${baseUrl}/api/siro/product-sheets/${encodeURIComponent(createdProd.id)}`, {
      method: 'PUT',
      headers: authJsonHeaders,
      body: JSON.stringify({
        name: 'SIRO Oud Royal Edition',
        brand: 'SIRO Privé',
        gender: 'Unisex',
        sizeMl: 100,
        concentration: 'Extrait de Parfum',
        description: 'Fragancia intensa de oud ahumado, azafrán y ámbar mineral.',
        olfactoryFamily: 'Amaderada',
        topNotes: 'Azafrán, Bergamota',
        heartNotes: 'Rosa Damascena, Incienso',
        baseNotes: 'Oud, Ámbar, Vainilla',
        mainAccords: ['Amaderado', 'Oud', 'Ámbar'],
        recommendedSeason: ['Otoño', 'Invierno'],
        usageOccasion: ['Noche / Fiesta', 'Evento Formal'],
        collectionIds: [colA.id, colB.id],
        tags: ['Nicho', 'Edición Limitada'],
        catalogStatus: 'publicado',
        // Intento explícito de sobreescribir campos ERP contables/comerciales desde la ficha:
        price: 99999,
        cost: 1,
        stock: 999,
        code: 'HACKED-CODE',
      }),
    });
    const updatedSheet = await sheetPutRes.json();
    assert(
      sheetPutRes.status === 200 &&
        updatedSheet.name === 'SIRO Oud Royal Edition' &&
        updatedSheet.concentration === 'Extrait de Parfum' &&
        Number(updatedSheet.sizeMl) === 100 &&
        Array.isArray(updatedSheet.collectionIds) &&
        updatedSheet.collectionIds.length === 2,
      'PUT /api/siro/product-sheets/:id actualiza ficha olfativa y asigna múltiples colecciones sin duplicar producto'
    );
    assert(
      Number(updatedSheet.price) === Number(createdProd.price) &&
        Number(updatedSheet.cost) === Number(createdProd.cost) &&
        Number(updatedSheet.stock) === 12 &&
        updatedSheet.code === createdProd.code,
      'PUT /api/siro/product-sheets/:id preserva intactos price, cost, stock y code del ERP'
    );

    // Cambiar a borrador debe ocultar el producto de la API pública
    const draftRes = await fetch(`${baseUrl}/api/siro/product-sheets/${encodeURIComponent(createdProd.id)}/status`, {
      method: 'PATCH',
      headers: authJsonHeaders,
      body: JSON.stringify({ catalogStatus: 'borrador' }),
    });
    const pubWhenDraftRes = await fetch(`${baseUrl}/api/catalog/v1/products`);
    const pubWhenDraft = await pubWhenDraftRes.json();
    const pubColWhenDraftRes = await fetch(`${baseUrl}/api/catalog/v1/collections`);
    const pubColWhenDraft = await pubColWhenDraftRes.json();
    const pubDetailWhenDraft = await fetch(`${baseUrl}/api/catalog/v1/products/${encodeURIComponent(createdProd.id)}`);
    const colAEntryDraft = (pubColWhenDraft?.collections || []).find((c: any) => c.id === colA.id);
    assert(
      draftRes.status === 200 &&
        !(pubWhenDraft?.products || []).some((p: any) => p.id === createdProd.id) &&
        !(colAEntryDraft?.products || []).some((p: any) => p.id === createdProd.id) &&
        pubDetailWhenDraft.status === 404,
      'Estado borrador oculta el perfume de /api/catalog/v1/products, /products/:id y /collections'
    );

    // Cambiar a archivado también lo mantiene oculto
    const archRes = await fetch(`${baseUrl}/api/siro/product-sheets/${encodeURIComponent(createdProd.id)}/status`, {
      method: 'PATCH',
      headers: authJsonHeaders,
      body: JSON.stringify({ catalogStatus: 'archivado' }),
    });
    const pubWhenArchRes = await fetch(`${baseUrl}/api/catalog/v1/products`);
    const pubWhenArch = await pubWhenArchRes.json();
    assert(
      archRes.status === 200 && !(pubWhenArch?.products || []).some((p: any) => p.id === createdProd.id),
      'Estado archivado excluye el perfume del catálogo público'
    );

    // Republicar lo vuelve a exponer con toda la ficha enriquecida y sin costo
    const repubRes = await fetch(`${baseUrl}/api/siro/product-sheets/${encodeURIComponent(createdProd.id)}/status`, {
      method: 'PATCH',
      headers: authJsonHeaders,
      body: JSON.stringify({ catalogStatus: 'publicado' }),
    });
    const pubRepubRes = await fetch(`${baseUrl}/api/catalog/v1/products/${encodeURIComponent(createdProd.id)}`);
    const pubRepubData = await pubRepubRes.json();
    const sheetsListRes = await fetch(`${baseUrl}/api/siro/product-sheets`, { headers: { Cookie: cookieHeader } });
    const sheetsListData = await sheetsListRes.json();
    const matchingSheets = (sheetsListData?.sheets || []).filter((p: any) => p.id === createdProd.id);
    assert(
      repubRes.status === 200 &&
        pubRepubRes.status === 200 &&
        pubRepubData?.product?.cost === undefined &&
        pubRepubData?.product?.concentration === 'Extrait de Parfum' &&
        Array.isArray(pubRepubData?.product?.collections) &&
        pubRepubData.product.collections.length === 2 &&
        matchingSheets.length === 1,
      'Estado publicado expone ficha completa con múltiples colecciones en /catalog/v1 sin duplicar el producto ni filtrar costo'
    );

    // Verificar diagnóstico de movimientos de inventario / llave foránea antes de eliminar
    const fkDiagRes = await fetch(
      `${baseUrl}/api/siro/products/${encodeURIComponent(createdProd.id)}/fk-diagnostics`,
      { headers: { Cookie: cookieHeader } }
    );
    const fkDiag = await fkDiagRes.json();
    assert(
      fkDiagRes.status === 200 &&
        fkDiag?.code === 'FK_CONSTRAINT_CONFLICT' &&
        Array.isArray(fkDiag?.blockingMovements) &&
        fkDiag.blockingMovements.length >= 1,
      'GET /api/siro/products/:id/fk-diagnostics lista los movimientos de inventario vinculados al perfume'
    );

    // Eliminar producto permanentemente y validar limpieza en colecciones y catálogo público
    const delRes = await fetch(`${baseUrl}/api/siro/products/${encodeURIComponent(createdProd.id)}`, {
      method: 'DELETE',
      headers: authJsonHeaders,
    });
    const delBody = await delRes.json();
    const afterDelListRes = await fetch(`${baseUrl}/api/siro/products?includeArchived=true`, {
      headers: { Cookie: cookieHeader },
    });
    const afterDelList = await afterDelListRes.json();
    const afterDelPubRes = await fetch(`${baseUrl}/api/catalog/v1/products`);
    const afterDelPub = await afterDelPubRes.json();
    const afterDelColsRes = await fetch(`${baseUrl}/api/siro/collections`, {
      headers: { Cookie: cookieHeader },
    });
    const afterDelCols = await afterDelColsRes.json();
    const stillInAnyCol = (afterDelCols?.collections || []).some((c: any) =>
      Array.isArray(c.productIds) && c.productIds.includes(createdProd.id)
    );
    assert(
      delRes.status === 200 &&
        delBody?.ok === true &&
        !(afterDelList?.products || []).some((p: any) => p.id === createdProd.id) &&
        !(afterDelPub?.products || []).some((p: any) => p.id === createdProd.id) &&
        !stillInAnyCol,
      'DELETE /api/siro/products/:id elimina el producto y limpia sus referencias en colecciones y catálogo público'
    );

    // Validar encabezados estrictos anti-caché en /api/catalog/v1/* y endpoint de sincronización/limpieza
    const cacheCtrl = String(afterDelPubRes.headers.get('cache-control') || '').toLowerCase();
    const cdnCacheCtrl = String(afterDelPubRes.headers.get('cdn-cache-control') || '').toLowerCase();
    const vercelCacheCtrl = String(afterDelPubRes.headers.get('vercel-cdn-cache-control') || '').toLowerCase();
    assert(
      cacheCtrl.includes('no-store') && cdnCacheCtrl === 'no-store' && vercelCacheCtrl === 'no-store',
      'GET /api/catalog/v1/products responde con Cache-Control/CDN no-store'
    );

    const refreshRes = await fetch(`${baseUrl}/api/siro/catalog/sync-refresh`, {
      method: 'POST',
      headers: authJsonHeaders,
    });
    const refreshBody = await refreshRes.json();
    const refreshViews = Array.isArray(refreshBody?.views) ? refreshBody.views.map((v: any) => v.view) : [];
    assert(
      refreshRes.status === 200 &&
        refreshBody?.ok === true &&
        refreshBody?.allInSync === true &&
        refreshViews.includes('catalogo_productos_siro') &&
        refreshViews.includes('catalogo_colecciones_siro') &&
        refreshViews.includes('catalogo_categorias_siro') &&
        refreshViews.includes('catalogo_atributos_siro') &&
        refreshViews.includes('catalogo_siro_club_premios'),
      'POST /api/siro/catalog/sync-refresh verifica las 5 vistas públicas y limpia caché'
    );

    // -----------------------------------------------------------------------
    // Pedidos WhatsApp / Web: NO descuentan stock al enviarse; solo al confirmar
    // -----------------------------------------------------------------------
    const waProdRes = await fetch(`${baseUrl}/api/siro/products`, {
      method: 'POST',
      headers: authJsonHeaders,
      body: JSON.stringify({
        name: 'SIRO WhatsApp Control 100ml',
        brand: 'SIRO',
        category: 'Perfumería',
        price: 150,
        cost: 60,
        stock: 5,
        minStock: 1,
        catalogStatus: 'publicado',
      }),
    });
    const waProd = await waProdRes.json();

    const waOrder1Res = await fetch(`${baseUrl}/api/catalog/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'whatsapp',
        customerName: 'Cliente Prueba Cancelar',
        items: [{ id: waProd.id, quantity: 2 }],
      }),
    });
    const waOrder1 = await waOrder1Res.json();
    const afterWa1ListRes = await fetch(`${baseUrl}/api/siro/products`, { headers: { Cookie: cookieHeader } });
    const afterWa1List = await afterWa1ListRes.json();
    const stockAfterOrder1 = Number(
      (afterWa1List?.products || []).find((p: any) => p.id === waProd.id)?.stock ?? -1
    );
    assert(
      waOrder1Res.status === 201 &&
        waOrder1?.status === 'pendiente' &&
        waOrder1?.stockDeducted === false &&
        stockAfterOrder1 === 5,
      'POST /api/catalog/v1/orders (WhatsApp) registra pendiente SIN descontar stock'
    );

    const cancelRes = await fetch(`${baseUrl}/api/siro/web-orders/${encodeURIComponent(waOrder1.orderId)}/cancel`, {
      method: 'POST',
      headers: authJsonHeaders,
    });
    const cancelData = await cancelRes.json();
    const afterCancelListRes = await fetch(`${baseUrl}/api/siro/products`, { headers: { Cookie: cookieHeader } });
    const afterCancelList = await afterCancelListRes.json();
    const stockAfterCancel = Number(
      (afterCancelList?.products || []).find((p: any) => p.id === waProd.id)?.stock ?? -1
    );
    assert(
      cancelRes.status === 200 && cancelData?.order?.status === 'cancelado' && stockAfterCancel === 5,
      'POST /api/siro/web-orders/:id/cancel cancela pedido sin modificar stock'
    );

    const waOrder2Res = await fetch(`${baseUrl}/api/catalog/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'whatsapp',
        customerName: 'Cliente Prueba Confirmar',
        items: [{ id: waProd.id, quantity: 2 }],
      }),
    });
    const waOrder2 = await waOrder2Res.json();
    const confirmRes = await fetch(`${baseUrl}/api/siro/web-orders/${encodeURIComponent(waOrder2.orderId)}/confirm`, {
      method: 'POST',
      headers: authJsonHeaders,
    });
    const confirmData = await confirmRes.json();
    const afterConfirmListRes = await fetch(`${baseUrl}/api/siro/products`, { headers: { Cookie: cookieHeader } });
    const afterConfirmList = await afterConfirmListRes.json();
    const stockAfterConfirm = Number(
      (afterConfirmList?.products || []).find((p: any) => p.id === waProd.id)?.stock ?? -1
    );
    const doubleConfirmRes = await fetch(
      `${baseUrl}/api/siro/web-orders/${encodeURIComponent(waOrder2.orderId)}/confirm`,
      { method: 'POST', headers: authJsonHeaders }
    );
    assert(
      confirmRes.status === 200 &&
        confirmData?.order?.status === 'confirmado' &&
        stockAfterConfirm === 3 &&
        doubleConfirmRes.status === 400,
      'POST /api/siro/web-orders/:id/confirm descuenta stock una sola vez y bloquea doble confirmación'
    );
  } finally {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {}
      }
    }
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  await runUnitTests();
  await runLiveApiAndWsTests();

  console.log(`\nSIRO ADMIN Test Suite: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Error fatal ejecutando siroAdmin.test.ts:', err);
  process.exit(1);
});
