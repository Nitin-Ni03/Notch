/* ============================================================================
 * Win-Notch 2.0 — Live Activity Watchers & Streaming File Operations
 *
 * Provides:
 *   1. DownloadsWatcher   : Monitors ~/Downloads for active browser/app temp
 *                           download files (.crdownload, .part, .partial, etc.)
 *                           with real-time size, speed (MB/s), and completion.
 *   2. transferFileWithProgress : Streams file copy/move operations while
 *                                 updating a high-priority 'file-op' activity.
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const { ActivityManager, PRIORITY } = require('./activity-manager');

const PARTIAL_EXTS = new Set([
  '.crdownload',
  '.part',
  '.partial',
  '.opdownload',
  '.download',
  '.ut!',
]);

function stripPartialExt(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (PARTIAL_EXTS.has(ext)) {
    return filename.slice(0, -ext.length) || filename;
  }
  return filename;
}

class DownloadsWatcher {
  constructor(downloadsDir, activityManager) {
    this.downloadsDir = downloadsDir;
    this.activityManager = activityManager;
    this.tracked = new Map(); // filename -> { id, finalName, bytes, lastBytes, lastAt, missingTicks }
    this.watcher = null;
    this.pollTimer = null;
    this.started = false;
  }

  start() {
    if (this.started || !this.downloadsDir) return;
    try {
      if (!fs.existsSync(this.downloadsDir)) return;
    } catch {
      return;
    }
    this.started = true;

    // Initial scan
    this._scan();

    // Event-driven watcher wakes up fast when downloads start
    try {
      this.watcher = fs.watch(this.downloadsDir, () => {
        this._ensurePolling();
      });
      this.watcher.on('error', () => {});
    } catch {}

    // Low-overhead fallback scan every 3s when idle
    this.pollTimer = setInterval(() => this._scan(), 3000);
  }

  stop() {
    this.started = false;
    if (this.watcher) {
      try { this.watcher.close(); } catch {}
      this.watcher = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.tracked.clear();
  }

  _ensurePolling() {
    if (!this.started) return;
    clearInterval(this.pollTimer);
    this._scan();
    // Poll faster while active downloads exist; slow back down when idle
    const intervalMs = this.tracked.size > 0 ? 750 : 3000;
    this.pollTimer = setInterval(() => this._scan(), intervalMs);
  }

  _scan() {
    let entries;
    try {
      entries = fs.readdirSync(this.downloadsDir, { withFileTypes: true });
    } catch {
      return;
    }

    const now = Date.now();
    const seen = new Set();
    const hadActive = this.tracked.size > 0;

    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!PARTIAL_EXTS.has(ext)) continue;

      const fullPath = path.join(this.downloadsDir, ent.name);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      seen.add(ent.name);
      const prev = this.tracked.get(ent.name);
      const finalName = stripPartialExt(ent.name);
      const actId = prev ? prev.id : `dl:${ent.name}`;
      let speedBps = 0;

      if (prev) {
        const dt = (now - prev.lastAt) / 1000;
        const db = stat.size - prev.lastBytes;
        if (dt > 0.1 && db >= 0) {
          speedBps = db / dt;
        }
      }

      const state = {
        id: actId,
        finalName,
        fullPath,
        bytes: stat.size,
        lastBytes: stat.size,
        lastAt: now,
        speedBps,
        startedAt: prev ? prev.startedAt : now,
      };
      this.tracked.set(ent.name, state);

      const speedTxt = speedBps > 100 ? ActivityManager.formatSpeed(speedBps) : 'Downloading';
      const sizeTxt = ActivityManager.formatBytes(stat.size);

      this.activityManager.upsert({
        id: actId,
        type: 'download',
        title: finalName,
        subtitle: speedTxt === 'Downloading' ? `${sizeTxt} downloaded` : `${sizeTxt} • ${speedTxt}`,
        status: 'active',
        statusLabel: 'Downloading',
        metricText: speedBps > 100 ? speedTxt : sizeTxt,
        detailText: sizeTxt,
        progress: null, // Browsers don't expose total size in temp filename
        indeterminate: true,
        priority: PRIORITY.HIGH,
        filePath: path.join(this.downloadsDir, finalName),
        appName: 'Downloads',
        source: 'system',
        dismissSignature: `dl:${ent.name}`,
        meta: { bytesDone: stat.size, speedBps },
      });
    }

    // Handle downloads that disappeared (finished renaming OR cancelled)
    for (const [name, info] of this.tracked.entries()) {
      if (seen.has(name)) continue;
      this.tracked.delete(name);
      const finalPath = path.join(this.downloadsDir, info.finalName);
      let completed = false;
      try {
        completed = fs.existsSync(finalPath);
      } catch {}

      if (completed) {
        let finalSize = info.bytes;
        try { finalSize = fs.statSync(finalPath).size; } catch {}
        this.activityManager.complete(info.id, {
          statusLabel: 'Downloaded',
          subtitle: `${ActivityManager.formatBytes(finalSize)} • Saved to Downloads`,
          metricText: 'Done',
          autoDismissMs: 7000,
        });
      } else {
        this.activityManager.remove(info.id);
      }
    }

    const hasActiveNow = this.tracked.size > 0;
    if (hadActive !== hasActiveNow) {
      clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => this._scan(), hasActiveNow ? 750 : 3000);
    }
  }
}

/**
 * Resolve a non-colliding destination path if a file with the same name exists.
 */
function resolveUniqueDest(destDir, filename) {
  let candidate = path.join(destDir, filename);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(filename);
  const base = filename.slice(0, filename.length - ext.length);
  for (let i = 1; i < 999; i++) {
    candidate = path.join(destDir, `${base} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(destDir, `${base}-${Date.now()}${ext}`);
}

/**
 * Stream copy or move a file with real-time progress reported to ActivityManager.
 */
async function transferFileWithProgress({ srcPath, destDir, mode = 'copy', activityManager }) {
  if (!srcPath || !destDir) return { ok: false, error: 'Missing source or destination path.' };
  if (!fs.existsSync(srcPath)) return { ok: false, error: 'Source file does not exist.' };
  if (!fs.existsSync(destDir)) return { ok: false, error: 'Destination folder does not exist.' };

  const stat = fs.statSync(srcPath);
  if (!stat.isFile()) return { ok: false, error: 'Only files are supported for live transfer.' };

  const filename = path.basename(srcPath);
  const destPath = resolveUniqueDest(destDir, filename);
  const isMove = mode === 'move';
  const totalBytes = Math.max(0, stat.size);
  const actId = `fileop:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const verb = isMove ? 'Moving' : 'Copying';
  const doneVerb = isMove ? 'Moved' : 'Copied';

  activityManager.upsert({
    id: actId,
    type: 'file-op',
    title: filename,
    subtitle: `${verb} to ${path.basename(destDir) || destDir}`,
    status: 'active',
    statusLabel: verb,
    metricText: '0%',
    detailText: `0 B / ${ActivityManager.formatBytes(totalBytes)}`,
    progress: 0,
    indeterminate: false,
    priority: PRIORITY.HIGH + 2,
    filePath: destPath,
    source: 'user',
    meta: { bytesDone: 0, bytesTotal: totalBytes, mode },
  });

  // Fast atomic rename when moving on same drive if small? Still stream/report smoothly!
  return new Promise((resolve) => {
    const startAt = Date.now();
    let bytesDone = 0;
    let lastReportAt = 0;

    const readStream = fs.createReadStream(srcPath, { highWaterMark: 256 * 1024 });
    const writeStream = fs.createWriteStream(destPath);

    const fail = (err) => {
      try { readStream.destroy(); } catch {}
      try { writeStream.destroy(); } catch {}
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
      activityManager.upsert({
        id: actId,
        status: 'error',
        statusLabel: 'Failed',
        subtitle: String(err?.message || err || 'Transfer error').slice(0, 120),
        progress: null,
        indeterminate: false,
        autoDismissMs: 6000,
      });
      resolve({ ok: false, error: String(err?.message || err) });
    };

    readStream.on('error', fail);
    writeStream.on('error', fail);

    readStream.on('data', (chunk) => {
      bytesDone += chunk.length;
      const now = Date.now();
      if (now - lastReportAt < 90 && bytesDone < totalBytes) return;
      lastReportAt = now;

      const elapsedSec = Math.max(0.05, (now - startAt) / 1000);
      const speedBps = bytesDone / elapsedSec;
      const pct = totalBytes > 0 ? Math.min(99.5, (bytesDone / totalBytes) * 100) : 100;
      const remBytes = Math.max(0, totalBytes - bytesDone);
      const etaSec = speedBps > 0 ? Math.ceil(remBytes / speedBps) : 0;

      activityManager.upsert({
        id: actId,
        progress: pct,
        metricText: `${Math.round(pct)}%`,
        subtitle: `${ActivityManager.formatSpeed(speedBps)}${etaSec > 0 ? ` • ${etaSec}s left` : ''}`,
        detailText: `${ActivityManager.formatBytes(bytesDone)} / ${ActivityManager.formatBytes(totalBytes)}`,
        meta: { bytesDone, bytesTotal: totalBytes, speedBps, etaSec },
      });
    });

    writeStream.on('finish', () => {
      if (isMove) {
        try {
          fs.unlinkSync(srcPath);
        } catch (err) {
          return fail(err);
        }
      }
      activityManager.complete(actId, {
        statusLabel: doneVerb,
        subtitle: `${ActivityManager.formatBytes(totalBytes)} • ${path.basename(destDir) || destDir}`,
        detailText: `${doneVerb} cleanly`,
        autoDismissMs: 6500,
      });
      resolve({ ok: true, destPath, id: actId });
    });

    readStream.pipe(writeStream);
  });
}

module.exports = {
  DownloadsWatcher,
  transferFileWithProgress,
};
