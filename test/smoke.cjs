const { _electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-'));
  const t = Date.now();
  const app = await _electron.launch({
    executablePath:process.env.WINNOTCH_EXE||undefined,
    args: [
      ...(process.env.WINNOTCH_EXE?[]:[process.env.WINNOTCH_ASAR || '.']),
      '--user-data-dir=' + profile,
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
    const assert=require('node:assert/strict');
    const press=async title=>page.getByTitle(title,{exact:true}).first().dispatchEvent('click');
    for(const palette of ['Frost','Midnight','Aurora','Paper','Platinum','Sakura','Adaptive','Obsidian']){
      await page.getByText(palette,{exact:true}).first().dispatchEvent('click');
      await page.waitForFunction(name=>document.body.dataset.palette===name,palette);
      await page.waitForTimeout(90)
    }
    await page.getByText('Customize quick settings').dispatchEvent('click');
    await page.getByLabel('Wi-Fi width').selectOption('0');
    await press('Controls');
    await page.waitForSelector('.control-grid');
    assert.equal(await page.locator('.control-grid button[aria-pressed]').count(),4);
    await press('Media');
    await page.getByText('Spotify',{exact:true}).dispatchEvent('click');
    await page.waitForSelector('[aria-label="Spotify client ID"]');
    await press('Tasks');
    await page.getByText('Calendar',{exact:true}).dispatchEvent('click');
    await page.locator('[name=eventName]').fill('Review');
    await page.locator('[name=when]').fill('2030-03-02T16:00');
    await page.getByText('Add event',{exact:true}).dispatchEvent('click');
    await page.getByText('Review',{exact:true}).waitFor();
    console.log('Studio, tile customization, Spotify setup and calendar passed');
    await page.evaluate(() => window.notch.saveSettings({ pillExtra: 40 }));
    await page.reload();
    await page.waitForSelector('[data-surface]');
    const data = await page.evaluate(() => window.notch.getInitialState());
    require('node:assert/strict').equal(data.store.settings.pillExtra, 40);
    assert.equal(data.store.settings.palette,'Obsidian')
    assert.equal(data.store.settings.agenda[0].title,'Review')
    require('node:assert/strict').deepEqual(errors, []);
    console.log('reload passed');
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
