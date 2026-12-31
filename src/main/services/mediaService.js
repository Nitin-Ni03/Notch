/* ============================================================================
 * Win-Notch 2.0 — Windows Media Session Service
 *
 * Wraps WinRT GlobalSystemMediaTransportControls (GSMTC) via PowerShell bridge.
 * Emits normalized playback state & transition events on the central event bus.
 * ========================================================================== */

const { TOPICS } = require('../eventBus');

class MediaService {
  constructor({ bridgeService, eventBus }) {
    this.bridgeService = bridgeService;
    this.eventBus = eventBus;
    this.unsub = null;

    this.state = {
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
    };
  }

  start() {
    this.unsub = this.eventBus.subscribe(TOPICS.BRIDGE_POLL, ({ raw }) => {
      if (!raw || !raw.media) return;
      this.ingest(raw.media, true);
    });
  }

  ingest(nextMedia, emitIfPolled = false) {
    const prevTitle = this.state.title;
    const prevPlaying = this.state.isPlaying;
    this.state = { ...this.state, ...nextMedia };

    const trackChanged = Boolean(this.state.hasSession && this.state.title && this.state.title !== prevTitle);
    const playStateChanged = Boolean(this.state.isPlaying !== prevPlaying);

    if (emitIfPolled || trackChanged || playStateChanged) {
      this.eventBus.publish(TOPICS.MEDIA_UPDATED, {
        media: this.state,
        trackChanged,
        playStateChanged,
      });
    }
    if (trackChanged) {
      this.eventBus.publish(TOPICS.MEDIA_TRACK_CHANGED, this.state);
    }
    if (playStateChanged) {
      this.eventBus.publish(TOPICS.MEDIA_PLAY_STATE_CHANGED, this.state);
    }
  }

  getState() {
    return this.state;
  }

  async performAction(action, value) {
    await this.command(action, value);
    return this.state;
  }

  async command(action, value) {
    const res = await this.bridgeService.sendCommand(action === 'select' ? { cmd: 'media.select', source: value } : { cmd: 'media.action', action, value });
    if (res && res.media) {
      this.ingest(res.media, false);
      this.eventBus.publish(TOPICS.BRIDGE_STATE_CHANGED, { events: {} });
    }
    return { ok: res?.ok === true };
  }

  dispose() {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
  }
}

module.exports = {
  MediaService,
};
