# Módulo 2: Activos Fijos — Funciones, Afectaciones Contables y Tributarias

Este documento detalla las funciones del módulo **Activos Fijos (Propiedad, Planta y Equipo)** de **Sigma ERP**, junto con su matriz de afectaciones contables en partida doble y su impacto tributario conforme a **NIC 16**, **NIC 12** y la **Ley de Concertación Tributaria de Nicaragua (Ley N° 822, Arts. 44–45)**.

> **Nota sobre códigos contables:** Todas las cuentas se resuelven dinámicamente desde **Parámetros / Información Contable** o desde la cuenta de detalle asignada individualmente al activo. Los códigos indicados entre paréntesis corresponden al catálogo estándar NIIF Nicaragua de Sigma ERP.

---

## 1. Tabla Resumen de Afectaciones Contables por Tipo de Operación

| Tipo de Operación | Escenario / Variante | Cuentas que se Debitan (DEBE) | Cuentas que se Acreditan (HABER) | Efecto en Auxiliar / Tributos / Flujo de Efectivo |
| :--- | :--- | :--- | :--- | :--- |
| **Adquisición** | **Contado — Banco / Transferencia (con IVA acreditable)** | • **Activo Fijo** (`1201-xx` según categoría) — *Costo histórico*<br>• **IVA Crédito Fiscal** (`1106-01-0001`) — *15% s/ costo* | • **Banco Principal / Cuenta Pago** (`1101-01-0003-01`) — *Neto desembolsado* | Crea ficha del activo (`ACTIVO`).<br>IVA 15% acreditable DGI.<br>Salida en Flujo de Efectivo (**Actividades de Inversión — NIC 7**). |
| **Adquisición** | **Contado — Efectivo / Caja (con IVA acreditable)** | • **Activo Fijo** (`1201-xx` según categoría) — *Costo histórico*<br>• **IVA Crédito Fiscal** (`1106-01-0001`) — *15% s/ costo* | • **Caja General M/N** (`1101-01-0001`) — *Neto desembolsado* | Crea ficha del activo (`ACTIVO`).<br>IVA 15% acreditable DGI.<br>Salida de efectivo en **Actividades de Inversión**. |
| **Adquisición** | **Crédito — Proveedores (CxP) (con IVA acreditable)** | • **Activo Fijo** (`1201-xx` según categoría) — *Costo histórico*<br>• **IVA Crédito Fiscal** (`1106-01-0001`) — *15% s/ costo* | • **Proveedores Comerciales (CxP)** (`2101-01`) — *Neto por pagar* | Crea ficha del activo (`ACTIVO`) y obligación con proveedor.<br>IVA acreditable en la fecha de factura. |
| **Adquisición** | **Con IVA No Acreditable / No Recuperable** *(capitalizable en el costo)* | • **Activo Fijo** (`1201-xx` según categoría) — *Costo + IVA capitalizado* | • **Banco** (`1101-01-0003-01`), **Caja** (`1101-01-0001`) o **Proveedores CxP** (`2101-01`) — *Neto desembolsado / por pagar* | El IVA no recuperable se incorpora a la base del activo (NIC 16) y se deprecia durante su vida útil; no suma a IVA Crédito Fiscal. |
| **Adquisición** | **Con Retenciones Efectuadas al Proveedor (1% IMI / 2% IR)** *(adicional a cualquiera de los casos anteriores)* | • *Sin cambios en el Debe:* **Activo Fijo** (y **IVA Crédito Fiscal** si aplica) permanecen al 100% | • **Retención 1% IMI Alcaldía Compras** (`2104-03`) — *1% s/ costo*<br>• **Retención 2% IR Compras Bienes/Servicios** (`2104-01-0002`) — *2% s/ costo*<br>• *Banco / Caja / CxP se acredita solo por el **Neto** (`Costo + IVA − Retenciones`)* | Genera pasivos tributarios por enterar a **Alcaldía (IMI 1%)** y **DGI (IR 2%)** en el mes correspondiente. |
| **Depreciación Mensual** | **Corrida Mensual Consolidada** *(agrupada por categoría/cuenta; prorrateo exacto por días reales en el mes de alta)* | • **Gasto por Depreciación de Activos** (`6205-01` Edificios/Maq./Otros, `6205-02` Mobiliario, `6205-03` Cómputo, `6205-04` Vehículos) — *Cuota mensual del período* | • **(-) Depreciación Acumulada** (`1202-01` Edificios, `1202-03` Mobiliario, `1202-05` Cómputo, `1202-06` Vehículos, `1202-07` Maq./Otros) — *Cuota mensual del período* | Incrementa saldo acumulado hasta el tope `Costo − Valor Residual`.<br>Cuando alcanza el tope cambia a `TOTALMENTE_DEPRECIADO`.<br>Gasto deducible de IR según límites Ley 822 (no es salida de efectivo). |
| **Depreciación Mensual** | **Terrenos** *(categoría `TERRENOS`)* | *Ninguna (sin asiento)* | *Ninguna (sin asiento)* | Los terrenos no son depreciables (NIC 16 y Ley 822 Art. 44); quedan excluidos automáticamente de la corrida mensual. |
| **Venta de Activo** | **Venta con Utilidad** *(`Precio Venta > Valor en Libros`)* | • **(-) Depreciación Acumulada** (`1202-xx`) — *100% del saldo acumulado a la fecha*<br>• **Caja** (`1101-01-0001`), **Banco** (`1101-01-0003-01`) o **Clientes CxC** (`1103-01`) — *Precio de venta* | • **Activo Fijo** (`1201-xx`) — *100% del costo histórico*<br>• **Ganancia en Venta de Activo Fijo** (`4202-02`) — *`Precio Venta − Valor en Libros`* | Estado pasa a `VENDIDO` (operación atómica con el asiento).<br>La ganancia contable/fiscal está sujeta a tratamiento de **Ganancia de Capital / IR** según Ley 822.<br>Entrada en **Actividades de Inversión** si es cobrada. |
| **Venta de Activo** | **Venta con Pérdida** *(`Precio Venta < Valor en Libros`)* | • **(-) Depreciación Acumulada** (`1202-xx`) — *100% del saldo acumulado a la fecha*<br>• **Caja** (`1101-01-0001`), **Banco** (`1101-01-0003-01`) o **Clientes CxC** (`1103-01`) — *Precio de venta*<br>• **Pérdida en Retiro o Venta de Activo Fijo** (`6210-03`) — *`Valor en Libros − Precio Venta`* | • **Activo Fijo** (`1201-xx`) — *100% del costo histórico* | Estado pasa a `VENDIDO`.<br>Reconoce pérdida de capital en resultados y da de baja definitiva el costo y su depreciación acumulada. |
| **Venta de Activo** | **Venta al Valor en Libros** *(`Precio Venta = Valor en Libros`)* | • **(-) Depreciación Acumulada** (`1202-xx`) — *100% del saldo acumulado*<br>• **Caja** (`1101-01-0001`), **Banco** (`1101-01-0003-01`) o **Clientes CxC** (`1103-01`) — *Precio de venta* | • **Activo Fijo** (`1201-xx`) — *100% del costo histórico* | Estado pasa a `VENDIDO`.<br>Sin ganancia ni pérdida en resultados (`Ganancia/Pérdida = 0`). |
| **Retiro / Baja** | **Retiro con Valor en Libros Remanente** *(obsolescencia, daño o descarte sin precio de venta)* | • **(-) Depreciación Acumulada** (`1202-xx`) — *Saldo acumulado a la fecha*<br>• **Pérdida en Retiro o Venta de Activo Fijo** (`6210-03`) — *Valor en libros pendiente (`Costo − Dep. Acum.`)* | • **Activo Fijo** (`1201-xx`) — *100% del costo histórico* | Estado pasa a `DADO_DE_BAJA`.<br>Descarga el activo y lleva el saldo no depreciado a pérdida del ejercicio. |
| **Retiro / Baja** | **Retiro de Activo Totalmente Depreciado** *(`Dep. Acumulada = Costo`, `Valor en Libros = 0`)* | • **(-) Depreciación Acumulada** (`1202-xx`) — *100% del costo histórico* | • **Activo Fijo** (`1201-xx`) — *100% del costo histórico* | Estado pasa a `DADO_DE_BAJA`.<br>Solo reclasifica y cancela costo contra depreciación acumulada, sin efecto en resultados. |
| **Retiro / Baja** | **Retiro de Terreno** *(sin depreciación acumulada)* | • **Pérdida en Retiro o Venta de Activo Fijo** (`6210-03`) — *100% del costo histórico* | • **Terrenos** (`1201-01`) — *100% del costo histórico* | Estado pasa a `DADO_DE_BAJA`.<br>Descarga el terreno contra pérdida por baja. |

> **Fórmulas clave del motor de Activos Fijos:**
> - **Valor en Libros:** `Costo Histórico − Depreciación Acumulada a la fecha`
> - **Base Depreciable Contable (NIC 16):** `Costo Histórico − Valor Residual Contable`
> - **Resultado en Venta:** `Precio de Venta − Valor en Libros` *(positivo = Ganancia `4202-02`; negativo = Pérdida `6210-03`)*

---

## 2. Categorías Oficiales, Tasas y Cuentas Contables por Defecto (Ley 822 Nicaragua)

| Categoría | Vida Útil Fiscal (Art. 44 Ley 822) | Tasa Anual | Tasa Mensual | Cuenta de Activo Fijo | Cuenta Depreciación Acumulada | Cuenta Gasto Depreciación | Depreciación Acelerada (Art. 45) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Edificios y Construcciones** (`EDIFICIOS`) | 20 años | 5% | 0.4167% | `1201-02` | `1202-01` | `6205-01` | No |
| **Maquinaria y Equipo Industrial** (`MAQUINARIA`) | 10 años | 10% | 0.8333% | `1201-08` | `1202-07` | `6205-01` | Sí (exportadores con autorización DGI) |
| **Vehículos y Equipo de Transporte** (`VEHICULOS`) | 5 años | 20% | 1.6667% | `1201-07` | `1202-06` | `6205-04` | Sí |
| **Equipo de Cómputo y Tecnología** (`COMPUTO`) | 2 años | 50% | 4.1667% | `1201-06` | `1202-05` | `6205-03` | Sí |
| **Mobiliario y Equipo de Oficina** (`MOBILIARIO`) | 5 años | 20% | 1.6667% | `1201-04` | `1202-03` | `6205-02` | No |
| **Terrenos** (`TERRENOS`) | No depreciable (0) | 0% | 0% | `1201-01` | *No aplica* | *No aplica* | No |
| **Otros Activos Fijos** (`OTROS`) | 5 años | 20% | 1.6667% | `1201-08` | `1202-07` | `6205-01` | No |

---

## 3. Funciones, Permisos y Controles del Módulo

### 3.1. Seguridad y Permisos
- `activos_fijos.crear`: Alta y edición de fichas de activos fijos y su asiento automático de adquisición.
- `activos_fijos.depreciar`: Ejecución de corridas de depreciación mensual y generación del asiento consolidado.
- `activos_fijos.baja_venta`: Registro de ventas, retiros o bajas de activos con generación atómica de su asiento contable.

### 3.2. Capacidades Principales
1. **Registro y Ficha de Activo:** Código, serie, ubicación, responsable, proveedor, factura de compra, fecha de adquisición, fecha de disponibilidad de uso (NIC 16), costo histórico, valor residual contable, vida útil contable vs. fiscal y cuentas contables de detalle.
2. **Contabilización Automática de Adquisición:** Al crear un activo con costo mayor a cero, se genera automáticamente su asiento en el módulo `ACTIVOS_FIJOS` con opción de forma de pago (`TRANSFERENCIA`, `CAJA`, `CREDITO`), IVA acreditable o capitalizable y retenciones (1% IMI / 2% IR).
3. **Corrida de Depreciación Mensual:** Calcula el gasto mensual para todos los activos activos cuya fecha de disponibilidad de uso sea menor o igual al cierre del período, aplicando **prorrateo por días reales** en el mes de entrada en servicio y consolidando un único asiento fechado al último día del mes.
4. **Venta y Retiro Atómico:** Calcula la depreciación acumulada a la fecha de baja, determina automáticamente el valor en libros y la utilidad o pérdida, genera el asiento y actualiza el estado del activo (`VENDIDO` o `DADO_DE_BAJA`).
5. **Conciliación Contable–Fiscal y Exportación:** Compara la depreciación contable (NIIF) frente a la depreciación fiscal (Ley 822), determina diferencias temporales e IR diferido (NIC 12) y permite exportar la cédula de activos fijos.

### 3.3. Validaciones Previas Obligatorias
- **Período contable abierto:** Tanto la adquisición, la corrida mensual de depreciación como la venta/retiro exigen que el período contable esté **`ABIERTO`**.
- **Sin duplicidad de depreciación:** El motor bloquea una segunda corrida de depreciación sobre un período `YYYY-MM` ya contabilizado.
- **Integridad de datos del activo:** Costo mayor a cero, `valorResidual < costoAdquisicion`, `fechaDisponibilidadUso >= fechaAdquisicion` y asignación exclusiva de **cuentas contables de detalle** (no cuentas padre/agrupadoras).
- **Control atómico en ventas y retiros:** Verifica partida doble estricta (`Debe = Haber`) antes de guardar; si el asiento falla o el período está cerrado, el estado del activo **no** cambia.
- **Tope de depreciación:** Ningún activo puede depreciarse por encima de su base depreciable (`Costo − Valor Residual`), cambiando automáticamente a `TOTALMENTE_DEPRECIADO` al completar su vida útil.

---

## 4. Afectaciones Tributarias y Conciliación Fiscal (Nicaragua — Ley 822 / NIC 12)

1. **IVA en Adquisiciones (15% — DGI):**
   - Si el activo se destina a operaciones gravadas, el **15% de IVA** se registra como **IVA Crédito Fiscal** (`1106-01-0001`) acreditable en la declaración mensual (sujeto a prorrateo del Art. 114 si el contribuyente tiene ventas mixtas gravadas/exentas).
   - Si el IVA **no es acreditable** (ej. operaciones exentas o régimen no acreditable), se capitaliza dentro del costo del **Activo Fijo** (`1201-xx`) y se recupera vía depreciación.
2. **Retenciones en la Fuente al Adquirir Activos:**
   - **Retención 2% IR DGI** (`2104-01-0002`) y **Retención 1% IMI Alcaldía** (`2104-03`) sobre el costo neto antes de IVA cuando aplique según la condición del proveedor y montos mínimos vigentes.
3. **Deducibilidad de la Depreciación en IR Anual (Arts. 44 y 45 Ley 822):**
   - El sistema lleva **doble cálculo paralelo**:
     - **Contable (NIC 16):** Basado en la vida útil económica real y descontando el valor residual contable.
     - **Fiscal (Ley 822):** Basado en el 100% del costo histórico (sin deducir valor residual por defecto) aplicando las cuotas oficiales DGI o la **depreciación acelerada** (Art. 45) cuando el activo cuenta con resolución DGI autorizada.
   - **Conciliación Fiscal e Impuesto Diferido (NIC 12):**
     - `Diferencia Temporal = Depreciación Contable − Depreciación Fiscal`.
     - `Efecto Fiscal IR Diferido = Diferencia Temporal × 30%` (tasa general del IR de Rentas de Actividades Económicas), sirviendo de insumo directo para la conciliación de la declaración anual del IR.
4. **Venta y Retiro de Activos Fijos:**
   - La **Ganancia en Venta de Activo Fijo** (`4202-02`) se reconoce como ingreso no operativo y debe evaluarse en la declaración tributaria como ganancia de capital / renta gravable según Ley 822.
   - La **Pérdida en Retiro o Venta** (`6210-03`) requiere respaldo documental de baja/destrucción o factura de venta para sustentar su tratamiento fiscal ante la DGI.
