const { _electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-'));
  const t = Date.now();
  const app = await _electron.launch({
    args: [
      process.env.WINNOTCH_ASAR || '.',
      '--user-data-dir=' + profile,
      '--use-fake-device-for-media-stream',
      ...(process.platform === 'linux'
        ? ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote']
        : []),
    ],
    timeout: 15000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 240));
    });
    await page.waitForSelector('[data-surface=compact]');
    console.log('compact ms', Date.now() - t);
    const metrics = () =>
      app.evaluate(({ app }) =>
        app.getAppMetrics().map((m) => [m.type, m.cpu.percentCPUUsage, m.memory.workingSetSize]),
      );
    await metrics();
    await page.waitForTimeout(5000);
    console.log('idle', await metrics());
    await page.getByLabel('Expand WinNotch').dispatchEvent('click');
    await page.waitForSelector('[data-surface=expanded]');
    for (const title of [
      'Pin Dynamic Island open',
      'Media',
      'Live',
      'Alerts',
      'AI',
      'Tasks',
      'Timer',
      'Shelf',
      'Clips',
      'Notes',
      'Sys',
      'Quick Launcher',
      'Controls',
      'WinNotch Settings',
    ]) {
      await page.getByTitle(title, { exact: true }).first().dispatchEvent('click');
      await page.waitForTimeout(500);
      console.log(title, (await page.locator('body').innerText()).slice(0, 120).replaceAll('\n', ' '));
      await page.screenshot({ path: path.join(profile, title + '.png') });
    }
    console.log(profile);
    await page.getByText('Hand controls', { exact: false }).first().dispatchEvent('click');
    await page.evaluate(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (args) => {
        const stream = await open(args);
        window.cameraTrack = stream.getVideoTracks()[0];
        return stream;
      };
    });
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0 });
    });
    await page.getByText('Start camera', { exact: true }).dispatchEvent('click');
    await page.getByText('Camera unavailable.', { exact: false }).waitFor();
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1 });
    });
    await page.getByText('Start camera', { exact: true }).dispatchEvent('click');
    await page.waitForTimeout(4500);
    console.log((await page.locator('body').innerText()).slice(0, 300));
    await page.getByText('Tracking · Stop', { exact: true }).dispatchEvent('click');
    await page.getByText('Start camera', { exact: true }).waitFor();
    await page.waitForFunction(() => window.cameraTrack?.readyState === 'ended');
    console.log('camera released', await metrics());
    await page.evaluate(() => window.notch.saveSettings({ pillExtra: 40 }));
    await page.reload();
    await page.waitForSelector('[data-surface]');
    const data = await page.evaluate(() => window.notch.getInitialState());
    require('node:assert/strict').equal(data.store.settings.pillExtra, 40);
    require('node:assert/strict').deepEqual(errors, []);
    console.log('reload passed');
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
