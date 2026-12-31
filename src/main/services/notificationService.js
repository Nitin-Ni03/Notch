/* ============================================================================
 * Win-Notch 2.0 — Notification Service
 *
 * Manages WinNotch notification queue, grouping, read/unread state,
 * persistent history, Electron native notifications, DND respect, and
 * prepares the ingestion contract for Phase 3 Windows UserNotificationListener.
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

  /**
   * Explicit Phase 3 integration boundary for Windows system-wide notifications.
   * Electron's Notification API only dispatches app notifications; reading external
   * Windows toast notifications requires WinRT UserNotificationListener in Phase 3.
   */
  getWindowsListenerStatus() {
    return {
      supportedPlatform: process.platform === 'win32',
      phase: 'prepared-for-phase-3',
      active: false,
      adapterReady: true,
      note: 'Ready for Phase 3 WinRT UserNotificationListener ingestion bridge.',
    };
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

  /**
   * Ingestion entry point prepared for Phase 3 Windows notification listener.
   */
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
