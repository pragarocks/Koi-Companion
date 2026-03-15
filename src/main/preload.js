const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('koiAPI', {
  // Vitals
  getVitals:        ()       => ipcRenderer.invoke('get-vitals'),
  feedKoi:          ()       => ipcRenderer.invoke('feed-koi'),
  changeWater:      ()       => ipcRenderer.invoke('change-water'),

  // AI
  askHana:          (prompt) => ipcRenderer.invoke('ask-hana', prompt),
  getOllamaStatus:  ()       => ipcRenderer.invoke('get-ollama-status'),

  // Seasonal
  getSeasonal:      ()       => ipcRenderer.invoke('get-seasonal'),

  // Data
  getDreams:        ()       => ipcRenderer.invoke('get-dreams'),
  getEvents:        ()       => ipcRenderer.invoke('get-events'),

  // Controls
  renameKoi:        (name)   => ipcRenderer.invoke('rename-koi', name),
  setMouseEvents:   (ignore) => ipcRenderer.invoke('set-mouse-events', ignore),
  closeSettings:    ()       => ipcRenderer.invoke('close-settings'),
  openSettings:     ()       => ipcRenderer.invoke('open-settings'),
  reviveKoi:        ()       => ipcRenderer.invoke('revive-koi'),
  readAsset:        (name)   => ipcRenderer.invoke('read-asset', name),

  // Push events FROM main → renderer
  onVitalsUpdate:   (cb) => ipcRenderer.on('vitals-update',   (_, d) => cb(d)),
  onFishAction:     (cb) => ipcRenderer.on('fish-action',     (_, d) => cb(d)),
  onHanaThought:    (cb) => ipcRenderer.on('hana-thought',    (_, d) => cb(d)),
  onHanaDream:      (cb) => ipcRenderer.on('hana-dream',      (_, d) => cb(d)),
  onSeasonalUpdate: (cb) => ipcRenderer.on('seasonal-update', (_, d) => cb(d)),
  onOllamaStatus:   (cb) => ipcRenderer.on('ollama-status',   (_, d) => cb(d)),
  onFishDied:       (cb) => ipcRenderer.on('fish-died',       (_, d) => cb(d)),
});
