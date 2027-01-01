const { _electron } = require('playwright-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-qa-'));
  const args = [
    '.',
    '--user-data-dir=' + profile,
    ...(process.platform === 'linux'
      ? ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote']
      : []),
  ];
  for (const launch of [1, 2]) {
    const app = await _electron.launch({ args, timeout: 15000 });
    try {
      const page = await app.firstWindow();
      page.setDefaultTimeout(6000);
      await page.waitForSelector('[data-surface]');
      if (launch === 1) {
        await page.evaluate(() => window.notch.saveNotes('recovery sample'));
        await page.getByLabel('Expand WinNotch').dispatchEvent('click');
        await page.getByTitle('Pin Dynamic Island open').dispatchEvent('click');
        const cdp = await page.context().newCDPSession(page);
        const counts = [];
        for (let i = 0; i < 4; i++) {
          for (const title of ['AI', 'Media', 'Sys', 'Controls']) {
            await page.getByTitle(title, { exact: true }).first().dispatchEvent('click');
            await page.waitForTimeout(410);
          }
          await cdp.send('HeapProfiler.collectGarbage');
          const heap = await cdp.send('Runtime.getHeapUsage');
          const dom = await cdp.send('Memory.getDOMCounters');
          counts.push([heap.usedSize, dom.nodes, dom.jsEventListeners]);
        }
        console.log('Cycled panels [heap bytes, DOM nodes, listeners]', counts);
        assert.ok(
          counts[3][0] < counts[0][0] * 1.5 && counts[3][2] < counts[0][2] + 40,
          'Possible retained components',
        );
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(),
        );
        await new Promise((resolve) => setTimeout(resolve, 2400));
        const recovered = await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
            "document.querySelector('[data-surface]') && window.notch.getInitialState().then(s=>s.store.notes)",
          ),
        );
        assert.equal(recovered, 'recovery sample');
        console.log('Renderer recovery passed');
      } else {
        assert.equal(
          await page.evaluate(async () => (await window.notch.getInitialState()).store.notes),
          'recovery sample',
        );
        console.log('Quit and restart passed');
      }
    } finally {
      await app.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
