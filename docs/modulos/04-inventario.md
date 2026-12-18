# Módulo 4: Inventario — Funciones, Afectaciones Contables y Tributarias

Este documento detalla las funciones del módulo **Inventario (Control de Existencias, Kardex y Costeo)** de **Sigma ERP**, junto con su matriz de afectaciones contables en partida doble y su impacto tributario conforme a **NIIF para PYMES Sección 13 / NIC 2** y la **Ley de Concertación Tributaria de Nicaragua (Ley N° 822, Art. 42)**.

> **Nota sobre códigos contables:** Todas las cuentas se resuelven dinámicamente desde **Parámetros / Información Contable** y la **Política de Costeo**. Los códigos indicados entre paréntesis corresponden al catálogo estándar NIIF Nicaragua de Sigma ERP.

---

## 1. Tabla Resumen de Afectaciones Contables por Tipo de Operación

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Kardex / Costeo / Tributos |
| :--- | :--- | :--- | :--- | :--- |
| **Compra** | **Compra de Mercadería para Inventario** *(Contado Caja/Banco o Crédito CxP, con IVA y retenciones opcionales)* | • **Inventario de Mercaderías** (`1105-01-0001`) — *Subtotal neto de mercadería*<br>• **IVA Crédito Fiscal** (`1106-01-0001`) — *15% s/ gravadas (si aplica)* | • **Proveedores Comerciales CxP** (`2101-01`), **Banco** (`1101-01-0003-01`) o **Caja General M/N** (`1101-01-0001`) — *Neto a pagar*<br>• **Retención 1% IMI Alcaldía** (`2104-03`) — *Si aplica*<br>• **Retención 2% IR Compras** (`2104-01-0002`) — *Si aplica*<br>• **Retención IVA Compras** (`2104-02`) — *Si aplica* | Suma unidades al Kardex, recalcula **Costo Promedio Ponderado (PPP)** y crea nueva **capa PEPS**.<br>Genera IVA Crédito Fiscal acreditable y retenciones por enterar. |
| **Compra** | **Gastos sobre Compras (Fletes, Aduana, Acarreo, Seguros)** *(capitalizados en inventario)* | • **Inventario de Mercaderías** (`1105-01-0001`) — *Total gastos capitalizables* *(o **Gastos sobre Compras** `6207-01` si no se capitalizan)* | • **Proveedores CxP** (`2101-01`), **Caja** (`1101-01-0001`) o **Banco** (`1101-01-0003-01`) — *Según forma de pago del gasto* | Cuando se capitalizan (NIC 2.11), incrementan el costo unitario del inventario y se deducen gradualmente vía Costo de Ventas. |
| **Venta** | **Venta de Mercadería (Facturación POS / Crédito)** *(reconocimiento simultáneo de ingreso y salida de costo)* | • **Caja** (`1101-01-0001`), **Banco** (`1101-01-0003-01`) o **Clientes CxC** (`1103-01`) — *Neto a cobrar*<br>• **Retenciones Sufridas 1% IMI / 2% IR** (`1106-02-0001` / `1106-01-0004`) — *Si aplica*<br>• **Costo de Ventas** (`5101-01`) — *Costo unitario congelado × cantidad* | • **Ventas Gravadas con IVA** (`4101-01`) — *Base gravada*<br>• **Ventas Exentas de IVA** (`4101-03`) — *Base exenta (si aplica)*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *15% s/ gravadas*<br>• **Inventario de Mercaderías** (`1105-01-0001`) — *Costo unitario congelado × cantidad* | Rebaja stock físico (bloquea stock negativo) y consume capas PEPS o PPP congelando el costo histórico.<br>Devenga IVA Débito 15%, base Anticipo IR/PMD e IMI 1%. |
| **Ajuste de Salidas** | **Merma, Material Dañado, Vencimiento, Robo o Faltante en Conteo Físico** *(desde Ajustes de Inventario / `MERMA` / `FALTANTE`)* | • **Pérdida por Faltante / Merma de Inventario** (`6209-04`) — *`Cantidad × Costo unitario vigente`* | • **Inventario de Mercaderías** (`1105-01-0001`) — *`Cantidad × Costo unitario vigente`* | Rebaja existencias en Kardex (impide saldo negativo).<br>No genera IVA Débito.<br>Deducibilidad en IR sujeta a respaldo documental/acta ante DGI (Arts. 39 y 43 Ley 822). |
| **Ajuste de Salidas** | **Salida Directa por Consumo / Despacho Interno** *(motor `SALIDA`)* | • **Costo de Ventas (Mercaderías)** (`5101-01`) — *`Cantidad × Costo unitario`* | • **Inventario de Mercaderías** (`1105-01-0001`) — *`Cantidad × Costo unitario`* | Rebaja stock físico en Kardex y traslada el costo al estado de resultados. |
| **Ajuste de Entradas** | **Sobrante en Conteo Físico / Auditoría o Entrada Manual Positiva** *(desde Ajustes de Inventario / `SOBRANTE`)* | • **Inventario de Mercaderías** (`1105-01-0001`) — *`Cantidad × Costo unitario`* | • **Ingreso por Sobrante de Inventario** (`4202-03`) — *`Cantidad × Costo unitario`* | Aumenta existencias en Kardex y abre capa PEPS.<br>No genera IVA Crédito.<br>Computa como ingreso operativo gravable en IR anual. |
| **Ajuste de Entradas** | **Entrada Directa por Recepción de Mercadería** *(motor `ENTRADA` con contrapartida)* | • **Inventario de Mercaderías** (`1105-01-0001`) — *Monto del ingreso* | • **Proveedores Comerciales CxP** (`2101-01`) *(o cuenta contrapartida configurada)* — *Monto del ingreso* | Incrementa stock y valor del inventario en libros. |
| **Devolución** | **Devolución de Cliente (Nota de Crédito con Reingreso a Bodega)** *(`restockInventory = true`)* | • **Devoluciones sobre Ventas** (`4102-03`) — *Subtotal devuelto*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA revertido (si aplica)*<br>• **Inventario de Mercaderías** (`1105-01-0001`) — *Costo unitario congelado original × cantidad* | • **Clientes CxC** (`1103-01`), **Caja** (`1101-01-0001`) o **Banco** (`1101-01-0003-01`) — *Total NC*<br>• **Costo de Ventas** (`5101-01`) — *Reversión exacta del costo congelado* | Reingresa unidades al Kardex usando estrictamente el **costo congelado de la venta original** (reabre capa si es PEPS).<br>Reduce Ventas Brutas/Gravadas e IVA Débito Fiscal. |
| **Devolución** | **Anulación Total de Factura de Venta** *(reingreso automático de stock)* | • **Devoluciones sobre Ventas** (`4102-03`) — *Subtotal factura*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA factura*<br>• **Inventario de Mercaderías** (`1105-01-0001`) — *Costo congelado* *(si aplica reversión de costo)* | • **Caja / Banco / Clientes CxC** — *Total factura*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | Reingresa todas las unidades de la factura al Kardex (`devolucion_venta`) y excluye el documento del cálculo tributario mensual. |
| **Devolución** | **Devolución de Mercadería a Proveedor** *(motor `DEVOLUCION_PROVEEDOR`)* | • **Proveedores Comerciales CxP** (`2101-01`) — *`Costo devuelto + IVA revertido`* | • **Inventario de Mercaderías** (`1105-01-0001`) — *Costo de mercadería devuelta*<br>• **IVA Crédito Fiscal** (`1106-01-0001`) — *Reversión proporcional del 15% IVA (si aplica)* | Rebaja existencias del almacén y disminuye la deuda con el proveedor.<br>Disminuye el IVA Crédito Fiscal acreditable del período. |
| **Traslado entre Bodegas** | **Con Cuenta Contable Consolidada de Inventario** *(estándar Sigma ERP: cuenta única `1105-01-0001`)* | *Ninguna (sin asiento contable neto)* | *Ninguna (sin asiento contable neto)* | Movimiento estrictamente físico/auxiliar en **Kardex** y `stockPorBodega`: rebaja Bodega Origen y suma Bodega Destino al mismo costo unitario.<br>Neutro en inventario total, Costo de Ventas, Ingresos e IVA. |
| **Traslado entre Bodegas** | **Con Subcuentas Contables Separadas por Bodega / Sucursal** *(opcional si el catálogo desglosa por almacén)* | • **Inventario — Bodega Destino** (`1105-01-00xx`) — *`Cantidad × Costo unitario`* | • **Inventario — Bodega Origen** (`1105-01-00xx`) — *`Cantidad × Costo unitario`* | Asiento permutativo dentro del mismo rubro `1105` (Inventario).<br>No afecta Costo de Ventas, Ingresos ni impuestos (sin IVA ni IMI). |

---

## 2. Métodos de Valuación y Política de Costeo (Art. 42 Ley 822 / NIC 2)

Sigma ERP opera bajo **Sistema de Inventario Perpetuo** (`inventoryCostingService.ts`) y soporta los métodos reconocidos por la legislación fiscal nicaragüense:

1. **Costo Promedio Ponderado Móvil (`PROMEDIO_PONDERADO`, método por defecto):**
   - Cada compra o entrada recalcula automáticamente el costo unitario promedio:
     `Nuevo Costo Promedio = (Valor Saldo Anterior + Valor Entrada) / (Existencia Anterior + Cantidad Entrada)`.
   - Cada salida (venta o ajuste) descarga unidades al costo promedio vigente y lo **congela** en la transacción.
2. **PEPS / FIFO (`PEPS`):**
   - Mantiene capas cronológicas (`CapaInventarioPEPS`) por producto y bodega; las ventas y salidas consumen primero las capas más antiguas y las devoluciones sobre ventas reabren capa al costo unitario congelado original.
3. **Congelación de Costo en Devoluciones:**
   - Al emitir una Nota de Crédito con devolución física, el sistema busca el `costoUnitarioCongelado` exacto de la factura original (o del movimiento Kardex de salida) para evitar distorsiones en el margen bruto y en el saldo de inventario.
4. **Conciliación Kardex vs. Libro Mayor:**
   - El método `conciliarInventarioConMayor()` compara en tiempo real la sumatoria valorizada del Kardex físico contra el saldo deudor de la cuenta **Inventario de Mercaderías** (`1105-01-0001`) en el Mayor General, marcando el estado **`CUADRADO`** (diferencia < C$ 0.05) o **`DESCUADRADO`**.

---

## 3. Funciones, Permisos y Controles del Módulo

### 3.1. Seguridad y Permisos
- `inventario.crear`: Creación/edición de productos, servicios, unidades de medida, categorías, marcas y bodegas.
- `inventario.ajustes`: Registro de movimientos manuales de entrada/salida y ajustes de stock (daño, vencimiento, robo, faltante, sobrante, consumo interno).
- `inventario.costos`: Visualización y gestión de costos unitarios, márgenes de rentabilidad y política de costeo.
- `inventario.importar`: Importación masiva de catálogo y existencias mediante plantillas Excel/CSV.

### 3.2. Submódulos
1. **Catálogo de Productos y Servicios:** Gestión de SKU/código, código de barras, precio de costo, listas de precio con/sin IVA, tasa de impuesto, stock mínimo, ubicación y asignación por bodega (`stockPorBodega`).
2. **Parámetros de Inventario:** Administración de **Unidades de Medida**, **Categorías**, **Marcas** y **Bodegas / Almacenes** (por defecto `BOD-01 Bodega Principal` y `BOD-02 Sala de Ventas`).
3. **Movimientos, Kardex y Ajustes:** Bitácora histórica de entradas y salidas, Kardex valorizado filtrable por producto/bodega/fechas, registro de ajustes con motivo auditado y reportes de rentabilidad.

### 3.3. Validaciones Previas Obligatorias
- **Período contable abierto:** Todo movimiento o ajuste que impacta valor contable valida que el período de la fecha esté **`ABIERTO`**.
- **Bloqueo de inventario negativo:** Salvo autorización explícita registrada (`autorizacionStockNegativo`), el sistema impide ventas, retiros o ajustes de salida que excedan el stock físico disponible.
- **Integridad en edición de productos:** La edición de la ficha de un producto ya existente actualiza precios, descripción o impuestos, pero **no** altera manualmente el stock directo; cualquier variación de existencias debe canalizarse vía Compras, Ventas, Devoluciones o Ajustes auditados.
- **Separación de servicios:** Los ítems marcados como servicio no mueven Kardex físico ni validan existencias.

---

## 4. Afectaciones Tributarias (Nicaragua — Ley 822)

1. **Valuación Fiscal del Inventario (Art. 42 Ley 822):**
   - La DGI acepta **Costo Promedio Ponderado** y **PEPS**; una vez adoptado un método en la Política de Costeo, debe aplicarse de forma consistente durante el período fiscal (cambiar de método requiere autorización previa de la DGI).
2. **IVA en Compras, Ventas y Devoluciones (15%):**
   - Las **compras gravadas** generan **IVA Crédito Fiscal** (`1106-01-0001`), acreditable conforme al factor de prorrateo (Art. 114).
   - Las **devoluciones a proveedores** revierten proporcionalmente dicho IVA Crédito Fiscal en el mes en que se emite la nota de crédito del proveedor.
   - Las **devoluciones de clientes** revierten el **IVA Débito Fiscal** (`2103-01-0001`).
   - Los **ajustes internos de inventario** (mermas, sobrantes) y **traslados entre bodegas propias** no constituyen hechos generadores de IVA (salvo autoconsumo gravado cuando corresponda por ley).
3. **Deducibilidad de Mermas, Robos y Faltantes en IR Anual (Arts. 39 y 43 Ley 822):**
   - Las pérdidas por **material dañado, vencimiento o destrucción** (`6209-04`) requieren respaldo documental (actas de destrucción, dictámenes o notificación oportuna a la DGI según el caso) y los **robos/hurtos** requieren denuncia formal ante la autoridad competente para ser deducibles del IR.
   - Los **faltantes sin soporte** se reclasifican como gastos no deducibles en la conciliación fiscal anual.
   - Los **sobrantes de inventario** (`4202-03`) forman parte de la renta bruta gravable del ejercicio.
