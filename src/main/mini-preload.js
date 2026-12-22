'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mini', {
  onState: (cb) => { if (typeof cb === 'function') ipcRenderer.on('mini:state', (_e, s) => cb(s)); },
  ready: () => ipcRenderer.send('mini:ready'),
  quick: (text) => ipcRenderer.send('mini:quick', String(text || '').slice(0, 100)),
  unlock: () => ipcRenderer.send('mini:unlock'),
  close: () => ipcRenderer.send('mini:close'),
  minimize: () => ipcRenderer.send('mini:min'),
});
