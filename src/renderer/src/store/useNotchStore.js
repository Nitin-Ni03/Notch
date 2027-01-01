/* ============================================================================
 * Win-Notch 2.0 — Zustand Shared State Store
 *
 * Centralizes Windows hardware bridge state, persistent user data, notifications,
 * live activities, Dynamic Island state machine transitions, Mascot expressions,
 * and shared Web Audio chime synthesis.
 * ========================================================================== */

import { create } from 'zustand';
import {
  EXPANDED_PANELS,
  SURFACE_MODES,
  resolveIslandState,
  resolveIslandGeometry,
} from '../engine/islandStateEngine.js';

let sharedAudioCtx = null;

export function playNotchTone(preset = 'chime') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const ctx = sharedAudioCtx;
    const notes = preset === 'soft'
      ? [440, 554.37]
      : preset === 'alert'
        ? [587.33, 783.99, 987.77]
        : [523.25, 659.25, 783.99];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + idx * 0.12 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.12 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.12);
      osc.stop(ctx.currentTime + idx * 0.12 + 0.5);
    });
  } catch {}
}

let hoverOpenTimer = null;
let hoverCloseTimer = null;
let transientTimer = null;
let mascotTempTimer = null;
let timerInterval = null;
let notesSaveTimer = null;
let volDebounceTimer = null;
let brightDebounceTimer = null;

export const useNotchStore = create((set, get) => ({
  initialized: false,
  hasInitializedBridge: false,
  platform: 'win32',

  // Dynamic Island State Engine
  surfaceMode: SURFACE_MODES.COMPACT,
  activePanel: EXPANDED_PANELS.CONTROLS,
  settingsSection: 'appearance',
  hovering: false,
  focusedInput: false,
  draggingSlider: false,
  dragOverNotch: false,
  transientNotification: null,
  transientOsd: null,

  // Backend Data
  bridge: {
    audio: { available: false, volume: 50, muted: false, devices: [], activeDeviceId: '' },
    media: {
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
    },
    brightness: { available: false, value: 100 },
    toggles: {
      wifiAvailable: false,
      wifi: false,
      bluetoothAvailable: false,
      bluetooth: false,
      airplane: false,
      dnd: false,
      nightLight: false,
      windowsLightTheme: false,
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
  },
  mediaSyncedAt: Date.now(),
  lastLocalVolAt: 0,
  lastLocalBrightAt: 0,
  toggleBusy: {},

  // Persistent User Store
  tasks: [],
  notes: '',
  notesStatus: 'Saved',
  shelf: [],
  clipboard: [],
  notifications: {
    items: [],
    unreadCount: 0,
    totalCount: 0,
    windowsListener: { supportedPlatform: true, phase: 'prepared-for-phase-3', active: false, adapterReady: true },
  },
  live: {
    activities: [],
    featuredId: null,
    activeCount: 0,
    totalCount: 0,
  },
  settings: {
    hoverToExpand: true,
    alwaysOnTop: true,
    showClockInPill: true,
    showMediaInPill: true,
    showOsdToasts: true,
    launchAtStartup: false,
    startMinimized: true,
    accent: 'violet',
    accentHex: null,
    autoCollapseMs: 420,
    notchOffsetY: 0,
    pinned: false,
    opacity: 82,
    blurIntensity: 24,
    borderRadius: 24,
    animSpeed: 'bouncy',
    reducedMotion: false,
    idleBreathing: true,
    hoverGlow: true,
    waveformAnimation: true,
    themeMode: 'auto',
    showMascot: true,
    mascotTrackingFreq: 'balanced',
    mascotPreset: 'playful',
    mascotStyle: 'classic',
    mascotIdleDrift: true,
    showLiveActivitiesInPill: true,
    trackActiveAppActivity: true,
    downloadsWatcherEnabled: true,
    clipboardCaptureEnabled: true,
    notificationHistoryEnabled: true,
    localOnlyMode: true,
    launcherShortcut: 'Alt+Space',
    notificationSounds: true,
    notificationSoundPreset: 'chime',
    aiProvider: 'local',
    aiCloudBaseUrl: 'https://api.openai.com/v1',
    aiCloudModel: 'gpt-4o-mini',
    aiLocalBaseUrl: 'http://127.0.0.1:11434',
    aiLocalModel: 'llama3.2',
    displayId: null,
  },

  displays: [],
  startup: { isPackaged: false, openAtLogin: false, startMinimized: true, launchedInBackground: false },
  health: { bridgeReady: false, encryptionAvailable: false, logFile: '', schemaVersion: 2 },
  aiStatus: null,

  // Mascot ephemeral states
  mascot: {
    tempExpr: null, // 'happy' | 'thinking' | 'speaking' | 'error' | 'listening' | null
    cursorNear: false,
  },

  // Focus Timer / Stopwatch
  timer: {
    mode: 'countdown',
    running: false,
    totalSec: 25 * 60,
    remainingSec: 25 * 60,
    elapsedSec: 0,
    startedAt: 0,
    anchorSec: 0,
  },

  // Derived helpers
  getFeaturedActivity: () => {
    const { activities, featuredId } = get().live;
    if (!activities || !activities.length) return null;
    if (featuredId) {
      const f = activities.find((a) => a.id === featuredId);
      if (f) return f;
    }
    return activities.find(a => !['error', 'cancelled'].includes(a.status)) || null;
  },

  getIslandSnapshot: () => {
    const st = get();
    const featuredActivity = st.getFeaturedActivity();
    const resolved = resolveIslandState({
      surfaceMode: st.surfaceMode,
      activePanel: st.activePanel,
      hovering: st.hovering,
      transientNotification: st.transientNotification,
      transientOsd: st.transientOsd,
      settings: st.settings,
      media: st.bridge.media,
      featuredActivity,
      timerRunning: st.timer.running,
    });
    const geometry = resolveIslandGeometry({
      ...resolved,
      activePanel: st.activePanel,
      transientNotification: st.transientNotification,
      transientOsd: st.transientOsd,
      settings: st.settings,
    });
    return { ...resolved, geometry, featuredActivity };
  },

  // Initialization
  initialize: async () => {
    if (!window.notch) return;
    let initial;
    try {
      initial = await window.notch.getInitialState();
    } catch {
      set({ initializationFailed: true });
      return;
    }
    if (initial) {
      set((state) => ({
        initialized: true,
        initializationFailed: false,
        platform: initial.platform || 'win32',
        bridge: initial.bridge || state.bridge,
        live: initial.activities || state.live,
        notifications: initial.notifications || state.notifications,
        displays: initial.displays || [],
        startup: initial.startup || state.startup,
        health: initial.health || state.health,
        aiStatus: initial.aiStatus || null,
        tasks: initial.store?.tasks || [],
        notes: initial.store?.notes || '',
        shelf: initial.store?.shelf || [],
        clipboard: initial.store?.clipboard || [],
        settings: { ...state.settings, ...(initial.store?.settings || {}) },
        // Login always stays compact. Manual launches honor Start Minimized.
        surfaceMode: initial.launchInBackground ? SURFACE_MODES.COMPACT : SURFACE_MODES.EXPANDED,
      }));
    }
    window.notch.setExpanded(get().surfaceMode === SURFACE_MODES.EXPANDED);
    const { settings } = get();
    window.notch.setMascotTracking(Boolean(settings.showMascot && settings.mascotTrackingFreq !== 'off'));
  },

  // Island Navigation & State Transitions
  expandIsland: (panelName, happy = true) => {
    clearTimeout(hoverOpenTimer);
    clearTimeout(hoverCloseTimer);
    clearTimeout(transientTimer);
    const nextPanel = panelName || get().activePanel || EXPANDED_PANELS.CONTROLS;
    set({
      surfaceMode: SURFACE_MODES.EXPANDED,
      activePanel: nextPanel,
      transientNotification: null,
      transientOsd: null,
    });
    window.notch?.setExpanded(true, nextPanel === EXPANDED_PANELS.SYSTEM);
    if (happy) get().triggerMascot('happy', 760);

    if (nextPanel === EXPANDED_PANELS.SYSTEM || nextPanel === EXPANDED_PANELS.CONTROLS) {
      window.notch?.refreshMetrics().then((b) => {
        if (b) set({ bridge: b });
      });
    }
  },

  collapseIsland: () => {
    clearTimeout(hoverOpenTimer);
    clearTimeout(hoverCloseTimer);
    set({ surfaceMode: SURFACE_MODES.COMPACT });
    window.notch?.setExpanded(false);
    window.notch?.setFocusable(false);
  },

  setActivePanel: (panelName) => {
    set({ activePanel: panelName });
    window.notch?.setExpanded(get().surfaceMode === SURFACE_MODES.EXPANDED, panelName === EXPANDED_PANELS.SYSTEM);
    if (panelName === EXPANDED_PANELS.SYSTEM || panelName === EXPANDED_PANELS.CONTROLS) {
      window.notch?.refreshMetrics().then((b) => {
        if (b) set({ bridge: b });
      });
    }
    if (panelName === EXPANDED_PANELS.SETTINGS) {
      window.notch?.getHealth().then((h) => {
        if (h) {
          set({
            health: h,
            displays: h.displays || get().displays,
            startup: h.startup || get().startup,
          });
        }
      });
    }
    if (panelName === EXPANDED_PANELS.AI) {
      window.notch?.getAiStatus().then((s) => {
        if (s) set({ aiStatus: s });
      });
    }
  },

  setSettingsSection: (section) => set({ settingsSection: section }),

  onMouseEnterNotch: () => {
    clearTimeout(hoverCloseTimer);
    set({ hovering: true });
    window.notch?.setIgnoreMouse(false);

    const { settings, surfaceMode, transientNotification } = get();
    if (transientNotification) {
      // Pause dismissal while user inspects incoming notification
      clearTimeout(transientTimer);
      return;
    }

    if (settings.hoverToExpand && surfaceMode !== SURFACE_MODES.EXPANDED) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = setTimeout(() => {
        const cur = get();
        if (cur.hovering && cur.surfaceMode !== SURFACE_MODES.EXPANDED) {
          cur.expandIsland(null, false);
        }
      }, 125);
    }
  },

  onMouseLeaveNotch: () => {
    clearTimeout(hoverOpenTimer);
    set({ hovering: false });
    const { draggingSlider, transientNotification } = get();
    if (!draggingSlider) {
      window.notch?.setIgnoreMouse(true);
    }
    if (transientNotification) {
      clearTimeout(transientTimer);
      transientTimer = setTimeout(() => {
        set({ transientNotification: null });
      }, 2200);
    }
    get().scheduleAutoCollapse();
  },

  scheduleAutoCollapse: () => {
    clearTimeout(hoverCloseTimer);
    const { surfaceMode, settings, focusedInput, draggingSlider } = get();
    if (surfaceMode !== SURFACE_MODES.EXPANDED) return;
    if (get().assistantBusy || settings.pinned || focusedInput || draggingSlider) return;

    hoverCloseTimer = setTimeout(() => {
      const cur = get();
      if (!cur.assistantBusy && !cur.hovering && !cur.settings.pinned && !cur.focusedInput && !cur.draggingSlider && cur.surfaceMode === SURFACE_MODES.EXPANDED) {
        cur.collapseIsland();
      }
    }, Math.max(150, Number(settings.autoCollapseMs) || 420));
  },

  setFocusedInput: (focused) => {
    set({ focusedInput: Boolean(focused) });
    window.notch?.setFocusable(Boolean(focused));
    if (!focused && !get().hovering) {
      get().scheduleAutoCollapse();
    }
  },

  setDraggingSlider: (dragging) => {
    set({ draggingSlider: Boolean(dragging) });
    if (!dragging && !get().hovering) {
      window.notch?.setIgnoreMouse(true);
      get().scheduleAutoCollapse();
    }
  },

  setDragOverNotch: (flag) => set({ dragOverNotch: Boolean(flag) }),

  showTransientNotification: (record, durationMs = 4600) => {
    const { surfaceMode, hovering, settings } = get();
    if (surfaceMode === SURFACE_MODES.EXPANDED) return;
    clearTimeout(hoverOpenTimer);
    set({ transientNotification: record, transientOsd: null });
    if (!record.silent && settings.notificationSounds && !get().bridge.toggles.dnd) {
      playNotchTone(settings.notificationSoundPreset || 'chime');
    }
    clearTimeout(transientTimer);
    if (!hovering) {
      transientTimer = setTimeout(() => {
        set({ transientNotification: null });
      }, durationMs);
    }
  },

  dismissTransientNotification: () => {
    clearTimeout(transientTimer);
    set({ transientNotification: null });
  },

  showTransientOsd: (osd, durationMs = 1750) => {
    const { settings, surfaceMode, transientNotification } = get();
    if (!settings.showOsdToasts || surfaceMode === SURFACE_MODES.EXPANDED || transientNotification) return;
    set({ transientOsd: osd });
    clearTimeout(transientTimer);
    transientTimer = setTimeout(() => {
      set({ transientOsd: null });
    }, durationMs);
  },

  // Mascot control
  triggerMascot: (expr, duration = 760) => {
    clearTimeout(mascotTempTimer);
    set((s) => ({ mascot: { ...s.mascot, tempExpr: expr } }));
    if (duration > 0) {
      mascotTempTimer = setTimeout(() => {
        set((s) => ({ mascot: { ...s.mascot, tempExpr: null } }));
      }, duration);
    }
  },

  setCursorNear: (near) => {
    if (get().mascot.cursorNear === Boolean(near)) return;
    set((s) => ({ mascot: { ...s.mascot, cursorNear: Boolean(near) } }));
  },

  // Bridge ingestion
  ingestBridgeState: ({ state: nextBridge, events }) => {
    const prev = get();
    set({
      bridge: nextBridge,
      mediaSyncedAt: Date.now(),
      hasInitializedBridge: true,
    });

    if (!prev.hasInitializedBridge || !events) return;

    if (events.volumeChanged && Date.now() - prev.lastLocalVolAt > 1200) {
      get().showTransientOsd({
        kind: nextBridge.audio.muted ? 'muted' : 'volume',
        label: nextBridge.audio.muted ? 'Audio Muted' : 'Volume',
        valueText: nextBridge.audio.muted ? 'OFF' : `${nextBridge.audio.volume}%`,
        percent: nextBridge.audio.muted ? 0 : nextBridge.audio.volume,
      });
      if (nextBridge.audio.volume >= 100 && !nextBridge.audio.muted) {
        get().triggerMascot('happy', 1000);
      }
    } else if (events.brightnessChanged && Date.now() - prev.lastLocalBrightAt > 1200) {
      get().showTransientOsd({
        kind: 'brightness',
        label: 'Brightness',
        valueText: `${nextBridge.brightness.value}%`,
        percent: nextBridge.brightness.value,
      });
    } else if (events.trackChanged && nextBridge.media.title) {
      get().showTransientOsd({
        kind: 'media',
        label: nextBridge.media.title,
        valueText: nextBridge.media.artist || nextBridge.media.appName || 'Now Playing',
      }, 2400);
    }
  },

  // Hardware Control Actions
  setVolume: (val) => {
    const wasMuted = get().bridge.audio.muted;
    const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    set((s) => ({
      lastLocalVolAt: Date.now(),
      bridge: {
        ...s.bridge,
        audio: { ...s.bridge.audio, volume: clamped, muted: clamped > 0 ? false : s.bridge.audio.muted },
      },
    }));
    if (wasMuted && clamped > 0) {
      window.notch?.toggleMute(false);
    }
    clearTimeout(volDebounceTimer);
    volDebounceTimer = setTimeout(() => window.notch?.setVolume(clamped), 35);
  },

  toggleMute: async () => {
    const audio = await window.notch?.toggleMute();
    if (audio) set((s) => ({ bridge: { ...s.bridge, audio } }));
  },

  setAudioDevice: async (deviceId) => {
    const audio = await window.notch?.setAudioDevice(deviceId);
    if (audio) {
      set((s) => ({ bridge: { ...s.bridge, audio } }));
      get().triggerMascot('happy', 620);
    }
  },

  setBrightness: (val) => {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
    set((s) => ({
      lastLocalBrightAt: Date.now(),
      bridge: { ...s.bridge, brightness: { ...s.bridge.brightness, value: clamped } },
    }));
    clearTimeout(brightDebounceTimer);
    brightDebounceTimer = setTimeout(() => window.notch?.setBrightness(clamped), 65);
  },

  toggleSystemControl: async (name) => {
    if (get().toggleBusy[name]) return;
    const nextVal = !Boolean(get().bridge.toggles[name]);
    set((s) => ({
      toggleBusy: { ...s.toggleBusy, [name]: true },
      bridge: { ...s.bridge, toggles: { ...s.bridge.toggles, [name]: nextVal } },
    }));
    let res;
    try {
      res = await window.notch?.setToggle(name, nextVal);
    } catch {
      // Restore the last confirmed state if the Windows bridge disconnects.
      res = null;
    }
    set((s) => ({
      toggleBusy: { ...s.toggleBusy, [name]: false },
      bridge: {
        ...s.bridge,
        toggles: res?.toggles ? { ...s.bridge.toggles, ...res.toggles } : { ...s.bridge.toggles, [name]: !nextVal },
      },
    }));
    if (!res?.ok) {
      get().triggerMascot('error', 900);
    } else if (name === 'dnd' && !nextVal) {
      get().triggerMascot('happy', 650);
    }
  },

  mediaAction: async (action, value) => {
    const media = await window.notch?.mediaAction(action, value);
    if (media) {
      set((s) => ({ bridge: { ...s.bridge, media }, mediaSyncedAt: Date.now() }));
    }
  },

  // Settings persistence
  updateSettings: async (patch) => {
    set((s) => ({ settings: { ...s.settings, ...patch } }));
    const next = get().settings;
    window.notch?.setMascotTracking(Boolean(next.showMascot && next.mascotTrackingFreq !== 'off'));
    const saved = await window.notch?.saveSettings(patch);
    if (saved) {
      set({ settings: saved });
    }
    if ('launchAtStartup' in patch || 'launcherShortcut' in patch) {
      const h = await window.notch?.getHealth();
      if (h?.startup) set({ startup: h.startup });
    }
  },

  // Tasks
  addTask: (text, highPriority = false) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const next = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text: clean,
        done: false,
        priority: highPriority ? 'high' : 'normal',
        createdAt: Date.now(),
      },
      ...get().tasks,
    ];
    set({ tasks: next });
    window.notch?.saveTasks(next);
  },

  toggleTask: (id) => {
    const next = get().tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    set({ tasks: next });
    window.notch?.saveTasks(next);
    get().triggerMascot(next.some(t=>t.id===id&&t.done)?'celebrating':'relaxed',1000);
  },

  deleteTask: (id) => {
    const next = get().tasks.filter((t) => t.id !== id);
    set({ tasks: next });
    window.notch?.saveTasks(next);
  },

  clearDoneTasks: () => {
    const next = get().tasks.filter((t) => !t.done);
    set({ tasks: next });
    window.notch?.saveTasks(next);
  },

  // Notes
  setNotesText: (text) => {
    set({ notes: text, notesStatus: 'Saving...' });
    clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(async () => {
      await window.notch?.saveNotes(text);
      set({ notesStatus: 'Saved' });
    }, 320);
  },

  clearNotes: async () => {
    clearTimeout(notesSaveTimer);
    set({ notes: '', notesStatus: 'Saved' });
    await window.notch?.saveNotes('');
  },

  // Shelf
  addShelfItems: (items) => {
    if (!Array.isArray(items) || !items.length) return;
    const cur = get().shelf;
    const dedup = items.filter((it) => !cur.some((c) => c.path === it.path));
    if (!dedup.length) return;
    const next = [...dedup, ...cur].slice(0, 30);
    set({ shelf: next });
    window.notch?.saveShelf(next);
  },

  removeShelfItem: (id) => {
    const next = get().shelf.filter((s) => s.id !== id);
    set({ shelf: next });
    window.notch?.saveShelf(next);
  },

  clearShelf: () => {
    set({ shelf: [] });
    window.notch?.saveShelf([]);
  },

  // Clipboard
  copyClip: async (text) => {
    await window.notch?.copyText(text);
  },

  togglePinClip: async (id) => {
    const next = await window.notch?.pinClip(id);
    if (next) set({ clipboard: next });
  },

  deleteClip: async (id) => {
    const next = await window.notch?.deleteClip(id);
    if (next) set({ clipboard: next });
  },

  clearUnpinnedClips: async () => {
    const next = await window.notch?.clearClips();
    if (next) set({ clipboard: next });
  },

  // Notifications
  setNotificationsSnapshot: (snapshot) => {
    if (snapshot) set({ notifications: snapshot });
  },

  // Focus Timer / Stopwatch
  _syncTimerToActivity: () => {
    const t = get().timer;
    const secs = t.mode === 'countdown' ? t.remainingSec : t.elapsedSec;
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    const visible =
      t.running ||
      (t.mode === 'countdown' && t.remainingSec !== t.totalSec && t.remainingSec > 0) ||
      (t.mode === 'stopwatch' && t.elapsedSec > 0);
    window.notch?.syncTimerActivity({
      visible,
      mode: t.mode,
      running: t.running,
      totalSec: t.totalSec,
      remainingSec: t.remainingSec,
      elapsedSec: t.elapsedSec,
      displayText: `${mm}:${ss}`,
    });
  },

  startTimer: () => {
    const t = get().timer;
    const nextRemaining = t.mode === 'countdown' && t.remainingSec <= 0 ? t.totalSec : t.remainingSec;
    const anchorSec = t.mode === 'countdown' ? nextRemaining : t.elapsedSec;
    set({
      timer: {
        ...t,
        running: true,
        remainingSec: nextRemaining,
        startedAt: Date.now(),
        anchorSec,
      },
    });
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      const cur = get().timer;
      const delta = Math.max(0, Math.floor((Date.now() - cur.startedAt) / 1000));
      if (cur.mode === 'countdown') {
        const rem = Math.max(0, cur.anchorSec - delta);
        if (rem === cur.remainingSec) return;
        set({ timer: { ...cur, remainingSec: rem } });
        get()._syncTimerToActivity();
        if (rem === 0) {
          get().stopTimer();
          playNotchTone('chime');
          get().triggerMascot('happy', 1800);
          window.notch?.notify('WinNotch Focus Complete', 'Your focus timer just finished!');
        }
      } else {
        const el = cur.anchorSec + delta;
        if (el === cur.elapsedSec) return;
        set({ timer: { ...cur, elapsedSec: el } });
        get()._syncTimerToActivity();
      }
    }, 250);
    get()._syncTimerToActivity();
  },

  stopTimer: () => {
    clearInterval(timerInterval);
    timerInterval = null;
    set((s) => ({ timer: { ...s.timer, running: false } }));
    get()._syncTimerToActivity();
  },

  resetTimer: () => {
    clearInterval(timerInterval);
    timerInterval = null;
    set((s) => ({
      timer: {
        ...s.timer,
        running: false,
        remainingSec: s.timer.totalSec,
        elapsedSec: 0,
      },
    }));
    get()._syncTimerToActivity();
  },

  setTimerMode: (mode) => {
    clearInterval(timerInterval);
    timerInterval = null;
    set((s) => ({
      timer: {
        ...s.timer,
        mode,
        running: false,
      },
    }));
    get()._syncTimerToActivity();
  },

  setTimerMinutes: (mins) => {
    const clamped = Math.max(1, Math.min(240, Number(mins) || 25));
    clearInterval(timerInterval);
    timerInterval = null;
    set((s) => ({
      timer: {
        ...s.timer,
        mode: 'countdown',
        running: false,
        totalSec: clamped * 60,
        remainingSec: clamped * 60,
      },
    }));
    get()._syncTimerToActivity();
  },

  addTimerMinute: () => {
    set((s) => ({
      timer: {
        ...s.timer,
        totalSec: s.timer.totalSec + 60,
        remainingSec: s.timer.remainingSec + 60,
        anchorSec: s.timer.running ? s.timer.anchorSec + 60 : s.timer.anchorSec,
      },
    }));
    get()._syncTimerToActivity();
  },

  disposeTimers: () => {
    clearTimeout(hoverOpenTimer);
    clearTimeout(hoverCloseTimer);
    clearTimeout(transientTimer);
    clearTimeout(mascotTempTimer);
    clearTimeout(notesSaveTimer);
    clearTimeout(volDebounceTimer);
    clearTimeout(brightDebounceTimer);
    clearInterval(timerInterval);
    if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
      try { sharedAudioCtx.close(); } catch {}
    }
  },
}));
