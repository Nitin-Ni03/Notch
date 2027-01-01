/* ============================================================================
 * Win-Notch 2.0 — Application Lifecycle & Windows Startup Manager
 *
 * Handles single-instance lock, Windows login startup via Electron's
 * setLoginItemSettings (packaged EXE + safe unpackaged fallback), background
 * compact launch flags, global shortcuts, and orderly resource disposal.
 * ========================================================================== */

const path = require('path');
const { TOPICS } = require('./eventBus');

function parseLaunchFlags(argv = []) {
  const args = Array.isArray(argv) ? argv : [];
  const hasAutostart = args.includes('--autostart') || args.includes('--background') || args.includes('--minimized');
  return {
    launchedInBackground: hasAutostart,
  };
}

class AppLifecycle {
  constructor({ app, globalShortcut, storeService, eventBus, logger }) {
    this.app = app;
    this.globalShortcut = globalShortcut;
    this.storeService = storeService;
    this.eventBus = eventBus;
    this.logger = logger;

    this.disposers = [];
    this.isQuitting = false;
    this.launchedInBackground = parseLaunchFlags(process.argv).launchedInBackground;
    this.registeredLauncherShortcut = null;
  }

  acquireSingleInstanceLock() {
    const gotLock = this.app.requestSingleInstanceLock();
    if (!gotLock) {
      this.app.quit();
      return false;
    }

    this.app.on('second-instance', (_, argv) => {
      const flags = parseLaunchFlags(argv);
      if (flags.launchedInBackground) {
        this.logger.info('lifecycle', 'Second instance launched with background flags; keeping compact notch');
        return;
      }
      this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'toggle-expand' });
    });

    return true;
  }

  loginItem() {
    const args = ['--autostart', '--background'];
    if (!this.app.isPackaged) args.unshift(path.resolve(__dirname, '..', '..'));
    return { path: process.execPath, args };
  }

  applyStartupSetting(enabled) {
    const enable = Boolean(enabled);
    try {
      this.app.setLoginItemSettings({ ...this.loginItem(), openAtLogin: enable });
      this.logger.info('startup', `Windows login startup ${enable ? 'enabled' : 'disabled'} (packaged=${this.app.isPackaged})`);
      return true;
    } catch (err) {
      this.logger.warn('startup', 'Failed configuring Windows login startup item', err);
      return false;
    }
  }

  getStartupStatus() {
    let loginSettings = { openAtLogin: false };
    try {
      loginSettings = this.app.getLoginItemSettings(this.loginItem());
    } catch {}

    const settings = this.storeService.getSettings();
    return {
      isPackaged: Boolean(this.app.isPackaged),
      openAtLogin: Boolean(loginSettings.openAtLogin ?? settings.launchAtStartup),
      startMinimized: settings.startMinimized !== false,
      launchedInBackground: this.launchedInBackground,
      launcherShortcut: this.registeredLauncherShortcut,
      execPath: process.execPath,
    };
  }

  registerShortcuts() {
    try {
      if (this.registeredLauncherShortcut) this.globalShortcut.unregister(this.registeredLauncherShortcut);
      this.registeredLauncherShortcut = null;
      this.globalShortcut.unregister('CommandOrControl+Shift+Space');
      const okMain = this.globalShortcut.register('CommandOrControl+Shift+Space', () => {
        this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'toggle-expand' });
      });
      if (!okMain) {
        this.logger.warn('shortcut', 'Could not register CommandOrControl+Shift+Space');
      }

      const settings = this.storeService.getSettings();
      const launcherShortcut = settings.launcherShortcut === 'CommandOrControl+Shift+K' ? settings.launcherShortcut : 'CommandOrControl+Shift+J';
      const okLauncher = this.globalShortcut.register(launcherShortcut, () => {
        this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'launcher' });
      });
      if (okLauncher) {
        this.registeredLauncherShortcut = launcherShortcut;
      } else {
        if (launcherShortcut !== 'CommandOrControl+Shift+J' &&
            this.globalShortcut.register('CommandOrControl+Shift+J', () =>
              this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'launcher' }))) {
          this.registeredLauncherShortcut = 'CommandOrControl+Shift+J';
        }
        this.logger.warn('shortcut', `Shortcut ${launcherShortcut} is held by Windows or another app; accessible via Island button or Ctrl+Shift+Space.`);
      }
    } catch (err) {
      this.logger.warn('shortcut', 'Shortcut registration error', err);
    }
  }

  addDisposer(fn) {
    if (typeof fn === 'function') this.disposers.push(fn);
  }

  quit() {
    this.isQuitting = true;
    this.app.isQuitting = true;
    this.app.quit();
  }

  cleanup() {
    this.isQuitting = true;
    this.app.isQuitting = true;
    this.eventBus.publish(TOPICS.APP_QUITTING, null);

    try { this.globalShortcut.unregisterAll(); } catch {}

    while (this.disposers.length) {
      const dispose = this.disposers.pop();
      try {
        dispose();
      } catch (err) {
        this.logger.error('lifecycle', 'Error during shutdown disposer', err);
      }
    }

    this.eventBus.dispose();
    this.logger.info('lifecycle', 'WinNotch exited cleanly');
    this.logger.dispose();
  }
}

module.exports = {
  AppLifecycle,
  parseLaunchFlags,
};
