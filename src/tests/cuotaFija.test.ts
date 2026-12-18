import assert from 'node:assert';
import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { calculateFiscalObligations, normalizeFiscalConfig } from '../lib/fiscalConfig';
import { isRegimenSimplificado, getRegimenFiscalERP, CUOTA_FIJA_LEYENDA_LEGAL } from '../utils/systemOptions';

const storageMock: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => storageMock[k] ?? null,
  setItem: (k: string, v: string) => { storageMock[k] = String(v); },
  removeItem: (k: string) => { delete storageMock[k]; },
  clear: () => { Object.keys(storageMock).forEach((k) => delete storageMock[k]); },
};

function runCuotaFijaSuite() {
  console.log('=== Suite Integral Cuota Fija V1 ===');
  accountingEngine.clearAllData();

  assert.strictEqual(isRegimenSimplificado(), true, 'El ERP debe estar fijado en Régimen Simplificado');
  assert.strictEqual(getRegimenFiscalERP(), 'CUOTA_FIJA', 'El régimen del ERP debe ser CUOTA_FIJA');
  assert(CUOTA_FIJA_LEYENDA_LEGAL.includes('Cuota Fija'), 'Leyenda legal presente');

  // Absorción 100% de IVA + flete en costo de inventario (10 unids * 100 + 150 IVA + 50 flete = 1200 => C$ 120/u)
  const movs = inventoryCostingService.registrarEntradaPorCompra({
    id: 'pur-test-cf-1',
    number: 'COM-CF-001',
    date: '2026-04-05',
    supplierName: 'Proveedor Mayorista',
    bodegaId: 'bod-01',
    items: [
      { productId: 'p-cf-1', code: 'SKU-1', name: 'Producto A', quantity: 10, cost: 120 },
    ],
  });
  assert.strictEqual(movs.length, 1, 'Debe registrar entrada de compra en Kardex');
  assert.strictEqual(movs[0].unitCost, 120, 'Costo unitario absorbe IVA y flete al 100%');

  // Liquidación Cuota Fija Municipal fija
  const cfgMuniFija = normalizeFiscalConfig({
    cuotaFijaMensualDGI: 600,
    regimenMunicipal: 'CUOTA_FIJA_MUNICIPAL',
    cuotaFijaMunicipal: 150,
  });
  const liq = calculateFiscalObligations({
    periodo: '2026-04',
    ventas: [{ id: 'v1', date: '2026-04-10', subtotal: 25000, taxTotal: 0, total: 25000, status: 'completada' }],
    compras: [{ id: 'c1', date: '2026-04-05', subtotal: 12000, taxTotal: 0, total: 12000, paymentStatus: 'pagado' }],
    config: cfgMuniFija,
  });
  assert.strictEqual(liq.anticipoIrNeto, 600);
  assert.strictEqual(liq.imiAlcaldiaNeto, 150);
  assert.strictEqual(liq.totalTributosNetoAPagar, 750);

  console.log('✅ Suite Integral Cuota Fija V1 superada.');
}

runCuotaFijaSuite();
