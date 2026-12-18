import { r2 } from './dateUtils';

export type MetodoProrrateoGasto = 'VALOR' | 'UNIDADES';
export type ModoCalculoUtilidad = 'SOBRE_COSTO' | 'MARGEN_VENTA';

export interface ProrrateoInputItem {
  id: string;
  quantity: number;
  unitCost: number;
}

export interface ProrrateoResultItem {
  id: string;
  lineSubtotal: number;
  participacionPct: number;
  gastoLinea: number;
  gastoUnitario: number;
  costoPuestoBodega: number;
}

export interface CalculoPrecioVentaInput {
  costoPuestoBodega: number;
  utilidadPorcentaje: number;
  modoUtilidad?: ModoCalculoUtilidad;
  aplicaImpuesto: boolean;
  tasaImpuesto: number;
}

export interface CalculoPrecioVentaResult {
  costoPuestoBodega: number;
  utilidadPorcentaje: number;
  modoUtilidad: ModoCalculoUtilidad;
  utilidadUnitaria: number;
  precioVentaSinIva: number;
  aplicaImpuesto: boolean;
  tasaImpuesto: number;
  impuestoUnitario: number;
  precioVentaConIva: number;
  margenSobreVentaPct: number;
  markupSobreCostoPct: number;
}

const r4 = (n: number): number => Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;

/**
 * Prorratea el total de gastos de compra (flete, aduana, acarreo, seguro, etc.)
 * entre los productos de la compra ya sea proporcionalmente por Valor (Subtotal) o por Unidades.
 * Garantiza que la suma de gastos asignados por línea coincida exactamente al centavo con gastosTotal.
 */
export function prorratearGastosCompra(
  items: ProrrateoInputItem[],
  gastosTotal: number,
  metodo: MetodoProrrateoGasto = 'VALOR'
): ProrrateoResultItem[] {
  const cleanGastos = Math.max(0, r2(gastosTotal));
  if (!items || items.length === 0) return [];

  const prepared = items.map(it => {
    const qty = Math.max(0, Number(it.quantity || 0));
    const unitCost = Math.max(0, Number(it.unitCost || 0));
    const lineSubtotal = r2(qty * unitCost);
    return { id: it.id, qty, unitCost, lineSubtotal };
  });

  const totalValor = prepared.reduce((acc, it) => acc + it.lineSubtotal, 0);
  const totalUnidades = prepared.reduce((acc, it) => acc + it.qty, 0);

  // Si metodo === 'VALOR' pero todos los costos son 0, hacer fallback a UNIDADES si hay unidades
  const effectiveMetodo: MetodoProrrateoGasto =
    metodo === 'VALOR' && totalValor <= 0 && totalUnidades > 0 ? 'UNIDADES' : metodo;

  const baseTotal = effectiveMetodo === 'VALOR' ? totalValor : totalUnidades;

  let asignadoAcumulado = 0;
  // Encontrar el último índice elegible (con peso > 0) para absorber diferencia de redondeo de 0.01
  let lastEligibleIndex = -1;
  prepared.forEach((it, idx) => {
    const peso = effectiveMetodo === 'VALOR' ? it.lineSubtotal : it.qty;
    if (peso > 0) lastEligibleIndex = idx;
  });

  return prepared.map((it, idx) => {
    const peso = effectiveMetodo === 'VALOR' ? it.lineSubtotal : it.qty;
    const participacion = baseTotal > 0 ? peso / baseTotal : 0;

    let gastoLinea = 0;
    if (cleanGastos > 0 && baseTotal > 0 && peso > 0) {
      if (idx === lastEligibleIndex) {
        gastoLinea = r2(Math.max(0, cleanGastos - asignadoAcumulado));
      } else {
        gastoLinea = r2(cleanGastos * participacion);
        asignadoAcumulado = r2(asignadoAcumulado + gastoLinea);
      }
    }

    const gastoUnitario = it.qty > 0 ? r4(gastoLinea / it.qty) : 0;
    const costoPuestoBodega = r4(it.unitCost + gastoUnitario);

    return {
      id: it.id,
      lineSubtotal: it.lineSubtotal,
      participacionPct: r2(participacion * 100),
      gastoLinea,
      gastoUnitario,
      costoPuestoBodega
    };
  });
}

/**
 * Calcula el precio de venta sugerido (Sin Impuesto y Con Impuesto)
 * a partir del costo total unitario (compra + gastos prorrateados), porcentaje de utilidad e impuesto.
 */
export function calcularPrecioVentaItem(input: CalculoPrecioVentaInput): CalculoPrecioVentaResult {
  const costo = Math.max(0, Number(input.costoPuestoBodega || 0));
  const modo: ModoCalculoUtilidad = input.modoUtilidad || 'SOBRE_COSTO';
  let utilidadPct = Math.max(0, Number(input.utilidadPorcentaje || 0));
  if (modo === 'MARGEN_VENTA' && utilidadPct >= 99.9) {
    utilidadPct = 99.9;
  }

  const aplicaImpuesto = Boolean(input.aplicaImpuesto);
  const tasaImpuesto = aplicaImpuesto ? Math.max(0, Number(input.tasaImpuesto || 0)) : 0;

  let precioVentaSinIva = 0;
  if (costo > 0) {
    if (modo === 'MARGEN_VENTA') {
      precioVentaSinIva = r2(costo / (1 - utilidadPct / 100));
    } else {
      precioVentaSinIva = r2(costo * (1 + utilidadPct / 100));
    }
  }

  const utilidadUnitaria = r2(precioVentaSinIva - costo);
  const impuestoUnitario = aplicaImpuesto && tasaImpuesto > 0
    ? r2(precioVentaSinIva * (tasaImpuesto / 100))
    : 0;
  const precioVentaConIva = r2(precioVentaSinIva + impuestoUnitario);

  const markupSobreCostoPct = costo > 0 ? r2((utilidadUnitaria / costo) * 100) : 0;
  const margenSobreVentaPct = precioVentaSinIva > 0 ? r2((utilidadUnitaria / precioVentaSinIva) * 100) : 0;

  return {
    costoPuestoBodega: r2(costo),
    utilidadPorcentaje: r2(utilidadPct),
    modoUtilidad: modo,
    utilidadUnitaria,
    precioVentaSinIva,
    aplicaImpuesto,
    tasaImpuesto,
    impuestoUnitario,
    precioVentaConIva,
    margenSobreVentaPct,
    markupSobreCostoPct
  };
}

/**
 * Recalcula el precio base (sin IVA) y el porcentaje de utilidad real cuando el usuario
 * edita manualmente el precio de venta final (ej. para redondear a un precio comercial).
 */
export function recalcularUtilidadDesdePrecioFinal(params: {
  costoPuestoBodega: number;
  precioVentaConIva: number;
  modoUtilidad?: ModoCalculoUtilidad;
  aplicaImpuesto: boolean;
  tasaImpuesto: number;
}): CalculoPrecioVentaResult {
  const costo = Math.max(0, Number(params.costoPuestoBodega || 0));
  const finalPrice = Math.max(0, Number(params.precioVentaConIva || 0));
  const modo: ModoCalculoUtilidad = params.modoUtilidad || 'SOBRE_COSTO';
  const aplicaImpuesto = Boolean(params.aplicaImpuesto);
  const tasa = aplicaImpuesto ? Math.max(0, Number(params.tasaImpuesto || 0)) : 0;

  const precioVentaSinIva = tasa > 0 ? r2(finalPrice / (1 + tasa / 100)) : r2(finalPrice);
  const impuestoUnitario = tasa > 0 ? r2(finalPrice - precioVentaSinIva) : 0;
  const utilidadUnitaria = r2(precioVentaSinIva - costo);

  const markupSobreCostoPct = costo > 0 ? r2((utilidadUnitaria / costo) * 100) : 0;
  const margenSobreVentaPct = precioVentaSinIva > 0 ? r2((utilidadUnitaria / precioVentaSinIva) * 100) : 0;
  const utilidadPorcentaje = modo === 'MARGEN_VENTA' ? margenSobreVentaPct : markupSobreCostoPct;

  return {
    costoPuestoBodega: r2(costo),
    utilidadPorcentaje,
    modoUtilidad: modo,
    utilidadUnitaria,
    precioVentaSinIva,
    aplicaImpuesto,
    tasaImpuesto: tasa,
    impuestoUnitario,
    precioVentaConIva: r2(finalPrice),
    margenSobreVentaPct,
    markupSobreCostoPct
  };
}

/**
 * Estima el porcentaje de utilidad inicial a partir del precio actual de catálogo y un costo dado.
 */
export function inferirUtilidadInicial(
  costoPuestoBodega: number,
  precioCatalogoSinIva: number,
  modoUtilidad: ModoCalculoUtilidad = 'SOBRE_COSTO',
  defaultUtilidadPct: number = 30
): number {
  if (costoPuestoBodega > 0 && precioCatalogoSinIva > 0) {
    if (modoUtilidad === 'MARGEN_VENTA') {
      const m = ((precioCatalogoSinIva - costoPuestoBodega) / precioCatalogoSinIva) * 100;
      return r2(Math.max(0, Math.min(99, m)));
    }
    const u = ((precioCatalogoSinIva - costoPuestoBodega) / costoPuestoBodega) * 100;
    return r2(Math.max(0, u));
  }
  return defaultUtilidadPct;
}
