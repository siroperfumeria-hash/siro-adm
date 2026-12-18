import { 
  Product, 
  InventoryMovement, 
  InventoryAdjustment, 
  InvoiceItem, 
  Invoice, 
  CreditDebitNote, 
  Bodega, 
  PoliticaCosteoEmpresa, 
  MetodoCosteoInventario, 
  CapaInventarioPEPS, 
  AutorizacionStockNegativo, 
  ConciliacionInventarioMayor,
  AlertaExclusionCuotaFija
} from '../types';
import { accountingEngine } from './accountingEngine';
import { TOPES_LEGALES_CUOTA_FIJA } from '../lib/fiscalConfig';
import { hoyLocal, r2 } from '../utils/dateUtils';

const KARDEX_STORAGE_KEY = 'erp_kardex_movements_v2';
const CAPAS_STORAGE_KEY = 'erp_kardex_peps_capas_v2';
const POLITICA_STORAGE_KEY = 'erp_inventario_politica_costeo_v1';
const BODEGAS_STORAGE_KEY = 'inv_bodegas';

export const POLITICA_COSTEO_DEFAULT: PoliticaCosteoEmpresa = {
  metodo: 'PROMEDIO_PONDERADO',
  permitirStockNegativo: false,
  cuentaInventarioPredeterminada: '',
  cuentaCostoVentasPredeterminada: '',
  cuentaMermasPredeterminada: '',
  cuentaFaltantesPredeterminada: '',
  cuentaSobrantesPredeterminada: '',
  baseLegalNicaragua: 'Régimen Simplificado de Cuota Fija (Ley N.° 822): Valuación por Costo Promedio Ponderado o PEPS absorbiendo el 100% del IVA de compras y fletes al costo.'
};

export const DEFAULT_BODEGAS: Bodega[] = [
  {
    id: 'bod-01',
    code: 'BOD-01',
    name: 'Bodega Principal - Central',
    location: 'Sede Central - Managua',
    description: 'Almacenamiento primario y despacho comercial',
    isDefault: true,
    status: 'Activa'
  },
  {
    id: 'bod-02',
    code: 'BOD-02',
    name: 'Bodega Auxiliar - Sala de Ventas',
    location: 'Piso de Exhibición y Caja',
    description: 'Stock inmediato para despacho directo de mostrador',
    isDefault: false,
    status: 'Activa'
  }
];

class InventoryCostingService {
  private movements: InventoryMovement[] = [];
  private capasPEPS: CapaInventarioPEPS[] = [];
  private politica: PoliticaCosteoEmpresa = { ...POLITICA_COSTEO_DEFAULT };
  private bodegas: Bodega[] = [...DEFAULT_BODEGAS];

  constructor() {
    this.init();
  }

  public init(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const storedPol = localStorage.getItem(POLITICA_STORAGE_KEY);
      if (storedPol) {
        this.politica = { ...POLITICA_COSTEO_DEFAULT, ...JSON.parse(storedPol) };
      }
    } catch {
      this.politica = { ...POLITICA_COSTEO_DEFAULT };
    }

    try {
      const storedBod = localStorage.getItem(BODEGAS_STORAGE_KEY);
      if (storedBod) {
        const parsed = JSON.parse(storedBod);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.bodegas = parsed;
        }
      }
    } catch {
      this.bodegas = [...DEFAULT_BODEGAS];
    }

    try {
      const storedMovs = localStorage.getItem(KARDEX_STORAGE_KEY);
      if (storedMovs) {
        const parsed = JSON.parse(storedMovs);
        if (Array.isArray(parsed)) {
          this.movements = parsed;
        }
      }
    } catch {
      this.movements = [];
    }

    try {
      const storedCapas = localStorage.getItem(CAPAS_STORAGE_KEY);
      if (storedCapas) {
        const parsed = JSON.parse(storedCapas);
        if (Array.isArray(parsed)) {
          this.capasPEPS = parsed;
        }
      }
    } catch {
      this.capasPEPS = [];
    }
  }

  private save(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(POLITICA_STORAGE_KEY, JSON.stringify(this.politica));
      localStorage.setItem(KARDEX_STORAGE_KEY, JSON.stringify(this.movements));
      localStorage.setItem(CAPAS_STORAGE_KEY, JSON.stringify(this.capasPEPS));
    } catch (e) {
      console.warn('[InventoryCostingService] Error al guardar en localStorage:', e);
    }
  }

  private appendToInvMovements(movs: InventoryMovement[]): void {
    if (typeof window === 'undefined' || !movs || movs.length === 0) return;
    try {
      const raw = localStorage.getItem('inv_movements');
      const existing: InventoryMovement[] = raw ? JSON.parse(raw) : [];
      const existingIds = new Set(existing.map(m => m.id));
      const nuevos = movs.filter(m => !existingIds.has(m.id));
      if (nuevos.length === 0) return;
      const updated = [...nuevos.slice().reverse(), ...existing];
      localStorage.setItem('inv_movements', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('inv-movements-updated', { detail: updated }));
    } catch (e) {
      console.warn('[InventoryCostingService] Error al sincronizar inv_movements:', e);
    }
  }

  public clearAll(): void {
    this.movements = [];
    this.capasPEPS = [];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(KARDEX_STORAGE_KEY, JSON.stringify([]));
        localStorage.setItem(CAPAS_STORAGE_KEY, JSON.stringify([]));
        localStorage.setItem('inv_movements', JSON.stringify([]));
        window.dispatchEvent(new CustomEvent('inv-movements-updated', { detail: [] }));
      } catch {}
    }
  }

  /**
   * Sincroniza un movimiento originado en InventoryView hacia el motor Kardex (erp_kardex_movements_v2)
   * sin reescribir inv_movements (para evitar ciclos).
   */
  public sincronizarMovimientoCatalogo(mov: InventoryMovement): void {
    if (!mov || !mov.id) return;
    if (this.movements.some(m => m.id === mov.id)) return;
    const bId = mov.bodegaId || this.getDefaultBodega().id;
    const bNombre = mov.bodegaNombre || this.getBodegaById(bId)?.name || 'Bodega Principal';
    const enriched: InventoryMovement = {
      ...mov,
      bodegaId: bId,
      bodegaNombre: bNombre
    };
    this.movements.push(enriched);

    const isIngreso = mov.type === 'entrada' || mov.type === 'compra' || mov.type === 'ajuste_entrada' || mov.type === 'devolucion_venta';
    if (isIngreso && mov.quantity > 0) {
      this.capasPEPS.push({
        id: `capa_cat_${Date.now()}_${mov.productId}`,
        movimientoId: mov.reference || mov.id,
        productId: mov.productId,
        bodegaId: bId,
        fecha: mov.date || hoyLocal(),
        cantidadOriginal: mov.quantity,
        cantidadDisponible: mov.quantity,
        costoUnitario: Number(mov.unitCost || 0)
      });
    } else if (!isIngreso && this.politica.metodo === 'PEPS' && mov.quantity > 0) {
      this.consumirCapasPEPS(mov.productId, bId, mov.quantity, true);
    }

    this.save();
  }

  // ---------------------------------------------------------------------------
  // POLÍTICA DE COSTEO Y BODEGAS
  // ---------------------------------------------------------------------------
  public getPolitica(): PoliticaCosteoEmpresa {
    return { ...this.politica };
  }

  public setPolitica(nuevaPolitica: Partial<PoliticaCosteoEmpresa>): PoliticaCosteoEmpresa {
    this.politica = {
      ...this.politica,
      ...nuevaPolitica
    };
    this.save();
    return { ...this.politica };
  }

  public setMetodoCosteo(metodo: MetodoCosteoInventario): void {
    this.politica.metodo = metodo;
    this.save();
  }

  public getBodegas(): Bodega[] {
    return [...this.bodegas];
  }

  public getBodegaById(idOrName: string): Bodega | undefined {
    return this.bodegas.find(b => b.id === idOrName || b.name === idOrName || b.code === idOrName);
  }

  public getDefaultBodega(): Bodega {
    return this.bodegas.find(b => b.isDefault) || this.bodegas[0] || DEFAULT_BODEGAS[0];
  }

  // ---------------------------------------------------------------------------
  // KARDEX: CONSULTAS POR PRODUCTO Y BODEGA
  // ---------------------------------------------------------------------------
  public getMovements(): InventoryMovement[] {
    return [...this.movements];
  }

  public getKardex(filtro: {
    productId?: string;
    bodegaId?: string;
    fechaInicio?: string;
    fechaFin?: string;
  }): InventoryMovement[] {
    return this.movements.filter(m => {
      if (filtro.productId && m.productId !== filtro.productId) return false;
      if (filtro.bodegaId && m.bodegaId !== filtro.bodegaId) return false;
      if (filtro.fechaInicio && m.date < filtro.fechaInicio) return false;
      if (filtro.fechaFin && m.date > filtro.fechaFin) return false;
      return true;
    }).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  /**
   * Obtiene la existencia física actual y el costo promedio móvil según Kardex
   * para un producto en una bodega específica (o global).
   */
  public getStockYKardexActual(productId: string, bodegaId?: string): {
    stock: number;
    costoPromedio: number;
    valorTotal: number;
    capasDisponiblesPEPS: CapaInventarioPEPS[];
  } {
    const movs = this.movements
      .filter(m => m.productId === productId && (!bodegaId || m.bodegaId === bodegaId))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let stockAcumulado = 0;
    let valorTotalAcumulado = 0;

    for (const m of movs) {
      const isIngreso = m.type === 'entrada' || m.type === 'compra' || m.type === 'ajuste_entrada' || m.type === 'devolucion_venta';
      if (isIngreso) {
        stockAcumulado += m.quantity;
        valorTotalAcumulado = r2(valorTotalAcumulado + m.totalValue);
      } else {
        stockAcumulado -= m.quantity;
        valorTotalAcumulado = r2(Math.max(0, valorTotalAcumulado - m.totalValue));
      }
    }

    const costoPromedio = stockAcumulado > 0 ? r2(valorTotalAcumulado / stockAcumulado) : 0;
    const capas = this.capasPEPS.filter(c => c.productId === productId && (!bodegaId || c.bodegaId === bodegaId) && c.cantidadDisponible > 0);

    return {
      stock: stockAcumulado,
      costoPromedio,
      valorTotal: valorTotalAcumulado,
      capasDisponiblesPEPS: capas
    };
  }

  // ---------------------------------------------------------------------------
  // BLOQUEO DE STOCK NEGATIVO Y VALIDACIÓN DE EXISTENCIAS
  // ---------------------------------------------------------------------------
  public validarStockDisponible(
    producto: { id: string; name: string; code?: string; stock?: number },
    cantidadRequerida: number,
    bodegaId?: string,
    autorizacion?: AutorizacionStockNegativo
  ): { permitido: boolean; error?: string; stockDisponible: number; esExcepcionAutorizada: boolean } {
    if (cantidadRequerida <= 0) {
      return { permitido: true, stockDisponible: 0, esExcepcionAutorizada: false };
    }

    const kardexInfo = this.getStockYKardexActual(producto.id, bodegaId);
    let catalogStock = producto.stock;
    if (catalogStock === undefined && typeof window !== 'undefined') {
      try {
        const stored =
          localStorage.getItem('pos_products') ||
          localStorage.getItem('erp_products_v1') ||
          localStorage.getItem('products');
        if (stored) {
          const prods = JSON.parse(stored);
          const found = prods.find((p: any) => p.id === producto.id || (producto.code && p.code === producto.code));
          if (found && typeof found.stock === 'number') {
            catalogStock = found.stock;
          }
        }
      } catch {}
    }
    // Usar el mayor entre el kardex y el stock del objeto producto (para compatibilidad de catálogo)
    const stockDisponible = Math.max(kardexInfo.stock, catalogStock ?? kardexInfo.stock);

    if (stockDisponible >= cantidadRequerida) {
      return { permitido: true, stockDisponible, esExcepcionAutorizada: false };
    }

    // El stock no es suficiente
    const faltante = r2(cantidadRequerida - stockDisponible);

    // ¿Permite la política stock negativo general?
    if (this.politica.permitirStockNegativo) {
      return { permitido: true, stockDisponible, esExcepcionAutorizada: false };
    }

    // ¿Existe autorización explícita y auditada?
    if (autorizacion && autorizacion.autorizadoPor && autorizacion.motivo) {
      // Registrar log de auditoría
      this.registrarAuditoriaStockNegativo({
        productoId: producto.id,
        productoNombre: producto.name,
        bodegaId: bodegaId || 'PRINCIPAL',
        stockDisponible,
        cantidadRequerida,
        saldoNegativoResultante: -faltante,
        autorizadoPor: autorizacion.autorizadoPor,
        motivo: autorizacion.motivo,
        supervisorRol: autorizacion.supervisorRol || 'Supervisor de Inventario'
      });

      return { permitido: true, stockDisponible, esExcepcionAutorizada: true };
    }

    const bodegaNombre = (bodegaId && this.getBodegaById(bodegaId)?.name) || 'Bodega Predeterminada';
    return {
      permitido: false,
      stockDisponible,
      esExcepcionAutorizada: false,
      error: `Operación bloqueada por control de inventario: Stock insuficiente para "${producto.name}" (Cód: ${producto.code || producto.id}) en ${bodegaNombre}. Existencia disponible: ${stockDisponible}, requerido: ${cantidadRequerida}. Se prohíbe generar stock negativo sin autorización auditada.`
    };
  }

  private registrarAuditoriaStockNegativo(datos: any): void {
    try {
      if (typeof window !== 'undefined') {
        const storedLogs = localStorage.getItem('erp_auditoria_logs_v1');
        const logs = storedLogs ? JSON.parse(storedLogs) : [];
        logs.unshift({
          id: `audit_stock_neg_${Date.now()}`,
          fecha: hoyLocal(),
          timestamp: new Date().toISOString(),
          accion: 'EXCEPCION_STOCK_NEGATIVO_AUTORIZADA',
          modulo: 'INVENTARIO',
          usuario: datos.autorizadoPor,
          detalles: `Salida con stock insuficiente autorizada para "${datos.productoNombre}". Disponible: ${datos.stockDisponible}, Solicitado: ${datos.cantidadRequerida}, Saldo: ${datos.saldoNegativoResultante}. Justificación: ${datos.motivo}`
        });
        localStorage.setItem('erp_auditoria_logs_v1', JSON.stringify(logs.slice(0, 500)));
      }
    } catch (e) {
      console.warn('[InventoryCostingService] Error registrando auditoría:', e);
    }
  }

  // ---------------------------------------------------------------------------
  // CONGELACIÓN DE COSTO EN VENTAS Y DESPACHO
  // ---------------------------------------------------------------------------
  /**
   * Procesa las líneas de una venta, determina el costo según el método de costeo
   * configurado (Promedio Ponderado o PEPS) y CONGELA el costo unitario y total.
   * Lanza error si alguna línea produce stock negativo no autorizado.
   */
  public calcularYCongelarCostoVenta(
    items: InvoiceItem[],
    bodegaId?: string,
    autorizacion?: AutorizacionStockNegativo
  ): {
    itemsCongelados: InvoiceItem[];
    costoTotalVenta: number;
    metodoAplicado: MetodoCosteoInventario;
  } {
    const bId = bodegaId || this.getDefaultBodega().id;
    const bNombre = this.getBodegaById(bId)?.name || 'Bodega Principal';
    const metodo = this.politica.metodo;

    let costoTotalVenta = 0;
    const itemsCongelados: InvoiceItem[] = [];

    for (const item of items) {
      const qty = Number(item.quantity || 1);
      if (qty <= 0) continue;

      // 1. Validar bloqueo de stock negativo
      const check = this.validarStockDisponible(
        { id: item.productId, name: item.name, code: item.code, stock: (item as any).stock },
        qty,
        bId,
        autorizacion
      );

      if (!check.permitido) {
        throw new Error(check.error || `Stock insuficiente para ${item.name}`);
      }

      // 2. Determinar costo según método
      let unitCostCalculado = 0;
      let totalCostCalculado = 0;

      if (metodo === 'PEPS') {
        const resultadoPEPS = this.consumirCapasPEPS(item.productId, bId, qty, false);
        unitCostCalculado = resultadoPEPS.costoUnitarioPonderado;
        totalCostCalculado = resultadoPEPS.costoTotal;
      } else {
        // PROMEDIO PONDERADO O ÚLTIMO COSTO
        const kardex = this.getStockYKardexActual(item.productId, bId);
        if (kardex.stock > 0 && kardex.costoPromedio > 0) {
          unitCostCalculado = kardex.costoPromedio;
        } else {
          unitCostCalculado = Number(item.cost || 0);
        }
        totalCostCalculado = r2(unitCostCalculado * qty);
      }

      // Fallback si no había compras previas registradas
      if (unitCostCalculado <= 0 && Number(item.cost || 0) > 0) {
        unitCostCalculado = Number(item.cost || 0);
        totalCostCalculado = r2(unitCostCalculado * qty);
      }

      costoTotalVenta = r2(costoTotalVenta + totalCostCalculado);

      itemsCongelados.push({
        ...item,
        cost: unitCostCalculado,
        costoUnitarioCongelado: unitCostCalculado,
        costoTotalCongelado: totalCostCalculado,
        costoCongelado: true,
        metodoCosteoAplicado: metodo,
        bodegaId: bId,
        bodegaNombre: bNombre
      });
    }

    return {
      itemsCongelados,
      costoTotalVenta,
      metodoAplicado: metodo
    };
  }

  /**
   * Consume capas PEPS (FIFO) para un producto y bodega.
   * Si commit = true, descuenta permanentemente la cantidad de las capas.
   */
  private consumirCapasPEPS(
    productId: string,
    bodegaId: string,
    cantidadRequerida: number,
    commit: boolean = false
  ): { costoTotal: number; costoUnitarioPonderado: number } {
    const capas = this.capasPEPS
      .filter(c => c.productId === productId && c.bodegaId === bodegaId && c.cantidadDisponible > 0)
      .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

    let cantidadPendiente = cantidadRequerida;
    let costoAcumulado = 0;

    for (const capa of capas) {
      if (cantidadPendiente <= 0) break;

      const cantidadAConsumir = Math.min(capa.cantidadDisponible, cantidadPendiente);
      costoAcumulado = r2(costoAcumulado + (cantidadAConsumir * capa.costoUnitario));
      cantidadPendiente -= cantidadAConsumir;

      if (commit) {
        capa.cantidadDisponible = r2(capa.cantidadDisponible - cantidadAConsumir);
      }
    }

    // Si aún quedó cantidad pendiente (ej. venta inicial o stock excedido), usar costo de la última capa o 0
    if (cantidadPendiente > 0) {
      const ultimoCosto = capas.length > 0 ? capas[capas.length - 1].costoUnitario : 0;
      costoAcumulado = r2(costoAcumulado + (cantidadPendiente * ultimoCosto));
    }

    const costoUnitarioPonderado = cantidadRequerida > 0 ? r2(costoAcumulado / cantidadRequerida) : 0;
    return {
      costoTotal: costoAcumulado,
      costoUnitarioPonderado
    };
  }

  /**
   * Registra los movimientos de salida en el Kardex por venta, congelando el costo.
   */
  public registrarSalidaPorVenta(
    invoice: Invoice,
    usuario: string = 'Ventas POS'
  ): InventoryMovement[] {
    const refId = `venta_${invoice.id}`;
    // Evitar registrar duplicado si ya fue procesada
    if (this.movements.some(m => m.reference === refId || m.reference === invoice.number)) {
      return this.movements.filter(m => m.reference === refId || m.reference === invoice.number);
    }

    const bId = invoice.bodegaId || this.getDefaultBodega().id;
    const bNombre = invoice.bodegaNombre || this.getBodegaById(bId)?.name || 'Bodega Principal';
    const movsGenerados: InventoryMovement[] = [];

    const items = invoice.items || [];
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const qty = Number(item.quantity || 1);
      if (qty <= 0) continue;

      const unitCost = Number(item.costoUnitarioCongelado || item.cost || 0);
      const totalVal = Number(item.costoTotalCongelado || r2(unitCost * qty));

      // Si el producto tenía stock en catálogo antes de esta venta pero nunca fue ingresado al Kardex,
      // sembrar el saldo inicial interno para que el Kardex refleje existencias exactas (ej: 10 -> 9).
      const tieneMovimientosPrevios = this.movements.some(m => m.productId === item.productId && (!bId || m.bodegaId === bId));
      const itemSnapshotStock = Number((item as any).stock ?? 0);
      if (!tieneMovimientosPrevios && itemSnapshotStock > 0) {
        this.movements.push({
          id: `mov_seed_${item.productId}_${Date.now()}_${idx}`,
          date: invoice.date || hoyLocal(),
          productId: item.productId,
          productName: item.name,
          productCode: item.code,
          type: 'entrada',
          quantity: itemSnapshotStock,
          previousStock: 0,
          newStock: itemSnapshotStock,
          unitCost,
          totalValue: r2(itemSnapshotStock * unitCost),
          concept: `Saldo inicial conciliado - ${bNombre}`,
          reference: `INIT-${item.code || item.productId}`,
          user: usuario,
          bodegaId: bId,
          bodegaNombre: bNombre,
          saldoCostoUnitario: unitCost,
          saldoValorTotal: r2(itemSnapshotStock * unitCost),
          costoCongelado: true,
          metodoCosteo: this.politica.metodo
        });
      }

      // Si el método es PEPS, descontar permanentemente las capas
      if (this.politica.metodo === 'PEPS') {
        this.consumirCapasPEPS(item.productId, bId, qty, true);
      }

      const kardexPrevio = this.getStockYKardexActual(item.productId, bId);
      const newStock = Math.max(0, kardexPrevio.stock - qty);
      const newTotalValue = Math.max(0, r2(kardexPrevio.valorTotal - totalVal));
      const newAvgCost = newStock > 0 ? r2(newTotalValue / newStock) : unitCost;

      const mov: InventoryMovement = {
        id: `mov_vta_${invoice.id}_${item.productId}_${idx}_${Date.now()}`,
        date: invoice.date || hoyLocal(),
        productId: item.productId,
        productName: item.name,
        productCode: item.code,
        type: 'venta',
        quantity: qty,
        previousStock: kardexPrevio.stock,
        newStock,
        unitCost,
        totalValue: totalVal,
        concept: `Venta Factura N° ${invoice.number} - Cliente: ${invoice.client?.name || 'Consumidor'}`,
        reference: invoice.number || refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalValue,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo,
        autorizacionStockNegativo: invoice.autorizacionStockNegativo
      };

      this.movements.push(mov);
      movsGenerados.push(mov);
    }

    this.save();
    this.appendToInvMovements(movsGenerados);
    return movsGenerados;
  }

  // ---------------------------------------------------------------------------
  // ENTRADA POR COMPRA (Kardex y Capas PEPS)
  // ---------------------------------------------------------------------------
  public registrarEntradaPorCompra(
    compra: {
      id: string;
      number: string;
      date?: string;
      supplierName?: string;
      taxTotal?: number;
      gastosCompraTotal?: number;
      ivaIncluidoEnCosto?: boolean;
      items: { productId: string; name: string; code?: string; quantity: number; cost: number; tax?: number; taxRate?: number }[];
      bodegaId?: string;
    },
    usuario: string = 'Compras y Almacén'
  ): InventoryMovement[] {
    const refId = `compra_${compra.id}`;
    if (this.movements.some(m => m.reference === refId)) {
      return this.movements.filter(m => m.reference === refId);
    }

    const bId = compra.bodegaId || this.getDefaultBodega().id;
    const bNombre = this.getBodegaById(bId)?.name || 'Bodega Principal';
    const movsGenerados: InventoryMovement[] = [];

    // En Régimen de Cuota Fija el 100% del IVA pagado al proveedor + fletes se absorbe al costo del inventario (PPP / PEPS)
    const absorberIva = true;
    const baseCompraTotal = r2(
      (compra.items || []).reduce((acc, it) => acc + Number(it.quantity || 1) * Number(it.cost || 0), 0)
    );
    const compraTaxTotal = r2(Number(compra.taxTotal || 0));
    const gastosExtraTotal = r2(Number(compra.gastosCompraTotal || 0));

    for (const item of compra.items) {
      const qty = Number(item.quantity || 1);
      const rawUnitCost = Number(item.cost || 0);
      const lineBase = r2(qty * rawUnitCost);

      let extraPorLinea = 0;
      if (item.tax !== undefined && Number(item.tax) > 0) {
        extraPorLinea += Number(item.tax);
      } else if (compraTaxTotal > 0 && baseCompraTotal > 0) {
        extraPorLinea += compraTaxTotal * (lineBase / baseCompraTotal);
      } else if (item.taxRate && Number(item.taxRate) > 0) {
        extraPorLinea += lineBase * (Number(item.taxRate) / 100);
      }

      if (gastosExtraTotal > 0 && baseCompraTotal > 0) {
        extraPorLinea += gastosExtraTotal * (lineBase / baseCompraTotal);
      }

      const totalVal = r2(lineBase + extraPorLinea);
      const unitCost = qty > 0 ? r2(totalVal / qty) : rawUnitCost;

      const kardexPrevio = this.getStockYKardexActual(item.productId, bId);
      const newStock = r2(kardexPrevio.stock + qty);
      const newTotalValue = r2(kardexPrevio.valorTotal + totalVal);
      const newAvgCost = newStock > 0 ? r2(newTotalValue / newStock) : unitCost;

      // Registrar capa PEPS
      const capa: CapaInventarioPEPS = {
        id: `capa_${Date.now()}_${item.productId}`,
        movimientoId: refId,
        productId: item.productId,
        bodegaId: bId,
        fecha: compra.date || hoyLocal(),
        cantidadOriginal: qty,
        cantidadDisponible: qty,
        costoUnitario: unitCost
      };
      this.capasPEPS.push(capa);

      const mov: InventoryMovement = {
        id: `mov_cmp_${compra.id}_${item.productId}_${Date.now()}`,
        date: compra.date || hoyLocal(),
        productId: item.productId,
        productName: item.name,
        productCode: item.code || item.productId,
        type: 'compra',
        quantity: qty,
        previousStock: kardexPrevio.stock,
        newStock,
        unitCost,
        totalValue: totalVal,
        concept: `Ingreso por Compra N° ${compra.number} - Proveedor: ${compra.supplierName || 'General'}${absorberIva && extraPorLinea > 0 ? ' (IVA/Fletes absorbidos al costo)' : ''}`,
        reference: refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalValue,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo
      };

      this.movements.push(mov);
      movsGenerados.push(mov);
    }

    this.save();
    this.appendToInvMovements(movsGenerados);
    return movsGenerados;
  }

  public actualizarEntradaPorCompra(
    compra: {
      id: string;
      number: string;
      date?: string;
      supplierName?: string;
      items: { productId: string; name: string; code?: string; quantity: number; cost: number }[];
      bodegaId?: string;
    },
    usuario: string = 'Compras y Almacén'
  ): InventoryMovement[] {
    const refId = `compra_${compra.id}`;
    this.movements = this.movements.filter(m => m.reference !== refId);
    this.capasPEPS = this.capasPEPS.filter(c => c.movimientoId !== refId);

    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('inv_movements');
        if (raw) {
          const existing: InventoryMovement[] = JSON.parse(raw);
          const filtered = existing.filter(m => m.reference !== refId);
          localStorage.setItem('inv_movements', JSON.stringify(filtered));
          window.dispatchEvent(new CustomEvent('inv-movements-updated', { detail: filtered }));
        }
      } catch (e) {
        console.warn('[InventoryCostingService] Error al limpiar inv_movements previos de compra:', e);
      }
    }

    this.save();
    return this.registrarEntradaPorCompra(compra, usuario);
  }

  public registrarReversionPorAnulacionCompra(
    compra: {
      id: string;
      number: string;
      date?: string;
      supplierName?: string;
      bodegaId?: string;
      items: { productId: string; name: string; code?: string; quantity: number; cost: number }[];
    },
    usuario: string = 'Anulación Compra',
    motivo?: string
  ): InventoryMovement[] {
    const refId = `anul_cmp_${compra.id}`;
    if (this.movements.some(m => m.reference === refId)) {
      return this.movements.filter(m => m.reference === refId);
    }

    const bId = compra.bodegaId || this.getDefaultBodega().id;
    const bNombre = this.getBodegaById(bId)?.name || 'Bodega Principal';
    const movs: InventoryMovement[] = [];

    // Eliminar o reducir capas PEPS asociadas a la compra anulada
    const origRefId = `compra_${compra.id}`;
    this.capasPEPS = this.capasPEPS.filter(c => c.movimientoId !== origRefId);

    const items = compra.items || [];
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const qty = Number(it.quantity || 0);
      if (qty <= 0) continue;

      const unitCost = Number(it.cost || 0);
      const totalVal = r2(qty * unitCost);
      const kardexPrevio = this.getStockYKardexActual(it.productId, bId);
      const newStock = Math.max(0, r2(kardexPrevio.stock - qty));
      const newTotalVal = Math.max(0, r2(kardexPrevio.valorTotal - totalVal));
      const newAvgCost = newStock > 0 ? r2(newTotalVal / newStock) : unitCost;

      const mov: InventoryMovement = {
        id: `mov_anul_cmp_${compra.id}_${it.productId}_${idx}_${Date.now()}`,
        date: hoyLocal(),
        productId: it.productId,
        productName: it.name || 'Producto',
        productCode: it.code || it.productId,
        type: 'devolucion_compra',
        quantity: qty,
        previousStock: kardexPrevio.stock,
        newStock,
        unitCost,
        totalValue: totalVal,
        concept: `Reversión por Anulación de Compra N° ${compra.number}${compra.supplierName ? ` - ${compra.supplierName}` : ''}${motivo ? ` (${motivo})` : ''}`,
        reference: refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalVal,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo
      };

      this.movements.push(mov);
      movs.push(mov);
    }

    this.save();
    this.appendToInvMovements(movs);
    return movs;
  }

  // ---------------------------------------------------------------------------
  // CONGELACIÓN DE COSTO EN DEVOLUCIONES (Notas de Crédito)
  // ---------------------------------------------------------------------------
  /**
   * En devoluciones sobre ventas, el costo reintegrado al inventario debe ser
   * ESTRICTAMENTE el costo unitario congelado de la venta original.
   */
  public calcularYCongelarCostoDevolucion(
    note: CreditDebitNote,
    originalInvoice?: Invoice | null
  ): { costoTotalReintegrado: number; costoUnitarioAplicado: number } {
    let costoTotalReintegrado = 0;
    let costoUnitarioAplicado = 0;

    const items = note.items || [];
    for (const it of items) {
      const qty = Number(it.quantity || 1);
      // Buscar el item en la factura original para extraer su costo congelado
      let frozenUnitCost = 0;
      if (originalInvoice && Array.isArray(originalInvoice.items)) {
        const origItem = originalInvoice.items.find(oi => oi.productId === it.productId || oi.code === it.code);
        if (origItem) {
          frozenUnitCost = Number(origItem.costoUnitarioCongelado || origItem.cost || 0);
        }
      }

      if (frozenUnitCost <= 0) {
        // Fallback al costo histórico del kardex de salida de esa factura
        const salidaMov = this.movements.find(m => m.productId === it.productId && m.reference?.includes(note.invoiceId));
        if (salidaMov) {
          frozenUnitCost = salidaMov.unitCost;
        }
      }

      if (frozenUnitCost <= 0) {
        frozenUnitCost = Number(it.costPrice || 0);
      }

      costoUnitarioAplicado = frozenUnitCost;
      costoTotalReintegrado = r2(costoTotalReintegrado + (frozenUnitCost * qty));
    }

    return {
      costoTotalReintegrado,
      costoUnitarioAplicado
    };
  }

  public registrarDevolucionVentaEnKardex(
    note: CreditDebitNote,
    costoUnitarioCongelado: number,
    usuario: string = 'Devoluciones y Facturación'
  ): InventoryMovement[] {
    const refId = `nc_${note.id}`;
    if (this.movements.some(m => m.reference === refId)) {
      return this.movements.filter(m => m.reference === refId);
    }

    const bId = this.getDefaultBodega().id;
    const bNombre = this.getDefaultBodega().name;
    const movs: InventoryMovement[] = [];

    const items = note.items || [];
    for (const it of items) {
      const qty = Number(it.quantity || 1);
      const totalVal = r2(qty * costoUnitarioCongelado);

      const kardexPrevio = this.getStockYKardexActual(it.productId, bId);
      const newStock = r2(kardexPrevio.stock + qty);
      const newTotalVal = r2(kardexPrevio.valorTotal + totalVal);
      const newAvgCost = newStock > 0 ? r2(newTotalVal / newStock) : costoUnitarioCongelado;

      // Si PEPS, reabrir capa de devolución
      if (this.politica.metodo === 'PEPS') {
        this.capasPEPS.push({
          id: `capa_dev_${Date.now()}_${it.productId}`,
          movimientoId: refId,
          productId: it.productId,
          bodegaId: bId,
          fecha: note.date || hoyLocal(),
          cantidadOriginal: qty,
          cantidadDisponible: qty,
          costoUnitario: costoUnitarioCongelado
        });
      }

      const mov: InventoryMovement = {
        id: `mov_nc_${note.id}_${it.productId}_${Date.now()}`,
        date: note.date || hoyLocal(),
        productId: it.productId,
        productName: it.description || 'Producto devuelto',
        productCode: it.code || it.productId,
        type: 'devolucion_venta',
        quantity: qty,
        previousStock: kardexPrevio.stock,
        newStock,
        unitCost: costoUnitarioCongelado,
        totalValue: totalVal,
        concept: `Reingreso por Devolución s/ Venta (NC ${note.number}) - Ref: ${note.invoiceNumber}`,
        reference: refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalVal,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo
      };

      this.movements.push(mov);
      movs.push(mov);
    }

    this.save();
    this.appendToInvMovements(movs);
    return movs;
  }

  public registrarReingresoPorAnulacionFactura(
    invoice: Invoice,
    usuario: string = 'Anulación Factura'
  ): InventoryMovement[] {
    const refId = `anul_fac_${invoice.id}`;
    if (this.movements.some(m => m.reference === refId)) {
      return this.movements.filter(m => m.reference === refId);
    }

    const bId = invoice.bodegaId || this.getDefaultBodega().id;
    const bNombre = invoice.bodegaNombre || this.getBodegaById(bId)?.name || 'Bodega Principal';
    const movs: InventoryMovement[] = [];
    const items = invoice.items || [];

    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const qty = Number(it.quantity || 0);
      if (qty <= 0) continue;

      const unitCost = Number(it.costoUnitarioCongelado || it.cost || 0);
      const totalVal = r2(qty * unitCost);
      const kardexPrevio = this.getStockYKardexActual(it.productId, bId);
      const prevStock = kardexPrevio.stock > 0 || this.movements.some(m => m.productId === it.productId)
        ? kardexPrevio.stock
        : Number((it as any).stock || 0);
      const newStock = r2(prevStock + qty);
      const newTotalVal = r2(kardexPrevio.valorTotal + totalVal);
      const newAvgCost = newStock > 0 ? r2(newTotalVal / newStock) : unitCost;

      if (this.politica.metodo === 'PEPS') {
        this.capasPEPS.push({
          id: `capa_anul_${Date.now()}_${it.productId}_${idx}`,
          movimientoId: refId,
          productId: it.productId,
          bodegaId: bId,
          fecha: hoyLocal(),
          cantidadOriginal: qty,
          cantidadDisponible: qty,
          costoUnitario: unitCost
        });
      }

      const mov: InventoryMovement = {
        id: `mov_anul_fac_${invoice.id}_${it.productId}_${idx}_${Date.now()}`,
        date: hoyLocal(),
        productId: it.productId,
        productName: it.name,
        productCode: it.code,
        type: 'devolucion_venta',
        quantity: qty,
        previousStock: prevStock,
        newStock,
        unitCost,
        totalValue: totalVal,
        concept: `Reingreso por Anulación de Factura ${invoice.number}`,
        reference: refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalVal,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo
      };

      this.movements.push(mov);
      movs.push(mov);
    }

    this.save();
    this.appendToInvMovements(movs);
    return movs;
  }

  public registrarSalidaPorAnulacionNota(
    note: CreditDebitNote,
    usuario: string = 'Anulación Nota Crédito'
  ): InventoryMovement[] {
    const refId = `anul_nc_${note.id}`;
    if (this.movements.some(m => m.reference === refId)) {
      return this.movements.filter(m => m.reference === refId);
    }

    const bId = this.getDefaultBodega().id;
    const bNombre = this.getDefaultBodega().name;
    const movs: InventoryMovement[] = [];
    const items = note.items || [];

    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const qty = Number(it.quantity || 0);
      if (qty <= 0) continue;

      const unitCost = Number(it.costPrice || 0);
      const totalVal = r2(qty * unitCost);
      const kardexPrevio = this.getStockYKardexActual(it.productId, bId);
      const newStock = Math.max(0, kardexPrevio.stock - qty);
      const newTotalVal = Math.max(0, r2(kardexPrevio.valorTotal - totalVal));
      const newAvgCost = newStock > 0 ? r2(newTotalVal / newStock) : unitCost;

      if (this.politica.metodo === 'PEPS') {
        this.consumirCapasPEPS(it.productId, bId, qty, true);
      }

      const mov: InventoryMovement = {
        id: `mov_anul_nc_${note.id}_${it.productId}_${idx}_${Date.now()}`,
        date: hoyLocal(),
        productId: it.productId,
        productName: it.description || it.name || 'Producto',
        productCode: it.code || it.productId,
        type: 'ajuste_salida',
        quantity: qty,
        previousStock: kardexPrevio.stock,
        newStock,
        unitCost,
        totalValue: totalVal,
        concept: `Reversión de reingreso por anulación NC ${note.number}`,
        reference: refId,
        user: usuario,
        bodegaId: bId,
        bodegaNombre: bNombre,
        saldoCostoUnitario: newAvgCost,
        saldoValorTotal: newTotalVal,
        costoCongelado: true,
        metodoCosteo: this.politica.metodo
      };

      this.movements.push(mov);
      movs.push(mov);
    }

    this.save();
    this.appendToInvMovements(movs);
    return movs;
  }

  // ---------------------------------------------------------------------------
  // AJUSTES, MERMAS Y CONTEOS FÍSICOS (Con congelación de costo y bloqueo de stock)
  // ---------------------------------------------------------------------------
  public registrarAjusteInventario(
    ajuste: InventoryAdjustment,
    usuario: string = 'Auditor de Almacén'
  ): InventoryMovement {
    const bId = ajuste.bodegaId || this.getDefaultBodega().id;
    const bNombre = ajuste.bodegaNombre || this.getBodegaById(bId)?.name || 'Bodega Principal';
    const isSalida = ajuste.type === 'salida';
    const qty = Number(ajuste.quantity || 0);

    const kardexPrevio = this.getStockYKardexActual(ajuste.productId, bId);

    // Si es salida (merma, pérdida, daño), validar stock disponible y bloquear negativos
    if (isSalida) {
      const check = this.validarStockDisponible(
        { id: ajuste.productId, name: ajuste.productName, code: ajuste.productCode },
        qty,
        bId,
        ajuste.autorizacionStockNegativo
      );
      if (!check.permitido) {
        throw new Error(check.error || 'Stock insuficiente para el ajuste de inventario.');
      }
    }

    // Costo unitario: congelar costo promedio actual o el costo especificado
    let unitCost = Number(ajuste.unitCost || 0);
    if (unitCost <= 0) {
      unitCost = kardexPrevio.costoPromedio > 0 ? kardexPrevio.costoPromedio : 0;
    }
    const totalVal = r2(qty * unitCost);

    const newStock = isSalida ? Math.max(0, kardexPrevio.stock - qty) : r2(kardexPrevio.stock + qty);
    const newTotalVal = isSalida ? Math.max(0, r2(kardexPrevio.valorTotal - totalVal)) : r2(kardexPrevio.valorTotal + totalVal);
    const newAvgCost = newStock > 0 ? r2(newTotalVal / newStock) : unitCost;

    const movType = isSalida 
      ? (ajuste.reason === 'material_danado' || ajuste.reason === 'vencimiento' || ajuste.reason === 'perdida' ? 'merma' : 'ajuste_salida')
      : 'ajuste_entrada';

    const mov: InventoryMovement = {
      id: `mov_adj_${ajuste.id || Date.now()}`,
      date: ajuste.date || hoyLocal(),
      productId: ajuste.productId,
      productName: ajuste.productName,
      productCode: ajuste.productCode,
      type: movType,
      quantity: qty,
      previousStock: kardexPrevio.stock,
      newStock,
      unitCost,
      totalValue: totalVal,
      concept: `Ajuste (${ajuste.type.toUpperCase()}) - Causa: ${ajuste.reason} - Ref: ${ajuste.code || 'Ajuste Stock'}`,
      reference: `adj_${ajuste.id || ajuste.code}`,
      user: usuario,
      bodegaId: bId,
      bodegaNombre: bNombre,
      saldoCostoUnitario: newAvgCost,
      saldoValorTotal: newTotalVal,
      costoCongelado: true,
      metodoCosteo: this.politica.metodo,
      autorizacionStockNegativo: ajuste.autorizacionStockNegativo
    };

    this.movements.push(mov);
    this.save();
    this.appendToInvMovements([mov]);
    return mov;
  }

  // ---------------------------------------------------------------------------
  // VALORACIÓN DE INVENTARIO KARDEX (SIN CATÁLOGO DE CUENTAS — CUOTA FIJA)
  // ---------------------------------------------------------------------------
  public conciliarInventarioConMayor(
    catalogoProductos: Product[],
    bodegaId?: string,
    fechaCorte: string = hoyLocal()
  ): ConciliacionInventarioMayor {
    // Calcular valor físico del inventario directamente desde Kardex / Productos
    let valorInventarioKardex = 0;
    let unidadesFisicasTotales = 0;
    const detalles: ConciliacionInventarioMayor['detallesPorProducto'] = [];

    for (const prod of catalogoProductos) {
      const kardex = this.getStockYKardexActual(prod.id, bodegaId);
      const stockFinal = kardex.stock > 0 ? kardex.stock : (prod.stock || 0);
      const costoProm = kardex.costoPromedio > 0 ? kardex.costoPromedio : (prod.cost || 0);
      const valorItem = r2(stockFinal * costoProm);

      unidadesFisicasTotales = r2(unidadesFisicasTotales + stockFinal);
      valorInventarioKardex = r2(valorInventarioKardex + valorItem);

      detalles.push({
        productoId: prod.id,
        codigo: prod.code,
        nombre: prod.name,
        bodega: (bodegaId && this.getBodegaById(bodegaId)?.name) || 'Consolidado',
        stockKardex: stockFinal,
        costoUnitarioPromedio: costoProm,
        valorTotalKardex: valorItem
      });
    }

    // Sin catálogo de cuentas, el inventario operativo al costo coincide con el valor Kardex
    const saldoContableMayor = valorInventarioKardex;
    const diferenciaDescuadre = 0;

    return {
      fechaCorte,
      bodegaId,
      totalProductos: catalogoProductos.length,
      unidadesFisicasTotales,
      valorInventarioKardex,
      saldoContableMayor,
      diferenciaDescuadre,
      cuentaContableCodigo: 'KARDEX',
      cuentaContableNombre: 'Inventario al Costo (Kardex Cuota Fija)',
      estadoConciliacion: 'CUADRADO',
      detallesPorProducto: detalles
    };
  }

  // ---------------------------------------------------------------------------
  // MONITOR LEGAL DE TOPE DE INVENTARIO CUOTA FIJA (ART. 247 LEY 822)
  // - Preventiva (Amarilla): saldo >= C$ 425,000.00 (85% del tope legal)
  // - Crítica (Roja): saldo > C$ 500,000.00 (traslado obligatorio a Régimen General)
  // ---------------------------------------------------------------------------
  public evaluarMonitorTopeInventarioCuotaFija(valorInventarioAlCosto?: number): {
    nivel: 'NORMAL' | 'PREVENTIVA' | 'CRITICA';
    color: 'verde' | 'amarilla' | 'roja';
    valorInventario: number;
    topeLegal: number;
    umbralPreventivo: number;
    porcentajeUso: number;
    mensaje: string;
    alerta?: AlertaExclusionCuotaFija;
  } {
    let valor = valorInventarioAlCosto;
    if (valor === undefined) {
      const productIds = Array.from(new Set(this.movements.map(m => m.productId)));
      const fromMovs = r2(productIds.reduce((acc, pid) => acc + this.getStockYKardexActual(pid).valorTotal, 0));
      valor = fromMovs > 0 ? fromMovs : accountingEngine.getPosicionOperativa().inventarioAlCosto;
    }

    valor = r2(Math.max(0, Number(valor || 0)));
    const topeLegal = TOPES_LEGALES_CUOTA_FIJA.INVENTARIO_MAX;
    const umbralPreventivo = TOPES_LEGALES_CUOTA_FIJA.INVENTARIO_PREVENTIVO_85;
    const porcentajeUso = r2((valor / topeLegal) * 100);

    if (valor > topeLegal) {
      const mensaje = `ALERTA CRÍTICA (Art. 247 Ley 822): El saldo de inventario al costo (C$ ${valor.toFixed(2)}) supera el tope legal de C$ ${topeLegal.toFixed(2)}. Corresponde traslado obligatorio al Régimen General.`;
      return {
        nivel: 'CRITICA',
        color: 'roja',
        valorInventario: valor,
        topeLegal,
        umbralPreventivo,
        porcentajeUso,
        mensaje,
        alerta: {
          codigo: 'TOPE_INVENTARIO_CRITICO',
          severidad: 'CRITICA',
          criterio: 'INVENTARIO',
          valorActual: valor,
          topeLegal,
          porcentajeUso,
          mensaje,
          baseLegal: 'Ley N° 822 Art. 247 (Tope máximo de inventario al costo: C$ 500,000.00)'
        }
      };
    }

    if (valor >= umbralPreventivo) {
      const mensaje = `ALERTA PREVENTIVA (Art. 247 Ley 822): El saldo de inventario al costo (C$ ${valor.toFixed(2)}) alcanzó el ${porcentajeUso.toFixed(1)}% del tope legal de C$ ${topeLegal.toFixed(2)} (umbral preventivo C$ ${umbralPreventivo.toFixed(2)}).`;
      return {
        nivel: 'PREVENTIVA',
        color: 'amarilla',
        valorInventario: valor,
        topeLegal,
        umbralPreventivo,
        porcentajeUso,
        mensaje,
        alerta: {
          codigo: 'TOPE_INVENTARIO_PREVENTIVO',
          severidad: 'PREVENTIVA',
          criterio: 'INVENTARIO',
          valorActual: valor,
          topeLegal,
          porcentajeUso,
          mensaje,
          baseLegal: 'Ley N° 822 Art. 247 (Control preventivo al 85% del tope de C$ 500,000.00)'
        }
      };
    }

    return {
      nivel: 'NORMAL',
      color: 'verde',
      valorInventario: valor,
      topeLegal,
      umbralPreventivo,
      porcentajeUso,
      mensaje: `Inventario al costo (C$ ${valor.toFixed(2)}) dentro del límite permitido para Régimen Cuota Fija (${porcentajeUso.toFixed(1)}% de C$ ${topeLegal.toFixed(2)}).`
    };
  }
}

export const inventoryCostingService = new InventoryCostingService();
