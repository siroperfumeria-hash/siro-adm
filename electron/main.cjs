const { app, BrowserWindow, ipcMain, shell, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;

// Ruta persistente para el archivo SQLite en el disco duro local
const getDbDir = () => {
  const dir = path.join(app.getPath('userData'), 'database');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

const getDbPath = () => path.join(getDbDir(), 'erp_contable.sqlite');

const MAX_SQLITE_BYTES = 100 * 1024 * 1024; // 100 MB
const SQLITE_MAGIC_HEADER = 'SQLite format 3\0';

function isAuthorizedIpcSender(event) {
  try {
    const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    if (!senderUrl) return false;
    if (senderUrl.startsWith('file://')) return true;
    const parsed = new URL(senderUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function createWindow() {
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'ERP Contable & Facturación - Modo Local SQLite & Firebase Sync',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: isDev
    },
    backgroundColor: '#0f172a',
    show: false
  });

  // Mostrar cuando esté listo para evitar parpadeos
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Determinar si corre en desarrollo (servidor local) o en producción (archivos dist)
  const allowedDevUrl = process.env.ELECTRON_START_URL || 'http://localhost:3000';
  const startUrl = isDev
    ? allowedDevUrl
    : `file://${path.join(__dirname, '../dist/index.html')}`;

  mainWindow.loadURL(startUrl).catch((err) => {
    console.error('Error cargando URL en Electron:', err);
    // Reintentar si el dev server de Vite aún estaba iniciando
    if (isDev) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(startUrl);
        }
      }, 2000);
    }
  });

  // Bloquear navegación arbitraria fuera de la app local/empaquetada
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const target = new URL(targetUrl);
      if (isDev) {
        const allowed = new URL(allowedDevUrl);
        if (target.origin !== allowed.origin) {
          event.preventDefault();
        }
      } else if (target.protocol !== 'file:') {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  // Interceptar apertura de enlaces externos permitiendo únicamente HTTPS seguro
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Menú nativo de la aplicación
  const viewSubmenu = [
    { role: 'reload', label: 'Recargar Vista' },
    { role: 'forceReload', label: 'Recarga Forzada' },
    ...(isDev ? [{ role: 'toggleDevTools', label: 'Herramientas de Desarrollador' }] : []),
    { type: 'separator' },
    { role: 'resetZoom', label: 'Zoom Normal' },
    { role: 'zoomIn', label: 'Aumentar Zoom' },
    { role: 'zoomOut', label: 'Reducir Zoom' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: 'Pantalla Completa' }
  ];

  const menuTemplate = [
    {
      label: 'Archivo',
      submenu: [
        {
          label: 'Abrir Carpeta de Base de Datos SQLite',
          click: () => {
            shell.openPath(getDbDir());
          }
        },
        { type: 'separator' },
        { role: 'quit', label: 'Salir' }
      ]
    },
    {
      label: 'Edición',
      submenu: [
        { role: 'undo', label: 'Deshacer' },
        { role: 'redo', label: 'Rehacer' },
        { type: 'separator' },
        { role: 'cut', label: 'Cortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Pegar' }
      ]
    },
    {
      label: 'Ver',
      submenu: viewSubmenu
    },
    {
      label: 'Sincronización',
      submenu: [
        {
          label: 'Forzar Sincronización con Firebase Firestore',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('electron:trigger-sync');
            }
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(menuTemplate);
  Menu.setApplicationMenu(menu);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// -------------------------------------------------------------
// CANALES IPC: GESTIÓN DE SQLITE EN DISCO LOCAL
// -------------------------------------------------------------

// Guardar archivo binario de SQLite en el disco duro de forma atómica y validada
ipcMain.handle('sqlite:save-file', async (event, arrayBuffer) => {
  if (!isAuthorizedIpcSender(event)) {
    return { success: false, error: 'Origen IPC no autorizado.' };
  }
  try {
    if (!arrayBuffer || typeof arrayBuffer.byteLength !== 'number') {
      return { success: false, error: 'Payload binario SQLite inválido.' };
    }
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length < 16 || buffer.length > MAX_SQLITE_BYTES) {
      return { success: false, error: 'Tamaño de base de datos SQLite fuera de rango permitido.' };
    }
    if (buffer.subarray(0, 16).toString('utf8') !== SQLITE_MAGIC_HEADER) {
      return { success: false, error: 'Cabecera binaria SQLite inválida.' };
    }

    const dbPath = getDbPath();
    const tmpPath = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, dbPath);
    return { success: true, path: dbPath, size: buffer.length };
  } catch (error) {
    console.error('Error guardando SQLite en disco:', error);
    return { success: false, error: 'No se pudo guardar la base de datos local.' };
  }
});

// Cargar archivo binario de SQLite desde el disco duro
ipcMain.handle('sqlite:load-file', async (event) => {
  if (!isAuthorizedIpcSender(event)) {
    return { success: false, error: 'Origen IPC no autorizado.' };
  }
  try {
    const dbPath = getDbPath();
    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      return { success: true, data: buffer, path: dbPath };
    }
    return { success: true, data: null, path: dbPath };
  } catch (error) {
    console.error('Error leyendo SQLite de disco:', error);
    return { success: false, error: 'No se pudo leer la base de datos local.' };
  }
});

// Obtener información de la base de datos local
ipcMain.handle('sqlite:get-info', async (event) => {
  if (!isAuthorizedIpcSender(event)) {
    return { error: 'Origen IPC no autorizado.', isElectron: true };
  }
  try {
    const dbPath = getDbPath();
    const exists = fs.existsSync(dbPath);
    let size = 0;
    let modified = null;

    if (exists) {
      const stats = fs.statSync(dbPath);
      size = stats.size;
      modified = stats.mtime;
    }

    return {
      exists,
      path: dbPath,
      directory: getDbDir(),
      sizeBytes: size,
      lastModified: modified,
      isElectron: true
    };
  } catch {
    return { error: 'No se pudo inspeccionar la base de datos local.', isElectron: true };
  }
});

// Abrir carpeta contenedora en el explorador de archivos
ipcMain.handle('sqlite:open-folder', async (event) => {
  if (!isAuthorizedIpcSender(event)) {
    return { success: false, error: 'Origen IPC no autorizado.' };
  }
  try {
    await shell.openPath(getDbDir());
    return { success: true };
  } catch {
    return { success: false, error: 'No se pudo abrir la carpeta local.' };
  }
});

app.whenReady().then(() => {
  // Denegar por defecto permisos de hardware/sensores (cámara, micrófono, geolocalización)
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
