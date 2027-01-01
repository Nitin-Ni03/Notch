const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('notch', {
  desktopAccent:()=>ipcRenderer.invoke('studio:accent'),
  spotify:(action,value)=>ipcRenderer.invoke('spotify:command',action,value),
  systemPage:page=>ipcRenderer.invoke('studio:system',page),
  indexFolders: clear => ipcRenderer.invoke('launcher:folders', clear),
  outputPeak:()=>ipcRenderer.invoke('media:peak'),
  monitors:()=>ipcRenderer.invoke('windows:monitors'),
  layout:command=>ipcRenderer.invoke('windows:layout',command),
  listWindows: () => ipcRenderer.invoke('windows:list'),
  windowAction: payload => ipcRenderer.invoke('windows:act', payload),
  listenWindows: enabled => ipcRenderer.invoke('notification:listen', enabled),
  // Window & mouse pass-through
  setIgnoreMouse: (ignore) => ipcRenderer.send('notch:ignore-mouse', Boolean(ignore)),
  setFocusable: (focusable) => ipcRenderer.send('notch:set-focusable', Boolean(focusable)),
  setExpanded: (expanded, monitor) => ipcRenderer.send('notch:set-expanded', Boolean(expanded), Boolean(monitor)),
  setMascotTracking: (enabled) => ipcRenderer.send('notch:mascot-tracking', Boolean(enabled)),
  quit: () => ipcRenderer.send('notch:quit'),
  recenter: () => ipcRenderer.send('notch:recenter'),
  getHealth: () => ipcRenderer.invoke('notch:get-health'),
  openLogsFolder: () => ipcRenderer.invoke('notch:open-logs-folder'),

  // Bridge / Native Windows controls
  getInitialState: () => ipcRenderer.invoke('notch:get-initial-state'),
  setVolume: (value) => ipcRenderer.invoke('bridge:set-volume', value),
  toggleMute: (muted) => ipcRenderer.invoke('bridge:toggle-mute', muted),
  setAudioDevice: (deviceId) => ipcRenderer.invoke('bridge:set-audio-device', deviceId),
  setBrightness: (value) => ipcRenderer.invoke('bridge:set-brightness', value),
  setToggle: (name, value) => ipcRenderer.invoke('bridge:set-toggle', { name, value }),
  mediaAction: (action, value) => ipcRenderer.invoke('bridge:media-action', { action, value }),
  refreshMetrics: () => ipcRenderer.invoke('bridge:refresh-metrics'),
  quickAction: (name) => ipcRenderer.invoke('bridge:quick-action', name),
  restartBridge: () => ipcRenderer.invoke('bridge:restart'),

  // Persistent store (tasks, notes, shelf, clipboard, settings)
  saveTasks: (tasks) => ipcRenderer.invoke('store:save-tasks', tasks),
  saveNotes: (notes) => ipcRenderer.invoke('store:save-notes', notes),
  saveShelf: (shelf) => ipcRenderer.invoke('store:save-shelf', shelf),
  saveSettings: (settings) => ipcRenderer.invoke('store:save-settings', settings),

  // Clipboard helpers
  copyText: (text) => ipcRenderer.invoke('clipboard:copy', text),
  deleteClip: (id) => ipcRenderer.invoke('clipboard:delete', id),
  pinClip: (id) => ipcRenderer.invoke('clipboard:pin', id),
  clearClips: () => ipcRenderer.invoke('clipboard:clear'),

  // File Shelf helpers
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file && file.path ? file.path : '';
    }
  },
  openFile: (filePath) => ipcRenderer.invoke('shell:open-path', filePath),
  revealFile: (filePath) => ipcRenderer.invoke('shell:reveal-path', filePath),
  pickShelfFiles: () => ipcRenderer.invoke('shell:pick-files'),
  transferFile: (srcPath, mode) => ipcRenderer.invoke('shell:transfer-file', { srcPath, mode }),

  // Smart Live Activities API
  getActivities: () => ipcRenderer.invoke('activity:get-snapshot'),
  registerActivity: (payload) => ipcRenderer.invoke('activity:register', payload),
  updateActivity: (id, patch) => ipcRenderer.invoke('activity:update', { id, patch }),
  completeActivity: (id, opts) => ipcRenderer.invoke('activity:complete', { id, opts }),
  dismissActivity: (id) => ipcRenderer.invoke('activity:dismiss', id),
  pinActivity: (id, pinned) => ipcRenderer.invoke('activity:pin', { id, pinned }),
  cycleActivity: (direction) => ipcRenderer.invoke('activity:cycle', direction),
  clearCompletedActivities: () => ipcRenderer.invoke('activity:clear-completed'),
  syncTimerActivity: (timerPayload) => ipcRenderer.send('activity:sync-timer', timerPayload),
  pickAndTransferFile: (mode) => ipcRenderer.invoke('activity:pick-and-transfer', mode),

  // Notification Center API
  notify: (title, body) => ipcRenderer.invoke('notch:notify', { title, body }),
  getNotifications: () => ipcRenderer.invoke('notification:get-snapshot'),

  markNotificationRead: (id, read) => ipcRenderer.invoke('notification:mark-read', { id, read }),
  markAllNotificationsRead: () => ipcRenderer.invoke('notification:mark-all-read'),
  dismissNotification: (id) => ipcRenderer.invoke('notification:dismiss', id),
  clearAllNotifications: () => ipcRenderer.invoke('notification:clear-all'),

  // Quick Launcher API
  searchLauncher: (query) => ipcRenderer.invoke('launcher:search', query),
  executeLauncherItem: (payload) => ipcRenderer.invoke('launcher:execute', payload),
  refreshLauncherIndex: () => ipcRenderer.invoke('launcher:refresh-index'),

  // AI Service Interface API (never exposes secrets)
  listen: () => ipcRenderer.invoke('voice:start'),
  stopVoice: () => ipcRenderer.invoke('voice:stop'),
  onLevel: cb => subscribe('voice:meter', cb),
  ask: input => ipcRenderer.invoke('ai:run', input),
  cancelAi: () => ipcRenderer.invoke('ai:cancel'),
  aiHistory: () => ipcRenderer.invoke('ai:history'),
  aiMemory: text => ipcRenderer.invoke('ai:memory', text),
  clearChat: () => ipcRenderer.invoke('ai:clear'),
  onDelta: cb => subscribe('ai:delta', cb),
  getAiStatus: () => ipcRenderer.invoke('ai:get-status'),
  setAiSecret: (key, value) => ipcRenderer.invoke('ai:set-secret', { key, value }),
  clearAiSecret: () => ipcRenderer.invoke('ai:clear-secret'),
  prepareAiPrompt: (payload) => ipcRenderer.invoke('ai:prepare-prompt', payload),

  // Main -> Renderer events
  onBridgeState: (cb) => subscribe('bridge:state', cb),
  onActivitiesUpdate: (cb) => subscribe('activity:update', cb),
  onClipboardUpdate: (cb) => subscribe('clipboard:update', cb),
  onCursorLook: (cb) => subscribe('mascot:look', cb),
  onCommand: (cb) => subscribe('notch:command', cb),
  onNotificationsUpdate: (cb) => subscribe('notification:update', cb),
  onIncomingNotification: (cb) => subscribe('notification:incoming', cb),
});
