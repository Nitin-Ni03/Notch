/* ============================================================================
 * Win-Notch 2.0 — Window Manager
 *
 * Owns the frameless, transparent, always-on-top Dynamic Island BrowserWindow,
 * multi-monitor positioning, click-through mouse pass-through, and lightweight
 * cursor tracking for the minimal mascot eyes.
 * ========================================================================== */

const path = require('path');
const fs = require('fs');
const { TOPICS } = require('./eventBus');

const WINDOW_WIDTH = 860;
const WINDOW_HEIGHT = 540;

const TRACKING_INTERVALS = {
  off: 0,
  low: 140,
  balanced: 85,
  high: 45,
};

class WindowManager {
  constructor({ BrowserWindow, screen, nativeTheme, storeService, eventBus, logger, preloadPath, distHtmlPath, isPackaged = true }) {
    this.BrowserWindow = BrowserWindow;
    this.screen = screen;
    this.nativeTheme = nativeTheme;
    this.storeService = storeService;
    this.eventBus = eventBus;
    this.logger = logger;
    this.isPackaged = isPackaged;
    this.preloadPath = preloadPath;
    this.distHtmlPath = distHtmlPath;

    this.mainWindow = null;
    this.cursorTimer = null;
    this.mascotTrackingEnabled = true;
    this.lastLookKey = '';
    this.screenListenersAttached = false;
    this.unsubSettings = null;

    this._onDisplayChanged = () => this.positionTopCenter();
    this._onNativeThemeUpdated = () => {
      this.eventBus.publish(TOPICS.BRIDGE_STATE_CHANGED, {
        events: {},
        windowsLightTheme: !this.nativeTheme.shouldUseDarkColors,
      });
    };
  }

  createWindow() {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      return this.mainWindow;
    }

    const settings = this.storeService.getSettings();
    this.mainWindow = new this.BrowserWindow({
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
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: true,
      },
    });

    if (settings.alwaysOnTop) {
      this.mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }
    this.mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.mainWindow.setIgnoreMouseEvents(true, { forward: true });

    const contents = this.mainWindow.webContents;
    const { dialog } = require('electron');
    contents.session.setPermissionCheckHandler((wc, permission, origin, details) =>
      wc === contents && permission === 'media' && details.mediaType === 'video');
    contents.session.setPermissionRequestHandler(async (wc,permission,respond,details)=>{
      if(wc !== contents || permission !== 'media' || !details.isMainFrame ||
          details.mediaTypes?.length !== 1 || details.mediaTypes[0] !== 'video') return respond(false);
      try {
        const {response}=await dialog.showMessageBox(this.mainWindow,{
          type:'question',message:'Allow hand controls to use the camera?',
          detail:'Local processing only. Use the red Stop button on the island to end this session.',
          buttons:['Cancel','Allow camera'],defaultId:0,cancelId:0
        });
        respond(response===1 && !wc.isDestroyed());
      } catch { respond(false); }
    });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());

    const devServerUrl = !this.isPackaged && process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl && !/^http:\/\/(localhost|127\.0\.0\.1):5173\/?$/.test(devServerUrl)) {
      throw new Error('Use the local WinNotch Vite server on port 5173');
    }
    if (devServerUrl) {
      this.mainWindow.loadURL(devServerUrl);
    } else if (fs.existsSync(this.distHtmlPath)) {
      this.mainWindow.loadFile(this.distHtmlPath);
    } else {
      const legacyHtml = path.join(__dirname, '..', 'renderer', 'index.html');
      this.logger.warn('window', `dist-renderer missing at ${this.distHtmlPath}; falling back to ${legacyHtml}`);
      this.mainWindow.loadFile(legacyHtml);
    }

    this.mainWindow.once('ready-to-show', () => {
      this.positionTopCenter();
      this.mainWindow.showInactive();
      this.logger.info('window', 'Dynamic Island window ready and shown in compact background mode');
    });

    this.mainWindow.webContents.on('render-process-gone', (_, details) => {
      this.logger.error('window', 'Renderer process exited unexpectedly', details);
      const now=Date.now();
      this.crashes=(this.crashes||[]).filter(t=>now-t<60000);
      if(details.reason!=='clean-exit' && this.crashes.length<2) {
        this.crashes.push(now);
        setTimeout(()=>{ if(!contents.isDestroyed()) contents.reload(); },750);
      }
    });

    this.mainWindow.webContents.on('did-fail-load', (_, code, desc) => {
      this.logger.error('window', `Renderer failed to load (${code}): ${desc}`);
    });

    contents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
      if (level !== 'warning' && level !== 'error') return;
      // Only log fixed descriptions. Console text and full URLs can contain private data.
      const vision = sourceId?.endsWith('/vision/vision_wasm_internal.js');
      const meta = { source: vision ? 'MediaPipe' : 'renderer', line: lineNumber };
      if (vision && message.trim() === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') {
        this.logger.info('renderer', 'TensorFlow Lite CPU backend initialized', meta);
        return;
      }
      let summary = 'Renderer diagnostic';
      if (vision && level === 'warning') {
        if (message.includes('OpenGL error checking is disabled')) summary = 'OpenGL error checking disabled';
        else if (message.includes('Disabling support for feedback tensors')) summary = 'Model feedback tensors disabled';
        else if (message.includes('NORM_RECT without IMAGE_DIMENSIONS')) summary = 'Landmark projection assumes a square region';
      }
      const method = level === 'warning' ? 'warn' : 'error';
      this.logger[method]('renderer', summary, meta);
    });

    this.mainWindow.on('closed', () => {
      this.mainWindow = null;
    });

    this._attachPlatformListeners();
    this._startCursorTracker();

    this.unsubSettings = this.eventBus.subscribe(TOPICS.SETTINGS_UPDATED, (nextSettings) => {
      this.applyWindowSettings(nextSettings);
      this._startCursorTracker();
    });

    return this.mainWindow;
  }

  _attachPlatformListeners() {
    if (this.screenListenersAttached) return;
    this.screen.on('display-metrics-changed', this._onDisplayChanged);
    this.screen.on('display-added', this._onDisplayChanged);
    this.screen.on('display-removed', this._onDisplayChanged);
    this.nativeTheme.on('updated', this._onNativeThemeUpdated);
    this.screenListenersAttached = true;
  }

  resolveTargetDisplay() {
    const settings = this.storeService.getSettings();
    const displays = this.screen.getAllDisplays();
    if (settings.displayId !== null && settings.displayId !== undefined) {
      const found = displays.find((d) => d.id === settings.displayId);
      if (found) return found;
    }
    return this.screen.getPrimaryDisplay();
  }

  getDisplays() {
    const primaryId = this.screen.getPrimaryDisplay().id;
    return this.screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || `Display ${idx + 1}`,
      primary: d.id === primaryId,
      width: d.bounds.width,
      height: d.bounds.height,
    }));
  }

  positionTopCenter() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    const settings = this.storeService.getSettings();
    const display = this.resolveTargetDisplay();
    const bounds = display.bounds;
    const x = Math.round(bounds.x + (bounds.width - WINDOW_WIDTH) / 2);
    const y = Math.round(bounds.y + (Number(settings.notchOffsetY) || 0));
    this.mainWindow.setBounds({ x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT }, false);
  }

  applyWindowSettings(settings) {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (settings.alwaysOnTop) {
      this.mainWindow.setAlwaysOnTop(true, 'screen-saver');
    } else {
      this.mainWindow.setAlwaysOnTop(false);
    }
    this.positionTopCenter();
  }

  setIgnoreMouse(ignore) {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (ignore) this.mainWindow.setIgnoreMouseEvents(true, { forward: true });
    else this.mainWindow.setIgnoreMouseEvents(false);
  }

  setFocusable(focusable) {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (focusable) this.mainWindow.focus();
    else this.mainWindow.blur();
  }

  setMascotTracking(enabled) {
    this.mascotTrackingEnabled = Boolean(enabled);
  }

  send(channel, payload) {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(channel, payload);
    }
  }

  _startCursorTracker() {
    if (this.cursorTimer) {
      clearInterval(this.cursorTimer);
      this.cursorTimer = null;
    }

    const settings = this.storeService.getSettings();
    const freqKey = settings.mascotTrackingFreq || 'balanced';
    const intervalMs = TRACKING_INTERVALS[freqKey] ?? 85;
    if (!intervalMs || !settings.showMascot || settings.reducedMotion || settings.animSpeed === 'off') return;

    this.cursorTimer = setInterval(() => {
      const curSettings = this.storeService.getSettings();
      if (!this.mascotTrackingEnabled || !curSettings.showMascot || !this.mainWindow || this.mainWindow.isDestroyed()) {
        return;
      }
      try {
        const pt = this.screen.getCursorScreenPoint();
        const bounds = this.mainWindow.getBounds();
        const cx = bounds.x + bounds.width / 2;
        const cy = bounds.y + 22;
        const dxRaw = pt.x - cx;
        const dyRaw = pt.y - cy;
        const dist = Math.hypot(dxRaw, dyRaw);

        let lx = 0;
        let ly = 0;
        let near = false;

        if (dist < 440) {
          near = dist < 150;
          const maxRange = 220;
          lx = Math.max(-1, Math.min(1, dxRaw / maxRange));
          ly = Math.max(-1, Math.min(1, dyRaw / maxRange));
        }

        const key = `${Math.round(lx * 10)},${Math.round(ly * 10)},${near ? 1 : 0}`;
        if (key === this.lastLookKey) return;
        this.lastLookKey = key;

        this.send('mascot:look', { x: lx, y: ly, near });
      } catch {}
    }, intervalMs);
  }

  dispose() {
    if (this.cursorTimer) {
      clearInterval(this.cursorTimer);
      this.cursorTimer = null;
    }
    if (this.unsubSettings) {
      this.unsubSettings();
      this.unsubSettings = null;
    }
    if (this.screenListenersAttached) {
      this.screen.removeListener('display-metrics-changed', this._onDisplayChanged);
      this.screen.removeListener('display-added', this._onDisplayChanged);
      this.screen.removeListener('display-removed', this._onDisplayChanged);
      this.nativeTheme.removeListener('updated', this._onNativeThemeUpdated);
      this.screenListenersAttached = false;
    }
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.destroy();
      this.mainWindow = null;
    }
  }
}

module.exports = {
  WindowManager,
  WINDOW_WIDTH,
  WINDOW_HEIGHT,
};
