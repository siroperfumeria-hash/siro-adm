const { contextBridge, ipcRenderer } = require('electron');

const api = Object.freeze({
  isElectron: true,
  platform: process.platform,

  // Guardar archivo SQLite en el disco duro local
  saveSqliteFile: async (arrayBuffer) => {
    if (!arrayBuffer || (typeof arrayBuffer.byteLength !== 'number' && !(arrayBuffer instanceof Uint8Array))) {
      throw new TypeError('Buffer SQLite inválido');
    }
    return await ipcRenderer.invoke('sqlite:save-file', arrayBuffer);
  },

  // Cargar archivo SQLite desde el disco duro local
  loadSqliteFile: async () => {
    return await ipcRenderer.invoke('sqlite:load-file');
  },

  // Obtener estado y ruta del archivo SQLite
  getSqliteInfo: async () => {
    return await ipcRenderer.invoke('sqlite:get-info');
  },

  // Abrir carpeta en el explorador de archivos nativo
  openSqliteFolder: async () => {
    return await ipcRenderer.invoke('sqlite:open-folder');
  },

  // Escuchar comando de sincronización desde el menú nativo (retorna función de limpieza)
  onTriggerSync: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('electron:trigger-sync', handler);
    return () => ipcRenderer.removeListener('electron:trigger-sync', handler);
  }
});

contextBridge.exposeInMainWorld('electronAPI', api);
