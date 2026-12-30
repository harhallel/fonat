'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gopniya', {
  scanFonts: () => ipcRenderer.invoke('fonts:scan'),
  getState: () => ipcRenderer.invoke('state:get'),
  setState: (obj) => ipcRenderer.send('state:set', obj),
  exportState: (payload) => ipcRenderer.invoke('state:export', payload),
  importState: () => ipcRenderer.invoke('state:import'),
  info: () => ipcRenderer.invoke('app:info'),
  glyphs: (file, ps) => ipcRenderer.invoke('font:glyphs', file, ps),
  marks: (file, ps) => ipcRenderer.invoke('font:marks', file, ps),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  openUrl: (u) => ipcRenderer.invoke('app:openUrl', u),
  downloadUpdate: (meta) => ipcRenderer.invoke('app:downloadUpdate', meta),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  installOnQuit: (on) => ipcRenderer.invoke('app:installOnQuit', on),
  setTheme: (t) => ipcRenderer.invoke('app:setTheme', t),
  copyRich: (p) => ipcRenderer.invoke('clip:write', p),
  updateReady: () => ipcRenderer.invoke('app:updateReady'),
  onUpdateState: (cb) => ipcRenderer.on('update:state', (e, s) => cb(s))
});
