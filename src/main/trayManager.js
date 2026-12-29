/* ============================================================================
 * Win-Notch 2.0 — System Tray Manager
 *
 * Manages the Windows notification tray icon, dynamic Pin/Unpin & Startup state,
 * and quick navigation commands into Dynamic Island states.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const { TOPICS } = require('./eventBus');

class TrayManager {
  constructor({ Tray, Menu, nativeImage, storeService, eventBus, windowManager, onQuit, onToggleStartup }) {
    this.Tray = Tray;
    this.Menu = Menu;
    this.nativeImage = nativeImage;
    this.storeService = storeService;
    this.eventBus = eventBus;
    this.windowManager = windowManager;
    this.onQuit = onQuit;
    this.onToggleStartup = onToggleStartup;

    this.tray = null;
    this.unsubscribes = [];
  }

  createIcon() {
    const pngPath = path.join(__dirname, '..', '..', 'assets', 'tray-icon.png');
    if (fs.existsSync(pngPath)) {
      const img = this.nativeImage.createFromPath(pngPath);
      if (!img.isEmpty()) return img;
    }
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
        <rect x="2" y="8" width="28" height="16" rx="8" fill="#0d0e14" stroke="#a855f7" stroke-width="2.2"/>
        <rect x="10" y="13" width="3" height="5" rx="1.5" fill="#f5f3ff"/>
        <rect x="19" y="13" width="3" height="5" rx="1.5" fill="#f5f3ff"/>
        <path d="M13.5 19.8 Q16 21.6 18.5 19.8" stroke="#a855f7" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      </svg>
    `.trim();
    const img = this.nativeImage.createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
    );
    return img.resize({ width: 16, height: 16 });
  }

  start() {
    if (this.tray && !this.tray.isDestroyed()) return;
    this.tray = new this.Tray(this.createIcon());
    this.tray.setToolTip('WinNotch 2.0 — Dynamic Island');
    this.tray.on('click', () => {
      this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'toggle-expand' });
    });

    this.unsubscribes.push(
      this.eventBus.subscribe(TOPICS.TRAY_REBUILD, () => this.rebuildMenu())
    );
    this.unsubscribes.push(
      this.eventBus.subscribe(TOPICS.SETTINGS_UPDATED, () => this.rebuildMenu())
    );

    this.rebuildMenu();
  }

  rebuildMenu() {
    if (!this.tray || this.tray.isDestroyed()) return;
    const settings = this.storeService.getSettings();

    const menu = this.Menu.buildFromTemplate([
      {
        label: 'Toggle Dynamic Island (Ctrl+Shift+Space)',
        click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'toggle-expand' }),
      },
      {
        label: 'Quick Launcher',
        click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'launcher' }),
      },
      {
        label: settings.pinned ? 'Unpin Notch' : 'Pin Notch Open',
        click: () => {
          const updated = this.storeService.updateSettings({ pinned: !settings.pinned });
          this.eventBus.publish(TOPICS.SETTINGS_UPDATED, updated);
          this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'settings-updated', payload: updated });
        },
      },
      { type: 'separator' },
      { label: 'Control Center', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'controls' }) },
      { label: 'Now Playing', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'media' }) },
      { label: 'Live Activities', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'live' }) },
      { label: 'Notification Center', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'notifications' }) },
      { label: 'AI Assistant', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'ai' }) },
      { type: 'separator' },
      { label: 'Tasks', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'tasks' }) },
      { label: 'Focus Timer', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'timer' }) },
      { label: 'File Shelf', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'shelf' }) },
      { label: 'Clipboard History', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'clipboard' }) },
      { label: 'Quick Notes', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'notes' }) },
      { label: 'System & Utilities', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: 'system' }) },
      { type: 'separator' },
      {
        label: 'Launch on Windows Sign-in',
        type: 'checkbox',
        checked: Boolean(settings.launchAtStartup),
        click: () => {
          if (typeof this.onToggleStartup === 'function') {
            this.onToggleStartup(!settings.launchAtStartup);
          }
        },
      },
      { label: 'Settings', click: () => this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-prefs' }) },
      { label: 'Re-center on Screen', click: () => this.windowManager.positionTopCenter() },
      { type: 'separator' },
      {
        label: 'Quit WinNotch',
        click: () => {
          if (typeof this.onQuit === 'function') this.onQuit();
        },
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  dispose() {
    while (this.unsubscribes.length) {
      const u = this.unsubscribes.pop();
      try { u(); } catch {}
    }
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}

module.exports = {
  TrayManager,
};
