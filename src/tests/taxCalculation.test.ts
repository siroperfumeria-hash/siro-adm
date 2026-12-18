import assert from 'node:assert';
import {
  calculateFiscalObligations,
  CUOTA_FIJA_LEYENDA_LEGAL,
  normalizeFiscalConfig,
  validarPersonaJuridicaCuotaFija,
} from '../lib/fiscalConfig';
import { taxCalculationEngine } from '../services/taxCalculationEngine';

function runTaxTests() {
  console.log('=== Pruebas Motor Tributario Exclusivo Cuota Fija (Ley N.° 822 Nicaragua) ===');

  // 1. Verificar normalización estricta a Cuota Fija
  const cfg = normalizeFiscalConfig({
    cuotaFijaMensualDGI: 850,
    regimenMunicipal: 'IMI_1_PORCIENTO',
    tasaImiAlcaldia: 1,
  });
  assert.strictEqual(cfg.regimenFiscal, 'CUOTA_FIJA');
  assert.strictEqual(cfg.iva.tasa, 0);
  assert.strictEqual(cfg.iva.aplicar, false);
  assert.strictEqual(cfg.esAgenteRetenedorIR, false);
  assert.strictEqual(cfg.desglosarIvaCompras, false);

  // 2. Liquidación Cuota Fija con retenciones sufridas en ventas (2% IR y 1% IMI)
  const oblig = calculateFiscalObligations({
    periodo: '2026-04',
    ventas: [
      { id: 'v1', date: '2026-04-10', subtotal: 40000, taxTotal: 0, total: 40000, status: 'completada' },
    ],
    compras: [
      { id: 'c1', date: '2026-04-12', subtotal: 18000, taxTotal: 0, total: 18000, paymentStatus: 'pagado' },
    ],
    retenciones: [
      { id: 'r1', fecha: '2026-04-10', facturaId: 'v1', monto2Porciento: 300, monto1Porciento: 150, estado: 'activa' },
    ],
    config: cfg,
  });

  assert.strictEqual(oblig.anticipoIr, 850, 'Cuota Fija DGI bruta debe ser 850');
  assert.strictEqual(oblig.anticipoIrNeto, 550, '850 - 300 retención IR = 550 neto DGI');
  assert.strictEqual(oblig.saldoFavorIrSiguienteMes, 0);
  assert.strictEqual(oblig.imiAlcaldia, 400, '1% de 40,000 = 400 IMI');
  assert.strictEqual(oblig.imiAlcaldiaNeto, 250, '400 - 150 retención IMI = 250 neto Alcaldía');
  assert.strictEqual(oblig.totalTributosNetoAPagar, 800, '550 + 250 = 800 total impuestos netos del mes');

  // 3. Arrastre de saldo a favor cuando las retenciones sufridas superan la Cuota Fija
  const obligCarry = calculateFiscalObligations({
    periodo: '2026-05',
    ventas: [
      { id: 'v2', date: '2026-05-10', subtotal: 50000, taxTotal: 0, total: 50000, status: 'completada' },
    ],
    compras: [
      { id: 'c2', date: '2026-05-11', subtotal: 20000, taxTotal: 0, total: 20000, paymentStatus: 'pagado' },
    ],
    retenciones: [
      { id: 'r2', fecha: '2026-05-10', facturaId: 'v2', monto2Porciento: 1200, monto1Porciento: 600, estado: 'activa' },
    ],
    config: cfg,
  });
  assert.strictEqual(obligCarry.anticipoIrNeto, 0, 'DGI neto debe ser 0 cuando retenciones exceden cuota');
  assert.strictEqual(obligCarry.saldoFavorIrSiguienteMes, 350, '1200 - 850 = 350 saldo a favor IR');
  assert.strictEqual(obligCarry.imiAlcaldiaNeto, 0, 'IMI neto debe ser 0 cuando retención 1% excede IMI');
  assert.strictEqual(obligCarry.saldoFavorImiSiguienteMes, 100, '600 - 500 = 100 saldo a favor IMI');

  // 4. Validación legal de Persona Jurídica (Art. 249 Ley 822)
  const pjCheck = validarPersonaJuridicaCuotaFija({
    regimenFiscal: 'CUOTA_FIJA',
    tipoPersona: 'JURIDICA',
    razonSocial: 'COMERCIAL DEMO S.A.',
    ruc: 'J0310000000001',
  });
  assert.strictEqual(pjCheck.esIncompatible, true, 'Sociedad Anónima debe emitir advertencia en Cuota Fija');

  // 5. Leyenda legal obligatoria
  assert(CUOTA_FIJA_LEYENDA_LEGAL.includes('No traslada IVA'), 'Debe incluir leyenda legal de Cuota Fija');

  // 6. Motor TaxCalculationEngine siempre en Cuota Fija
  const perfil = taxCalculationEngine.getPerfil();
  assert.strictEqual(perfil.regimen, 'CUOTA_FIJA');
  assert.strictEqual(perfil.esAgenteRetencionDgi, false);

  console.log('✅ Todas las pruebas del Motor Tributario Cuota Fija pasaron.');
}

runTaxTests();
