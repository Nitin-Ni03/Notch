const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { AppEventBus, TOPICS } = require('../src/main/eventBus');
const { registerIpcHandlers } = require('../src/main/ipcHandlers');
const { NotificationService } = require('../src/main/services/notificationService');

function setup(t, services = {}) {
  const eventBus = new AppEventBus();
  const handlers = new Map();
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: (key, fn) => handlers.set(key, fn),
    removeHandler: key => handlers.delete(key),
  });
  const sender = { mainFrame: {} };
  const event = { sender, senderFrame: sender.mainFrame };
  const sent = [];
  const windowManager = {
    mainWindow: { isDestroyed: () => false, webContents: sender },
    send: (...args) => sent.push(args),
    setIgnoreMouse: flag => sent.push(flag),
  };
  const dispose = registerIpcHandlers({
    ipcMain, eventBus, windowManager, ...services, notificationService: { getSnapshot: () => 'snapshot' },
  });
  t.after(dispose);
  return { eventBus, event, ipcMain, handlers, sent, dispose };
}

test('only the island main frame can invoke handlers or change click-through', t => {
  const { event, ipcMain, handlers, sent, dispose } = setup(t);
  const snapshot = handlers.get('notification:get-snapshot');
  assert.equal(snapshot(event), 'snapshot');
  for (const foreign of [{ ...event, senderFrame: {} }, { ...event, sender: {} }]) {
    assert.throws(() => snapshot(foreign), /Unauthorized/);
    ipcMain.emit('notch:ignore-mouse', foreign, true);
  }
  ipcMain.emit('notch:ignore-mouse', event, 'false');
  ipcMain.emit('notch:ignore-mouse', event, false);
  assert.deepEqual(sent, [false]);
  dispose();
  assert.equal(handlers.size, 0);
  assert.equal(ipcMain.eventNames().length, 0);
});

test('DND updates history without interrupting the island except for critical alerts', t => {
  const { eventBus, sent } = setup(t);
  let notifications = [];
  const service = new NotificationService({
    eventBus,
    storeService: {
      getSettings: () => ({}),
      getAll: () => ({ notifications }),
      setNotifications: items => { notifications = items; },
    },
    windowsSystemService: { getState: () => ({ toggles: { dnd: true } }) },
  });
  service.notify({ title: 'Routine' });
  service.notify({ title: 'Urgent', priority: 'critical' });
  assert.deepEqual(sent.map(([channel]) => channel),
    ['notification:update', 'notification:update', 'notification:incoming']);
  assert.equal(sent[2][1].title, 'Urgent');
  assert.equal(notifications.length, 2);
});

test('media transitions are emitted once and never mutate the service snapshot', t => {
  const media = Object.freeze({ title: 'Track', hasSession: true, isPlaying: true });
  const { eventBus, sent } = setup(t, {
    mediaService: { getState: () => media },
    windowsSystemService: { getState: () => ({}) },
  });
  eventBus.publish(TOPICS.BRIDGE_POLL, {});
  eventBus.publish(TOPICS.BRIDGE_POLL, {});
  assert.deepEqual(sent.map(([, payload]) => payload.events), [{ trackChanged: true }, {}]);
});

async function renderer(t) {
  const { useNotchStore: store } = await import('../src/renderer/src/store/useNotchStore.js');
  global.window = { notch: { setMascotTracking() {}, setIgnoreMouse() {}, setExpanded() {} } };
  t.after(() => {
    store.getState().disposeTimers();
    store.setState(store.getInitialState(), true);
    delete global.window;
  });
  return store;
}

test('failed initialization can retry and restores data before applying launch mode', async t => {
  const store = await renderer(t);
  window.notch.getInitialState = async () => { throw new Error('offline'); };
  await store.getState().initialize();
  assert.equal(store.getState().initializationFailed, true);
  for (const launchInBackground of [true, false]) {
    window.notch.getInitialState = async () => ({ launchInBackground, store: { notes: 'Retained' } });
    await store.getState().initialize();
    assert.equal(store.getState().notes, 'Retained');
    assert.equal(store.getState().initializationFailed, false);
    assert.equal(store.getState().surfaceMode, launchInBackground ? 'compact' : 'expanded');
  }
});

test('hover pauses alerts, dismissal restores media and hiding media respects preferences', async t => {
  const store = await renderer(t);
  const state = store.getState();
  store.setState({ live: { activities: [{ type: 'media', id: 'sys:media' }] } });
  state.onMouseEnterNotch();
  state.showTransientNotification({ silent: true });
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(state.getIslandSnapshot().islandState, 'notification');
  state.onMouseLeaveNotch();
  state.dismissTransientNotification();
  assert.equal(state.getIslandSnapshot().islandState, 'media');
  window.notch.saveSettings = async patch => ({ ...state.settings, ...patch });
  await state.updateSettings({ showMediaInPill: false });
  assert.equal(state.getIslandSnapshot().islandState, 'idle');
});

test('volume increase unmutes Windows and failed toggle restores the last state', async t => {
  const store = await renderer(t);
  const state = store.getState();
  store.setState({ bridge: { ...state.bridge, audio: { muted: true, volume: 0 } } });
  let muted = true;
  window.notch.toggleMute = value => { muted = value; };
  window.notch.setToggle = async () => { throw new Error('disconnected'); };
  state.setVolume(40);
  assert.equal(muted, false);
  await state.toggleSystemControl('wifi');
  assert.equal(store.getState().bridge.toggles.wifi, state.bridge.toggles.wifi);
  assert.equal(store.getState().toggleBusy.wifi, false);
});
