/* ============================================================================
 * Win-Notch 2.0 — Central Application Event Bus
 *
 * Decouples Electron lifecycle, window/tray managers, Windows system bridge,
 * media, live activities, notifications, and IPC broadcasting.
 * ========================================================================== */

const EventEmitter = require('events');

const TOPICS = Object.freeze({
  BRIDGE_READY: 'bridge:ready',
  BRIDGE_POLL: 'bridge:poll',
  BRIDGE_STATE_CHANGED: 'bridge:state-changed',
  MEDIA_UPDATED: 'media:updated',
  MEDIA_TRACK_CHANGED: 'media:track-changed',
  MEDIA_PLAY_STATE_CHANGED: 'media:play-state-changed',
  ACTIVITY_UPDATED: 'activity:updated',
  NOTIFICATION_ADDED: 'notification:added',
  NOTIFICATION_UPDATED: 'notification:updated',
  NOTIFICATION_TOAST: 'notification:toast',
  CLIPBOARD_UPDATED: 'clipboard:updated',
  SETTINGS_UPDATED: 'settings:updated',
  ISLAND_COMMAND: 'island:command',
  ISLAND_EXPANDED_CHANGED: 'island:expanded-changed',
  WINDOW_RECENTER: 'window:recenter',
  TRAY_REBUILD: 'tray:rebuild',
  APP_QUITTING: 'app:quitting',
});

class AppEventBus extends EventEmitter {
  constructor(logger = null) {
    super();
    this.logger = logger;
    this.setMaxListeners(50);
  }

  /**
   * Emit event to listeners safely so a single subscriber failure cannot
   * break unrelated modules or crash the Electron main process.
   */
  publish(topic, payload) {
    const listeners = this.rawListeners(topic);
    if (!listeners.length) return false;

    for (const listener of listeners) {
      try {
        const res = listener.call(this, payload);
        if (res && typeof res.catch === 'function') {
          res.catch((err) => {
            if (this.logger) this.logger.error('eventBus', `Async listener error on "${topic}"`, err);
          });
        }
      } catch (err) {
        if (this.logger) this.logger.error('eventBus', `Listener error on "${topic}"`, err);
      }
    }
    return true;
  }

  /**
   * Subscribe and receive an unsubscribe disposer function.
   */
  subscribe(topic, handler) {
    this.on(topic, handler);
    return () => this.removeListener(topic, handler);
  }

  dispose() {
    this.removeAllListeners();
  }
}

module.exports = {
  AppEventBus,
  TOPICS,
};
