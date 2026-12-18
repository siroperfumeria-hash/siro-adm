# Módulo 1: Ventas — Funciones, Afectaciones Contables y Tributarias

Este documento detalla las funciones del módulo **Ventas** de **Sigma ERP**, junto con su matriz de afectaciones contables en partida doble y su impacto tributario conforme a la normativa fiscal de Nicaragua (Ley N° 822 / Ley N° 987 DGI y Decretos 455 / 452 Alcaldía).

> **Nota sobre códigos contables:** Todas las cuentas se resuelven dinámicamente desde la configuración asignada en **Parámetros / Información Contable**. Los códigos indicados entre paréntesis corresponden a las cuentas de referencia del catálogo estándar NIIF Nicaragua.

---

## 1. Tabla Resumen de Afectaciones Contables por Tipo de Operación

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Inventario / Tributos |
| :--- | :--- | :--- | :--- | :--- |
| **Facturación** | **Contado — Efectivo (C$)** | • **Caja General M/N** (`1101-01-0001`) — *Neto a cobrar*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | • **Ventas Gravadas con IVA** (`4101-01`) — *Base gravada neta*<br>• **Ventas Exentas de IVA** (`4101-03`) — *Base exenta neta (si aplica)*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *15% s/ gravadas*<br>• **Inventario de Mercaderías** (`1105-01-0001`) — *Costo congelado* | Rebaja stock físico.<br>Suma a Ventas Brutas/Gravadas, IVA Débito 15%, base Anticipo IR/PMD y base IMI 1%. |
| **Facturación** | **Contado — Banco / Transferencia / Tarjeta** | • **Banco Principal / Cuenta Seleccionada** (`1101-01-0003-01`) — *Neto a cobrar*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | • **Ventas Gravadas** (`4101-01`) y/o **Ventas Exentas** (`4101-03`)<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *15% s/ gravadas*<br>• **Inventario de Mercaderías** (`1105-01-0001`) — *Costo congelado* | Igual efecto en inventario y tributos que venta de contado. |
| **Facturación** | **Contado — Bimoneda (USD + C$)** | • **Caja Moneda Extranjera USD** (`1101-02-0001`) — *USD valuados al TC (neto)*<br>• **Caja General M/N** (`1101-01-0001`) — *Porción C$ (si aplica)*<br>• **Pérdida Diferencial Cambiario** (`6301-03`) — *Si diferencia < 0*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | • **Caja General M/N** (`1101-01-0001`) — *Vuelto entregado en C$*<br>• **Ganancia Diferencial Cambiario** (`4201-02`) — *Si diferencia > 0*<br>• **Ventas Gravadas** (`4101-01`) y/o **Ventas Exentas** (`4101-03`)<br>• **IVA Débito Fiscal** (`2103-01-0001`)<br>• **Inventario de Mercaderías** (`1105-01-0001`) | Rebaja stock físico y valida efectivo disponible para vuelto.<br>Mismo efecto tributario en C$. |
| **Facturación** | **Crédito Total** | • **Clientes Comerciales (CxC)** (`1103-01`) — *Neto a cobrar (con tercero/RUC)*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | • **Ventas Gravadas** (`4101-01`) y/o **Ventas Exentas** (`4101-03`)<br>• **IVA Débito Fiscal** (`2103-01-0001`)<br>• **Inventario de Mercaderías** (`1105-01-0001`) | Rebaja stock físico.<br>El IVA, Anticipo IR/PMD e IMI se devengan en la fecha de factura (independiente del cobro). |
| **Facturación** | **Crédito con Abono Inicial / Pago Mixto** | • **Caja General M/N** (`1101-01-0001`) — *Porción efectivo*<br>• **Banco** (`1101-01-0003-01`) — *Porción banco/tarjeta*<br>• **Clientes Comerciales (CxC)** (`1103-01`) — *Saldo pendiente*<br>• **Costo de Ventas** (`5101-01`) — *Costo congelado* | • **Ventas Gravadas** (`4101-01`) y/o **Ventas Exentas** (`4101-03`)<br>• **IVA Débito Fiscal** (`2103-01-0001`)<br>• **Inventario de Mercaderías** (`1105-01-0001`) | Rebaja stock físico.<br>Distribuye el cobro entre Caja, Banco y CxC en un solo asiento. |
| **Facturación** | **Con Retenciones Sufridas por Cliente (1% IMI / 2% IR)** *(adicional a cualquiera de los casos anteriores)* | • **Retención 1% IMI Sufrida en Ventas** (`1106-02-0001`) — *1% s/ subtotal neto*<br>• **Retención 2% IR Sufrida en Ventas** (`1106-01-0004`) — *2% s/ subtotal neto*<br>• *Caja / Banco / CxC se debita solo por el **Neto a Cobrar** (`Total − Retenciones`)* | • *Sin cambios en el Haber:* **Ventas Gravadas/Exentas**, **IVA Débito Fiscal** e **Inventario** permanecen al 100% | Las retenciones se registran como activos fiscales acreditables contra el IMI (Alcaldía) y el Anticipo/IR (DGI). |
| **Cobro Posterior (CxC)** | **Abono o Cancelación de Factura a Crédito** *(desde Historial de Ventas / CxC)* | • **Caja General M/N** (`1101-01-0001`) o **Banco** (`1101-01-0003-01`) — *Monto neto recibido*<br>• **Comisiones y Servicios Bancarios** (`6301-02`) — *Solo si hay comisión POS/banco* | • **Clientes Comerciales (CxC)** (`1103-01`) — *Monto bruto amortizado* | No afecta inventario ni IVA/ingresos (ya devengados en la factura original). |
| **Notas de Crédito (NC)** | **Aplicada a Saldo del Cliente (CxC)** *(devolución o descuento posterior)* | • **Devoluciones sobre Ventas** (`4102-03`) — *Subtotal de la NC*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA revertido (si aplica)* | • **Clientes Comerciales (CxC)** (`1103-01`) — *Total de la NC* | Disminuye Ventas Gravadas/Brutas y reduce el IVA Débito Fiscal del período. |
| **Notas de Crédito (NC)** | **Con Reembolso de Fondos (Efectivo o Banco)** | • **Devoluciones sobre Ventas** (`4102-03`) — *Subtotal de la NC*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA revertido (si aplica)* | • **Caja General M/N** (`1101-01-0001`) o **Banco / Cuenta de Reembolso** (`1101-01-0003-01`) — *Total reembolsado* | Disminuye Ventas Gravadas/Brutas y reduce el IVA Débito Fiscal del período. |
| **Notas de Crédito (NC)** | **Con Reingreso de Mercadería a Inventario** *(líneas adicionales si `restockInventory = true`)* | • **Inventario de Mercaderías** (`1105-01-0001`) — *Costo unitario congelado × cantidad* | • **Costo de Ventas** (`5101-01`) — *Reversión del costo* | Reingresa unidades al stock físico y revierte el costo de ventas. |
| **Notas de Débito (ND)** | **Cargo Adicional al Cliente** *(intereses, recargos, fletes, ajustes)* | • **Clientes Comerciales (CxC)** (`1103-01`) — *Total de la ND* | • **Ingresos Financieros / Notas de Débito** (`4201-01`) — *Subtotal de la ND*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA del cargo (si aplica)* | Incrementa base imponible de ventas y aumenta el IVA Débito Fiscal del período. |
| **Anulaciones** | **Anulación / Reembolso Total de Factura** *(desde Historial de Ventas — genera `NC-REF-...`)* | • **Devoluciones sobre Ventas** (`4102-03`) — *Subtotal de la factura*<br>• **IVA Débito Fiscal** (`2103-01-0001`) — *IVA total de la factura* | • **Caja General M/N** (`1101-01-0001`) — *Si fue pagada en efectivo*<br>• **Banco** (`1101-01-0003-01`) — *Si fue pagada por banco/tarjeta/transferencia/cheque*<br>• **Clientes Comerciales (CxC)** (`1103-01`) — *Si era a crédito o saldo pendiente* | La factura queda en estado `reembolsada / anulada` y se excluye del cálculo tributario mensual (DGI y Alcaldía). |
| **Proformas** | **Cotización / Proforma** | *Ninguna (sin asiento)* | *Ninguna (sin asiento)* | No afecta inventario, CxC ni tributos hasta convertirse en factura oficial. |

---

## 2. Funciones y Controles del Módulo

### 2.1. Seguridad y Permisos
- **Bloqueo de Estación por PIN:** Solicita PIN personal para acceder a la estación de ventas y permite bloquear la terminal en cualquier momento.
- **Permisos funcionales:** `ventas.crear` (facturas/proformas), `ventas.descuentos` (descuentos y listas de precio), `ventas.anular` (anulaciones/reembolsos) y `ventas.notas` (Notas de Crédito y Débito).

### 2.2. Submódulos
1. **Punto de Venta (POS):** Emisión de facturas y proformas, selección/creación rápida de clientes, listas de precio (Normal, Mayorista, Crédito, Especial), descuentos por ítem o globales, ítems gravados/exentos, ventas temporales en espera, pagos en efectivo/banco/crédito/mixto/bimoneda (C$ y USD), y retenciones sufridas (1% IMI y 2% IR).
2. **Historial de Ventas:** Consulta y filtros de facturas oficiales, totales consolidados, exportación del diario de ventas, reimpresión, validación, extracción al POS, registro de abonos (**Dar Pago**) y anulación/reembolso.
3. **Historial de Proformas:** Seguimiento de cotizaciones con conversión directa a factura en POS, duplicación y anulación.
4. **Notas de Crédito y Débito:** Emisión sobre facturas oficiales, devoluciones con reingreso opcional de inventario, reembolsos o abonos a CxC, cargos por ND y anulación.

### 2.3. Validaciones Previas Obligatorias
- El **período contable** de la fecha del documento debe estar **`ABIERTO`**.
- **Stock disponible** suficiente para productos físicos (no permite inventario negativo; los servicios no validan stock).
- **Suficiencia de tesorería** para entregar vuelto en cobros con USD.
- **Cuadre de factura:** `Subtotal Neto + IVA = Total` (tolerancia máxima C$ 0.05).
- **Manejo de contingencia:** Si falla la contabilización o el período está cerrado, la operación se bloquea y revierte; si aún no existe catálogo/cuentas configuradas, el documento queda marcado como `PENDIENTE_CONTABILIZAR`.

---

## 3. Afectaciones Tributarias (Nicaragua)

1. **IVA Mensual — DGI (15%):**
   - Solo computan facturas válidas del período (excluye proformas, borradores y anuladas).
   - Las **NC** disminuyen base gravada y Débito Fiscal; las **ND** los incrementan.
   - **Factor de Prorrateo (Art. 114 Ley 822):** `Ventas Gravadas / Total Ventas Brutas` define el porcentaje acreditable del IVA Crédito Fiscal de Compras.
2. **Anticipo Mensual Propio de IR / PMD — DGI (Arts. 52 y 61 Ley 822 / Ley 987):**
   - Base: **Total Ventas Brutas** del período × tasa del contribuyente (**1% PyME**, **2% Principal**, **3% Gran Contribuyente**).
   - Las **Retenciones 2% IR sufridas** se acreditan directamente contra el anticipo mensual y el IR anual (mayor entre 30% renta neta vs. 1% PMD).
3. **IMI Mensual — Alcaldía (1% | Decretos 455 / 452):**
   - Base: **Total Ventas Brutas** × **1.0%**, acreditando las **Retenciones 1% IMI sufridas**.
4. **Regímenes Especiales:**
   - **Cuota Fija (Régimen Simplificado):** 0% IVA, sin anticipo porcentual de IR ni retenciones DGI.
   - **Zona Franca / ONG Exenta:** Ventas exentas de IVA (0%) y exoneración del 100% de IR sobre ventas.
