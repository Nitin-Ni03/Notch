/* ============================================================================
 * Win-Notch 2.0 — Electron Main Process Entry Point
 *
 * Modular bootstrapper wiring persistent storage, DPAPI credential vault,
 * central application event bus, Windows system/media/activity/notification/
 * launcher/AI services, window manager, tray manager, and login startup.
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

const { Logger, attachGlobalErrorHandlers } = require('./services/logger');
const { StoreService } = require('./storage/store');
const { SecureSettingsService } = require('./storage/secureSettings');
const { BridgeService } = require('./services/bridgeService');

const { AppEventBus, TOPICS } = require('./main/eventBus');
const { AppLifecycle } = require('./main/lifecycle');
const { WindowManager } = require('./main/windowManager');
const { TrayManager } = require('./main/trayManager');
const { registerIpcHandlers } = require('./main/ipcHandlers');

const { WindowsSystemService } = require('./main/services/windowsSystemService');
const { MediaService } = require('./main/services/mediaService');
const { ActivityService } = require('./main/services/activityService');
const { NotificationService } = require('./main/services/notificationService');
const { LauncherService } = require('./main/services/launcherService');
const { AiService } = require('./main/services/aiService');

// Keep transparency crisp on Windows
if (process.argv.includes('--software-rendering')) app.disableHardwareAcceleration();

const userDataDir = app.getPath('userData');
const logger = new Logger({
  logDir: path.join(userDataDir, 'logs'),
  level: process.env.DEBUG_NOTCH ? 'debug' : 'info',
});
const detachGlobalErrors = attachGlobalErrorHandlers(logger);

const eventBus = new AppEventBus(logger);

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

const lifecycle = new AppLifecycle({
  app,
  globalShortcut,
  storeService,
  eventBus,
  logger,
});

if (!lifecycle.acquireSingleInstanceLock()) {
  process.exit(0);
}

function resolveBridgeScriptPath() {
  if (app.isPackaged) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'src', 'bridge.ps1');
    if (fs.existsSync(unpacked)) return unpacked;
    const resCopy = path.join(process.resourcesPath, 'bridge.ps1');
    if (fs.existsSync(resCopy)) return resCopy;
  }
  return path.join(__dirname, 'bridge.ps1');
}

const bridgeService = new BridgeService({
  scriptPath: resolveBridgeScriptPath(),
  logger,
  getPollContext: () => ({
    monitorMs: storeService.getSettings().monitorMs,
    watchJobs: storeService.getSettings().watchJobs,
    trackActiveAppActivity: Boolean(storeService.getSettings().trackActiveAppActivity),
  }),
});

const windowsSystemService = new WindowsSystemService({
  bridgeService,
  storeService,
  eventBus,
  clipboard,
  nativeTheme,
  logger,
});

const mediaService = new MediaService({
  bridgeService,
  eventBus,
});

const activityService = new ActivityService({
  eventBus,
  storeService,
  downloadsPath: app.getPath('downloads'),
  logger,
});

const notificationService = new NotificationService({
  storeService,
  eventBus,
  NotificationApi: Notification,
  windowsSystemService,
  logger,
});

const launcherService = new LauncherService({
  storeService,
  windowsSystemService,
  shellApi: shell,
  eventBus,
  logger,
});

const { DesktopWindows } = require('./main/services/desktopWindows');
const desktop = new DesktopWindows(bridgeService);
const { Dictation } = require('./main/services/dictation');
const dictation = new Dictation(app.isPackaged ? process.resourcesPath : __dirname);
const aiService = new AiService({
  desktop, launcherService, activityService, windowsSystemService, mediaService, dialog,
  storeService,
  secureSettings,
  logger,
});

const windowManager = new WindowManager({
  BrowserWindow,
  screen,
  nativeTheme,
  storeService,
  eventBus,
  logger,
  isPackaged: app.isPackaged,
  preloadPath: path.join(__dirname, 'preload.js'),
  distHtmlPath: path.join(__dirname, '..', 'dist-renderer', 'index.html'),
});

const trayManager = new TrayManager({
  Tray,
  Menu,
  nativeImage,
  storeService,
  eventBus,
  windowManager,
  onQuit: () => lifecycle.quit(),
  onToggleStartup: (nextVal) => {
    const updated = storeService.updateSettings({ launchAtStartup: Boolean(nextVal) });
    lifecycle.applyStartupSetting(updated.launchAtStartup);
    eventBus.publish(TOPICS.SETTINGS_UPDATED, updated);
    eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'settings-updated', payload: updated });
  },
});

app.whenReady().then(() => {
  storeService.protectClipboard(safeStorage);
  logger.info('app', 'WinNotch 2.0 starting up', {
    electron: process.versions.electron,
    node: process.versions.node,
    packaged: app.isPackaged,
    launchedInBackground: lifecycle.launchedInBackground,
    schemaVersion: storeService.getAll().schemaVersion,
  });

  // Sync Windows startup login item with persisted preference cleanly
  if (process.platform === 'win32' && app.isPackaged) {
    const desired = Boolean(storeService.getSettings().launchAtStartup);
    if (lifecycle.getStartupStatus().openAtLogin !== desired) lifecycle.applyStartupSetting(desired);
  }

  // Update the media snapshot before the IPC poll subscriber reads it.
  mediaService.start();
  const unregIpc = registerIpcHandlers({
    ipcMain, desktop, dictation,
    dialog,
    shell,
    app,
    windowManager,
    storeService,
    secureSettings,
    bridgeService,
    windowsSystemService,
    mediaService,
    activityService,
    notificationService,
    launcherService,
    aiService,
    lifecycle,
    eventBus,
    logger,
  });

  windowsSystemService.start();
  activityService.start();
  windowManager.createWindow();
  trayManager.start();
  bridgeService.start();
  lifecycle.registerShortcuts();

  // Warm up Start Menu index asynchronously off the main path
  setTimeout(() => launcherService.refreshAppIndex(), 1500);

  lifecycle.addDisposer(() => notificationService.listen(false));
  lifecycle.addDisposer(() => aiService.cancel());
  lifecycle.addDisposer(() => dictation.stop());
  lifecycle.addDisposer(detachGlobalErrors);
  lifecycle.addDisposer(unregIpc);
  lifecycle.addDisposer(() => trayManager.dispose());
  lifecycle.addDisposer(() => windowManager.dispose());
  lifecycle.addDisposer(() => activityService.dispose());
  lifecycle.addDisposer(() => mediaService.dispose());
  lifecycle.addDisposer(() => windowsSystemService.dispose());
  lifecycle.addDisposer(() => bridgeService.dispose());
  lifecycle.addDisposer(() => storeService.dispose());
}).catch((error) => {
  logger.error('app', 'Unable to initialize WinNotch', error);
  lifecycle.quit();
});

app.on('before-quit', () => {
  lifecycle.cleanup();
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});
