/* ============================================================================
 * Win-Notch 2.0 — Electron Main Process Bootstrap & Service Coordinator
 *
 * Preserves all existing Win-Notch features and user data while modularizing
 * storage, logging, secure credential vaulting, IPC validation, and the
 * persistent PowerShell native bridge.
 * ========================================================================== */

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  clipboard,
  shell,
  dialog,
  nativeImage,
  Notification,
  globalShortcut,
  nativeTheme,
  safeStorage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { ActivityManager, PRIORITY } = require('./activity-manager');
const { DownloadsWatcher, transferFileWithProgress } = require('./activity-watchers');
const { Logger, attachGlobalErrorHandlers } = require('./services/logger');
const { StoreService } = require('./storage/store');
const { SecureSettingsService } = require('./storage/secureSettings');
const { BridgeService } = require('./services/bridgeService');
const validator = require('./services/ipcValidator');

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

// Keep transparency crisp on Windows
app.disableHardwareAcceleration();

const WINDOW_WIDTH = 790;
const WINDOW_HEIGHT = 460;

const userDataDir = app.getPath('userData');
const logger = new Logger({
  logDir: path.join(userDataDir, 'logs'),
  level: process.env.DEBUG_NOTCH ? 'debug' : 'info',
});
const detachGlobalErrors = attachGlobalErrorHandlers(logger);

const storeService = new StoreService({
  filePath: path.join(userDataDir, 'win-notch-data.json'),
  logger,
  shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
});

const secureSettings = new SecureSettingsService({
  filePath: path.join(userDataDir, 'win-notch-secrets.json'),
  safeStorage,
  logger,
});

let mainWindow = null;
let tray = null;
let rebuildTrayMenu = () => {};
let lastClipboardText = '';
let suppressClipboardOnce = false;
let clipboardTimer = null;
let cursorTimer = null;
let mascotTrackingEnabled = true;
let lastLookKey = '';

// Win-Notch 2.0 — Modular Smart Live Activities
const activityManager = new ActivityManager({ maxActivities: 24, defaultAutoDismissMs: 6000 });
let downloadsWatcher = null;
let prevChargingState = null;
let lastActiveAppKey = '';
let chargingBurstUntil = 0;

activityManager.on('change', (snapshot) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('activity:update', snapshot);
  }
});

let lastBridgeState = {
  audio: { available: false, volume: 50, muted: false, devices: [], activeDeviceId: '' },
  media: {
    available: false,
    hasSession: false,
    title: '',
    artist: '',
    album: '',
    appName: '',
    status: 'Stopped',
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    thumbnail: null,
    canSeek: false,
    canNext: false,
    canPrev: false,
  },
  brightness: { available: false, value: 100 },
  toggles: {
    wifiAvailable: false,
    wifi: false,
    bluetoothAvailable: false,
    bluetooth: false,
    airplane: false,
    dnd: false,
    nightLight: false,
    windowsLightTheme: !nativeTheme.shouldUseDarkColors,
  },
  system: {
    cpu: 0,
    ramPct: 0,
    ramUsedGb: 0,
    ramTotalGb: 0,
    hasBattery: false,
    batteryPct: 100,
    charging: false,
    minutesLeft: -1,
    online: true,
    netName: '',
  },
};

const bridgeService = new BridgeService({
  scriptPath: path.join(__dirname, 'bridge.ps1'),
  logger,
  getPollContext: () => ({
    trackActiveAppActivity: Boolean(storeService.getSettings().trackActiveAppActivity),
  }),
});

bridgeService.on('ready', (msg) => {
  if (msg.brightness) lastBridgeState.brightness = msg.brightness;
  if (msg.toggles) lastBridgeState.toggles = { ...lastBridgeState.toggles, ...msg.toggles };
});

bridgeService.on('poll', (res) => {
  mergeAndBroadcastState(res);
});

// ---------------- Tray Icon Generation ----------------
function createTrayIcon() {
  const iconPath = path.join(__dirname, '..', 'assets', 'tray-icon.png');
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect x="2" y="8" width="28" height="16" rx="8" fill="#111318" stroke="#60a5fa" stroke-width="2.2"/>
      <rect x="10" y="13" width="3" height="5" rx="1.5" fill="#f3f4f6"/>
      <rect x="19" y="13" width="3" height="5" rx="1.5" fill="#f3f4f6"/>
      <path d="M13.5 19.8 Q16 21.6 18.5 19.8" stroke="#60a5fa" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    </svg>
  `.trim();
  const img = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  return img.resize({ width: 16, height: 16 });
}

// ---------------- Bridge State Merge & Auto-Activities ----------------
function mergeAndBroadcastState(res) {
  const prevVol = lastBridgeState.audio.volume;
  const prevMuted = lastBridgeState.audio.muted;
  const prevTitle = lastBridgeState.media.title;
  const prevPlaying = lastBridgeState.media.isPlaying;
  const prevBright = lastBridgeState.brightness.value;

  if (res.audio) lastBridgeState.audio = res.audio;
  if (res.media) lastBridgeState.media = res.media;
  if (res.brightness) lastBridgeState.brightness = res.brightness;
  if (res.system) lastBridgeState.system = res.system;
  if (res.toggles) lastBridgeState.toggles = { ...lastBridgeState.toggles, ...res.toggles };

  syncSystemActivities(res);

  const events = {};
  if (res.audio && res.audio.available && (res.audio.volume !== prevVol || res.audio.muted !== prevMuted)) {
    events.volumeChanged = true;
  }
  if (res.media && res.media.hasSession && res.media.title && res.media.title !== prevTitle) {
    events.trackChanged = true;
  }
  if (res.media && res.media.isPlaying !== prevPlaying) {
    events.playStateChanged = true;
  }
  if (res.brightness && res.brightness.available && res.brightness.value !== prevBright) {
    events.brightnessChanged = true;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bridge:state', { state: lastBridgeState, events });
  }
}

function syncSystemActivities(res) {
  if (res.media) {
    const m = res.media;
    if (m.hasSession && (m.title || m.isPlaying)) {
      const dur = m.durationMs || 0;
      const pct = dur > 0 ? Math.max(0, Math.min(100, (m.positionMs / dur) * 100)) : null;
      const title = m.title || 'Now Playing';
      activityManager.upsert({
        id: 'sys:media',
        type: 'media',
        title,
        subtitle: [m.artist, m.appName].filter(Boolean).join(' • ') || (m.isPlaying ? 'Playing' : 'Paused'),
        status: m.isPlaying ? 'active' : 'paused',
        statusLabel: m.isPlaying ? 'Playing' : 'Paused',
        metricText: m.isPlaying ? 'Live' : 'Paused',
        detailText: dur > 0
          ? `${Math.floor((m.positionMs || 0) / 60000)}:${String(Math.floor(((m.positionMs || 0) % 60000) / 1000)).padStart(2, '0')} / ${Math.floor(dur / 60000)}:${String(Math.floor((dur % 60000) / 1000)).padStart(2, '0')}`
          : (m.appName || ''),
        progress: pct,
        indeterminate: false,
        priority: m.isPlaying ? (PRIORITY.MEDIUM + 6) : (PRIORITY.LOW - 4),
        thumbnail: m.thumbnail || null,
        appName: m.appName || 'Media',
        source: 'system',
        dismissSignature: `media:${title}:${m.isPlaying ? 1 : 0}`,
      });
    } else {
      activityManager.remove('sys:media');
    }
  }

  if (res.system && res.system.hasBattery) {
    const s = res.system;
    const now = Date.now();
    if (prevChargingState !== null && prevChargingState !== s.charging) {
      chargingBurstUntil = now + 8000;
    }
    prevChargingState = Boolean(s.charging);

    const isLow = !s.charging && s.batteryPct <= 20;
    const isCritical = !s.charging && s.batteryPct <= 12;

    if (s.charging || isLow || now < chargingBurstUntil) {
      const remTxt = (!s.charging && s.minutesLeft > 0)
        ? `${Math.floor(s.minutesLeft / 60)}h ${s.minutesLeft % 60}m left`
        : (s.charging ? (s.batteryPct >= 100 ? 'Fully charged' : 'Plugged in') : 'Connect charger soon');

      activityManager.upsert({
        id: 'sys:battery',
        type: 'battery',
        title: s.charging
          ? (s.batteryPct >= 100 ? 'Battery Fully Charged' : 'Charging Battery')
          : 'Low Battery Warning',
        subtitle: remTxt,
        status: 'active',
        statusLabel: s.charging ? 'Charging' : 'Low',
        metricText: s.charging ? `⚡ ${s.batteryPct}%` : `${s.batteryPct}%`,
        detailText: `${s.batteryPct}%`,
        progress: s.batteryPct,
        indeterminate: false,
        priority: isCritical
          ? PRIORITY.CRITICAL
          : (isLow ? (PRIORITY.HIGH + 10) : (now < chargingBurstUntil ? PRIORITY.HIGH + 4 : PRIORITY.LOW + 6)),
        accent: isLow ? '#f87171' : '#34d399',
        source: 'system',
        dismissSignature: `bat:${s.charging ? 1 : 0}:${isLow ? 'low' : 'ok'}:${Math.floor(s.batteryPct / 10)}`,
      });
    } else {
      activityManager.remove('sys:battery');
    }
  }

  const settings = storeService.getSettings();
  if (settings.trackActiveAppActivity && res.activeApp && res.activeApp.appLabel) {
    const appInfo = res.activeApp;
    const key = `${appInfo.processName}|${appInfo.title || ''}`;
    if (key !== lastActiveAppKey) {
      lastActiveAppKey = key;
      let sub = appInfo.title || 'Active window';
      if (sub.length > 68) sub = `${sub.slice(0, 65)}...`;
      activityManager.upsert({
        id: 'sys:app',
        type: 'app',
        title: appInfo.appLabel,
        subtitle: sub,
        status: 'active',
        statusLabel: 'Active App',
        metricText: appInfo.appLabel,
        progress: null,
        indeterminate: false,
        priority: PRIORITY.AMBIENT,
        appName: appInfo.appLabel,
        source: 'app',
        dismissSignature: `app:${appInfo.processName}`,
      });
    }
  } else if (!settings.trackActiveAppActivity) {
    activityManager.remove('sys:app');
  }
}

// ---------------- Lightweight Cursor Tracking for Mascot Eyes ----------------
function startCursorTracker() {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = setInterval(() => {
    const settings = storeService.getSettings();
    if (!mascotTrackingEnabled || !settings.showMascot || !mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    try {
      const pt = screen.getCursorScreenPoint();
      const bounds = mainWindow.getBounds();
      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + 18;
      const dxRaw = pt.x - cx;
      const dyRaw = pt.y - cy;
      const dist = Math.hypot(dxRaw, dyRaw);

      let lx = 0;
      let ly = 0;
      let near = false;

      if (dist < 420) {
        near = dist < 140;
        const maxRange = 220;
        lx = Math.max(-1, Math.min(1, dxRaw / maxRange));
        ly = Math.max(-1, Math.min(1, dyRaw / maxRange));
      }

      const key = `${Math.round(lx * 10)},${Math.round(ly * 10)},${near ? 1 : 0}`;
      if (key === lastLookKey) return;
      lastLookKey = key;

      mainWindow.webContents.send('mascot:look', { x: lx, y: ly, near });
    } catch {}
  }, 85);
}

// ---------------- Window Management ----------------
function resolveTargetDisplay() {
  const settings = storeService.getSettings();
  const displays = screen.getAllDisplays();
  if (settings.displayId !== null && settings.displayId !== undefined) {
    const match = displays.find((d) => d.id === settings.displayId);
    if (match) return match;
  }
  return screen.getPrimaryDisplay();
}

function positionWindowTopCenter() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const settings = storeService.getSettings();
  const display = resolveTargetDisplay();
  const bounds = display.bounds;
  const x = Math.round(bounds.x + (bounds.width - WINDOW_WIDTH) / 2);
  const y = Math.round(bounds.y + (settings.notchOffsetY || 0));
  mainWindow.setBounds({ x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT }, false);
}

function createWindow() {
  const settings = storeService.getSettings();
  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    alwaysOnTop: Boolean(settings.alwaysOnTop),
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    show: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (settings.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    positionWindowTopCenter();
    mainWindow.showInactive();
  });

  mainWindow.webContents.on('render-process-gone', (_, details) => {
    logger.error('window', 'Renderer process gone', details);
  });

  mainWindow.webContents.on('did-fail-load', (_, errorCode, errorDescription) => {
    logger.error('window', `Renderer failed to load (${errorCode}): ${errorDescription}`);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('WinNotch — Dynamic Island');

  rebuildTrayMenu = () => {
    if (!tray || tray.isDestroyed()) return;
    const settings = storeService.getSettings();
    const menu = Menu.buildFromTemplate([
      {
        label: 'Toggle Expand (Ctrl+Shift+Space)',
        click: () => sendCommand('toggle-expand'),
      },
      {
        label: settings.pinned ? 'Unpin Notch' : 'Pin Notch Open',
        click: () => {
          const updated = storeService.updateSettings({ pinned: !settings.pinned });
          sendCommand('settings-updated', updated);
          rebuildTrayMenu();
        },
      },
      { type: 'separator' },
      { label: 'Live Activities', click: () => sendCommand('open-tab', 'live') },
      { label: 'Control Center', click: () => sendCommand('open-tab', 'controls') },
      { label: 'Now Playing', click: () => sendCommand('open-tab', 'media') },
      { label: 'Tasks', click: () => sendCommand('open-tab', 'tasks') },
      { label: 'Focus Timer', click: () => sendCommand('open-tab', 'timer') },
      { label: 'File Shelf', click: () => sendCommand('open-tab', 'shelf') },
      { label: 'Clipboard History', click: () => sendCommand('open-tab', 'clipboard') },
      { label: 'System & Utilities', click: () => sendCommand('open-tab', 'system') },
      { label: 'Notch Preferences', click: () => sendCommand('open-prefs') },
      { type: 'separator' },
      { label: 'Re-center on Screen', click: positionWindowTopCenter },
      {
        label: 'Quit WinNotch',
        click: () => {
          app.isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };

  rebuildTrayMenu();
  tray.on('click', () => sendCommand('toggle-expand'));
}

function sendCommand(type, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notch:command', { type, payload });
  }
}

// ---------------- Clipboard Watcher ----------------
function startClipboardWatcher() {
  try {
    lastClipboardText = clipboard.readText() || '';
  } catch {
    lastClipboardText = '';
  }

  clipboardTimer = setInterval(() => {
    let text = '';
    try {
      text = clipboard.readText() || '';
    } catch {
      return;
    }
    if (!text || text === lastClipboardText) return;
    lastClipboardText = text;
    if (suppressClipboardOnce) {
      suppressClipboardOnce = false;
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    const data = storeService.getAll();
    const existingIdx = data.clipboard.findIndex((c) => c.text === text);
    let wasPinned = false;
    if (existingIdx !== -1) {
      wasPinned = Boolean(data.clipboard[existingIdx].pinned);
      data.clipboard.splice(existingIdx, 1);
    }

    data.clipboard.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: text.slice(0, 6000),
      pinned: wasPinned,
      createdAt: Date.now(),
    });

    const pinned = data.clipboard.filter((c) => c.pinned);
    const unpinned = data.clipboard.filter((c) => !c.pinned).slice(0, 25);
    const nextClipboard = [...pinned, ...unpinned].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });

    storeService.setClipboard(nextClipboard);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('clipboard:update', nextClipboard);
    }
  }, 900);
}

// ---------------- IPC Handlers ----------------
function registerIpc() {
  ipcMain.on('notch:ignore-mouse', (_, ignore) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (ignore) mainWindow.setIgnoreMouseEvents(true, { forward: true });
    else mainWindow.setIgnoreMouseEvents(false);
  });

  ipcMain.on('notch:set-focusable', (_, focusable) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (focusable) mainWindow.focus();
    else mainWindow.blur();
  });

  ipcMain.on('notch:set-expanded', (_, expanded) => {
    bridgeService.setExpanded(Boolean(expanded));
  });

  ipcMain.on('notch:mascot-tracking', (_, enabled) => {
    mascotTrackingEnabled = Boolean(enabled);
  });

  ipcMain.on('notch:recenter', positionWindowTopCenter);

  ipcMain.on('notch:quit', () => {
    app.isQuitting = true;
    app.quit();
  });

  ipcMain.handle('notch:get-health', () => ({
    bridgeReady: bridgeService.ready,
    encryptionAvailable: secureSettings.isEncryptionAvailable(),
    logFile: logger.filePath,
    schemaVersion: storeService.getAll().schemaVersion,
  }));

  ipcMain.handle('notch:get-initial-state', () => {
    lastBridgeState.toggles.windowsLightTheme = !nativeTheme.shouldUseDarkColors;
    return {
      bridge: lastBridgeState,
      store: storeService.getRendererStore(),
      activities: activityManager.getSnapshot(),
      platform: process.platform,
    };
  });

  ipcMain.handle('bridge:set-volume', async (_, value) => {
    const val = validator.clampInt(value, 0, 100, lastBridgeState.audio.volume);
    lastBridgeState.audio.volume = val;
    const res = await bridgeService.sendCommand({ cmd: 'volume.set', value: val });
    if (res && res.audio) lastBridgeState.audio = res.audio;
    return lastBridgeState.audio;
  });

  ipcMain.handle('bridge:toggle-mute', async (_, muted) => {
    const payload = { cmd: 'volume.mute' };
    if (typeof muted === 'boolean') payload.muted = muted;
    const res = await bridgeService.sendCommand(payload);
    if (res && res.audio) lastBridgeState.audio = res.audio;
    return lastBridgeState.audio;
  });

  ipcMain.handle('bridge:set-audio-device', async (_, deviceId) => {
    const safeId = validator.validateAudioDeviceId(deviceId);
    if (!safeId) return lastBridgeState.audio;
    const res = await bridgeService.sendCommand({ cmd: 'audio.setDevice', deviceId: safeId });
    if (res && res.audio) {
      lastBridgeState.audio = res.audio;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('bridge:state', { state: lastBridgeState, events: {} });
      }
    }
    return lastBridgeState.audio;
  });

  ipcMain.handle('bridge:set-brightness', async (_, value) => {
    const val = validator.clampInt(value, 0, 100, lastBridgeState.brightness.value);
    lastBridgeState.brightness.value = val;
    const res = await bridgeService.sendCommand({ cmd: 'brightness.set', value: val });
    if (res && res.brightness) lastBridgeState.brightness = res.brightness;
    return lastBridgeState.brightness;
  });

  ipcMain.handle('bridge:set-toggle', async (_, payload) => {
    const valid = validator.validateToggleInput(payload);
    if (!valid) return { ok: false, toggles: lastBridgeState.toggles };
    const res = await bridgeService.sendCommand({ cmd: 'toggle.set', name: valid.name, value: valid.value }, 5500);
    if (res && res.toggles) {
      lastBridgeState.toggles = { ...lastBridgeState.toggles, ...res.toggles };
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('bridge:state', { state: lastBridgeState, events: {} });
      }
    }
    return { ok: Boolean(res && res.ok), toggles: lastBridgeState.toggles };
  });

  ipcMain.handle('bridge:media-action', async (_, payload) => {
    const valid = validator.validateMediaAction(payload);
    if (!valid) return lastBridgeState.media;
    const res = await bridgeService.sendCommand({ cmd: 'media.action', action: valid.action, value: valid.value });
    if (res && res.media) {
      lastBridgeState.media = res.media;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('bridge:state', { state: lastBridgeState, events: {} });
      }
    }
    return lastBridgeState.media;
  });

  ipcMain.handle('bridge:refresh-metrics', async () => {
    const res = await bridgeService.sendCommand({ cmd: 'system.metrics' });
    if (res) {
      if (res.system) lastBridgeState.system = res.system;
      if (res.brightness) lastBridgeState.brightness = res.brightness;
      if (res.toggles) lastBridgeState.toggles = { ...lastBridgeState.toggles, ...res.toggles };
      if (res.audio) lastBridgeState.audio = res.audio;
    }
    return lastBridgeState;
  });

  ipcMain.handle('bridge:quick-action', async (_, name) => {
    const validName = validator.validateQuickAction(name);
    if (!validName) {
      logger.warn('ipc', `Rejected invalid quick-action: ${String(name)}`);
      return false;
    }
    const res = await bridgeService.sendCommand({ cmd: 'action', name: validName });
    return Boolean(res && res.ok);
  });

  // Persistent store updates
  ipcMain.handle('store:save-tasks', (_, tasks) => {
    const clean = validator.validateTasks(tasks);
    if (!clean) return false;
    storeService.setTasks(clean);
    return true;
  });

  ipcMain.handle('store:save-notes', (_, notes) => {
    const clean = validator.validateNotes(notes);
    if (clean === null) return false;
    storeService.setNotes(clean);
    return true;
  });

  ipcMain.handle('store:save-shelf', (_, shelf) => {
    const clean = validator.validateShelf(shelf);
    if (!clean) return false;
    storeService.setShelf(clean);
    return true;
  });

  ipcMain.handle('store:save-settings', (_, nextSettings) => {
    const clean = validator.validateSettingsPatch(nextSettings);
    if (!clean) return storeService.getSettings();

    const prevPinned = Boolean(storeService.getSettings().pinned);
    const updated = storeService.updateSettings(clean);

    if (mainWindow && !mainWindow.isDestroyed()) {
      if (updated.alwaysOnTop) mainWindow.setAlwaysOnTop(true, 'screen-saver');
      else mainWindow.setAlwaysOnTop(false);
      positionWindowTopCenter();
    }
    if (!updated.trackActiveAppActivity) {
      activityManager.remove('sys:app');
    }
    if (prevPinned !== Boolean(updated.pinned)) {
      rebuildTrayMenu();
    }
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(updated.launchAtStartup) });
    } catch (err) {
      logger.warn('startup', 'Failed to apply login item setting', err);
    }
    return updated;
  });

  // Clipboard actions
  ipcMain.handle('clipboard:copy', (_, text) => {
    if (typeof text !== 'string') return false;
    const bounded = text.slice(0, 100000);
    suppressClipboardOnce = true;
    lastClipboardText = bounded;
    clipboard.writeText(bounded);
    return true;
  });

  ipcMain.handle('clipboard:delete', (_, id) => {
    const safeId = validator.validateSafeId(id);
    const data = storeService.getAll();
    if (!safeId) return data.clipboard;
    const next = data.clipboard.filter((c) => c.id !== safeId);
    storeService.setClipboard(next);
    return next;
  });

  ipcMain.handle('clipboard:pin', (_, id) => {
    const safeId = validator.validateSafeId(id);
    const data = storeService.getAll();
    if (!safeId) return data.clipboard;
    const next = data.clipboard
      .map((c) => (c.id === safeId ? { ...c, pinned: !c.pinned } : c))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
    storeService.setClipboard(next);
    return next;
  });

  ipcMain.handle('clipboard:clear', () => {
    const data = storeService.getAll();
    const next = data.clipboard.filter((c) => c.pinned);
    storeService.setClipboard(next);
    return next;
  });

  // File Shelf actions
  ipcMain.handle('shell:open-path', async (_, filePath) => {
    const safePath = validator.validateFilePath(filePath);
    if (!safePath || !fs.existsSync(safePath)) return false;
    const err = await shell.openPath(safePath);
    return !err;
  });

  ipcMain.handle('shell:reveal-path', (_, filePath) => {
    const safePath = validator.validateFilePath(filePath);
    if (!safePath || !fs.existsSync(safePath)) return false;
    shell.showItemInFolder(safePath);
    return true;
  });

  ipcMain.handle('shell:pick-files', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Add files to WinNotch Shelf',
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || !res.filePaths) return [];
    return res.filePaths.map((p) => {
      let size = 0;
      try { size = fs.statSync(p).size; } catch {}
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: path.basename(p),
        path: p,
        size,
        addedAt: Date.now(),
      };
    });
  });

  ipcMain.handle('shell:transfer-file', async (_, payload) => {
    if (!mainWindow || mainWindow.isDestroyed() || !payload || typeof payload !== 'object') {
      return { ok: false };
    }
    const safeSrc = validator.validateFilePath(payload.srcPath);
    if (!safeSrc) return { ok: false, error: 'Invalid source file path.' };
    const mode = validator.validateTransferMode(payload.mode);
    const dirRes = await dialog.showOpenDialog(mainWindow, {
      title: mode === 'move' ? 'Choose destination folder to MOVE file' : 'Choose destination folder to COPY file',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (dirRes.canceled || !dirRes.filePaths?.[0]) return { ok: false, canceled: true };
    return transferFileWithProgress({
      srcPath: safeSrc,
      destDir: dirRes.filePaths[0],
      mode,
      activityManager,
    });
  });

  // ---------------- Win-Notch 2.0 Smart Live Activity IPC ----------------
  ipcMain.handle('activity:get-snapshot', () => activityManager.getSnapshot());
  ipcMain.handle('activity:register', (_, payload) => {
    const clean = validator.validateActivityPayload(payload);
    return clean ? activityManager.register(clean) : null;
  });
  ipcMain.handle('activity:update', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    const cleanPatch = validator.validateActivityPayload(payload.patch);
    if (!safeId || !cleanPatch) return null;
    return activityManager.update(safeId, cleanPatch);
  });
  ipcMain.handle('activity:complete', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    if (!safeId) return null;
    const opts = payload.opts && typeof payload.opts === 'object' ? payload.opts : {};
    return activityManager.complete(safeId, {
      statusLabel: typeof opts.statusLabel === 'string' ? opts.statusLabel.slice(0, 32) : undefined,
      subtitle: typeof opts.subtitle === 'string' ? opts.subtitle.slice(0, 180) : undefined,
      detailText: typeof opts.detailText === 'string' ? opts.detailText.slice(0, 80) : undefined,
      metricText: typeof opts.metricText === 'string' ? opts.metricText.slice(0, 32) : undefined,
      autoDismissMs: typeof opts.autoDismissMs === 'number' ? validator.clampInt(opts.autoDismissMs, 0, 60000, 5500) : undefined,
    });
  });
  ipcMain.handle('activity:dismiss', (_, id) => {
    const safeId = validator.validateSafeId(id, 100);
    return safeId ? activityManager.dismiss(safeId, true) : false;
  });
  ipcMain.handle('activity:pin', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    if (!safeId) return null;
    return activityManager.pin(safeId, typeof payload.pinned === 'boolean' ? payload.pinned : undefined);
  });
  ipcMain.handle('activity:cycle', (_, direction) => {
    const dir = Number(direction) < 0 ? -1 : 1;
    return activityManager.cycleFeatured(dir);
  });
  ipcMain.handle('activity:clear-completed', () => activityManager.clearCompleted());

  ipcMain.on('activity:sync-timer', (_, t) => {
    if (!t || typeof t !== 'object' || !t.visible) {
      activityManager.remove('sys:timer');
      return;
    }
    const isCountdown = t.mode === 'countdown';
    const totalSec = Math.max(0, Number(t.totalSec) || 0);
    const remainingSec = Math.max(0, Number(t.remainingSec) || 0);
    const elapsedSec = Math.max(0, Number(t.elapsedSec) || 0);
    const pct = isCountdown && totalSec > 0
      ? Math.max(0, Math.min(100, ((totalSec - remainingSec) / totalSec) * 100))
      : ((elapsedSec % 60) / 60) * 100;
    activityManager.upsert({
      id: 'sys:timer',
      type: 'timer',
      title: isCountdown ? 'Focus Timer' : 'Stopwatch',
      subtitle: t.running ? (isCountdown ? 'Deep work session active' : 'Counting elapsed time') : 'Paused',
      status: t.running ? 'active' : 'paused',
      statusLabel: t.running ? (isCountdown ? 'Focusing' : 'Running') : 'Paused',
      metricText: typeof t.displayText === 'string' ? t.displayText.slice(0, 20) : '',
      detailText: isCountdown ? `${Math.round(totalSec / 60)}m session` : 'Elapsed',
      progress: pct,
      indeterminate: false,
      priority: t.running ? (PRIORITY.MEDIUM + 14) : PRIORITY.LOW + 4,
      source: 'system',
      dismissSignature: `timer:${t.mode}:${t.running ? 1 : 0}:${totalSec}`,
    });
  });

  ipcMain.handle('activity:pick-and-transfer', async (_, mode) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    const safeMode = validator.validateTransferMode(mode);
    const srcRes = await dialog.showOpenDialog(mainWindow, {
      title: safeMode === 'move' ? 'Select file to move with live progress' : 'Select file to copy with live progress',
      properties: ['openFile'],
    });
    if (srcRes.canceled || !srcRes.filePaths?.[0]) return { ok: false, canceled: true };
    const dirRes = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose destination folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (dirRes.canceled || !dirRes.filePaths?.[0]) return { ok: false, canceled: true };
    return transferFileWithProgress({
      srcPath: srcRes.filePaths[0],
      destDir: dirRes.filePaths[0],
      mode: safeMode,
      activityManager,
    });
  });

  ipcMain.handle('notch:notify', (_, payload) => {
    const clean = validator.validateNotificationInput(payload);
    if (!clean) return false;
    try {
      if (Notification.isSupported()) {
        new Notification({ title: clean.title, body: clean.body, silent: false }).show();
      }
    } catch (err) {
      logger.warn('notify', 'Failed showing Electron notification', err);
    }
    return true;
  });
}

// ---------------- App Lifecycle ----------------
let displayHandlersAttached = false;
function onDisplayChanged() {
  positionWindowTopCenter();
}
function onNativeThemeUpdated() {
  lastBridgeState.toggles.windowsLightTheme = !nativeTheme.shouldUseDarkColors;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bridge:state', { state: lastBridgeState, events: {} });
  }
}

app.on('second-instance', () => sendCommand('toggle-expand'));

app.whenReady().then(() => {
  logger.info('app', 'Win-Notch starting up', {
    electron: process.versions.electron,
    node: process.versions.node,
    schemaVersion: storeService.getAll().schemaVersion,
  });

  registerIpc();
  createWindow();
  createTray();
  bridgeService.start();
  startClipboardWatcher();
  startCursorTracker();

  if (!displayHandlersAttached) {
    screen.on('display-metrics-changed', onDisplayChanged);
    screen.on('display-added', onDisplayChanged);
    screen.on('display-removed', onDisplayChanged);
    nativeTheme.on('updated', onNativeThemeUpdated);
    displayHandlersAttached = true;
  }

  try {
    downloadsWatcher = new DownloadsWatcher(app.getPath('downloads'), activityManager);
    downloadsWatcher.start();
  } catch (err) {
    logger.warn('downloads', 'Failed to start DownloadsWatcher', err);
  }

  try {
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      sendCommand('toggle-expand');
    });
  } catch (err) {
    logger.warn('shortcut', 'Failed to register Ctrl+Shift+Space', err);
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  globalShortcut.unregisterAll();
  if (clipboardTimer) clearInterval(clipboardTimer);
  if (cursorTimer) clearInterval(cursorTimer);
  if (displayHandlersAttached) {
    screen.removeListener('display-metrics-changed', onDisplayChanged);
    screen.removeListener('display-added', onDisplayChanged);
    screen.removeListener('display-removed', onDisplayChanged);
    nativeTheme.removeListener('updated', onNativeThemeUpdated);
    displayHandlersAttached = false;
  }
  if (downloadsWatcher) downloadsWatcher.stop();
  activityManager.dispose();
  bridgeService.dispose();
  storeService.dispose();
  detachGlobalErrors();
  logger.info('app', 'Win-Notch exiting cleanly');
  logger.dispose();
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});
