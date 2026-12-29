/* ============================================================================
 * Win-Notch 2.0 — Quick Launcher Service
 *
 * Indexes Windows Start Menu shortcuts asynchronously and aggregates safe
 * launcher actions across apps, Notch tabs, system toggles, quick utilities,
 * File Shelf items, Clipboard clips, and validated HTTP(S) URLs.
 * Never executes arbitrary shell commands.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const { TOPICS } = require('../eventBus');

const BUILTIN_ITEMS = [
  { id: 'tab:controls', kind: 'tab', title: 'Control Center', subtitle: 'Wi-Fi, Bluetooth, Volume, Brightness', category: 'Island' },
  { id: 'tab:media', kind: 'tab', title: 'Now Playing Media', subtitle: 'Playback controls, artwork & waveform', category: 'Island' },
  { id: 'tab:live', kind: 'tab', title: 'Live Activities', subtitle: 'Active downloads, transfers & timer', category: 'Island' },
  { id: 'tab:notifications', kind: 'tab', title: 'Notification Center', subtitle: 'Alerts, history & DND status', category: 'Island' },
  { id: 'tab:ai', kind: 'tab', title: 'AI Assistant', subtitle: 'Prepared provider interface & tools', category: 'Island' },
  { id: 'tab:tasks', kind: 'tab', title: 'Tasks', subtitle: 'Manage quick to-do items', category: 'Tools' },
  { id: 'tab:timer', kind: 'tab', title: 'Focus Timer', subtitle: 'Pomodoro & stopwatch', category: 'Tools' },
  { id: 'tab:shelf', kind: 'tab', title: 'File Shelf', subtitle: 'Pinned drag-and-drop files', category: 'Tools' },
  { id: 'tab:clipboard', kind: 'tab', title: 'Clipboard History', subtitle: 'Recent & pinned copied text', category: 'Tools' },
  { id: 'tab:notes', kind: 'tab', title: 'Quick Notes', subtitle: 'Auto-saved scratchpad', category: 'Tools' },
  { id: 'tab:system', kind: 'tab', title: 'System & Utilities', subtitle: 'CPU, RAM, battery & tools', category: 'Tools' },
  { id: 'tab:settings', kind: 'tab', title: 'WinNotch Settings', subtitle: 'Appearance, startup, mascot & privacy', category: 'System' },

  { id: 'toggle:wifi', kind: 'toggle', title: 'Toggle Wi-Fi', subtitle: 'Turn wireless networking on or off', category: 'Toggle' },
  { id: 'toggle:bluetooth', kind: 'toggle', title: 'Toggle Bluetooth', subtitle: 'Turn Bluetooth radio on or off', category: 'Toggle' },
  { id: 'toggle:airplane', kind: 'toggle', title: 'Toggle Airplane Mode', subtitle: 'Disable/restore wireless radios', category: 'Toggle' },
  { id: 'toggle:dnd', kind: 'toggle', title: 'Toggle Do Not Disturb', subtitle: 'Silence Windows & Notch alerts', category: 'Toggle' },
  { id: 'toggle:nightLight', kind: 'toggle', title: 'Toggle Night Light', subtitle: 'Warm blue-light screen filter', category: 'Toggle' },

  { id: 'action:snip', kind: 'action', title: 'Screen Snip', subtitle: 'Capture screenshot via Snipping Tool', category: 'Utility' },
  { id: 'action:lock', kind: 'action', title: 'Lock Screen', subtitle: 'Lock Windows workstation', category: 'Utility' },
  { id: 'action:taskmgr', kind: 'action', title: 'Task Manager', subtitle: 'Inspect running Windows processes', category: 'Utility' },
  { id: 'action:calculator', kind: 'action', title: 'Calculator', subtitle: 'Open Windows Calculator', category: 'Utility' },
  { id: 'action:explorer', kind: 'action', title: 'File Explorer', subtitle: 'Open Windows Explorer', category: 'Utility' },
  { id: 'action:recycle_bin', kind: 'action', title: 'Recycle Bin', subtitle: 'Open Windows Recycle Bin', category: 'Utility' },
];

class LauncherService {
  constructor({ storeService, windowsSystemService, shellApi, eventBus, logger }) {
    this.storeService = storeService;
    this.windowsSystemService = windowsSystemService;
    this.shellApi = shellApi;
    this.eventBus = eventBus;
    this.logger = logger;

    this.appsIndex = [];
    this.appsById = new Map();
    this.indexing = false;
    this.lastIndexedAt = 0;
  }

  async refreshAppIndex() {
    if (this.indexing) return this.appsIndex;
    this.indexing = true;
    try {
      const roots = [
        process.env.ProgramData ? path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : null,
        process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : null,
      ].filter(Boolean);

      const seenNames = new Set();
      const discovered = [];

      const walk = async (dir, depth = 0) => {
        if (depth > 4 || discovered.length >= 250) return;
        let entries;
        try {
          entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const ent of entries) {
          if (discovered.length >= 250) break;
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            await walk(full, depth + 1);
          } else if (ent.isFile()) {
            const ext = path.extname(ent.name).toLowerCase();
            if (ext !== '.lnk' && ext !== '.url') continue;
            const title = ent.name.slice(0, -ext.length);
            if (!title || /uninstall|readme|help|manual/i.test(title)) continue;
            const norm = title.toLowerCase();
            if (seenNames.has(norm)) continue;
            seenNames.add(norm);
            const id = `app:${Buffer.from(full).toString('base64url').slice(0, 48)}`;
            discovered.push({
              id,
              kind: 'app',
              title,
              subtitle: 'Start Menu Application',
              category: 'Application',
              filePath: full,
            });
          }
        }
      };

      for (const root of roots) {
        await walk(root, 0);
      }

      discovered.sort((a, b) => a.title.localeCompare(b.title));
      this.appsIndex = discovered;
      this.appsById.clear();
      for (const app of discovered) {
        this.appsById.set(app.id, app);
      }
      this.lastIndexedAt = Date.now();
      return this.appsIndex;
    } catch (err) {
      if (this.logger) this.logger.warn('launcher', 'Failed indexing Start Menu apps', err);
      return this.appsIndex;
    } finally {
      this.indexing = false;
    }
  }

  async search(rawQuery = '') {
    if (Date.now() - this.lastIndexedAt > 5 * 60 * 1000 && !this.indexing) {
      this.refreshAppIndex();
    }

    const q = String(rawQuery || '').trim().toLowerCase();
    const qCompact = q.replace(/[-_\s]+/g, '');
    const data = this.storeService.getAll();
    const shelfItems = (data.shelf || []).map((f) => ({
      id: `shelf:${f.id}`,
      kind: 'shelf-file',
      title: f.name,
      subtitle: f.path,
      category: 'Shelf',
      filePath: f.path,
    }));

    const clipItems = (data.clipboard || []).slice(0, 12).map((c) => ({
      id: `clip:${c.id}`,
      kind: 'clip',
      title: c.text.replace(/\s+/g, ' ').trim().slice(0, 64),
      subtitle: 'Copy snippet back to clipboard',
      category: 'Clipboard',
      value: c.text,
    }));

    const candidates = [...BUILTIN_ITEMS, ...this.appsIndex, ...shelfItems, ...clipItems];

    const urlMatch = rawQuery.trim().match(/^https?:\/\/\S+$/i);
    const urlItems = urlMatch ? [{
      id: 'url:open',
      kind: 'url',
      title: `Open ${rawQuery.trim()}`,
      subtitle: 'Open validated URL in default browser',
      category: 'Web',
      value: rawQuery.trim(),
    }] : [];

    if (!q) {
      const recentIds = new Set((data.launcher?.recentApps || []).map((r) => r.id));
      const recents = candidates.filter((c) => recentIds.has(c.id)).slice(0, 4);
      const defaults = BUILTIN_ITEMS.slice(0, 8);
      const merged = [...recents];
      for (const item of defaults) {
        if (!merged.some((m) => m.id === item.id)) merged.push(item);
      }
      return merged.slice(0, 10);
    }

    const scored = [];
    for (const item of [...urlItems, ...candidates]) {
      const titleLow = item.title.toLowerCase();
      const titleCompact = titleLow.replace(/[-_\s]+/g, '');
      const subLow = (item.subtitle || '').toLowerCase();
      const subCompact = subLow.replace(/[-_\s]+/g, '');
      let score = 0;
      if (titleLow === q || titleCompact === qCompact) score = 100;
      else if (titleLow.startsWith(q) || titleCompact.startsWith(qCompact)) score = 80;
      else if (titleLow.includes(q) || (qCompact && titleCompact.includes(qCompact))) score = 55;
      else if (subLow.includes(q) || (qCompact && subCompact.includes(qCompact))) score = 30;
      if (score > 0) {
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
    return scored.slice(0, 14).map((s) => s.item);
  }

  async execute(payload) {
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid launcher item' };
    const { kind, id, value } = payload;

    this._recordRecent({ id, kind, title: value || id });

    if (kind === 'tab') {
      const tab = id.replace(/^tab:/, '');
      this.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: 'open-tab', payload: tab });
      return { ok: true, action: 'tab', tab };
    }

    if (kind === 'toggle') {
      const toggleName = id.replace(/^toggle:/, '');
      const current = Boolean(this.windowsSystemService.getState().toggles?.[toggleName]);
      const res = await this.windowsSystemService.setToggle(toggleName, !current);
      return { ok: Boolean(res.ok), action: 'toggle', toggleName };
    }

    if (kind === 'action') {
      const actionName = id.replace(/^action:/, '');
      const ok = await this.windowsSystemService.runQuickAction(actionName);
      return { ok, action: 'action', actionName };
    }

    if (kind === 'clip') {
      const clipId = id.replace(/^clip:/, '');
      const clip = (this.storeService.getAll().clipboard || []).find((c) => c.id === clipId);
      if (!clip) return { ok: false, error: 'Clip not found' };
      this.windowsSystemService.copyText(clip.text);
      return { ok: true, action: 'clip' };
    }

    if (kind === 'shelf-file') {
      const shelfId = id.replace(/^shelf:/, '');
      const item = (this.storeService.getAll().shelf || []).find((s) => s.id === shelfId);
      if (!item || !item.path || !fs.existsSync(item.path)) return { ok: false, error: 'Shelf file missing' };
      const err = await this.shellApi.openPath(item.path);
      return { ok: !err, action: 'shelf-file' };
    }

    if (kind === 'app') {
      const app = this.appsById.get(id);
      if (!app || !app.filePath || !fs.existsSync(app.filePath)) {
        return { ok: false, error: 'Indexed application shortcut not found' };
      }
      const err = await this.shellApi.openPath(app.filePath);
      return { ok: !err, action: 'app' };
    }

    if (kind === 'url' && typeof value === 'string') {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return { ok: false, error: 'Only http/https URLs are permitted' };
        }
        await this.shellApi.openExternal(parsed.toString());
        return { ok: true, action: 'url' };
      } catch {
        return { ok: false, error: 'Invalid URL' };
      }
    }

    return { ok: false, error: 'Unsupported launcher action' };
  }

  _recordRecent(entry) {
    const launcher = this.storeService.getAll().launcher || { recentApps: [], searchHistory: [], customShortcuts: [] };
    const nextRecents = [
      { id: entry.id, kind: entry.kind, at: Date.now() },
      ...(launcher.recentApps || []).filter((r) => r.id !== entry.id),
    ].slice(0, 12);
    this.storeService.updateLauncher({ recentApps: nextRecents });
  }
}

module.exports = {
  LauncherService,
};
