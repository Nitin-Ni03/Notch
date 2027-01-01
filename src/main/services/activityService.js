/* ============================================================================
 * Win-Notch 2.0 — Live Activity Service
 *
 * Coordinates ActivityManager, DownloadsWatcher, streaming file transfers,
 * battery/media/active-app feeders, and focus timer synchronization.
 * ========================================================================== */

const { ActivityManager, PRIORITY } = require('../../activity-manager');
const { DownloadsWatcher, transferFileWithProgress } = require('../../activity-watchers');
const { TOPICS } = require('../eventBus');

class ActivityService {
  constructor({ eventBus, storeService, downloadsPath, logger }) {
    this.eventBus = eventBus;
    this.storeService = storeService;
    this.downloadsPath = downloadsPath;
    this.logger = logger;

    this.manager = new ActivityManager({ maxActivities: 24, defaultAutoDismissMs: 6000 });
    this.downloadsWatcher = null;
    this.prevChargingState = null;
    this.lastActiveAppKey = '';
    this.chargingBurstUntil = 0;
    this.unsubscribes = [];
  }

  start() {
    this.manager.on('change', (snapshot) => {
      this.eventBus.publish(TOPICS.ACTIVITY_UPDATED, snapshot);
    });

    this.unsubscribes.push(
      this.eventBus.subscribe(TOPICS.BRIDGE_POLL, ({ raw }) => {
        if (raw) this._syncFromBridge(raw);
      })
    );

    this.unsubscribes.push(
      this.eventBus.subscribe(TOPICS.MEDIA_UPDATED, ({ media }) => {
        if (media) this._syncMedia(media);
      })
    );

    this.unsubscribes.push(
      this.eventBus.subscribe(TOPICS.SETTINGS_UPDATED, (settings) => {
        if (!settings.trackActiveAppActivity) {
          this.manager.remove('sys:app');
          this.lastActiveAppKey = '';
        }
        this._syncDownloadsWatcherState(settings.downloadsWatcherEnabled !== false);
      })
    );

    const initialSettings = this.storeService.getSettings();
    this._syncDownloadsWatcherState(initialSettings.downloadsWatcherEnabled !== false);
  }

  _syncDownloadsWatcherState(enabled) {
    if (enabled && !this.downloadsWatcher && this.downloadsPath) {
      try {
        this.downloadsWatcher = new DownloadsWatcher(this.downloadsPath, this.manager);
        this.downloadsWatcher.start();
      } catch (err) {
        if (this.logger) this.logger.warn('activity', 'Failed to start DownloadsWatcher', err);
      }
    } else if (!enabled && this.downloadsWatcher) {
      this.downloadsWatcher.stop();
      this.downloadsWatcher = null;
    }
  }

  _syncMedia(m) {
    if (m.hasSession && (m.title || m.isPlaying)) {
      const dur = m.durationMs || 0;
      const pct = dur > 0 ? Math.max(0, Math.min(100, (m.positionMs / dur) * 100)) : null;
      const title = m.title || 'Now Playing';
      this.manager.upsert({
        id: 'sys:media',
        type: 'media',
        title,
        subtitle: [m.artist, m.appName].filter(Boolean).join(' • ') || (m.isPlaying ? 'Playing' : 'Paused'),
        status: m.isPlaying ? 'active' : 'paused',
        statusLabel: m.isPlaying ? 'Playing' : 'Paused',
        metricText: m.isPlaying ? 'Live' : 'Paused',
        detailText: dur > 0
          ? `${Math.floor((m.positionMs || 0) / 60000)}:${String(Math.floor(((m.positionMs || 0) % 60000) / 1000)).padStart(2, '0')} / ${Math.floor(dur / 60000)}:${String(Math.floor((dur % 60000) / 1000)).padStart(2, '0')}`
          : (m.appName || ''),
        progress: pct,
        indeterminate: false,
        priority: m.isPlaying ? (PRIORITY.MEDIUM + 6) : (PRIORITY.LOW - 4),
        thumbnail: m.thumbnail || null,
        appName: m.appName || 'Media',
        source: 'system',
        dismissSignature: `media:${title}:${m.isPlaying ? 1 : 0}`,
      });
    } else {
      this.manager.remove('sys:media');
    }
  }

  _syncJobs(system) {
    const settings = this.storeService.getSettings();
    const current = new Set();
    const now=Date.now();
    for(const {at,title} of settings.agenda||[]){
      const delta=at-now;
      if(delta>900000||delta< -60000) continue;
      const id='meeting:'+at+':'+title;
      current.add(id);
      this.manager.upsert({id,type:'alert',title,
        subtitle:delta>0?'Starts in '+Math.ceil(delta/60000)+' min':'Starting now',
        priority:delta<120000?99:76,dismissSignature:id});
    }
    if (settings.watchJobs) {
      for (const job of system.jobs || []) {
        const id = 'job:' + job.id;
        current.add(id);
        const type = job.type || 'build';
        const status = job.state === 'Suspended' ? 'paused' : job.state === 'Error' ? 'error' : 'active';
        this.manager.upsert({ id, type, title: job.name, status,
          subtitle: job.state ? 'Windows BITS' : type === 'install' ? 'MSI transaction in progress' : 'Process detected · outcome unknown',
          statusLabel: job.state || 'Running', progress: job.progress ?? null,
          indeterminate: job.progress == null, priority: 68, dismissSignature: id });
      }
    }
    for (const id of this.jobs || []) if (!current.has(id)) this.manager.remove(id);
    this.jobs = current;
    if (settings.networkActivity && Math.max(system.tx, system.rx) >= 1048576) {
      this.manager.upsert({ id: 'sys:net', type: 'network', title: system.netName,
        subtitle: 'Network traffic', metricText: '↓ ' + ActivityManager.formatSpeed(system.rx) +
          ' ↑ ' + ActivityManager.formatSpeed(system.tx), priority: 35, dismissSignature: 'traffic' });
    } else this.manager.remove('sys:net');
    for(const [field,label] of [['cpu','CPU'],['gpu','GPU'],['ramPct','Memory']]){
      const id='load:'+field;
      const value=system[field];
      if(Number.isFinite(value)&&value>=95){
        this.manager.upsert({id,type:'alert',title:label+' under heavy load',
          subtitle:value+'% in use',progress:value,priority:84,dismissSignature:'high'});
      }else if(!Number.isFinite(value)||value<85)this.manager.remove(id);
    }
    if (system.freeGb != null && system.freeGb < 5) {
      this.manager.upsert({ id: 'sys:disk', type: 'alert', title: 'Low storage',
        subtitle: system.freeGb + ' GB available', priority: 90, dismissSignature: 'low' });
    } else this.manager.remove('sys:disk');
  }

  _syncFromBridge(res) {
    if (res.system) this._syncJobs(res.system);
    if (res.system && res.system.hasBattery) {
      const s = res.system;
      const now = Date.now();
      if (this.prevChargingState !== null && this.prevChargingState !== s.charging) {
        this.chargingBurstUntil = now + 8000;
      }
      this.prevChargingState = Boolean(s.charging);

      const isLow = !s.charging && s.batteryPct <= 20;
      const isCritical = !s.charging && s.batteryPct <= 12;

      if (s.charging || isLow || now < this.chargingBurstUntil) {
        const remTxt = (!s.charging && s.minutesLeft > 0)
          ? `${Math.floor(s.minutesLeft / 60)}h ${s.minutesLeft % 60}m left`
          : (s.charging ? (s.batteryPct >= 100 ? 'Fully charged' : 'Plugged in') : isLow ? 'Connect charger soon' : 'Charging stopped');

        this.manager.upsert({
          id: 'sys:battery',
          type: 'battery',
          title: s.charging
            ? (s.batteryPct >= 100 ? 'Battery Fully Charged' : 'Charging Battery')
            : isLow ? 'Low Battery Warning' : 'Battery power',
          subtitle: remTxt,
          status: 'active',
          statusLabel: s.charging ? 'Charging' : isLow ? 'Low' : 'Battery',
          metricText: s.charging ? `⚡ ${s.batteryPct}%` : `${s.batteryPct}%`,
          detailText: `${s.batteryPct}%`,
          progress: s.batteryPct,
          indeterminate: false,
          priority: isCritical
            ? PRIORITY.CRITICAL
            : (isLow ? (PRIORITY.HIGH + 10) : (now < this.chargingBurstUntil ? PRIORITY.HIGH + 4 : PRIORITY.LOW + 6)),
          accent: isLow ? '#f87171' : '#34d399',
          source: 'system',
          dismissSignature: `bat:${s.charging ? 1 : 0}:${isLow ? 'low' : 'ok'}:${Math.floor(s.batteryPct / 10)}`,
        });
      } else {
        this.manager.remove('sys:battery');
      }
    }

    if (res.system && !res.system.hasBattery) this.manager.remove('sys:battery');
    const settings = this.storeService.getSettings();
    if (settings.trackActiveAppActivity && res.activeApp && res.activeApp.appLabel) {
      const appInfo = res.activeApp;
      const key = `${appInfo.processName}|${appInfo.title || ''}`;
      if (key !== this.lastActiveAppKey) {
        this.lastActiveAppKey = key;
        let sub = appInfo.title || 'Active window';
        if (sub.length > 68) sub = `${sub.slice(0, 65)}...`;
        this.manager.upsert({
          id: 'sys:app',
          type: 'app',
          title: appInfo.appLabel,
          subtitle: sub,
          status: 'active',
          statusLabel: 'Active App',
          metricText: appInfo.appLabel,
          progress: null,
          indeterminate: false,
          priority: PRIORITY.AMBIENT,
          appName: appInfo.appLabel,
          source: 'app',
          dismissSignature: `app:${appInfo.processName}`,
        });
      }
    } else if (!settings.trackActiveAppActivity) {
      this.manager.remove('sys:app');
    }
  }

  syncTimer(t) {
    if (!t || typeof t !== 'object' || !t.visible) {
      this.manager.remove('sys:timer');
      return;
    }
    const isCountdown = t.mode === 'countdown';
    const totalSec = Math.max(0, Number(t.totalSec) || 0);
    const remainingSec = Math.max(0, Number(t.remainingSec) || 0);
    const elapsedSec = Math.max(0, Number(t.elapsedSec) || 0);
    const pct = isCountdown && totalSec > 0
      ? Math.max(0, Math.min(100, ((totalSec - remainingSec) / totalSec) * 100))
      : ((elapsedSec % 60) / 60) * 100;
    this.manager.upsert({
      id: 'sys:timer',
      type: isCountdown ? 'focus' : 'timer',
      title: isCountdown ? 'Focus Timer' : 'Stopwatch',
      subtitle: t.running ? (isCountdown ? 'Deep work session active' : 'Counting elapsed time') : 'Paused',
      status: t.running ? 'active' : 'paused',
      statusLabel: t.running ? (isCountdown ? 'Focusing' : 'Running') : 'Paused',
      metricText: typeof t.displayText === 'string' ? t.displayText.slice(0, 20) : '',
      detailText: isCountdown ? `${Math.round(totalSec / 60)}m session` : 'Elapsed',
      progress: pct,
      indeterminate: false,
      priority: t.running ? (PRIORITY.MEDIUM + 14) : PRIORITY.LOW + 4,
      source: 'system',
      dismissSignature: `timer:${t.mode}:${t.running ? 1 : 0}:${totalSec}`,
    });
  }

  transferFile(srcPath, destDir, mode) {
    return transferFileWithProgress({
      srcPath,
      destDir,
      mode,
      activityManager: this.manager,
    });
  }

  getSnapshot() { return this.manager.getSnapshot(); }
  register(payload) { return this.manager.register(payload); }
  update(id, patch) { return this.manager.update(id, patch); }
  complete(id, opts) { return this.manager.complete(id, opts); }
  dismiss(id) { return this.manager.dismiss(id, true); }
  pin(id, pinned) { return this.manager.pin(id, pinned); }
  cycle(direction) { return this.manager.cycleFeatured(direction); }
  clearCompleted() { return this.manager.clearCompleted(); }

  dispose() {
    while (this.unsubscribes.length) {
      const u = this.unsubscribes.pop();
      try { u(); } catch {}
    }
    if (this.downloadsWatcher) {
      this.downloadsWatcher.stop();
      this.downloadsWatcher = null;
    }
    this.manager.dispose();
  }
}

module.exports = {
  ActivityService,
};
