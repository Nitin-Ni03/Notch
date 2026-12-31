const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');

class Dictation {
  constructor(scriptDir) {
    this.scriptDir = scriptDir;
  }

  stop() {
    this.session?.child?.kill();
    this.session = null;
  }

  async start(ai, meter) {
    if (process.platform !== 'win32' || !ai.storeService.getSettings().aiVoice) {
      return { error: 'Enable voice on Windows first' };
    }
    if (this.session) return { error: 'Microphone already in use' };
    const session = (this.session = {});
    const approved = await ai.confirm(
      'Use the default microphone once?',
      'Windows speech recognition stops after one phrase or 25 seconds. Review the transcript before sending.',
    );
    if (!approved || this.session !== session || !ai.storeService.getSettings().aiVoice) {
      if (this.session === session) this.stop();
      return { error: 'Cancelled' };
    }
    const child = (session.child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(this.scriptDir, 'dictation.ps1'),
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    ));
    let text = '';
    const timer = setTimeout(() => child.kill(), 30000);
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (this.session !== session) return;
      try {
        const data = JSON.parse(line);
        if (Number.isFinite(data.level)) meter(data.level);
        if (typeof data.text === 'string') text = data.text.slice(0, 4000);
      } catch {
        /* Ignore host diagnostics. */
      }
    });
    return new Promise((resolve) => {
      child.on('error', () => resolve({ error: 'Cannot launch Windows speech recognition' }));
      child.once('close', (code) => {
        clearTimeout(timer);
        lines.close();
        if (this.session !== session) return resolve({ error: 'Cancelled' });
        this.session = null;
        resolve(
          text
            ? { text }
            : {
                error: code
                  ? 'Check microphone access and installed Windows speech language'
                  : 'No speech detected',
              },
        );
      });
    });
  }
}
module.exports = { Dictation };
