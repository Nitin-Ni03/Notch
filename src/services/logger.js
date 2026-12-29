/* ============================================================================
 * Win-Notch 2.0 — Rotating File Logger with Secret Redaction
 *
 * Writes structured logs to %APPDATA%\win-notch\logs\win-notch.log without
 * blocking the main process. Automatically redacts API keys/bearer tokens and
 * rotates log files when maxBytes is exceeded.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');

const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/**
 * Redact common credential patterns from log strings.
 */
function redactSecrets(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_\-]{10,})\b/g, 'sk-[REDACTED]')
    .replace(/("(?:apiKey|api_key|authorization|token|secret)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
}

function serializeMeta(meta) {
  if (meta === undefined || meta === null) return '';
  if (meta instanceof Error) {
    return ` ${redactSecrets(meta.stack || `${meta.name}: ${meta.message}`)}`;
  }
  if (typeof meta === 'string') {
    return ` ${redactSecrets(meta)}`;
  }
  try {
    const safeObj = {};
    for (const [k, v] of Object.entries(meta)) {
      if (v instanceof Error) {
        safeObj[k] = { name: v.name, message: v.message, code: v.code, stack: v.stack };
      } else if (/key|token|secret|auth|password/i.test(k)) {
        safeObj[k] = '[REDACTED]';
      } else {
        safeObj[k] = v;
      }
    }
    return ` ${redactSecrets(JSON.stringify(safeObj))}`;
  } catch {
    return ' [unserializable-meta]';
  }
}

class Logger {
  constructor(options = {}) {
    this.logDir = options.logDir || null;
    this.filename = options.filename || 'win-notch.log';
    this.maxBytes = Number.isFinite(options.maxBytes) ? options.maxBytes : 2 * 1024 * 1024;
    this.minLevel = LEVELS[options.level] || LEVELS.info;
    this.consoleEcho = options.consoleEcho !== undefined ? Boolean(options.consoleEcho) : Boolean(process.env.DEBUG_NOTCH);
    this.queue = [];
    this.flushTimer = null;
    this.flushing = false;
    this.disposed = false;
    this.dirReady = false;
  }

  get filePath() {
    return this.logDir ? path.join(this.logDir, this.filename) : null;
  }

  setLogDir(dirPath) {
    this.logDir = dirPath;
    this.dirReady = false;
  }

  debug(scope, msg, meta) { this.log('debug', scope, msg, meta); }
  info(scope, msg, meta) { this.log('info', scope, msg, meta); }
  warn(scope, msg, meta) { this.log('warn', scope, msg, meta); }
  error(scope, msg, meta) { this.log('error', scope, msg, meta); }

  log(level, scope, message, meta) {
    if (this.disposed) return;
    const lvlNum = LEVELS[level] || LEVELS.info;
    if (lvlNum < this.minLevel) return;

    const ts = new Date().toISOString();
    const safeScope = String(scope || 'app').replace(/\s+/g, '_');
    const safeMsg = redactSecrets(String(message || ''));
    const extra = serializeMeta(meta);
    const line = `[${ts}] [${level.toUpperCase()}] [${safeScope}] ${safeMsg}${extra}\n`;

    if (this.consoleEcho || level === 'error') {
      const fn = level === 'error' ? console.error : console.log;
      try { fn(line.trimEnd()); } catch {}
    }

    if (!this.logDir) return;
    this.queue.push(line);
    if (!this.flushing && !this.flushTimer) {
      this.flushTimer = setImmediate(() => {
        this.flushTimer = null;
        this._flushAsync();
      });
    }
  }

  _ensureDirSync() {
    if (this.dirReady || !this.logDir) return;
    fs.mkdirSync(this.logDir, { recursive: true });
    this.dirReady = true;
  }

  _rotateIfNeededSync() {
    const file = this.filePath;
    if (!file) return;
    try {
      if (!fs.existsSync(file)) return;
      const stat = fs.statSync(file);
      if (stat.size >= this.maxBytes) {
        const backup = `${file}.1`;
        try {
          if (fs.existsSync(backup)) fs.unlinkSync(backup);
        } catch {}
        fs.renameSync(file, backup);
      }
    } catch {}
  }

  async _flushAsync() {
    if (this.flushing || !this.logDir) return;
    this.flushing = true;
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const batchCount = Math.min(50, this.queue.length);
        const batch = this.queue.slice(0, batchCount).join('');
        try {
          if (!this.dirReady) {
            await fs.promises.mkdir(this.logDir, { recursive: true });
            this.dirReady = true;
          }
          try {
            const st = await fs.promises.stat(this.filePath);
            if (st.size >= this.maxBytes) {
              const backup = `${this.filePath}.1`;
              await fs.promises.unlink(backup).catch(() => {});
              await fs.promises.rename(this.filePath, backup).catch(() => {});
            }
          } catch {}
          await fs.promises.appendFile(this.filePath, batch, 'utf8');
          this.queue.splice(0, batchCount);
        } catch {
          // Drop batch rather than crashing on read-only log paths
          this.queue.splice(0, batchCount);
          break;
        }
      }
    } finally {
      this.flushing = false;
      if (this.queue.length > 0 && !this.disposed && !this.flushTimer) {
        this.flushTimer = setImmediate(() => {
          this.flushTimer = null;
          this._flushAsync();
        });
      }
    }
  }

  /**
   * Synchronous flush for fatal exceptions and clean app shutdown.
   */
  flushSync() {
    if (this.flushTimer) {
      clearImmediate(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.logDir || this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.queue.length).join('');
    try {
      this._ensureDirSync();
      this._rotateIfNeededSync();
      fs.appendFileSync(this.filePath, batch, 'utf8');
    } catch {}
  }

  dispose() {
    this.flushSync();
    this.disposed = true;
  }
}

/**
 * Attach global process crash & rejection loggers without swallowing exit semantics.
 */
function attachGlobalErrorHandlers(logger) {
  const onUncaught = (err) => {
    logger.error('process', 'Uncaught exception', err);
    logger.flushSync();
  };
  const onRejection = (reason) => {
    logger.error('process', 'Unhandled promise rejection', reason instanceof Error ? reason : String(reason));
  };
  process.on('uncaughtException', onUncaught);
  process.on('unhandledRejection', onRejection);
  return () => {
    process.removeListener('uncaughtException', onUncaught);
    process.removeListener('unhandledRejection', onRejection);
  };
}

module.exports = {
  Logger,
  redactSecrets,
  attachGlobalErrorHandlers,
};
