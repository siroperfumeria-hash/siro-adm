# Cómo Instalar Sigma ERP en tu PC (Windows / Mac)

Tienes **dos opciones directas y 100% funcionales** para tener la aplicación en tu computadora:

---

## OPCIÓN 1: Instalación Inmediata como App de Escritorio Nativa (PWA en Windows)
> **Tiempo: 10 segundos** | **Sin descargar nada pesado** | **Recomendada**

Los navegadores modernos (**Google Chrome** o **Microsoft Edge** en Windows) permiten instalar cualquier sistema web directamente como una aplicación de escritorio nativa:

### Pasos en Microsoft Edge o Google Chrome:
1. Abre tu aplicación en la PC (ingresa con el link de la app).
2. Verás en el menú de la aplicación (abajo en la barra lateral izquierda o arriba en el móvil) un nuevo botón: **"Instalar en PC (.exe)"**.
3. O directamente en la barra de direcciones del navegador (arriba donde está el link `https://...`), verás un icono de una pantalla con una flecha hacia abajo 🖥️ o el aviso **"Instalar Sigma ERP"**.
4. También puedes hacer clic en los **tres puntos (...)** de la esquina superior derecha del navegador ➔ selecciona **"Aplicaciones"** ➔ **"Instalar Sigma ERP"**.
5. Haz clic en **Instalar**.

### ¿Qué sucede al instalarla?
* Se crea automáticamente el **icono en tu Escritorio de Windows**.
* Se agrega a tu **Menú Inicio** de Windows y puedes anclarlo a la **Barra de Tareas**.
* Se abre en su **propia ventana independiente** (sin pestañas, sin barra de URLs), exactamente como si fuera un programa `.exe`.
* Consume menos memoria RAM y abre al instante.

---

## OPCIÓN 2: Generar un archivo instalador `.EXE` tradicional con Electron / Nativefier
> **Si necesitas estrictamente un archivo `Sigma ERP.exe` en una carpeta**

Si deseas generar un archivo ejecutable `.exe` independiente para tu disco duro o distribuirlo en un instalador:

### Paso 1: En tu computadora abre la terminal (PowerShell o CMD)
Asegúrate de tener instalado Node.js en tu PC.

### Paso 2: Ejecuta el siguiente comando (un solo comando):
```bash
npx nativefier --name "Sigma ERP" --platform windows "https://TU-DOMINIO-ERP.COM"
```

### Paso 3: ¡Listo!
* En cuestión de 1 minuto, el comando descargará los binarios de Electron y creará una carpeta en tu computadora llamada:
  `Sigma ERP-win32-x64`
* Dentro de esa carpeta encontrarás el archivo ejecutable:
  `Sigma ERP.exe`
* Solo haces doble clic en `Sigma ERP.exe` y tu sistema se abrirá como un software de escritorio 100% nativo de Windows.

---

## Resumen de ventajas:
* Ambas opciones se conectan directamente a tu base de datos en la nube.
* Puedes trabajar simultáneamente desde tu teléfono y desde tu PC con la app instalada.
* En cualquier momento puedes descargar tu archivo físico **SQLite (.sqlite)** desde el menú "Respaldos y Seguridad" para tener tu copia local asegurada.
