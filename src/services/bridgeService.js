/* ============================================================================
 * Win-Notch 2.0 — Persistent PowerShell Native Bridge Service
 *
 * Manages the PowerShell child process, line-delimited JSON command/response
 * correlation, timeouts, crash-restart exponential backoff, and adaptive polling.
 * ========================================================================== */

const EventEmitter = require('events');
const fs = require('fs');
const { spawn } = require('child_process');

class BridgeService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.scriptPath = options.scriptPath;
    this.logger = options.logger || null;
    this.spawnFn = options.spawnFn || spawn;
    this.proc = null;
    this.ready = false;
    this.disposed = false;
    this.buffer = '';
    this.reqIdCounter = 1;
    this.pendingReqs = new Map();
    this.pollTimer = null;
    this.restartTimer = null;
    this.isPolling = false;
    this.pollCounter = 0;
    this.restartAttempts = 0;
    this.expanded = false;
    this.getPollContext = typeof options.getPollContext === 'function' ? options.getPollContext : () => ({});
  }

  _log(level, msg, meta) {
    if (this.logger && typeof this.logger[level] === 'function') {
      this.logger[level]('bridge', msg, meta);
    }
  }

  start() {
    if (this.disposed) return;
    if (!this.scriptPath || !fs.existsSync(this.scriptPath)) {
      this._log('error', `Missing PowerShell bridge script at ${this.scriptPath}`);
      return;
    }

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    this.ready = false;
    this.buffer = '';

    try {
      this.proc = this.spawnFn(
        'powershell.exe',
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    } catch (err) {
      this._log('error', 'Failed to spawn PowerShell bridge', err);
      this._scheduleRestart();
      return;
    }

    if (this.proc.stdout) {
      this.proc.stdout.setEncoding('utf8');
      this.proc.stdout.on('data', (chunk) => {
        this.buffer += chunk;
        let idx;
        while ((idx = this.buffer.indexOf('\n')) !== -1) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line) this._handleLine(line);
        }
      });
    }

    if (this.proc.stderr) {
      this.proc.stderr.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (text) this._log('warn', `PowerShell stderr: ${text}`);
      });
    }

    this.proc.on('error', (err) => {
      this._log('error', 'PowerShell bridge process error', err);
    });

    this.proc.on('exit', (code, signal) => {
      this._log('warn', `PowerShell bridge exited (code=${code}, signal=${signal || 'none'})`);
      this.ready = false;
      this._rejectAllPending();
      if (!this.disposed) {
        this._scheduleRestart();
      }
    });
  }

  _scheduleRestart() {
    if (this.disposed || this.restartTimer) return;
    this.restartAttempts += 1;
    const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(4, this.restartAttempts - 1)));
    this._log('info', `Scheduling bridge restart in ${delayMs}ms (attempt ${this.restartAttempts})`);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, delayMs);
  }

  _rejectAllPending() {
    for (const [, pending] of this.pendingReqs) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.pendingReqs.clear();
  }

  _handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }

    if (msg.type === 'ready') {
      this.ready = true;
      this.restartAttempts = 0;
      this._log('info', 'PowerShell bridge ready', {
        audio: msg.audio,
        media: msg.media,
        radios: msg.radios,
      });
      this.emit('ready', msg);
      this.poll(true, true, true);
      this.startPolling();
      return;
    }

    if (msg.id && this.pendingReqs.has(msg.id)) {
      const pending = this.pendingReqs.get(msg.id);
      this.pendingReqs.delete(msg.id);
      clearTimeout(pending.timer);
      pending.resolve(msg);
    }
  }

  sendCommand(cmdObj, timeoutMs = 4500) {
    return new Promise((resolve) => {
      if (!this.proc || !this.ready || !this.proc.stdin || !this.proc.stdin.writable) {
        resolve(null);
        return;
      }
      const id = this.reqIdCounter++;
      const payload = JSON.stringify({ ...cmdObj, id }) + '\n';
      const timer = setTimeout(() => {
        this.pendingReqs.delete(id);
        this._log('warn', `Bridge command timed out: ${cmdObj.cmd} (${timeoutMs}ms)`);
        resolve(null);
      }, timeoutMs);
      this.pendingReqs.set(id, { resolve, timer });
      try {
        this.proc.stdin.write(payload, 'utf8');
      } catch (err) {
        this.pendingReqs.delete(id);
        clearTimeout(timer);
        this._log('error', `Failed writing bridge command: ${cmdObj.cmd}`, err);
        resolve(null);
      }
    });
  }

  setExpanded(expanded, monitor = false) {
    this.monitor = expanded && monitor;
    const next = Boolean(expanded);
    if (this.expanded === next) return;
    this.expanded = next;
    if (this.ready) {
      this.startPolling();
      if (next) this.poll(true, true, true);
    }
  }

  startPolling() {
    this.stopPolling();
    const intervalMs = this.expanded ? 1100 : 1800;
    this.pollTimer = setInterval(() => this.poll(false, false, false), intervalMs);
  }

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async poll(forceMetrics = false, forceBrightness = false, forceToggles = false) {
    if (!this.ready || this.isPolling || this.disposed) return null;
    this.isPolling = true;
    try {
      this.pollCounter += 1;
      const ctx = this.getPollContext() || {};
      const interval = Math.max(2000, ctx.monitorMs || 5000, this.expanded ? 0 : 10000);
      const includeMetrics = forceMetrics || !this.lastMetrics || Date.now() - this.lastMetrics >= interval;
      if (includeMetrics) this.lastMetrics = Date.now();
      const includeBrightness = forceBrightness || this.pollCounter % 5 === 1;
      const includeToggles = forceToggles || this.pollCounter % 4 === 1;
      const includeApp = Boolean(ctx.trackActiveAppActivity) && (forceMetrics || this.pollCounter % 2 === 1);

      const res = await this.sendCommand({
        cmd: 'poll',
        includeMetrics, detail: Boolean(this.expanded && this.monitor), watchJobs: Boolean(ctx.watchJobs),
        includeBrightness,
        includeToggles,
        includeApp,
      });
      if (res && res.ok) {
        this.emit('poll', res);
      }
      return res;
    } finally {
      this.isPolling = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.stopPolling();
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this._rejectAllPending();
    if (this.proc) {
      try {
        if (this.proc.stdin && this.proc.stdin.writable) {
          this.proc.stdin.write(JSON.stringify({ id: 999999, cmd: 'exit' }) + '\n');
        }
      } catch {}
      try {
        this.proc.kill();
      } catch {}
      this.proc = null;
    }
    this.ready = false;
  }
}

module.exports = {
  BridgeService,
};
