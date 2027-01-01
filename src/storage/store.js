/* ============================================================================
 * Win-Notch 2.0 — Persistent Versioned Store (Atomic Writes & Data Preservation)
 *
 * Loads, migrates, and atomically saves %APPDATA%\win-notch\win-notch-data.json.
 * Guarantees backward compatibility with Win-Notch 1.0 & 2.0-Module-A user data.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');

const CURRENT_SCHEMA_VERSION = 3;

function createDefaultStore(shouldUseDarkColors = true) {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tasks: [
      {
        id: 'welcome-1',
        text: 'Try toggling Wi-Fi, DND & Night Light right inside Controls',
        done: false,
        priority: 'high',
        createdAt: Date.now(),
      },
      {
        id: 'welcome-2',
        text: 'Drag any file onto the notch to pin it in Shelf',
        done: false,
        priority: 'normal',
        createdAt: Date.now(),
      },
    ],
    notes: 'Quick scratchpad — auto-saved automatically.\nJot down links, reminders, or snippets here.',
    shelf: [],
    clipboard: [],
    notifications: [],
    launcher: {
      recentApps: [],
      searchHistory: [],
      customShortcuts: [],
    },
    settings: {
      contextHints:true, pillExtra:0,
      hoverToExpand: true,
      alwaysOnTop: true,
      showClockInPill: true,
      showMediaInPill: true,
      showOsdToasts: true,
      launchAtStartup: false,
      accent: 'violet',
      accentHex: null,
      autoCollapseMs: 420,
      notchOffsetY: 0,
      pinned: false,
      startMinimized: true,
      opacity: 82,
      blurIntensity: 24,
      borderRadius: 24,
      animSpeed: 'bouncy', // 'off' | 'snappy' | 'smooth' | 'bouncy'
      reducedMotion: false,
      idleBreathing: true,
      hoverGlow: true,
      waveformAnimation: true,
      themeMode: 'auto',   // 'auto' | 'dark' | 'light'
      showMascot: true,
      mascotTrackingFreq: 'balanced', // 'off' | 'low' | 'balanced' | 'high'
      mascotPreset: 'playful',        // 'playful' | 'calm' | 'energetic' | 'minimal'
      mascotStyle: 'classic',         // 'classic' | 'round' | 'cyber'
      mascotIdleDrift: true,
      showLiveActivitiesInPill: true,
      trackActiveAppActivity: true,
      downloadsWatcherEnabled: true,
      clipboardCaptureEnabled: true,
      notificationHistoryEnabled: true,
      localOnlyMode: true,
      launcherShortcut: 'CommandOrControl+Shift+J',
      notificationSounds: true,
      notificationSoundPreset: 'chime',
      monitorMs: 5000, networkActivity: false, watchJobs: false,
      aiVoice: false, aiSpeech: false, aiTools: false, aiHistory: false,
      aiProvider: 'local',
      aiCloudBaseUrl: 'https://api.openai.com/v1',
      aiCloudModel: 'gpt-4o-mini',
      aiLocalBaseUrl: 'http://127.0.0.1:11434',
      aiLocalModel: 'llama3.2',
      aiTimeoutMs: 30000,
      displayId: null,
      windowsLightThemeHint: !shouldUseDarkColors,
    },
  };
}

class StoreService {
  constructor(options = {}) {
    this.filePath = options.filePath;
    this.logger = options.logger || null;
    this.debounceMs = Number.isFinite(options.debounceMs) ? options.debounceMs : 120;
    this.shouldUseDarkColors = options.shouldUseDarkColors !== undefined ? Boolean(options.shouldUseDarkColors) : true;
    this.saveTimer = null;
    this.dirty = false;
    this.data = this._load();
  }

  _log(level, msg, meta) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level]('store', msg, meta);
    }
  }

  _migrate(parsed) {
    const defaults = createDefaultStore(this.shouldUseDarkColors);
    const rawSettings = (parsed && typeof parsed.settings === 'object' && parsed.settings !== null)
      ? parsed.settings
      : {};
    const rawLauncher = (parsed && typeof parsed.launcher === 'object' && parsed.launcher !== null)
      ? parsed.launcher
      : {};

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : defaults.tasks,
      notes: typeof parsed.notes === 'string' ? parsed.notes : defaults.notes,
      shelf: Array.isArray(parsed.shelf) ? parsed.shelf : [],
      protectedClipboard: typeof parsed.protectedClipboard==='string'?parsed.protectedClipboard:undefined,
      clipboard: Array.isArray(parsed.clipboard) ? parsed.clipboard : [],
      aiHistory: Array.isArray(parsed.aiHistory) ? parsed.aiHistory.slice(-40) : [],
      aiMemory: typeof parsed.aiMemory === 'string' ? parsed.aiMemory.slice(0, 1200) : '',
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      launcher: {
        recentApps: Array.isArray(rawLauncher.recentApps) ? rawLauncher.recentApps : [],
        searchHistory: Array.isArray(rawLauncher.searchHistory) ? rawLauncher.searchHistory : [],
        customShortcuts: Array.isArray(rawLauncher.customShortcuts) ? rawLauncher.customShortcuts : [],
      },
      settings: {
        ...defaults.settings,
        ...rawSettings,
        launcherShortcut: rawSettings.launcherShortcut === 'CommandOrControl+Shift+K' ? rawSettings.launcherShortcut : defaults.settings.launcherShortcut,
      },
    };
  }

  _load() {
    if (!this.filePath) return createDefaultStore(this.shouldUseDarkColors);
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid store');
        if (parsed.schemaVersion > CURRENT_SCHEMA_VERSION) this.readOnly=true;
        {
          const migrated = this._migrate(parsed);
          if ((parsed.schemaVersion || 1) < CURRENT_SCHEMA_VERSION) {
            this._log('info', `Migrated user store from v${parsed.schemaVersion || 1} to v${CURRENT_SCHEMA_VERSION}`);
          }
          return migrated;
        }
      }
    } catch (err) {
      this._log('error', 'Failed to parse store; backing up corrupt file before falling back', err);
      try {
        if (fs.existsSync(this.filePath)) {
          const backupPath = `${this.filePath}.corrupt-${Date.now()}.bak`;
          fs.copyFileSync(this.filePath, backupPath);
          this._log('warn', `Backed up unreadable store to ${backupPath}`);
        }
      } catch (bakErr) {
        this._log('error', 'Failed to back up corrupt store', bakErr);
      }
    }
    this.recovering=true;
    try {
      const previous=JSON.parse(fs.readFileSync(this.filePath+'.bak','utf8'));
      if(previous && typeof previous==='object' && !Array.isArray(previous)) return this._migrate(previous);
    } catch {}
    return createDefaultStore(this.shouldUseDarkColors);
  }

  getAll() {
    return this.data;
  }

  getSettings() {
    return this.data.settings;
  }

  /**
   * Returns a safe renderer payload excluding internal-only hints if any.
   */
  getRendererStore() {
    return {
      tasks: this.data.tasks,
      notes: this.data.notes,
      shelf: this.data.shelf,
      clipboard: this.data.clipboard,
      notifications: this.data.notifications,
      launcher: this.data.launcher,
      settings: this.data.settings,
    };
  }

  saveAssistant(aiHistory, aiMemory) {
    this.data.aiHistory = aiHistory.slice(-40);
    this.data.aiMemory = aiMemory;
    this.scheduleSave();
  }

  setTasks(tasks) {
    this.data.tasks = tasks;
    this.scheduleSave();
  }

  setNotes(notes) {
    this.data.notes = notes;
    this.scheduleSave();
  }

  setShelf(shelf) {
    this.data.shelf = shelf;
    this.scheduleSave();
  }

  protectClipboard(safeStorage) {
    this.safeStorage=safeStorage;
    if(!safeStorage.isEncryptionAvailable()) this.legacyClipboard=[...this.data.clipboard];
    if(this.data.protectedClipboard){
      try{
        const clips=JSON.parse(safeStorage.decryptString(Buffer.from(this.data.protectedClipboard,'base64')));
        if(!Array.isArray(clips))throw Error();
        this.data.clipboard=clips;
        delete this.data.protectedClipboard;
      }catch{
        this._log('warn','Clipboard locked. Preserving encrypted history and using memory only.');
      }
    }else if(this.data.clipboard.length&&safeStorage.isEncryptionAvailable())this.scheduleSave();
  }

  setClipboard(clipboard) {
    this.data.clipboard = clipboard;
    this.scheduleSave();
  }

  setNotifications(notifications) {
    this.data.notifications = notifications;
    this.scheduleSave();
  }

  updateLauncher(patch) {
    this.data.launcher = { ...this.data.launcher, ...patch };
    this.scheduleSave();
    return this.data.launcher;
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this.scheduleSave();
    return this.data.settings;
  }

  scheduleSave() {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveSync();
    }, this.debounceMs);
  }

  /**
   * Atomic write: write temp file in same directory then rename over target.
   */
  saveSync() {
    if (!this.filePath) return true;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const dir = path.dirname(this.filePath);
    const tmpFile = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const disk={...this.data};
      if(this.safeStorage){
        disk.clipboard=[];
        if(!disk.protectedClipboard&&this.safeStorage.isEncryptionAvailable()&&this.data.clipboard.length){
          disk.protectedClipboard=this.safeStorage.encryptString(JSON.stringify(this.data.clipboard)).toString('base64');
        }else if(!disk.protectedClipboard&&this.data.clipboard.length&&!this.safeStorage.isEncryptionAvailable()){
          // Avoid overwriting a legacy profile while its vault is inaccessible.
          if(this.legacyClipboard)disk.clipboard=this.legacyClipboard;
        }
      }
      const payload = JSON.stringify(disk, null, 2);
      if(this.readOnly) return false;
      if(!this.recovering && fs.existsSync(this.filePath)){
        const backup=this.filePath+'.bak';
        fs.copyFileSync(this.filePath,backup+'.tmp');
        fs.renameSync(backup+'.tmp',backup);
      }
      fs.writeFileSync(tmpFile, payload, {mode:0o600});
      try {
        fs.renameSync(tmpFile, this.filePath);
      } catch (renameErr) {
        // Fallback copy-overwrite on Windows if AV/indexer temporarily locks target
        fs.copyFileSync(tmpFile, this.filePath);
        try { fs.unlinkSync(tmpFile); } catch {}
        this._log('warn', 'Rename fell back to copyFileSync during atomic save', renameErr);
      }
      this.recovering=false;
      this.dirty = false;
      return true;
    } catch (err) {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
      this._log('error', 'Failed to save store atomically', err);
      return false;
    }
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.dirty) {
      return this.saveSync();
    }
    return true;
  }

  dispose() {
    this.flush();
  }
}

module.exports = {
  StoreService,
  createDefaultStore,
  CURRENT_SCHEMA_VERSION,
};
