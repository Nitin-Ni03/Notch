/* ============================================================================
 * Win-Notch 2.0 — Modular Smart Live Activity Manager
 *
 * Manages registration, real-time updates, priority sorting, pinning,
 * completion, auto-dismissal, and user dismissal for all Live Activity types:
 *   - 'media'    : Music/video playback (fed from WinRT GSMTC)
 *   - 'download' : Browser/file downloads (fed from Downloads watcher)
 *   - 'file-op'  : File copy/move progress (fed from streaming file engine)
 *   - 'timer'    : Focus timer / stopwatch countdown
 *   - 'battery'  : Battery charging / low-battery status
 *   - 'task'     : Background task progress
 *   - 'app'      : Foreground / application-specific activity
 * ========================================================================== */

const EventEmitter = require('events');

const PRIORITY = {
  CRITICAL: 100,
  HIGH: 80,
  MEDIUM: 60,
  LOW: 40,
  AMBIENT: 20,
};

const VALID_TYPES = new Set([
  'media',
  'download',
  'file-op', 'upload', 'install', 'build', 'network', 'ai', 'alert', 'focus',
  'timer',
  'battery',
  'task',
  'app',
]);

class ActivityManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxActivities = options.maxActivities || 24;
    this.defaultAutoDismissMs = options.defaultAutoDismissMs || 5500;
    this.activities = new Map();
    // Remember dismissed auto-activity keys + state signature so dismissed
    // steady-state activities don't immediately pop back until state changes.
    this.dismissedSignatures = new Map();
    this.dismissTimers = new Map();
    this.emitTimer = null;
    this.throttleMs = options.throttleMs || 80;
    this.selectedId = null; // User-cycled featured activity in compact pill
  }

  /**
   * Format bytes per second into a human-friendly speed string.
   */
  static formatSpeed(bps) {
    if (!Number.isFinite(bps) || bps <= 0) return '';
    if (bps < 1024) return `${Math.round(bps)} B/s`;
    if (bps < 1048576) return `${(bps / 1024).toFixed(1)} KB/s`;
    if (bps < 1073741824) return `${(bps / 1048576).toFixed(1)} MB/s`;
    return `${(bps / 1073741824).toFixed(2)} GB/s`;
  }

  /**
   * Format bytes into a concise size label.
   */
  static formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
  }

  /**
   * Register or update a Live Activity.
   * Respects `dismissSignature` so an auto-activity dismissed by the user
   * stays hidden until its signature changes meaningfully (e.g., new song,
   * plug/unplug transition, timer restarted).
   */
  upsert(input) {
    if (!input || typeof input !== 'object') return null;

    const now = Date.now();
    const id = input.id
      ? String(input.id)
      : `act:${input.type || 'task'}:${now}-${Math.random().toString(36).slice(2, 6)}`;

    // Respect prior user dismissal while signature is unchanged
    if (input.dismissSignature !== undefined && !input.force) {
      const prevSig = this.dismissedSignatures.get(id);
      if (prevSig !== undefined && prevSig === input.dismissSignature) {
        return null;
      }
      // Signature changed -> un-suppress so the fresh state shows up cleanly
      if (prevSig !== undefined && prevSig !== input.dismissSignature) {
        this.dismissedSignatures.delete(id);
      }
    }

    const existing = this.activities.get(id);
    const type = VALID_TYPES.has(input.type)
      ? input.type
      : (existing ? existing.type : 'task');

    const progress = this._normalizeProgress(input, existing);
    const priority = Number.isFinite(input.priority)
      ? Math.max(0, Math.min(120, Math.round(input.priority)))
      : (existing ? existing.priority : this._defaultPriorityForType(type));

    const raw = input.status || existing?.status || 'active';
    const status = raw === 'running' ? 'active' : raw === 'failed' ? 'error' : raw;
    const record = {
      id,
      type,
      title: input.title !== undefined ? String(input.title).slice(0, 140) : (existing?.title || 'Activity'),
      subtitle: input.subtitle !== undefined ? String(input.subtitle).slice(0, 180) : (existing?.subtitle || ''),
      status,
      state: status === 'active' ? 'running' : status === 'error' ? 'failed' : status,
      actions: ['pin', ...(input.dismissible === false ? [] : ['dismiss']),
        ...(type === 'media' ? ['toggle','prev','next'] : []),
        ...(type === 'timer' || type === 'focus' ? ['toggle','extend'] : [])],
      statusLabel: input.statusLabel !== undefined ? String(input.statusLabel).slice(0, 32) : (existing?.statusLabel || ''),
      metricText: input.metricText !== undefined ? String(input.metricText).slice(0, 32) : (existing?.metricText || ''),
      detailText: input.detailText !== undefined ? String(input.detailText).slice(0, 80) : (existing?.detailText || ''),
      progress, // null = indeterminate/no bar, 0..100 = determinate
      indeterminate: input.indeterminate !== undefined ? Boolean(input.indeterminate) : Boolean(existing?.indeterminate),
      priority,
      pinned: input.pinned !== undefined ? Boolean(input.pinned) : Boolean(existing?.pinned),
      dismissible: input.dismissible !== undefined ? Boolean(input.dismissible) : (existing ? existing.dismissible : true),
      thumbnail: input.thumbnail !== undefined ? input.thumbnail : (existing?.thumbnail || null),
      accent: input.accent !== undefined ? input.accent : (existing?.accent || null),
      filePath: input.filePath !== undefined ? input.filePath : (existing?.filePath || null),
      appName: input.appName !== undefined ? String(input.appName).slice(0, 60) : (existing?.appName || ''),
      source: input.source || existing?.source || 'system', // 'system' | 'user' | 'app'
      meta: { ...(existing?.meta || {}), ...(input.meta || {}) },
      dismissSignature: input.dismissSignature !== undefined ? input.dismissSignature : existing?.dismissSignature,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      completedAt: input.status === 'completed' ? (existing?.completedAt || now) : null,
      autoDismissMs: input.autoDismissMs !== undefined ? input.autoDismissMs : (existing?.autoDismissMs || null),
    };

    this.activities.set(id, record);
    this._enforceLimit();

    if (record.status === 'completed' && record.autoDismissMs !== 0) {
      this._scheduleAutoDismiss(id, record.autoDismissMs || this.defaultAutoDismissMs);
    } else if (record.status !== 'completed') {
      this._clearAutoDismiss(id);
    }

    this._scheduleEmit();
    return record;
  }

  /**
   * Alias for upsert() to match registration terminology cleanly.
   */
  register(input) {
    return this.upsert(input);
  }

  /**
   * Partial update of an existing activity. Returns null if not found.
   */
  update(id, patch) {
    const existing = this.activities.get(String(id));
    if (!existing) return null;
    return this.upsert({ ...patch, id: existing.id });
  }

  /**
   * Mark an activity as completed and schedule auto-dismissal.
   */
  complete(id, opts = {}) {
    const existing = this.activities.get(String(id));
    if (!existing) return null;
    return this.upsert({
      id: existing.id,
      status: 'completed',
      statusLabel: opts.statusLabel || 'Done',
      progress: 100,
      indeterminate: false,
      metricText: opts.metricText || '100%',
      subtitle: opts.subtitle !== undefined ? opts.subtitle : existing.subtitle,
      detailText: opts.detailText !== undefined ? opts.detailText : existing.detailText,
      autoDismissMs: opts.autoDismissMs !== undefined ? opts.autoDismissMs : this.defaultAutoDismissMs,
      priority: opts.priority !== undefined ? opts.priority : Math.max(existing.priority, PRIORITY.MEDIUM),
    });
  }

  /**
   * Pin or unpin an activity so it stays featured in the compact pill.
   */
  pin(id, pinned) {
    const existing = this.activities.get(String(id));
    if (!existing) return null;
    const nextPinned = typeof pinned === 'boolean' ? pinned : !existing.pinned;
    // Only one pinned live activity at a time keeps compact selection predictable
    if (nextPinned) {
      for (const act of this.activities.values()) {
        if (act.id !== existing.id && act.pinned) {
          act.pinned = false;
        }
      }
      this.selectedId = existing.id;
    } else if (this.selectedId === existing.id) {
      this.selectedId = null;
    }
    existing.pinned = nextPinned;
    existing.updatedAt = Date.now();
    this._scheduleEmit(true);
    return existing;
  }

  /**
   * Dismiss an activity. If `rememberSignature` is true and the activity has a
   * dismissSignature, it stays suppressed until its underlying state changes.
   */
  dismiss(id, rememberSignature = true) {
    const key = String(id);
    const existing = this.activities.get(key);
    if (!existing) return false;

    this._clearAutoDismiss(key);
    if (rememberSignature && existing.dismissSignature !== undefined) {
      this.dismissedSignatures.set(key, existing.dismissSignature);
    }
    this.activities.delete(key);
    if (this.selectedId === key) this.selectedId = null;
    this._scheduleEmit(true);
    return true;
  }

  /**
   * Remove an auto-activity silently when its underlying source disappears
   * (without adding it to dismissedSignatures).
   */
  remove(id) {
    this.dismissedSignatures.delete(String(id));
    return this.dismiss(id, false);
  }

  /**
   * Cycle which activity is featured in the compact pill.
   */
  cycleFeatured(direction = 1) {
    const list = this.getActiveList();
    if (list.length <= 1) {
      this.selectedId = list[0]?.id || null;
      return this.selectedId;
    }
    const curId = this.getFeatured()?.id;
    const curIdx = Math.max(0, list.findIndex((a) => a.id === curId));
    const nextIdx = (curIdx + (direction >= 0 ? 1 : -1) + list.length) % list.length;
    this.selectedId = list[nextIdx].id;
    this._scheduleEmit(true);
    return this.selectedId;
  }

  /**
   * Clear all completed or errored activities.
   */
  clearCompleted() {
    let removed = 0;
    for (const [id, act] of this.activities.entries()) {
      if (act.status === 'completed' || ['error','cancelled'].includes(act.status)) {
        this._clearAutoDismiss(id);
        this.activities.delete(id);
        if (this.selectedId === id) this.selectedId = null;
        removed++;
      }
    }
    if (removed > 0) this._scheduleEmit(true);
    return removed;
  }

  /**
   * Clear all dismissible activities.
   */
  clearAll() {
    for (const [id, act] of this.activities.entries()) {
      this._clearAutoDismiss(id);
      if (act.dismissSignature !== undefined) {
        this.dismissedSignatures.set(id, act.dismissSignature);
      }
      this.activities.delete(id);
    }
    this.selectedId = null;
    this._scheduleEmit(true);
  }

  /**
   * Get sorted list of all activities:
   *   pinned first -> active before paused before ambient/completed -> priority -> recency
   */
  getAll() {
    const statusWeight = (s) => {
      if (s === 'active') return 3;
      if (s === 'paused') return 2;
      if (s === 'completed') return 1;
      return 0;
    };
    return Array.from(this.activities.values()).sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.priority !== b.priority) return b.priority - a.priority;
      const sw = statusWeight(b.status) - statusWeight(a.status);
      if (sw !== 0) return sw;
      return b.updatedAt - a.updatedAt;
    });
  }

  /**
   * Get non-completed activities for compact pill display & cycling.
   */
  getActiveList() {
    return this.getAll().filter((a) => !['completed','cancelled','error'].includes(a.status));
  }

  /**
   * Determine the featured activity for the compact collapsed pill.
   */
  getFeatured() {
    const list = this.getAll().filter(a => !['cancelled', 'error'].includes(a.status));
    if (!list.length) return null;

    // Pinned item always wins
    const pinned = list.find((a) => a.pinned);
    if (pinned) return pinned;

    // Respect user-cycled selection while it still exists
    if (this.selectedId) {
      const selected = list.find((a) => a.id === this.selectedId);
      if (selected) return selected;
      this.selectedId = null;
    }

    return list[0];
  }

  /**
   * Snapshot payload sent cleanly over Electron IPC to renderer.
   */
  getSnapshot() {
    const list = this.getAll();
    const activeCount = list.filter((a) => a.status === 'active').length;
    const featured = this.getFeatured();
    return {
      activities: list,
      featuredId: featured ? featured.id : null,
      activeCount,
      totalCount: list.length,
    };
  }

  dispose() {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    for (const timer of this.dismissTimers.values()) {
      clearTimeout(timer);
    }
    this.dismissTimers.clear();
  }

  // ---------------- Internals ----------------
  _defaultPriorityForType(type) {
    switch (type) {
      case 'file-op':  return PRIORITY.HIGH;
      case 'download': return PRIORITY.HIGH;
      case 'timer':    return PRIORITY.MEDIUM + 12;
      case 'media':    return PRIORITY.MEDIUM + 5;
      case 'battery':  return PRIORITY.MEDIUM;
      case 'task':     return PRIORITY.LOW + 10;
      case 'app':      return PRIORITY.AMBIENT;
      default:         return PRIORITY.LOW;
    }
  }

  _normalizeProgress(input, existing) {
    if (input.progress === null) return null;
    if (typeof input.progress === 'number' && Number.isFinite(input.progress)) {
      return Math.max(0, Math.min(100, Math.round(input.progress * 10) / 10));
    }
    if (input.meta && Number.isFinite(input.meta.bytesDone) && Number.isFinite(input.meta.bytesTotal) && input.meta.bytesTotal > 0) {
      return Math.max(0, Math.min(100, Math.round((input.meta.bytesDone / input.meta.bytesTotal) * 1000) / 10));
    }
    return existing ? existing.progress : null;
  }

  _scheduleAutoDismiss(id, delayMs) {
    this._clearAutoDismiss(id);
    const timer = setTimeout(() => {
      this.dismissTimers.delete(id);
      if (this.activities.has(id)) {
        this.activities.delete(id);
        if (this.selectedId === id) this.selectedId = null;
        this._scheduleEmit(true);
      }
    }, Math.max(500, delayMs));
    this.dismissTimers.set(id, timer);
  }

  _clearAutoDismiss(id) {
    const prev = this.dismissTimers.get(id);
    if (prev) {
      clearTimeout(prev);
      this.dismissTimers.delete(id);
    }
  }

  _enforceLimit() {
    if (this.activities.size <= this.maxActivities) return;
    const sorted = this.getAll();
    // Drop lowest-priority non-pinned tail entries first
    for (let i = sorted.length - 1; i >= 0 && this.activities.size > this.maxActivities; i--) {
      if (!sorted[i].pinned) {
        this._clearAutoDismiss(sorted[i].id);
        this.activities.delete(sorted[i].id);
      }
    }
  }

  _scheduleEmit(immediate = false) {
    if (immediate) {
      if (this.emitTimer) {
        clearTimeout(this.emitTimer);
        this.emitTimer = null;
      }
      this.emit('change', this.getSnapshot());
      return;
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit('change', this.getSnapshot());
    }, this.throttleMs);
  }
}

module.exports = {
  ActivityManager,
  PRIORITY,
};
