/* ============================================================================
 * Win-Notch 2.0 — Centralized & Validated IPC Handlers
 *
 * Registers every main <-> renderer channel, validates inputs via ipcValidator,
 * delegates to modular services, and relays eventBus broadcasts cleanly.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const validator = require('../services/ipcValidator');
const { TOPICS } = require('./eventBus');

function registerIpcHandlers({
  ipcMain: transport, desktop, dictation,
  dialog,
  shell,
  app,
  windowManager,
  storeService,
  secureSettings,
  bridgeService,
  windowsSystemService,
  mediaService,
  activityService,
  notificationService,
  launcherService,
  aiService,
  lifecycle,
  eventBus,
  logger,
}) {
  const unsubscribers = [];

  // Only the island top frame owns the preload capabilities.
  function trusted(event) {
    const win = windowManager.mainWindow;
    return win && !win.isDestroyed() && event.sender === win.webContents &&
      event.senderFrame && event.senderFrame === win.webContents.mainFrame;
  }
  const ipcMain = {
    handle(channel, callback) {
      transport.handle(channel, (event, ...args) => {
        if (!trusted(event)) throw new Error('Unauthorized IPC sender');
        return callback(event, ...args);
      });
      unsubscribers.push(() => transport.removeHandler(channel));
    },
    on(channel, callback) {
      const listener = (event, ...args) => {
        if (trusted(event)) callback(event, ...args);
      };
      transport.on(channel, listener);
      unsubscribers.push(() => transport.removeListener(channel, listener));
    },
  };

  const spotify=require('./services/spotify')(secureSettings,shell);
  ipcMain.handle('spotify:command',(_,action,value)=>spotify(action,value));
  ipcMain.handle('studio:accent',async()=>{
    const {nativeImage,systemPreferences}=require('electron');
    try{
      const file=path.join(app.getPath('appData'),'Microsoft','Windows','Themes','TranscodedWallpaper');
      if((await fs.promises.stat(file)).size<16000000){
        const image=nativeImage.createFromBuffer(await fs.promises.readFile(file));
        if(!image.isEmpty()){
          const [b,g,r]=image.resize({width:1,height:1,quality:'best'}).toBitmap();
          return '#'+[r,g,b].map(v=>Math.round(105+v*.58).toString(16)).join('');
        }
      }
    }catch{}
    return '#'+systemPreferences.getAccentColor().slice(0,6);
  });
  ipcMain.handle('studio:system',(_,page)=>{
    if(['apps-volume','powersleep','privacy-microphone','privacy-webcam','camera'].includes(page)){
      return shell.openExternal('ms-settings:'+page);
    }
  });

  // Helper building full bridge snapshot for renderer compatibility
  const buildBridgePayload = () => {
    const sys = windowsSystemService.getState();
    return {
      audio: sys.audio,
      media: mediaService.getState(),
      brightness: sys.brightness,
      toggles: sys.toggles,
      system: {...sys.system,idleSeconds:require('electron').powerMonitor?.getSystemIdleTime?.()},
      activeApp: sys.activeApp,
    };
  };

  let lastTitle;
  let lastPlaying;
  // Relay central eventBus events to renderer
  unsubscribers.push(
    eventBus.subscribe(TOPICS.BRIDGE_POLL, ({ systemEvents,raw }) => {
      windowManager.setFullscreenHidden?.(raw?.fullscreen===true&&storeService.getSettings().hideFullscreen!==false);
      const m = mediaService.getState();
      const events = { ...(systemEvents || {}) };
      if (lastTitle !== m.title && m.hasSession && m.title) {
        events.trackChanged = true;
      }
      if (lastPlaying !== undefined && lastPlaying !== m.isPlaying) {
        events.playStateChanged = true;
      }
      lastTitle = m.title;
      lastPlaying = m.isPlaying;
      windowManager.send('bridge:state', { state: buildBridgePayload(), events });
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.BRIDGE_STATE_CHANGED, ({ events } = {}) => {
      windowManager.send('bridge:state', { state: buildBridgePayload(), events: events || {} });
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.ACTIVITY_UPDATED, (snapshot) => {
      windowManager.send('activity:update', snapshot);
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.CLIPBOARD_UPDATED, (items) => {
      windowManager.send('clipboard:update', items);
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.NOTIFICATION_ADDED, ({ snapshot }) => {
      windowManager.send('notification:update', snapshot);
    }),
    eventBus.subscribe(TOPICS.NOTIFICATION_TOAST, (record) => {
      windowManager.send('notification:incoming', record);
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.NOTIFICATION_UPDATED, (snapshot) => {
      windowManager.send('notification:update', snapshot);
    })
  );

  unsubscribers.push(
    eventBus.subscribe(TOPICS.ISLAND_COMMAND, (cmd) => {
      windowManager.send('notch:command', cmd);
    })
  );

  // ---------------- Window & App Controls ----------------
  ipcMain.on('notch:ignore-mouse', (_, ignore) => typeof ignore === 'boolean' && windowManager.setIgnoreMouse(Boolean(ignore)));
  ipcMain.on('notch:set-focusable', (_, focusable) => typeof focusable === 'boolean' && windowManager.setFocusable(Boolean(focusable)));
  ipcMain.on('notch:set-expanded', (_, expanded, monitor) => {
    if (typeof expanded === 'boolean') bridgeService.setExpanded(expanded, monitor === true);
  });
  ipcMain.on('notch:mascot-tracking', (_, enabled) => typeof enabled === 'boolean' && windowManager.setMascotTracking(Boolean(enabled)));
  ipcMain.on('notch:recenter', () => windowManager.recenter());
  ipcMain.on('notch:quit', () => lifecycle.quit());

  ipcMain.handle('notch:get-initial-state', () => ({
    bridge: buildBridgePayload(),
    store: storeService.getRendererStore(),
    activities: activityService.getSnapshot(),
    notifications: notificationService.getSnapshot(),
    displays: windowManager.getDisplays(),
    startup: lifecycle.getStartupStatus(),
    aiStatus: aiService.getStatus(),
    health: {
      bridgeReady: bridgeService.ready,
      encryptionAvailable: secureSettings.isEncryptionAvailable(),
      logFile: logger.filePath,
      schemaVersion: storeService.getAll().schemaVersion,
    },
    launchInBackground: lifecycle.launchedInBackground || storeService.getSettings().startMinimized !== false,
    platform: process.platform,
  }));

  ipcMain.handle('notch:get-health', () => ({
    bridgeReady: bridgeService.ready,
    encryptionAvailable: secureSettings.isEncryptionAvailable(),
    logFile: logger.filePath,
    schemaVersion: storeService.getAll().schemaVersion,
    displays: windowManager.getDisplays(),
    startup: lifecycle.getStartupStatus(),
  }));

  ipcMain.handle('notch:open-logs-folder', async () => {
    if (!logger.logDir) return false;
    try {
      await fs.promises.mkdir(logger.logDir, { recursive: true });
      const err = await shell.openPath(logger.logDir);
      return !err;
    } catch {
      return false;
    }
  });

  // ---------------- Windows System & Media Controls ----------------
  ipcMain.handle('bridge:set-volume', (_, value) => {
    const val = validator.clampInt(value, 0, 100, windowsSystemService.getState().audio.volume);
    return windowsSystemService.setVolume(val);
  });

  ipcMain.handle('bridge:toggle-mute', (_, muted) => {
    return windowsSystemService.toggleMute(typeof muted === 'boolean' ? muted : undefined);
  });

  ipcMain.handle('bridge:set-audio-device', (_, deviceId) => {
    const safeId = validator.validateAudioDeviceId(deviceId);
    if (!safeId) return windowsSystemService.getState().audio;
    return windowsSystemService.setAudioDevice(safeId);
  });

  ipcMain.handle('bridge:set-brightness', (_, value) => {
    const val = validator.clampInt(value, 0, 100, windowsSystemService.getState().brightness.value);
    return windowsSystemService.setBrightness(val);
  });

  ipcMain.handle('bridge:set-toggle', (_, payload) => {
    const valid = validator.validateToggleInput(payload);
    if (!valid) return { ok: false, toggles: windowsSystemService.getState().toggles };
    return windowsSystemService.setToggle(valid.name, valid.value);
  });

  ipcMain.handle('bridge:media-action', (_, payload) => {
    if (payload?.action === 'select' && typeof payload.value === 'string' &&
        (!payload.value || mediaService.getState().sources?.includes(payload.value))) {
      return mediaService.performAction('select', payload.value);
    }
    const valid = validator.validateMediaAction(payload);
    if (!valid) return mediaService.getState();
    return mediaService.performAction(valid.action, valid.value);
  });

  ipcMain.handle('bridge:refresh-metrics', async () => {
    await windowsSystemService.refreshMetrics();
    return buildBridgePayload();
  });

  ipcMain.handle('bridge:quick-action', (_, name) => {
    const validName = validator.validateQuickAction(name);
    if (!validName) {
      logger.warn('ipc', `Rejected invalid quick-action: ${String(name)}`);
      return false;
    }
    return windowsSystemService.runQuickAction(validName);
  });

  ipcMain.handle('bridge:restart', () => windowsSystemService.restartBridge());

  // ---------------- Persistent Store ----------------
  ipcMain.handle('store:save-tasks', (_, tasks) => {
    const clean = validator.validateTasks(tasks);
    if (!clean) return false;
    storeService.setTasks(clean);
    return true;
  });

  ipcMain.handle('store:save-notes', (_, notes) => {
    const clean = validator.validateNotes(notes);
    if (clean === null) return false;
    storeService.setNotes(clean);
    return true;
  });

  ipcMain.handle('store:save-shelf', (_, shelf) => {
    const clean = validator.validateShelf(shelf);
    if (!clean) return false;
    storeService.setShelf(clean);
    return true;
  });

  ipcMain.handle('store:save-settings', (_, nextSettings) => {
    const clean = validator.validateSettingsPatch(nextSettings);
    if (!clean) return storeService.getSettings();

    const updated = storeService.updateSettings(clean);
    if ('aiHistory' in clean) aiService.remember();
    if (clean.aiVoice === false) dictation.stop();
    if (clean.localOnlyMode || clean.aiTools === false) aiService.cancel();
    if ('launchAtStartup' in clean) {
      lifecycle.applyStartupSetting(updated.launchAtStartup);
    }
    if ('launcherShortcut' in clean) {
      lifecycle.registerShortcuts();
    }
    eventBus.publish(TOPICS.SETTINGS_UPDATED, updated);
    return updated;
  });

  // ---------------- Clipboard ----------------
  ipcMain.handle('clipboard:copy', (_, text) => {
    if (typeof text !== 'string') return false;
    return windowsSystemService.copyText(text);
  });

  ipcMain.handle('clipboard:delete', (_, id) => {
    const safeId = validator.validateSafeId(id);
    const data = storeService.getAll();
    if (!safeId) return data.clipboard;
    const next = data.clipboard.filter((c) => c.id !== safeId);
    storeService.setClipboard(next);
    return next;
  });

  ipcMain.handle('clipboard:pin', (_, id) => {
    const safeId = validator.validateSafeId(id);
    const data = storeService.getAll();
    if (!safeId) return data.clipboard;
    const next = data.clipboard
      .map((c) => (c.id === safeId ? { ...c, pinned: !c.pinned } : c))
      .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.createdAt - a.createdAt));
    storeService.setClipboard(next);
    return next;
  });

  ipcMain.handle('clipboard:clear', () => {
    const data = storeService.getAll();
    const next = data.clipboard.filter((c) => c.pinned);
    storeService.setClipboard(next);
    return next;
  });

  function onShelf(file) {
    return file && storeService.getAll().shelf.some(item=>validator.validateFilePath(item?.path)===file);
  }
  // ---------------- File Shelf & Transfers ----------------
  ipcMain.handle('shell:open-path', async (_, filePath) => {
    const safePath = validator.validateFilePath(filePath);
    if (!onShelf(safePath) || !fs.existsSync(safePath)) return false;
    const decision=await dialog.showMessageBox(windowManager.mainWindow,{
      type:'question',buttons:['Cancel','Open'],defaultId:0,cancelId:0,
      message:'Open this shelf item with Windows?',detail:safePath
    });
    if(decision.response!==1) return false;
    const err = await shell.openPath(safePath);
    return !err;
  });

  ipcMain.handle('shell:reveal-path', (_, filePath) => {
    const safePath = validator.validateFilePath(filePath);
    if (!safePath || (!onShelf(safePath) && !activityService.getSnapshot().activities.some(a=>a.filePath===safePath)) || !fs.existsSync(safePath)) return false;
    shell.showItemInFolder(safePath);
    return true;
  });

  ipcMain.handle('shell:pick-files', async () => {
    const win = windowManager.mainWindow;
    if (!win || win.isDestroyed()) return [];
    const res = await dialog.showOpenDialog(win, {
      title: 'Add files to WinNotch Shelf',
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || !res.filePaths) return [];
    return res.filePaths.map((p) => {
      let size = 0;
      try { size = fs.statSync(p).size; } catch {}
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: path.basename(p),
        path: p,
        size,
        addedAt: Date.now(),
      };
    });
  });

  ipcMain.handle('shell:transfer-file', async (_, payload) => {
    const win = windowManager.mainWindow;
    if (!win || win.isDestroyed() || !payload || typeof payload !== 'object') return { ok: false };
    const safeSrc = validator.validateFilePath(payload.srcPath);
    if (!onShelf(safeSrc)) return { ok: false, error: 'Invalid source file path.' };
    const mode = validator.validateTransferMode(payload.mode);
    const dirRes = await dialog.showOpenDialog(win, {
      message:safeSrc,
      title: mode === 'move' ? 'Choose destination folder to MOVE file' : 'Choose destination folder to COPY file',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (dirRes.canceled || !dirRes.filePaths?.[0]) return { ok: false, canceled: true };
    return activityService.transferFile(safeSrc, dirRes.filePaths[0], mode);
  });

  // ---------------- Live Activities ----------------
  ipcMain.handle('activity:get-snapshot', () => activityService.getSnapshot());
  ipcMain.handle('activity:register', (_, payload) => {
    const clean = validator.validateActivityPayload(payload);
    return clean ? activityService.register(clean) : null;
  });
  ipcMain.handle('activity:update', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    const cleanPatch = validator.validateActivityPayload(payload.patch);
    return safeId && cleanPatch ? activityService.update(safeId, cleanPatch) : null;
  });
  ipcMain.handle('activity:complete', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    if (!safeId) return null;
    const opts = payload.opts && typeof payload.opts === 'object' ? payload.opts : {};
    return activityService.complete(safeId, opts);
  });
  ipcMain.handle('activity:dismiss', (_, id) => {
    const safeId = validator.validateSafeId(id, 100);
    return safeId ? activityService.dismiss(safeId) : false;
  });
  ipcMain.handle('activity:pin', (_, payload) => {
    if (!payload || typeof payload !== 'object') return null;
    const safeId = validator.validateSafeId(payload.id, 100);
    if (!safeId) return null;
    return activityService.pin(safeId, typeof payload.pinned === 'boolean' ? payload.pinned : undefined);
  });
  ipcMain.handle('activity:cycle', (_, direction) => activityService.cycle(Number(direction) < 0 ? -1 : 1));
  ipcMain.handle('activity:clear-completed', () => activityService.clearCompleted());
  ipcMain.on('activity:sync-timer', (_, t) => {
    if (typeof t?.visible !== 'boolean' || typeof t.running !== 'boolean') return;
    if (!['countdown', 'stopwatch'].includes(t.mode)) return;
    if (![t.totalSec, t.remainingSec, t.elapsedSec].every(n => Number.isFinite(n) && n >= 0)) return;
    activityService.syncTimer(t);
  });

  ipcMain.handle('activity:pick-and-transfer', async (_, mode) => {
    const win = windowManager.mainWindow;
    if (!win || win.isDestroyed()) return { ok: false };
    const safeMode = validator.validateTransferMode(mode);
    const srcRes = await dialog.showOpenDialog(win, {
      title: safeMode === 'move' ? 'Select file to move with live progress' : 'Select file to copy with live progress',
      properties: ['openFile'],
    });
    if (srcRes.canceled || !srcRes.filePaths?.[0]) return { ok: false, canceled: true };
    const dirRes = await dialog.showOpenDialog(win, {
      title: 'Choose destination folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (dirRes.canceled || !dirRes.filePaths?.[0]) return { ok: false, canceled: true };
    return activityService.transferFile(srcRes.filePaths[0], dirRes.filePaths[0], safeMode);
  });

  // ---------------- Notification Center ----------------
  ipcMain.handle('notch:notify', (_, payload) => {
    const clean = validator.validateNotificationInput(payload);
    if (!clean) return false;
    notificationService.notify(clean, { dispatchOsToast: true, source: 'internal' });
    return true;
  });

  ipcMain.handle('notification:listen', (_, enabled) => notificationService.listen(enabled === true));
  ipcMain.handle('notification:get-snapshot', () => notificationService.getSnapshot());
  ipcMain.handle('notification:mark-read', (_, payload) => {
    const id = payload && validator.validateSafeId(payload.id, 120);
    if (!id) return notificationService.getSnapshot();
    return notificationService.markRead(id, payload.read !== false);
  });
  ipcMain.handle('notification:mark-all-read', () => notificationService.markAllRead());
  ipcMain.handle('notification:dismiss', (_, id) => {
    const safeId = validator.validateSafeId(id, 120);
    return safeId ? notificationService.dismiss(safeId) : notificationService.getSnapshot();
  });
  ipcMain.handle('notification:clear-all', () => notificationService.clearAll());

  // ---------------- Quick Launcher ----------------
  const resetSession=()=>{dictation.stop();aiService.cancel();};
  const attachRecovery=()=>{
    const contents=windowManager.mainWindow?.webContents;
    contents?.on?.('render-process-gone',resetSession);
    unsubscribers.push(()=>contents?.off?.('render-process-gone',resetSession));
  };
  queueMicrotask(attachRecovery);
  let sampling=false, lastPeak=0;
  ipcMain.handle('media:peak',async ()=>{
    if(sampling || Date.now()-lastPeak<85 || !mediaService.getState().isPlaying) return 0;
    sampling=true;
    lastPeak=Date.now();
    try {
      const value=(await bridgeService.sendCommand({cmd:'audio.peak'},800))?.peak;
      return Number.isFinite(value)?Math.min(1,Math.max(0,value)):0;
    } finally { sampling=false; }
  });
  ipcMain.handle('windows:monitors',()=>desktop.monitors||[]);
  ipcMain.handle('windows:layout',(_,command)=>desktop.layout(command));
  ipcMain.handle('windows:list', () => desktop.list());
  ipcMain.handle('windows:act', (_, input) => desktop.act(input));
  ipcMain.handle('launcher:folders', async (_, clear) => {
    if (clear === true) return launcherService.indexFolders([]);
    const choice = await dialog.showOpenDialog(windowManager.mainWindow, {
      title: 'Index documents in these folders for this session', properties: ['openDirectory','multiSelections'],
    });
    return choice.canceled ? launcherService.files.size : launcherService.indexFolders(choice.filePaths);
  });
  ipcMain.handle('launcher:search', (_, query) => launcherService.search(validator.validateLauncherQuery(query)));
  ipcMain.handle('launcher:execute', (_, payload) => {
    const valid = validator.validateLauncherExecute(payload);
    if (!valid) return { ok: false, error: 'Rejected launcher payload' };
    return launcherService.execute(valid);
  });
  ipcMain.handle('launcher:refresh-index', () => launcherService.refreshAppIndex());

  // ---------------- AI Service Interface ----------------
  ipcMain.handle('voice:start', () => dictation.start(aiService, level => windowManager.send('voice:meter', level)));
  ipcMain.handle('voice:stop', () => dictation.stop());
  ipcMain.handle('ai:run', (_, input) => aiService.run(input, delta => windowManager.send('ai:delta', delta)));
  ipcMain.handle('ai:cancel', () => aiService.cancel());
  ipcMain.handle('ai:history', () => aiService.history());
  ipcMain.handle('ai:memory', (_, memory) => aiService.remember(memory));
  ipcMain.handle('ai:clear', () => {
    aiService.cancel();
    aiService.messages = [];
    return aiService.remember();
  });
  ipcMain.handle('ai:get-status', () => aiService.getStatus());
  ipcMain.handle('ai:set-secret', (_, payload) => {
    const valid = validator.validateSecretInput(payload);
    if (!valid) return { ok: false, error: 'Invalid secret key identifier' };
    return aiService.setCloudApiKey(valid.value);
  });
  ipcMain.handle('ai:clear-secret', () => aiService.clearCloudApiKey());
  ipcMain.handle('ai:prepare-prompt', (_, payload) => aiService.preparePrompt(payload));

  return () => {
    while (unsubscribers.length) {
      const u = unsubscribers.pop();
      try { u(); } catch {}
    }
  };
}

module.exports = {
  registerIpcHandlers,
};
