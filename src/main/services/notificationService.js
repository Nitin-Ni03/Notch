/* ============================================================================
 * Win-Notch 2.0 — Notification Service
 *
 * Manages WinNotch notification queue, grouping, read/unread state,
 * persistent history, Electron native notifications, DND respect, and
 * explicitly authorized WinRT notification collection.
 * ========================================================================== */

const { TOPICS } = require('../eventBus');

class NotificationService {
  constructor({ storeService, eventBus, NotificationApi, windowsSystemService, logger }) {
    this.storeService = storeService;
    this.eventBus = eventBus;
    this.NotificationApi = NotificationApi;
    this.windowsSystemService = windowsSystemService;
    this.logger = logger;
    this.maxHistory = 60;
  }

  getAll() {
    const items = this.storeService.getAll().notifications || [];
    return Array.isArray(items) ? items : [];
  }

  getSnapshot() {
    const items = this.getAll();
    const unreadCount = items.filter((n) => !n.read).length;
    return {
      items,
      unreadCount,
      totalCount: items.length,
      windowsListener: this.getWindowsListenerStatus(),
    };
  }

  getWindowsListenerStatus() {
    return { supportedPlatform: process.platform === 'win32', phase: 'winrt',
      active: Boolean(this.listenerTimer), note: this.listenerNote || 'Windows collection off' };
  }

  async listen(enabled) {
    clearInterval(this.listenerTimer);
    this.listenerTimer = null;
    this.seen = new Set();
    const generation = this.generation = (this.generation || 0) + 1;
    this.listenerNote = 'Windows collection off';
    const read = async (request) => {
      if (this.reading && !request) return;
      this.reading = true;
      let response;
      try {
        response = await this.windowsSystemService.bridgeService.sendCommand(
          { cmd: 'notifications', request }, 8500);
      } catch {
        this.logger?.warn('notifications', 'Listener unavailable');
      } finally {
        this.reading = false;
      }
      if (generation !== this.generation) return;
      const result = response?.result;
      this.listenerNote = result?.status || 'Notification bridge unavailable';
      if (result?.status !== 'Allowed') {
        clearInterval(this.listenerTimer);
        this.listenerTimer = null;
      } else {
        const items = Array.isArray(result.items) ? result.items : [];
        // First authorized snapshot is a baseline. Never import prior desktop history.
        if (!request) for (const item of items.slice(-60)) {
          if (!this.seen.has(item.id)) this.ingestExternalNotification(item);
        }
        this.seen = new Set(items.map(item => item.id));
        if (request) this.listenerTimer = setInterval(() => read(false), 8000);
      }
      this.eventBus.publish(TOPICS.NOTIFICATION_UPDATED, this.getSnapshot());
    };
    if (enabled) await read(true);
    return this.getSnapshot();
  }

  notify(input, opts = {}) {
    if (!input || typeof input !== 'object') return null;
    const settings = this.storeService.getSettings();
    const dndOn = Boolean(this.windowsSystemService?.getState()?.toggles?.dnd);

    const record = {
      id: input.id || `notif:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: String(input.title || 'WinNotch').slice(0, 120),
      body: String(input.body || '').slice(0, 400),
      appName: String(input.appName || 'WinNotch').slice(0, 60),
      groupKey: String(input.groupKey || input.appName || 'winnotch').toLowerCase().slice(0, 80),
      priority: ['low', 'normal', 'high', 'critical'].includes(input.priority) ? input.priority : 'normal',
      important: Boolean(input.important || input.priority === 'high' || input.priority === 'critical'),
      source: opts.source || 'internal',
      silent: Boolean(input.silent),
      read: false,
      createdAt: Date.now(),
    };

    if (settings.notificationHistoryEnabled !== false) {
      const next = [record, ...this.getAll().filter((n) => n.id !== record.id)].slice(0, this.maxHistory);
      this.storeService.setNotifications(next);
    }

    // Dispatch native Windows Electron toast when requested and not muted by DND
    if (opts.dispatchOsToast && (!dndOn || record.priority === 'critical')) {
      try {
        if (this.NotificationApi && typeof this.NotificationApi.isSupported === 'function' && this.NotificationApi.isSupported()) {
          new this.NotificationApi({
            title: record.title,
            body: record.body,
            silent: Boolean(input.silent || !settings.notificationSounds),
          }).show();
        }
      } catch (err) {
        if (this.logger) this.logger.warn('notifications', 'Failed showing native Electron notification', err);
      }
    }

    const snapshot = this.getSnapshot();
    this.eventBus.publish(TOPICS.NOTIFICATION_ADDED, { record, snapshot });

    const shouldToastInIsland = input.showOsToast !== false && (!dndOn || record.priority === 'critical');
    if (shouldToastInIsland) {
      this.eventBus.publish(TOPICS.NOTIFICATION_TOAST, record);
    }

    return record;
  }

  ingestExternalNotification(externalPayload) {
    return this.notify(externalPayload, { source: 'windows-listener', dispatchOsToast: false });
  }

  markRead(id, read = true) {
    const next = this.getAll().map((n) => (n.id === id ? { ...n, read: Boolean(read) } : n));
    this.storeService.setNotifications(next);
    const snapshot = this.getSnapshot();
    this.eventBus.publish(TOPICS.NOTIFICATION_UPDATED, snapshot);
    return snapshot;
  }

  markAllRead() {
    const next = this.getAll().map((n) => ({ ...n, read: true }));
    this.storeService.setNotifications(next);
    const snapshot = this.getSnapshot();
    this.eventBus.publish(TOPICS.NOTIFICATION_UPDATED, snapshot);
    return snapshot;
  }

  dismiss(id) {
    const next = this.getAll().filter((n) => n.id !== id);
    this.storeService.setNotifications(next);
    const snapshot = this.getSnapshot();
    this.eventBus.publish(TOPICS.NOTIFICATION_UPDATED, snapshot);
    return snapshot;
  }

  clearAll() {
    this.storeService.setNotifications([]);
    const snapshot = this.getSnapshot();
    this.eventBus.publish(TOPICS.NOTIFICATION_UPDATED, snapshot);
    return snapshot;
  }
}

module.exports = {
  NotificationService,
};
