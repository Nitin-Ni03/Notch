const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { AppEventBus, TOPICS } = require('../src/main/eventBus');
const { AppLifecycle, parseLaunchFlags } = require('../src/main/lifecycle');
const { StoreService } = require('../src/storage/store');
const { SecureSettingsService } = require('../src/storage/secureSettings');
const { NotificationService } = require('../src/main/services/notificationService');
const { LauncherService } = require('../src/main/services/launcherService');
const { AiService } = require('../src/main/services/aiService');
const validator = require('../src/services/ipcValidator');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('AppEventBus delivers events and isolates throwing subscribers', () => {
  const bus = new AppEventBus();
  let received = 0;

  bus.subscribe(TOPICS.SETTINGS_UPDATED, () => {
    throw new Error('Faulty listener');
  });
  bus.subscribe(TOPICS.SETTINGS_UPDATED, (payload) => {
    received = payload.opacity;
  });

  bus.publish(TOPICS.SETTINGS_UPDATED, { opacity: 90 });
  assert.equal(received, 90);
  bus.dispose();
});

test('AppLifecycle parses background launch flags and configures Electron login startup safely', () => {
  assert.deepEqual(parseLaunchFlags(['electron.exe', '.']), { launchedInBackground: false });
  assert.deepEqual(parseLaunchFlags(['WinNotch.exe', '--autostart', '--background']), { launchedInBackground: true });

  const calls = [];
  const fakeApp = {
    isPackaged: true,
    setLoginItemSettings: (cfg) => calls.push(cfg),
    getLoginItemSettings: () => ({ openAtLogin: true }),
    requestSingleInstanceLock: () => true,
    on: () => {},
  };

  const dir = makeTempDir('win-notch-life-');
  try {
    const store = new StoreService({ filePath: path.join(dir, 'store.json') });
    const bus = new AppEventBus();
    const lifecycle = new AppLifecycle({
      app: fakeApp,
      globalShortcut: { register: () => true, unregisterAll: () => {} },
      storeService: store,
      eventBus: bus,
      logger: { info: () => {}, warn: () => {}, error: () => {}, dispose: () => {} },
    });

    const ok = lifecycle.applyStartupSetting(true);
    assert.equal(ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].openAtLogin, true);
    assert.deepEqual(calls[0].args, ['--autostart', '--background']);
    store.dispose();
    bus.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('NotificationService tracks read/unread, respects DND, and exposes Phase 3 adapter status', () => {
  const dir = makeTempDir('win-notch-notif-');
  try {
    const store = new StoreService({ filePath: path.join(dir, 'store.json') });
    const bus = new AppEventBus();
    let dnd = false;
    let toastsEmitted = 0;

    bus.subscribe(TOPICS.NOTIFICATION_TOAST, () => { toastsEmitted += 1; });

    const service = new NotificationService({
      storeService: store,
      eventBus: bus,
      NotificationApi: { isSupported: () => false },
      windowsSystemService: { getState: () => ({ toggles: { dnd } }) },
    });

    const n1 = service.notify({ title: 'Build finished', body: 'Ready', appName: 'WinNotch', priority: 'normal' });
    assert.ok(n1.id);
    assert.equal(toastsEmitted, 1);
    assert.equal(service.getSnapshot().unreadCount, 1);

    // DND suppresses normal toasts but allows critical alerts
    dnd = true;
    service.notify({ title: 'Low priority', body: 'Muted under DND', priority: 'normal' });
    assert.equal(toastsEmitted, 1);

    service.notify({ title: 'Battery critical', body: 'Plug in charger', priority: 'critical' });
    assert.equal(toastsEmitted, 2);

    service.markRead(n1.id, true);
    assert.equal(service.getSnapshot().unreadCount, 2);

    const afterAllRead = service.markAllRead();
    assert.equal(afterAllRead.unreadCount, 0);

    assert.equal(service.getWindowsListenerStatus().phase, 'prepared-for-phase-3');
    store.dispose();
    bus.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('LauncherService searches built-in items and enforces safe execution allowlists', async () => {
  const dir = makeTempDir('win-notch-launch-');
  try {
    const store = new StoreService({ filePath: path.join(dir, 'store.json') });
    const bus = new AppEventBus();
    const openedUrls = [];

    const launcher = new LauncherService({
      storeService: store,
      windowsSystemService: {
        getState: () => ({ toggles: { wifi: false } }),
        setToggle: async (name, val) => ({ ok: true, toggles: { [name]: val } }),
        runQuickAction: async () => true,
        copyText: () => true,
      },
      shellApi: {
        openPath: async () => '',
        openExternal: async (u) => openedUrls.push(u),
      },
      eventBus: bus,
    });
    launcher.lastIndexedAt = Date.now();

    const res = await launcher.search('wifi');
    assert.ok(res.some((item) => item.id === 'toggle:wifi'));

    const toggleExec = await launcher.execute({ kind: 'toggle', id: 'toggle:wifi' });
    assert.equal(toggleExec.ok, true);

    const urlBlocked = await launcher.execute({ kind: 'url', id: 'url:open', value: 'file:///C:/Windows/System32/cmd.exe' });
    assert.equal(urlBlocked.ok, false);

    const urlAllowed = await launcher.execute({ kind: 'url', id: 'url:open', value: 'https://github.com/Nitin-Ni03/Notch' });
    assert.equal(urlAllowed.ok, true);
    assert.equal(openedUrls[0], 'https://github.com/Nitin-Ni03/Notch');

    assert.equal(validator.validateLauncherExecute({ kind: 'shell', id: 'evil' }), null);
    store.dispose();
    bus.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AiService secures credentials via DPAPI and enforces Local-Only privacy guard', () => {
  const dir = makeTempDir('win-notch-ai-');
  try {
    const store = new StoreService({ filePath: path.join(dir, 'store.json') });
    const vault = new SecureSettingsService({
      filePath: path.join(dir, 'secrets.json'),
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s, 'utf8'),
        decryptString: (b) => b.toString('utf8'),
      },
    });
    const ai = new AiService({ storeService: store, secureSettings: vault });
    const setRes = ai.setCloudApiKey('sk-demo-9876543210');
    assert.equal(setRes.ok, true);

    const status = ai.getStatus();
    assert.equal(status.cloud.hasApiKey, true);
    assert.equal(status.cloud.maskedPreview, 'sk-••••3210');
    assert.ok(!JSON.stringify(status).includes('sk-demo-9876543210'));

    store.updateSettings({ aiProvider: 'cloud', localOnlyMode: true });
    const guarded = ai.preparePrompt({ prompt: 'Summarize notes' });
    assert.equal(guarded.code, 'LOCAL_ONLY_PRIVACY_GUARD');

    store.updateSettings({ localOnlyMode: false });
    const ready = ai.preparePrompt({ prompt: 'Summarize notes' });
    assert.equal(ready.code, 'AI_PROVIDER_INTERFACE_READY');
    store.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Dynamic Island State Engine handles competing notifications and preserves media/activity state', async () => {
  const engineUrl = pathToFileURL(path.resolve(__dirname, '..', 'src', 'renderer', 'src', 'engine', 'islandStateEngine.js')).href;
  const {
    ISLAND_STATES,
    SURFACE_MODES,
    EXPANDED_PANELS,
    resolveIslandState,
    resolveIslandGeometry,
    getSpringTransition,
  } = await import(engineUrl);

  const settings = {
    showMediaInPill: true,
    showLiveActivitiesInPill: true,
    borderRadius: 24,
    animSpeed: 'bouncy',
    reducedMotion: false,
  };
  const activeMedia = { hasSession: true, isPlaying: true, title: 'Midnight City' };

  // 1. Media playing -> Media compact state
  const mediaRes = resolveIslandState({
    surfaceMode: SURFACE_MODES.COMPACT,
    activePanel: EXPANDED_PANELS.CONTROLS,
    hovering: false,
    transientNotification: null,
    transientOsd: null,
    settings,
    media: activeMedia,
    featuredActivity: null,
    timerRunning: false,
  });
  assert.equal(mediaRes.islandState, ISLAND_STATES.MEDIA);
  assert.equal(mediaRes.underlyingState, ISLAND_STATES.MEDIA);

  // 2. Notification arrives while media plays -> Notification state, underlying Media preserved
  const notifRes = resolveIslandState({
    surfaceMode: SURFACE_MODES.COMPACT,
    activePanel: EXPANDED_PANELS.CONTROLS,
    hovering: false,
    transientNotification: { id: 'n1', title: 'Alert' },
    transientOsd: null,
    settings,
    media: activeMedia,
    featuredActivity: null,
    timerRunning: false,
  });
  assert.equal(notifRes.islandState, ISLAND_STATES.NOTIFICATION);
  assert.equal(notifRes.surfaceMode, SURFACE_MODES.TRANSIENT);
  assert.equal(notifRes.underlyingState, ISLAND_STATES.MEDIA);

  const notifGeom = resolveIslandGeometry({
    ...notifRes,
    activePanel: EXPANDED_PANELS.CONTROLS,
    transientNotification: { id: 'n1', title: 'Alert' },
    transientOsd: null,
    settings,
  });
  assert.equal(notifGeom.width, 404);
  assert.equal(notifGeom.height, 76);

  // 3. Quick Launcher morphing size & Pinned Expanded state
  const pinnedRes = resolveIslandState({
    surfaceMode: SURFACE_MODES.EXPANDED,
    activePanel: EXPANDED_PANELS.LAUNCHER,
    hovering: true,
    transientNotification: null,
    transientOsd: null,
    settings: { ...settings, pinned: true },
    media: activeMedia,
    featuredActivity: null,
    timerRunning: false,
  });
  assert.equal(pinnedRes.islandState, ISLAND_STATES.PINNED_EXPANDED);

  const launcherGeom = resolveIslandGeometry({
    ...pinnedRes,
    activePanel: EXPANDED_PANELS.LAUNCHER,
    settings,
  });
  assert.equal(launcherGeom.width, 630);

  // 4. Reduced motion disables bouncy spring physics
  assert.deepEqual(getSpringTransition('bouncy', true), { duration: 0.01 });
});
