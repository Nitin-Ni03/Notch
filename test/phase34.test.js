const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AppEventBus, TOPICS } = require('../src/main/eventBus');
const { ActivityService } = require('../src/main/services/activityService');
const { DesktopWindows } = require('../src/main/services/desktopWindows');
const { MediaService } = require('../src/main/services/mediaService');
const { NotificationService } = require('../src/main/services/notificationService');
const { LauncherService } = require('../src/main/services/launcherService');
const { AiService } = require('../src/main/services/aiService');
const { Ollama, OpenAI } = require('../src/main/services/providers');
const { execute, validate } = require('../src/main/services/assistantTools');
const { validateSettingsPatch } = require('../src/services/ipcValidator');
const { BridgeService } = require('../src/services/bridgeService');

function harness(t, settings = {}) {
  const eventBus = new AppEventBus();
  const data = { notifications: [], tasks: [{ text: 'private task' }], aiMemory: 'private memory' };
  const storeService = {
    getSettings: () => settings,
    getAll: () => data,
    setNotifications: (list) => {
      data.notifications = list;
    },
    saveAssistant: (history, memory) => {
      data.aiHistory = history;
      data.aiMemory = memory;
    },
  };
  const activityService = new ActivityService({ eventBus, storeService });
  activityService.start();
  t.after(() => activityService.dispose());
  const ai = new AiService({
    storeService,
    activityService,
    secureSettings: { getSecret: () => 'test-only' },
  });
  return { eventBus, data, storeService, activityService, ai };
}

test('poll throttles background metrics and requests detailed counters only when expanded', async () => {
  const bridge = new BridgeService({ getPollContext: () => ({ watchJobs: true, monitorMs: 5000 }) });
  const sent = [];
  bridge.ready = true;
  bridge.sendCommand = async (msg) => {
    sent.push(msg);
    return { ok: true };
  };
  await bridge.poll();
  await bridge.poll();
  bridge.expanded = true;
  bridge.monitor = true;
  await bridge.poll(true);
  assert.deepEqual(
    sent.map((x) => [x.includeMetrics, x.detail, x.watchJobs]),
    [
      [true, false, true],
      [false, false, true],
      [true, true, true],
    ],
  );
  bridge.dispose();
});

test('activity producers preserve unknown progress and remove disappeared jobs without reporting success', (t) => {
  const { activityService: a, eventBus } = harness(t, { watchJobs: true, networkActivity: true });
  const system = {
    tx: 2000000,
    rx: 2300,
    freeGb: 2,
    jobs: [
      { id: 1, name: 'MSBuild' },
      { id: 2, name: 'Windows Installer', type: 'install' },
      { id: 3, name: 'Sync', type: 'upload', progress: 28, state: 'Suspended' },
    ],
  };
  eventBus.publish(TOPICS.BRIDGE_POLL, { raw: { system } });
  const list = a.getSnapshot().activities;
  assert.equal(list[0].type, 'alert');
  assert.equal(list.find((x) => x.type === 'build').progress, null);
  assert.ok(list.find((x) => x.type === 'install').indeterminate);
  assert.equal(list.find((x) => x.type === 'upload').progress, 28);
  assert.equal(list.find((x) => x.type === 'upload').state, 'paused');
  assert.ok(list.some((x) => x.type === 'network'));
  eventBus.publish(TOPICS.BRIDGE_POLL, { raw: { system: { jobs: [] } } });
  assert.equal(a.getSnapshot().activities.length, 0);
  a.syncTimer({ visible: true, mode: 'countdown', totalSec: 120, remainingSec: 60, running: true });
  assert.equal(a.getSnapshot().activities[0].type, 'focus');
  a.update('sys:timer', { status: 'cancelled' });
  assert.equal(a.getSnapshot().featuredId, null);
});

test('source selection routes through the media bridge and updates playback', async (t) => {
  const { eventBus } = harness(t);
  const commands = [];
  const media = new MediaService({
    eventBus,
    bridgeService: {
      sendCommand: async (msg) => {
        commands.push(msg);
        return {
          ok: true,
          media: { selected: 'player', hasSession: true, isPlaying: msg.action === 'play' },
        };
      },
    },
  });
  await media.performAction('select', 'player');
  await media.performAction('play');
  assert.deepEqual(commands[0], { cmd: 'media.select', source: 'player' });
  assert.equal(media.getState().isPlaying, true);
});

test('notification consent ignores existing history and deduplicates new arrivals', async (t) => {
  const { storeService, eventBus, data } = harness(t);
  let tick;
  t.mock.method(global, 'setInterval', (fn) => {
    tick = fn;
    return 1;
  });
  t.mock.method(global, 'clearInterval', () => {});
  let status = 'Denied';
  const items = [{ id: 'a', title: 'old' }];
  const service = new NotificationService({
    storeService,
    eventBus,
    windowsSystemService: {
      getState: () => ({ toggles: {} }),
      bridgeService: { sendCommand: async () => ({ result: { status, items } }) },
    },
  });
  assert.equal((await service.listen(true)).windowsListener.active, false);
  status = 'Allowed';
  await service.listen(true);
  items.push({ id: 'b', appName: 'Mail', title: 'new' });
  await tick();
  await tick();
  assert.deepEqual(
    data.notifications.map((n) => n.id),
    ['b'],
  );
  assert.equal((await service.listen(false)).windowsListener.active, false);
});

test('document index stays scoped to a selected folder and can be forgotten', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'notch-search-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  await fs.writeFile(path.join(folder, 'brief.txt'), '');
  await fs.writeFile(path.join(folder, 'brief.exe'), '');
  const launcher = new LauncherService({
    storeService: { getAll: () => ({}) },
    shellApi: { openPath: async () => '' },
  });
  launcher.lastIndexedAt = Date.now();
  assert.equal(await launcher.indexFolders([folder]), 1);
  const [hit] = await launcher.search('brief.txt');
  assert.ok((await launcher.execute(hit)).ok);
  await launcher.indexFolders([]);
  assert.equal((await launcher.execute(hit)).ok, false);
});

test('window operations require a known handle, valid action and constrained bounds', async () => {
  const calls = [];
  const desktop = new DesktopWindows({
    sendCommand: async (cmd) => {
      calls.push(cmd);
      return { windows: [{ id: '45', owner: 8, title: 'Document' }], ok: true };
    },
  });
  await desktop.list();
  for (const data of [
    { id: '8', action: 'left' },
    { id: '45', action: 'close' },
    { id: '45', action: 'resize', width: -5 },
  ]) {
    assert.equal((await desktop.act(data)).ok, false);
  }
  await desktop.act({ id: '45', action: 'right', owner: 777 });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].owner, 8);
});

function stream(deltas) {
  const raw =
    deltas.map((delta) => 'data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n').join('') +
    'data: {"usage":{"total_tokens":9}}\n\ndata: [DONE]\n\n';
  const bytes = new TextEncoder().encode(raw);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const b of bytes) controller.enqueue(Uint8Array.of(b));
        controller.close();
      },
    }),
  );
}

test('both providers parse fragmented UTF-8, tool arguments and usage', async (t) => {
  for (const provider of [new Ollama('local'), new OpenAI('cloud', 'test-only')]) {
    const output = [];
    const mock = t.mock.method(global, 'fetch', async (_, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(!!options.headers.Authorization, provider instanceof OpenAI);
      return stream([
        { content: '✓' },
        { tool_calls: [{ index: 0, function: { name: 'get_battery', arguments: '{' } }] },
        { tool_calls: [{ index: 0, function: { arguments: '}' } }] },
      ]);
    });
    const result = await provider.generate([], [], new AbortController().signal, (delta) =>
      output.push(delta),
    );
    assert.deepEqual(output, ['✓']);
    assert.equal(result.call.args, '{}');
    assert.equal(result.usage.tokens, 9);
    mock.mock.restore();
  }
});

test('automatic routing cannot send private desktop context without approval', async (t) => {
  const settings = { aiProvider: 'auto', localOnlyMode: true };
  const { ai, data } = harness(t, settings);
  const sent = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (url.startsWith('http://127.0.0.1')) throw Error('offline');
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'gpt-4o-mini' }] });
    sent.push(opts.body);
    return stream([{ content: 'OK' }]);
  });
  const run = (flags) => ai.run({ mode: 'chat', prompt: 'hello', ...flags }, () => {});
  assert.equal((await run()).ok, false);
  settings.localOnlyMode = false;
  ai.confirm = async (_, details) => {
    assert.match(details, /private task/);
    return false;
  };
  assert.equal((await run({ tasks: true })).ok, false);
  assert.equal(sent.length, 0);
  ai.confirm = async () => true;
  assert.equal((await run()).ok, true);
  assert.doesNotMatch(sent[0], /private/);
  assert.deepEqual(data.aiHistory, []);
  settings.aiHistory = true;
  await run({ memory: true });
  assert.match(sent[1], /private memory/);
  assert.equal(data.aiHistory.length, 4);
});

test('cancelling generation releases the request and preserves conversation', async (t) => {
  const { ai, activityService } = harness(t);
  ai.route = (signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('stopped'))));
  const result = ai.run({ mode: 'chat', prompt: 'hello' }, () => {});
  ai.cancel();
  assert.equal((await result).error, 'Cancelled');
  assert.equal(ai.current, null);
  assert.deepEqual(ai.messages, []);
  assert.equal(activityService.getSnapshot().activities[0].state, 'cancelled');
});

test('tool schemas reject extraneous or unsafe arguments and recheck permission', async (t) => {
  const settings = { aiTools: true };
  const { ai, eventBus } = harness(t, settings);
  const commands = [];
  ai.windowsSystemService = { getState: () => ({}), eventBus };
  eventBus.subscribe(TOPICS.ISLAND_COMMAND, (c) => commands.push(c));
  assert.equal(validate('set_volume', { percent: 101 }), false);
  assert.equal(validate('open_app', { name: 'app', command: 'invalid' }), false);
  assert.equal(validate('shell', {}), false);
  const call = { name: 'start_focus', args: '{"minutes":10}' };
  const signal = new AbortController().signal;
  ai.confirm = async () => false;
  assert.equal((await execute(ai, call, signal)).ok, false);
  ai.confirm = async () => {
    settings.aiTools = false;
    return true;
  };
  assert.equal((await execute(ai, call, signal)).ok, false);
  settings.aiTools = true;
  ai.confirm = async () => true;
  await execute(ai, call, signal);
  assert.deepEqual(commands, [{ type: 'start_focus', payload: { minutes: 10 } }]);
  assert.deepEqual(
    validateSettingsPatch({ aiCloudBaseUrl: 'other', aiProvider: 'auto', launcherShortcut: 'Alt+F4' }),
    { aiProvider: 'auto' },
  );
});

test('local-only mode rejects remote Ollama entries and sends just the chosen text', async (t) => {
  const { ai } = harness(t, { aiProvider: 'local', aiLocalModel: 'tiny', localOnlyMode: true });
  let remote = true;
  const calls = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).hostname, '127.0.0.1');
    if (url.endsWith('/api/tags'))
      return Response.json({ models: [{ name: 'tiny:latest', remote_host: remote ? 'remote' : undefined }] });
    calls.push(JSON.parse(opts.body));
    return stream([{ content: 'ready' }]);
  });
  assert.equal((await ai.run({ mode: 'check' })).ok, false);
  remote = false;
  assert.equal((await ai.run({ mode: 'check' })).ok, true);
  assert.equal((await ai.run({ mode: 'search', prompt: 'find the browser' })).query, 'ready');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tools, undefined);
  assert.equal(ai.history().messages.length, 0);
});

test('an incomplete stream cannot execute a tool', async (t) => {
  t.mock.method(
    global,
    'fetch',
    async () => new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'),
  );
  const local = new Ollama('model');
  await assert.rejects(
    local.generate([], [], new AbortController().signal, () => {}),
    /Incomplete/,
  );
});

test('launcher shortcut conflicts use a fallback without unregistering unrelated shortcuts', (t) => {
  const { AppLifecycle } = require('../src/main/lifecycle');
  const { eventBus, storeService } = harness(t, { launcherShortcut: 'Alt+Space' });
  const registered = new Map([['Ctrl+P', () => {}]]);
  const globalShortcut = {
    unregister: (key) => registered.delete(key),
    register(key, callback) {
      if (key === 'Alt+Space') return false;
      registered.set(key, callback);
      return true;
    },
  };
  const life = new AppLifecycle({ app: {}, eventBus, storeService, globalShortcut, logger: { warn() {} } });
  life.registerShortcuts();
  assert.equal(life.registeredLauncherShortcut, 'CommandOrControl+Shift+J');
  assert.ok(registered.has('Ctrl+P'));
});

test('notification read failure stops polling and reports the integration boundary', async (t) => {
  const { eventBus, storeService } = harness(t);
  const service = new NotificationService({
    storeService,
    eventBus,
    windowsSystemService: {
      bridgeService: {
        sendCommand: async () => {
          throw new Error('not supported');
        },
      },
    },
  });
  const snapshot = await service.listen(true);
  assert.equal(snapshot.windowsListener.active, false);
  assert.match(snapshot.windowsListener.note, /unavailable/);
});

test('assistant preferences survive a reload and can be erased independently from history', async (t) => {
  const { StoreService } = require('../src/storage/store');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'notch-memory-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const filePath = path.join(folder, 'store.json');
  const first = new StoreService({ filePath });
  first.saveAssistant([{ role: 'user', content: 'hi' }], 'brief replies');
  first.dispose();
  const second = new StoreService({ filePath });
  assert.equal(second.getAll().aiMemory, 'brief replies');
  assert.equal(second.getAll().aiHistory.length, 1);
  second.saveAssistant([], '');
  second.dispose();
  const third = new StoreService({ filePath });
  assert.deepEqual(third.getAll().aiHistory, []);
  assert.equal(third.getAll().aiMemory, '');
  third.dispose();
});

test('OpenAI chat works without model-list access and reports quota errors safely', async (t) => {
  const { ai } = harness(t, { aiProvider: 'cloud', localOnlyMode: false });
  ai.confirm = async () => true;
  let quota = false;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.endsWith('/models')) return Response.json({}, { status: 403 });
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    if (quota) return Response.json({ error: { code: 'insufficient_quota', message: 'private' } }, { status: 429 });
    return stream([{ content: 'Hello' }, { content: ' world' }]);
  });
  const input = { mode: 'chat', prompt: 'hi' };
  assert.match((await ai.run({ mode: 'check' })).error, /permissions/);
  const chunks = [];
  const reply = await ai.run(input, chunk => chunks.push(chunk));
  assert.equal(reply.messages.at(-1).content, 'Hello world');
  assert.equal(chunks.join(''), 'Hello world');
  quota = true;
  const failure = await ai.run(input);
  assert.match(failure.error, /quota/);
  assert.doesNotMatch(failure.error, /private/);
});
