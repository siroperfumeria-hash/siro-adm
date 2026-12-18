# Guía de Respaldo Físico SQLite y Arquitectura Híbrida

Esta aplicación cuenta con una **Arquitectura Híbrida (Nube 24/7 + Base de Datos Física SQLite)**:

---

## 1. ¿Cómo funciona en el día a día?

* **En la Web / Móvil (24 horas al día):**
  * La aplicación opera en la nube conectada a Firebase Firestore.
  * Puedes abrir el sistema desde tu **teléfono celular, tablet, laptop o PC de escritorio** sin necesidad de tener encendida tu computadora de la tienda.
  * Todas las ventas, cobros, gastos e inventarios se registran en tiempo real.

* **Respaldos Automáticos Diarios (12:00 AM):**
  * Cada medianoche, el servidor genera automáticamente una instantánea completa de todas las tablas y la almacena en el historial de seguridad.

---

## 2. Cómo descargar tu Base de Datos SQLite a tu computadora

Para tener tus datos en tu disco duro o en una memoria USB:

1. Ingresa al menú lateral en **Respaldos y Seguridad**.
2. En la pestaña **"Generar Respaldo"**, verás la sección destacada **"Base de Datos SQLite (.sqlite)"**.
3. Haz clic en **"Descargar Base de Datos (.sqlite)"**.
4. Se descargará a tu computadora un archivo real llamado `sigma_erp_datos_YYYY-MM-DD.sqlite`.

---

## 3. Cómo abrir y consultar tu archivo SQLite en tu PC

Puedes abrir tu archivo SQLite con cualquier lector gratuito de bases de datos relacionales:

1. Descarga el programa gratuito **DB Browser for SQLite** (https://sqlitebrowser.org/) o **DBeaver**.
2. Abre el programa y haz clic en **"Abrir base de datos"**.
3. Selecciona tu archivo `.sqlite`.
4. Podrás ver y explorar todas las tablas relacionales:
   * `productos`
   * `clientes`
   * `ventas`
   * `compras`
   * `cajas`
   * `movimientosCaja`
   * `cuentasBancarias`
   * `asientosContables`
   * `empleados`
   * `planillas`
   * Y todas las demás tablas del sistema ERP.

---

## 4. Ventajas de esta solución

* **Cero riesgo de pérdida:** Si alguna vez decides no usar más la nube, tienes tu archivo de base de datos relacional estándar en tu propio poder.
* **Comodidad total:** No necesitas dejar una computadora encendida en la oficina para poder trabajar o ver tus reportes desde tu teléfono.
* **Formatos múltiples:** Además de `.sqlite`, también puedes descargar el script `.sql` plano y el archivo `.json` para restaurar con un solo clic.
