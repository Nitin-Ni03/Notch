const test = require('node:test');
const assert = require('node:assert/strict');
const { StoreService } = require('../src/storage/store');
const { validateSettingsPatch } = require('../src/services/ipcValidator');
const { ExtensionRegistry } = require('../src/main/extensions');
const { DesktopWindows } = require('../src/main/services/desktopWindows');
const fs = require('node:fs');
const path = require('node:path');

test('gesture mappings restrict actions, ranges and shortcuts', () => {
  const patch = validateSettingsPatch({
    gestures: { palm: 'controls', two: 'execute' },
    cooldown: 0,
    sensitivity: 900,
    launcherShortcut: 'Alt+Space',
    snapKeys: 'letters',
  });
  assert.deepEqual(patch, {
    gestures: { palm: 'controls' },
    cooldown: 500,
    sensitivity: 100,
    snapKeys: 'letters',
  });
});

test('pose requires stability, release and cooldown, swipes use mirrored direction', async () => {
  const { detector, pose } = await import('../src/renderer/src/gestures.mjs');
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 }));
  hand[5].x = 0.4;
  hand[17].x = 0.6;
  for (const i of [8, 12, 16, 20]) hand[i].y = 0.25;
  assert.equal(pose(hand, 50), 'palm');
  const detect = detector();
  const samples = Array.from({ length: 20 }, (_, i) => detect(hand, i * 100, {})).filter(Boolean);
  assert.deepEqual(samples, ['palm']);
  detect(null, 2100, {});
  hand[9].x = 0.8;
  detect(hand, 2200, {});
  hand[9].x = 0.6;
  detect(hand, 2300, {});
  hand[9].x = 0.4;
  assert.equal(detect(hand, 2400, {}), 'right');
  hand[4].y = 0.25;
  assert.equal(pose(hand, 50), 'pinch');
  hand[4].y = 0.6;
  hand[16].y = 0.6;
  hand[20].y = 0.6;
  assert.equal(pose(hand, 50), 'two');
  hand[8].y = 0.6;
  hand[12].y = 0.6;
  assert.equal(pose(hand, 50), 'fist');
  hand[4].y = 0.2;
  assert.equal(pose(hand, 50), 'up');
  hand[4].y = 0.9;
  assert.equal(pose(hand, 50), 'down');
});

test('v2 migration, restart and recovery preserve user records', (t) => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'wn-data-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'test.json');
  const user = {
    notes: 'saved',
    tasks: [{ id: '1', text: 'task' }],
    clipboard: [{ text: 'entry' }],
    aiHistory: [{ role: 'user', content: 'text' }],
  };
  fs.writeFileSync(
    filePath,
    JSON.stringify({ ...user, schemaVersion: 2, settings: { aiHistory: true, accent: 'mint' } }),
  );
  const store = new StoreService({ filePath });
  store.updateSettings({ pillExtra: 60 });
  store.flush();
  const next = new StoreService({ filePath });
  assert.equal(next.getSettings().pillExtra, 60);
  next.setNotes('edit');
  next.flush();
  fs.writeFileSync(filePath, 'bad json');
  const restored = new StoreService({ filePath });
  assert.equal(restored.getAll().schemaVersion, 3);
  assert.equal(restored.getSettings().accent, 'mint');
  for (const key in user) assert.deepEqual(restored.getAll()[key], user[key]);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.corrupt-')));
});

test('extension manifest requires host grants and strips executable fields', () => {
  const registry = new ExtensionRegistry();
  const manifest = JSON.stringify({
    id: 'clock',
    contributions: [{ kind: 'widgets', name: 'time', label: 'Time', script: 'ignored' }],
  });
  assert.throws(() => registry.register(manifest, new Set()), /denied/);
  const remove = registry.register(manifest, new Set(['widgets']));
  assert.deepEqual(registry.list('widgets'), [{ id: 'clock.time', kind: 'widgets', label: 'Time' }]);
  remove();
  assert.equal(registry.list('widgets').length, 0);
});

test('restore skips recycled handles and restores signed monitor coordinates', async () => {
  const windows = [{ owner: 9, title: 'one', id: '7', bounds: [-800, 0, 800, 600] }];
  const calls = [];
  const desktop = new DesktopWindows(
    {
      sendCommand: async (input) => {
        if (input.cmd === 'windows.list') return { windows, monitors: ['One', 'Two'] };
        calls.push(input);
        return { ok: true };
      },
    },
    12,
  );
  assert.equal(await desktop.layout('capture'), 1);
  assert.equal(await desktop.layout('restore'), 1);
  assert.deepEqual(calls[0].bounds, [-800, 0, 800, 600]);
  windows[0] = { ...windows[0], owner: 42 };
  assert.equal(await desktop.layout('restore'), 0);
  await desktop.act({ id: '7', action: 'left', monitor: 1 });
  assert.equal(calls[1].monitor, 1);
});
