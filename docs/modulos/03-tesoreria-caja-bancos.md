# Módulo 3: Tesorería (Caja y Bancos) — Funciones, Afectaciones Contables y Tributarias

Este documento detalla las funciones del módulo **Tesorería (Caja y Bancos)** de **Sigma ERP**, junto con su matriz de afectaciones contables en partida doble y su impacto tributario y normativo conforme a **NIC 7 (Flujo de Efectivo)**, **NIC 21 (Efectos de las Variaciones en las Tasas de Cambio)** y la **Ley de Concertación Tributaria de Nicaragua (Ley N° 822)**.

> **Nota sobre códigos contables:** Todas las cuentas se resuelven dinámicamente desde **Parámetros / Información Contable** o desde la cuenta de detalle bancaria/contrapartida seleccionada en cada transacción. Los códigos indicados entre paréntesis corresponden al catálogo estándar NIIF Nicaragua de Sigma ERP.

---

## 1. Tabla Resumen de Afectaciones Contables por Tipo de Operación

### 1.1. Operaciones de Caja (Efectivo, Turnos y Arqueos)

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Tesorería / Tributos |
| :--- | :--- | :--- | :--- | :--- |
| **Apertura de Caja** | **Con Fondo Inicial (`Monto > 0`)** *(desembolso de banco a caja)* | • **Caja General M/N** (`1101-01-0001`) — *Monto del fondo inicial* | • **Banco Principal / Cuenta Origen** (`1101-01-0003-01`) — *Monto del fondo inicial* | Valida saldo bancario disponible.<br>Movimiento interno de efectivo (neutro en impuestos y en flujo neto total). |
| **Apertura de Caja** | **Sin Fondo Inicial (`Monto = 0`)** | *Ninguna (sin asiento)* | *Ninguna (sin asiento)* | Habilita el turno del cajero sin movimiento contable. |
| **Ingreso Directo a Caja** | **Entrada manual de efectivo en turno** *(no originada en factura POS)* | • **Caja General M/N** (`1101-01-0001`) — *Monto ingresado* | • **Otros Ingresos Directos de Caja** (`4202-05`) *(o cuenta contrapartida configurada)* — *Monto ingresado* | Incrementa saldo físico de caja.<br>Los ingresos diversos computan como renta gravable de IR si no provienen de reembolsos no imponibles. |
| **Egreso Directo de Caja** | **Retiro / Gasto menor pagado desde caja** | • **Gastos Operativos por Defecto** (`6207-01`) *(o cuenta contrapartida configurada)* — *Monto egresado* | • **Caja General M/N** (`1101-01-0001`) — *Monto egresado* | Valida saldo físico y contable disponible (impide caja negativa).<br>Requiere comprobante soporte para deducibilidad de IR. |
| **Cierre y Arqueo de Caja** | **Ajuste por Sobrante** *(`Efectivo Contado > Saldo Esperado`)* | • **Caja General M/N** (`1101-01-0001`) — *Diferencia sobrante* | • **Ingreso por Sobrante en Arqueo de Caja** (`4202-04`) — *Diferencia sobrante* | Ajusta el libro contable al conteo físico por denominación.<br>Ingreso gravable en IR anual. |
| **Cierre y Arqueo de Caja** | **Ajuste por Faltante** *(`Efectivo Contado < Saldo Esperado`)* | • **Gasto por Faltante en Arqueo de Caja** (`6209-04`) — *Diferencia faltante* | • **Caja General M/N** (`1101-01-0001`) — *Diferencia faltante* | Ajusta el libro contable al efectivo real.<br>Los faltantes sin respaldo o responsabilidad documentada suelen tratarse como **gasto no deducible** en IR (Art. 43 Ley 822). |
| **Cierre y Arqueo de Caja** | **Remesa Bancaria al Cierre** *(traslado del efectivo contado > 0)* | • **Banco Principal / Cuenta Destino** (`1101-01-0003-01`) — *Efectivo real contado* | • **Caja General M/N** (`1101-01-0001`) — *Efectivo real contado* | Descarga el saldo de caja al cerrar el turno y lo traslada al banco.<br>Operación neutra a nivel tributario. |

---

### 1.2. Operaciones Bancarias (Depósitos, Retiros, Transferencias y Conciliación)

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Tesorería / Tributos |
| :--- | :--- | :--- | :--- | :--- |
| **Depósitos** | **Depósito desde Caja / Recaudación POS** | • **Cuenta Bancaria Receptora** (`1101-01-0003-01` o banco seleccionado) — *Monto depositado* | • **Caja General M/N** (`1101-01-0001`) — *Monto depositado* | Traslado interno de efectivo; sin impacto en IVA ni IR. |
| **Depósitos** | **Ingreso Bancario por Cobro a Cliente / Anticipo / Aporte / Préstamo / Venta Directa** | • **Cuenta Bancaria Receptora** (`1101-01-0003-01` o banco seleccionado) — *Monto recibido* | • Según origen seleccionado:<br>  – **Clientes Comerciales CxC** (`1103-01`)<br>  – **Anticipo de Clientes** (`2101-01`)<br>  – **Capital Social** (`3101`)<br>  – **Préstamos Bancarios** (`2103-01`)<br>  – **Ventas Gravadas** (`4101-01`)<br>  – *Otra cuenta del Catálogo NIIF* | Actualiza saldo del banco receptor y alimenta la conciliación bancaria.<br>Los aportes de capital y préstamos no son renta gravable; las ventas directas deben respaldarse con factura fiscal. |
| **Depósitos** | **Intereses y Rendimientos Financieros Ganados** | • **Cuenta Bancaria Receptora** (`1101-01-0003-01`) — *Monto acreditado* | • **Ingresos Financieros** (`4201-01`) — *Intereses ganados* | Incrementa saldo bancario e **Ingresos Financieros**.<br>Sujeto a retención definitiva de **IR sobre Rentas de Capital Financiero** (Ley 822) practicada por el banco. |
| **Retiros** | **Retiro a Caja Chica o Caja General** | • **Fondo Fijo / Caja Chica** (`1101-01-0003`) o **Caja General M/N** (`1101-01-0001`) — *Monto retirado* | • **Cuenta Bancaria Emisora** (`1101-01-0003-01`) — *Monto retirado* | Valida saldo bancario (previene sobregiro).<br>Traslado interno de efectivo; neutro fiscalmente. |
| **Retiros** | **Egreso Bancario Directo** *(Proveedores, Gastos Operativos, Retiro de Socios o Pago de Impuestos)* | • Según destino seleccionado:<br>  – **Proveedores Comerciales CxP** (`2101-01`)<br>  – **Gastos Operativos** (`6207-01`)<br>  – **Resultados Acumulados** (`3201`)<br>  – **IVA / Impuestos por Pagar** (`2103-xx` / `2104-xx`)<br>  – *Otra cuenta del Catálogo NIIF* | • **Cuenta Bancaria Emisora** (`1101-01-0003-01`) — *Monto desembolsado* | Rebaja saldo del banco emisor.<br>Los retiros de utilidades/dividendos están sujetos a retención de **IR de Rentas de Capital (15%)** según Ley 822. |
| **Transferencias** | **Traslado entre Cuentas Bancarias** *(sin comisión o con comisión interbancaria)* | • **Cuenta Bancaria Destino** (`1101-01-0003-xx`) — *Monto transferido*<br>• **Comisiones y Servicios Bancarios (Gastos Financieros)** (`6301-02`) — *Solo si `comision > 0`* | • **Cuenta Bancaria Origen** (`1101-01-0003-xx`) — *`Monto + Comisión`* | Impide transferir a la misma cuenta y valida saldo (`Monto + Comisión`).<br>La comisión bancaria es gasto financiero deducible de IR. |
| **Comisiones Bancarias** | **Cargo directo por mantenimiento, cheques, POS o transferencias** | • **Comisiones y Servicios Bancarios (Gastos Financieros)** (`6301-02`) — *Monto del cargo* | • **Cuenta Bancaria** (`1101-01-0003-01`) — *Monto del cargo* | Disminuye saldo bancario y reconoce el **Gasto Financiero** deducible de IR (respaldado por estado de cuenta bancario). |
| **Conciliación Bancaria** | **Ajuste Positivo — Nota de Crédito Bancaria** *(`CREDITO` / intereses o abono del banco)* | • **Cuenta Bancaria** (`1101-01-0003-01`) — *Monto del ajuste* | • **Ingresos Financieros** (`4201-01`) *(o cuenta contrapartida seleccionada)* — *Monto del ajuste* | Iguala el saldo en libros contra el extracto bancario. |
| **Conciliación Bancaria** | **Ajuste Negativo — Nota de Débito Bancaria** *(`DEBITO` / cargos o comisiones no registradas)* | • **Comisiones y Servicios Bancarios (Gastos Financieros)** (`6301-02`) *(o cuenta contrapartida seleccionada)* — *Monto del ajuste* | • **Cuenta Bancaria** (`1101-01-0003-01`) — *Monto del ajuste* | Iguala el saldo en libros contra el extracto bancario y reconoce el gasto financiero en el período correcto. |

---

### 1.3. Ajustes de Tasa de Cambio / Diferencial Cambiario (NIC 21)

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Tesorería / Tributos |
| :--- | :--- | :--- | :--- | :--- |
| **Ajuste de Tasa de Cambio (Cierre Mensual NIC 21)** | **Alza del TC BCN sobre Activos Monetarios USD** *(Caja USD `1101-02-0001`, Bancos USD `1101-02-xxxx`, CxC USD)* | • **Caja USD / Bancos USD / Activos Monetarios USD** (`1101-02-xxxx` / `11xx`) — *`Saldo USD × TC BCN − Valor Libros C$`* | • **Ganancia por Diferencial Cambiario (Ingresos Financieros)** (`4201-02`) — *Ganancia cambiaria* | Actualiza el saldo en córdobas al tipo de cambio oficial BCN de fin de mes.<br>Renta financiera gravable en IR anual (Ley 822 Art. 15/39). |
| **Ajuste de Tasa de Cambio (Cierre Mensual NIC 21)** | **Baja del TC BCN sobre Activos Monetarios USD** | • **Pérdida por Diferencial Cambiario (Gastos Financieros)** (`6301-03`) — *Pérdida cambiaria* | • **Caja USD / Bancos USD / Activos Monetarios USD** (`1101-02-xxxx` / `11xx`) — *Disminución en C$* | Reduce el valor en libros en córdobas de la disponibilidad USD.<br>Gasto financiero deducible en IR anual. |
| **Ajuste de Tasa de Cambio (Cierre Mensual NIC 21)** | **Alza del TC BCN sobre Pasivos Monetarios USD** *(Proveedores Extranjeros `2102-02`, Préstamos USD)* | • **Pérdida por Diferencial Cambiario (Gastos Financieros)** (`6301-03`) — *Incremento de deuda en C$* | • **Pasivos Monetarios USD** (`2102-02` / `21xx` / `22xx`) — *Incremento de deuda en C$* | Reconoce mayor obligación en córdobas al cierre del período.<br>Gasto financiero deducible en IR anual. |
| **Ajuste de Tasa de Cambio (Cierre Mensual NIC 21)** | **Baja del TC BCN sobre Pasivos Monetarios USD** | • **Pasivos Monetarios USD** (`2102-02` / `21xx` / `22xx`) — *Disminución de deuda en C$* | • **Ganancia por Diferencial Cambiario (Ingresos Financieros)** (`4201-02`) — *Ganancia cambiaria* | Reduce el saldo en córdobas de la deuda en dólares.<br>Ingreso financiero gravable en IR anual. |
| **Diferencial Cambiario Operativo** | **Transacción Bimoneda (USD ↔ C$)** *(cobros/pagos con TC comercial distinto al TC oficial o redondeo cambiario)* | • **Pérdida por Diferencial Cambiario (Gastos Financieros)** (`6301-03`) — *Solo si el neto recibido/pagado genera pérdida* | • **Ganancia por Diferencial Cambiario (Ingresos Financieros)** (`4201-02`) — *Solo si el neto recibido/pagado genera ganancia* | Se liquida dentro del mismo asiento operativo de Caja/Ventas/Bancos. |

> **Consolidación NIC 21 en Sigma ERP:** Al ejecutar la revaluación mensual (`revaluarSaldosMonedaExtranjera`, módulo `REVALUACION_CAMBIARIA`), el motor ajusta cada cuenta monetaria en USD individualmente y consolida el resultado neto del período en una línea final de **Ganancia por Diferencial Cambiario** (`4201-02`) si el impacto neto es positivo, o de **Pérdida por Diferencial Cambiario** (`6301-03`) si es negativo. Las partidas **no monetarias** (Inventarios `1105`/`1103`, Activos Fijos `12xx`, Patrimonio `3xxx` y cuentas de resultados) quedan excluidas automáticamente conforme a NIC 21.16.

---

## 2. Funciones, Permisos y Controles del Módulo

### 2.1. Seguridad y Permisos
- **Caja:**
  - `caja.apertura_cierre`: Apertura de turnos, arqueo por denominaciones de billetes/monedas y cierre con remesa bancaria.
  - `caja.ingresos`: Registro de ingresos directos de efectivo a caja.
  - `caja.egresos`: Registro de egresos y retiros directos de efectivo desde caja.
- **Bancos:**
  - `banco.ingresos`: Registro de depósitos e ingresos bancarios manuales.
  - `banco.egresos`: Registro de retiros, pagos y egresos bancarios.
  - `banco.traslados`: Traslados y transferencias entre cuentas bancarias.
  - `banco.conciliar`: Marcado de partidas conciliadas y cuadre contra extracto bancario.
- **Revaluación Cambiaria:** Permiso contable de cierre/ajustes para emitir el asiento mensual `REVALUACION_CAMBIARIA`.

### 2.2. Submódulos y Capacidades
1. **Control de Caja (`CajaView`):**
   - Gestión de turno activo, fondo inicial, cálculo en tiempo real del saldo esperado (`Saldo Inicial + Ventas Efectivo + Ingresos Directos − Egresos Directos`).
   - **Arqueo por denominación de billetes/monedas** (`C$ 1000, 500, 200, 100, 50, 20, 10, 5, 1`), determinación automática de `CUADRADO / SOBRANTE / FALTANTE`, historial de arqueos y comprobante imprimible.
2. **Gestión de Bancos (`BancosView`):**
   - Vista consolidada de todas las cuentas bancarias activas en el catálogo NIIF (C$ y USD), libro auxiliar unificado con origen del módulo (`VENTAS`, `COMPRAS`, `GASTOS`, `TESORERIA`), filtros, inspección directa del asiento contable y exportación CSV.
   - **Conciliación Bancaria:** Comparación entre saldo en libros vs. saldo del extracto bancario, filtrado de partidas pendientes/conciliadas y marcado individual.
3. **Revaluación Cambiaria Integral (`RevaluacionCambiariaModal`):**
   - Vista previa detallada de todas las partidas monetarias en USD (`Caja USD`, `Bancos USD`, `CxC USD`, `Proveedores Extranjeros`, `Préstamos USD`) comparando valor en libros en C$ contra valor al **Tipo de Cambio Oficial del BCN** antes de contabilizar.

### 2.3. Validaciones Previas Obligatorias
- **Período contable abierto:** Toda operación de Caja, Bancos o Revaluación Cambiaria exige que el período contable de la fecha esté **`ABIERTO`**.
- **Control anti-sobregiro / saldo disponible:**
  - La **Apertura de Caja** valida saldo suficiente en la cuenta bancaria origen.
  - Los **Egresos de Caja** validan tanto el saldo físico del turno como el saldo contable en `Caja General`.
  - Los **Retiros y Transferencias Bancarias** verifican disponibilidad en la cuenta bancaria emisora e impiden traslados hacia la misma cuenta.
- **Atomicidad con reversión automática (Rollback):** En Caja, si el asiento contable se genera pero falla la persistencia en el servidor, el sistema ejecuta automáticamente una reversión contable (`anularAsiento` con contrapartida) para evitar descuadres entre Tesorería y Contabilidad.
- **No duplicidad de revaluación mensual:** El sistema bloquea la emisión de más de un asiento de revaluación cambiaria (`reval_usd_YYYY-MM`) por período.

---

## 3. Afectaciones Tributarias y Normativas (Nicaragua)

1. **Movimientos Internos de Efectivo (Neutros en Impuestos):**
   - Las **aperturas de caja**, **remesas de cierre**, **depósitos de recaudación POS** y **traslados entre cuentas bancarias propias** son movimientos permutativos dentro del rubro **Efectivo y Equivalentes de Efectivo (`1101`)**; no generan IVA, IMI ni renta gravable.
2. **Ingresos Financieros y Retenciones Bancarias (Ley 822):**
   - Los **intereses ganados** (`4201-01`) sobre cuentas bancarias o depósitos a plazo constituyen rentas de capital financiero sujetas a retención definitiva en la fuente por parte de la institución financiera.
3. **Gastos Financieros y Comisiones Bancarias:**
   - Las **comisiones bancarias** (`6301-02`) son gastos financieros deducibles del IR anual siempre que estén respaldadas por el estado de cuenta bancario y vinculadas a la operación del negocio.
4. **Diferencial Cambiario (Ley 822 y NIC 21):**
   - Las **ganancias cambiarias** (`4201-02`) derivadas del deslizamiento oficial del tipo de cambio del BCN o conversión de divisas forman parte de la renta bruta gravable del IR anual, y las **pérdidas cambiarias** (`6301-03`) sobre partidas monetarias vinculadas al giro son deducibles conforme a la Ley 822.
5. **Sobrantes y Faltantes de Arqueo:**
   - Los **sobrantes de caja** (`4202-04`) incrementan la utilidad gravable; los **faltantes** (`6209-04`) que no cuenten con soporte legal/policial o que correspondan a responsabilidad del cajero se consideran gastos no deducibles para efectos de conciliación fiscal del IR.
6. **Impacto en Flujo de Efectivo (NIC 7):**
   - Todas las cuentas de `1101` (Caja M/N, Caja USD, Caja Chica y Bancos) conforman el saldo de **Efectivo y Equivalentes de Efectivo**; las comisiones, ingresos por intereses y pagos operativos clasifican en **Actividades de Operación**, mientras que aportes de capital, dividendos y préstamos bancarios clasifican en **Actividades de Financiación**.
