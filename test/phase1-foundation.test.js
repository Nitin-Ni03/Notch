const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const { Logger, redactSecrets } = require('../src/services/logger');
const { StoreService, CURRENT_SCHEMA_VERSION } = require('../src/storage/store');
const { SecureSettingsService, maskSecret } = require('../src/storage/secureSettings');
const validator = require('../src/services/ipcValidator');
const { BridgeService } = require('../src/services/bridgeService');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Logger redacts API keys/tokens and rotates log files safely', () => {
  const dir = makeTempDir('win-notch-log-');
  try {
    assert.equal(redactSecrets('Authorization: Bearer sk-1234567890abcdef'), 'Authorization: Bearer [REDACTED]');
    assert.equal(redactSecrets('key sk-proj-abcdef1234567890'), 'key sk-[REDACTED]');

    const logger = new Logger({ logDir: dir, maxBytes: 120, level: 'info', consoleEcho: false });
    logger.info('test', 'First line with Bearer abcdefghijklmnop');
    logger.flushSync();
    logger.info('test', 'Second line long enough to trigger rotation over 120 bytes threshold');
    logger.flushSync();
    logger.info('test', 'Third line after rotation');
    logger.dispose();

    const mainLog = fs.readFileSync(path.join(dir, 'win-notch.log'), 'utf8');
    assert.ok(!mainLog.includes('abcdefghijklmnop'));
    assert.ok(fs.existsSync(path.join(dir, 'win-notch.log.1')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('StoreService migrates legacy v1 user data losslessly and writes atomically', () => {
  const dir = makeTempDir('win-notch-store-');
  const file = path.join(dir, 'win-notch-data.json');
  try {
    const legacyData = {
      tasks: [{ id: 't1', text: 'Existing task', done: true, priority: 'high', createdAt: 1000 }],
      notes: 'Important preserved user notes',
      shelf: [{ id: 's1', name: 'doc.txt', path: 'C:\\temp\\doc.txt', size: 42, addedAt: 1000 }],
      clipboard: [{ id: 'c1', text: 'copied', pinned: true, createdAt: 1000 }],
      settings: { accent: 'emerald', opacity: 90, showMascot: false },
    };
    fs.writeFileSync(file, JSON.stringify(legacyData, null, 2), 'utf8');

    const store = new StoreService({ filePath: file, debounceMs: 10 });
    const data = store.getAll();

    assert.equal(data.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(data.tasks.length, 1);
    assert.equal(data.tasks[0].text, 'Existing task');
    assert.equal(data.notes, 'Important preserved user notes');
    assert.equal(data.shelf.length, 1);
    assert.equal(data.clipboard.length, 1);
    assert.equal(data.settings.accent, 'emerald');
    assert.equal(data.settings.opacity, 90);
    assert.equal(data.settings.showMascot, false);
    // New 2.0 defaults merged cleanly
    assert.equal(data.settings.borderRadius, 24);
    assert.equal(data.settings.aiProvider, 'local');

    store.updateSettings({ blurIntensity: 18 });
    assert.equal(store.flush(), true);

    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.settings.blurIntensity, 18);
    assert.equal(saved.notes, 'Important preserved user notes');
    store.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('StoreService backs up corrupt JSON instead of silently losing evidence', () => {
  const dir = makeTempDir('win-notch-corrupt-');
  const file = path.join(dir, 'win-notch-data.json');
  try {
    fs.writeFileSync(file, '{broken json', 'utf8');
    const store = new StoreService({ filePath: file });
    assert.equal(store.getAll().schemaVersion, CURRENT_SCHEMA_VERSION);
    const files = fs.readdirSync(dir);
    assert.ok(files.some((name) => name.includes('.corrupt-')));
    store.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SecureSettingsService encrypts secrets via DPAPI interface and masks previews', () => {
  const dir = makeTempDir('win-notch-sec-');
  const file = path.join(dir, 'win-notch-secrets.json');
  try {
    const fakeSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (str) => Buffer.from(`ENC:${str}`, 'utf8'),
      decryptString: (buf) => {
        const s = buf.toString('utf8');
        return s.startsWith('ENC:') ? s.slice(4) : '';
      },
    };

    const vault = new SecureSettingsService({ filePath: file, safeStorage: fakeSafeStorage });
    const res = vault.setSecret('ai_cloud_api_key', 'sk-test-1234567890abcd');
    assert.equal(res.ok, true);
    assert.equal(maskSecret('sk-test-1234567890abcd'), 'sk-••••abcd');

    const rawOnDisk = fs.readFileSync(file, 'utf8');
    assert.ok(!rawOnDisk.includes('sk-test-1234567890abcd'));

    const status = vault.getStatus('ai_cloud_api_key');
    assert.equal(status.hasSecret, true);
    assert.equal(status.maskedPreview, 'sk-••••abcd');
    assert.equal(vault.getSecret('ai_cloud_api_key'), 'sk-test-1234567890abcd');

    // Unavailable encryption refuses plaintext persistence
    const noEncVault = new SecureSettingsService({
      filePath: path.join(dir, 'noenc.json'),
      safeStorage: { isEncryptionAvailable: () => false },
    });
    const denied = noEncVault.setSecret('ai_cloud_api_key', 'sk-secret');
    assert.equal(denied.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ipcValidator rejects invalid inputs and clamps bounded settings', () => {
  assert.deepEqual(validator.validateToggleInput({ name: 'wifi', value: 1 }), { name: 'wifi', value: true });
  assert.equal(validator.validateToggleInput({ name: 'powershell', value: true }), null);

  assert.equal(validator.validateQuickAction('calculator'), 'calculator');
  assert.equal(validator.validateQuickAction('cmd.exe /c dir'), null);

  assert.deepEqual(validator.validateMediaAction({ action: 'seek', value: 12000 }), { action: 'seek', value: 12000 });
  assert.equal(validator.validateMediaAction({ action: 'seek', value: -5 }), null);
  assert.equal(validator.validateMediaAction({ action: 'exec', value: 0 }), null);

  assert.equal(validator.validateFilePath('relative/path.txt'), null);
  assert.equal(validator.validateFilePath('C:\\bad\0path.txt'), null);
  assert.equal(validator.validateFilePath('C:\\Users\\test\\doc.txt'), 'C:\\Users\\test\\doc.txt');

  const patch = validator.validateSettingsPatch({
    opacity: 999,
    blurIntensity: -10,
    borderRadius: 16,
    accentHex: '#FF00AA',
    themeMode: 'light',
    unknownEvilFlag: 'bad',
  });
  assert.deepEqual(patch, {
    opacity: 100,
    blurIntensity: 0,
    borderRadius: 16,
    accentHex: '#ff00aa',
    themeMode: 'light',
  });
});

test('BridgeService correlates JSON lines and cleans up pending calls on dispose', async () => {
  const dir = makeTempDir('win-notch-bridge-');
  const script = path.join(dir, 'dummy.ps1');
  fs.writeFileSync(script, '# dummy', 'utf8');

  class FakeStream extends EventEmitter {
    constructor() {
      super();
      this.writable = true;
      this.writes = [];
    }
    setEncoding() {}
    write(chunk) {
      this.writes.push(chunk);
      return true;
    }
  }

  class FakeProc extends EventEmitter {
    constructor() {
      super();
      this.stdin = new FakeStream();
      this.stdout = new FakeStream();
      this.stderr = new FakeStream();
      this.killed = false;
    }
    kill() {
      this.killed = true;
    }
  }

  const proc = new FakeProc();
  const bridge = new BridgeService({
    scriptPath: script,
    spawnFn: () => proc,
  });

  try {
    let readyPayload = null;
    bridge.on('ready', (msg) => { readyPayload = msg; });
    bridge.start();

    proc.stdout.emit('data', JSON.stringify({ type: 'ready', audio: true }) + '\n');
    assert.equal(bridge.ready, true);
    assert.equal(readyPayload.audio, true);

    const cmdPromise = bridge.sendCommand({ cmd: 'ping' }, 1000);
    const pingWrite = proc.stdin.writes
      .map((line) => JSON.parse(line))
      .find((msg) => msg.cmd === 'ping');
    assert.ok(pingWrite, 'Expected ping command to be written to bridge stdin');

    proc.stdout.emit('data', JSON.stringify({ id: pingWrite.id, ok: true, pong: true }) + '\n');
    const resp = await cmdPromise;
    assert.equal(resp.pong, true);
  } finally {
    bridge.dispose();
    assert.equal(proc.killed, true);
    assert.equal(bridge.ready, false);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
