/* ============================================================================
 * Win-Notch 2.0 — Windows System Service
 *
 * Bridges Core Audio, Brightness, Radio Toggles, DND, Night Light, System
 * Metrics, Foreground App info, Safe Quick Actions, and Clipboard Watcher.
 * ========================================================================== */

const { TOPICS } = require('../eventBus');

class WindowsSystemService {
  constructor({ bridgeService, storeService, eventBus, clipboard, nativeTheme, logger }) {
    this.bridgeService = bridgeService;
    this.storeService = storeService;
    this.eventBus = eventBus;
    this.clipboard = clipboard;
    this.nativeTheme = nativeTheme;
    this.logger = logger;

    this.clipboardTimer = null;
    this.lastClipboardText = '';
    this.suppressClipboardOnce = false;
    this.unsubscribes = [];

    this.state = {
      audio: { available: false, volume: 50, muted: false, devices: [], activeDeviceId: '' },
      brightness: { available: false, value: 100 },
      toggles: {
        wifiAvailable: false,
        wifi: false,
        bluetoothAvailable: false,
        bluetooth: false,
        airplane: false,
        dnd: false,
        nightLight: false,
        windowsLightTheme: !this.nativeTheme.shouldUseDarkColors,
      },
      system: {
        cpu: null,
        ramPct: null,
        ramUsedGb: 0,
        ramTotalGb: 0,
        hasBattery: false,
        batteryPct: null,
        charging: false,
        minutesLeft: -1,
        online: null,
        netName: '',
      },
      activeApp: null,
    };
  }

  start() {
    this.bridgeService.on('ready', (msg) => {
      if (msg.brightness) this.state.brightness = msg.brightness;
      if (msg.toggles) this.state.toggles = { ...this.state.toggles, ...msg.toggles };
      this.eventBus.publish(TOPICS.BRIDGE_READY, msg);
    });

    this.bridgeService.on('poll', (res) => {
      const prevVol = this.state.audio.volume;
      const prevMuted = this.state.audio.muted;
      const prevBright = this.state.brightness.value;

      if (res.audio) this.state.audio = res.audio;
      if (res.brightness) this.state.brightness = res.brightness;
      if (res.system) this.state.system = res.system;
      if (res.toggles) this.state.toggles = { ...this.state.toggles, ...res.toggles };
      if (res.activeApp) this.state.activeApp = res.activeApp;

      const events = {};
      if (res.audio && res.audio.available && (res.audio.volume !== prevVol || res.audio.muted !== prevMuted)) {
        events.volumeChanged = true;
      }
      if (res.brightness && res.brightness.available && res.brightness.value !== prevBright) {
        events.brightnessChanged = true;
      }

      this.eventBus.publish(TOPICS.BRIDGE_POLL, { raw: res, systemEvents: events });
    });

    this._startClipboardWatcher();
  }

  getState() {
    this.state.toggles.windowsLightTheme = !this.nativeTheme.shouldUseDarkColors;
    return this.state;
  }

  updateNativeTheme() {
    this.state.toggles.windowsLightTheme = !this.nativeTheme.shouldUseDarkColors;
    this.eventBus.publish(TOPICS.BRIDGE_STATE_CHANGED, { events: {} });
  }

  async setVolume(val) {
    this.state.audio.volume = val;
    const res = await this.bridgeService.sendCommand({ cmd: 'volume.set', value: val });
    if (res && res.audio) this.state.audio = res.audio;
    return this.state.audio;
  }

  async toggleMute(muted) {
    const payload = { cmd: 'volume.mute' };
    if (typeof muted === 'boolean') payload.muted = muted;
    const res = await this.bridgeService.sendCommand(payload);
    if (res && res.audio) this.state.audio = res.audio;
    return this.state.audio;
  }

  async setAudioDevice(deviceId) {
    const res = await this.bridgeService.sendCommand({ cmd: 'audio.setDevice', deviceId });
    if (res && res.audio) {
      this.state.audio = res.audio;
      this.eventBus.publish(TOPICS.BRIDGE_STATE_CHANGED, { events: {} });
    }
    return this.state.audio;
  }

  async setBrightness(val) {
    this.state.brightness.value = val;
    const res = await this.bridgeService.sendCommand({ cmd: 'brightness.set', value: val });
    if (res && res.brightness) this.state.brightness = res.brightness;
    return this.state.brightness;
  }

  async setToggle(name, value) {
    const res = await this.bridgeService.sendCommand({ cmd: 'toggle.set', name, value }, 5500);
    if (res && res.toggles) {
      this.state.toggles = { ...this.state.toggles, ...res.toggles };
      this.eventBus.publish(TOPICS.BRIDGE_STATE_CHANGED, { events: {} });
    }
    return { ok: Boolean(res && res.ok), toggles: this.state.toggles };
  }

  async refreshMetrics() {
    const res = await this.bridgeService.sendCommand({ cmd: 'system.metrics', detail: Boolean(this.bridgeService.monitor) });
    if (res) {
      if (res.system) this.state.system = res.system;
      if (res.brightness) this.state.brightness = res.brightness;
      if (res.toggles) this.state.toggles = { ...this.state.toggles, ...res.toggles };
      if (res.audio) this.state.audio = res.audio;
    }
    return this.getState();
  }

  async runQuickAction(name) {
    const res = await this.bridgeService.sendCommand({ cmd: 'action', name });
    return Boolean(res && res.ok);
  }

  async restartBridge() {
    this.logger.info('system', 'Manual bridge restart requested');
    this.bridgeService.disposed = false;
    if (this.bridgeService.proc) {
      try { this.bridgeService.proc.kill(); } catch {}
    }
    this.bridgeService.start();
    return true;
  }

  copyText(text) {
    const bounded = String(text).slice(0, 100000);
    this.suppressClipboardOnce = true;
    this.lastClipboardText = bounded;
    this.clipboard.writeText(bounded);
    return true;
  }

  _startClipboardWatcher() {
    try {
      this.lastClipboardText = this.storeService.getSettings().clipboardCaptureEnabled===false?'':this.clipboard.readText() || '';
    } catch {
      this.lastClipboardText = '';
    }

    this.clipboardTimer = setInterval(() => {
      const settings = this.storeService.getSettings();
      if (settings.clipboardCaptureEnabled === false) return;

      let text = '';
      try {
        text = this.clipboard.readText() || '';
      } catch {
        return;
      }
      if (!text || text === this.lastClipboardText) return;
      this.lastClipboardText = text;
      if (this.suppressClipboardOnce) {
        this.suppressClipboardOnce = false;
        return;
      }
      // A key copied for the credential form must not enter plaintext clip history.
      if (!text.trim() || /\bsk-[A-Za-z0-9_-]{16,}/.test(text)) return;

      const data = this.storeService.getAll();
      const existingIdx = data.clipboard.findIndex((c) => c.text === text);
      let wasPinned = false;
      if (existingIdx !== -1) {
        wasPinned = Boolean(data.clipboard[existingIdx].pinned);
        data.clipboard.splice(existingIdx, 1);
      }

      data.clipboard.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text: text.slice(0, 6000),
        pinned: wasPinned,
        createdAt: Date.now(),
      });

      const pinned = data.clipboard.filter((c) => c.pinned);
      const unpinned = data.clipboard.filter((c) => !c.pinned).slice(0, 25);
      const nextClipboard = [...pinned, ...unpinned].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });

      this.storeService.setClipboard(nextClipboard);
      this.eventBus.publish(TOPICS.CLIPBOARD_UPDATED, nextClipboard);
    }, 900);
  }

  dispose() {
    if (this.clipboardTimer) {
      clearInterval(this.clipboardTimer);
      this.clipboardTimer = null;
    }
    while (this.unsubscribes.length) {
      const u = this.unsubscribes.pop();
      try { u(); } catch {}
    }
  }
}

module.exports = {
  WindowsSystemService,
};
