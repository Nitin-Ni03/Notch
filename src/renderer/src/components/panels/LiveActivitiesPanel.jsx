/* ============================================================================
 * Win-Notch 2.0 — Smart Live Activities Panel
 *
 * Renders priority-sorted live activities (media, downloads, file copy/move,
 * focus timer, battery charging/low, background tasks, foreground app) with
 * inline controls, Pin-to-pill, Dismiss, and inline activity/transfer creator.
 * ========================================================================== */

import useQuietMotion from '../useQuietMotion';
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  BatteryCharging,
  Download,
  FileUp,
  FolderOpen,
  Monitor,
  Music2,
  Pause,
  Pin,
  Play,
  Plus,
  SkipForward,
  Timer,
  X,
} from 'lucide-react';
import { useNotchStore, playNotchTone } from '../../store/useNotchStore';

function TypeIcon({ type }) {
  const cls = 'w-4 h-4';
  switch (type) {
    case 'media':
      return <Music2 className={cls} />;
    case 'download':
      return <Download className={cls} />;
    case 'file-op':
      return <FileUp className={cls} />;
    case 'timer':
      return <Timer className={cls} />;
    case 'battery':
      return <BatteryCharging className={cls} />;
    case 'app':
      return <Monitor className={cls} />;
    default:
      return <Activity className={cls} />;
  }
}

export default function LiveActivitiesPanel() {
  const quiet = useQuietMotion();
  const live = useNotchStore((s) => s.live);
  const timer = useNotchStore((s) => s.timer);
  const startTimer = useNotchStore((s) => s.startTimer);
  const stopTimer = useNotchStore((s) => s.stopTimer);
  const addTimerMinute = useNotchStore((s) => s.addTimerMinute);
  const triggerMascot = useNotchStore((s) => s.triggerMascot);

  const [filter, setFilter] = useState('all');
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSecs, setTaskSecs] = useState(30);
  const intervalsRef = useRef(new Map());

  useEffect(() => {
    return () => {
      for (const iv of intervalsRef.current.values()) clearInterval(iv);
      intervalsRef.current.clear();
    };
  }, []);

  const all = live.activities || [];
  const filtered = all.filter((a) => {
    if (filter === 'active') return a.status === 'active' || a.status === 'paused';
    if (filter === 'completed') return a.status === 'completed' || a.status === 'error';
    return true;
  });

  const handleLaunchTask = async (e) => {
    e.preventDefault();
    const title = taskTitle.trim() || 'Background Task';
    const totalSec = Math.max(5, Math.min(3600, Number(taskSecs) || 30));
    const taskId = `task:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setTaskTitle('');
    setCreatorOpen(false);

    await window.notch?.registerActivity({
      id: taskId,
      type: 'task',
      title,
      subtitle: 'Running in background',
      status: 'active',
      statusLabel: 'Running',
      progress: 0,
      metricText: '0%',
      detailText: `${totalSec}s left`,
      priority: 76,
      source: 'user',
    });

    let elapsed = 0;
    const iv = setInterval(() => {
      elapsed += 1;
      const pct = Math.min(100, (elapsed / totalSec) * 100);
      const rem = Math.max(0, totalSec - elapsed);
      if (elapsed >= totalSec) {
        clearInterval(iv);
        intervalsRef.current.delete(taskId);
        window.notch?.completeActivity(taskId, {
          statusLabel: 'Finished',
          subtitle: `Completed in ${totalSec}s`,
          detailText: 'Done',
          autoDismissMs: 7000,
        });
        playNotchTone('chime');
        triggerMascot('happy', 1000);
      } else {
        window.notch?.updateActivity(taskId, {
          progress: pct,
          metricText: `${Math.round(pct)}%`,
          detailText: `${rem}s left`,
        });
      }
    }, 1000);
    intervalsRef.current.set(taskId, iv);
  };

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-[var(--surface)] border border-[var(--border)] p-0.5 rounded-xl">
          {['all', 'active', 'completed'].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize transition-colors ${
                filter === k
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              {k === 'completed' ? 'Done' : k}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)] tabular">
            {live.activeCount || 0} active • {all.length} total
          </span>
          <button
            type="button"
            onClick={() => window.notch?.clearCompletedActivities()}
            className="text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] px-2 py-1 rounded-lg hover:bg-[var(--surface)]"
          >
            Clear done
          </button>
          <button
            type="button"
            onClick={() => setCreatorOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[11px] font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Activity
          </button>
        </div>
      </div>

      {/* Inline Quick Activity Creator */}
      {creatorOpen && (
        <form
          onSubmit={handleLaunchTask}
          className="p-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Background task name (e.g. Build export)..."
              maxLength={80}
              className="flex-1 px-2.5 py-1.5 rounded-xl bg-black/25 border border-[var(--border)] text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <input
              type="number"
              min="5"
              max="3600"
              value={taskSecs}
              onChange={(e) => setTaskSecs(e.target.value)}
              className="w-16 px-2 py-1.5 rounded-xl bg-black/25 border border-[var(--border)] text-[12px] text-center text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <span className="text-[11px] text-[var(--text-muted)]">sec</span>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[11.5px] font-semibold"
            >
              Track
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCreatorOpen(false);
                window.notch?.pickAndTransferFile('copy');
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]"
            >
              Copy File Live
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatorOpen(false);
                window.notch?.pickAndTransferFile('move');
              }}
              className="px-2.5 py-1 rounded-lg bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]"
            >
              Move File Live
            </button>
            <button
              type="button"
              onClick={() => setCreatorOpen(false)}
              className="ml-auto text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Activity Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1.5 pr-1">
        {filtered.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--text-muted)] text-center px-6">
            {filter === 'completed'
              ? 'No completed activities yet.'
              : 'No live activities active right now. Play media, start Focus Timer, or tap + Activity.'}
          </div>
        ) : (
          filtered.map((act) => {
            const pct = typeof act.progress === 'number' ? Math.max(0, Math.min(100, act.progress)) : 0;
            const showBar = act.indeterminate || typeof act.progress === 'number';
            return (
              <div
                key={act.id}
                className={`p-2.5 rounded-2xl bg-[var(--surface)] border transition-colors ${
                  act.pinned
                    ? 'border-[var(--accent)] shadow-[0_0_12px_var(--accent-glow)]'
                    : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'
                } ${act.status === 'completed' ? 'opacity-75' : ''}`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] overflow-hidden flex items-center justify-center shrink-0">
                    {act.thumbnail ? (
                      <img src={act.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <TypeIcon type={act.type} />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-semibold text-[var(--text)] truncate">{act.title}</span>
                      <span className="px-1.5 py-[1px] rounded-full bg-white/10 text-[9px] uppercase tracking-wider font-bold text-[var(--text-dim)] shrink-0">
                        {act.statusLabel || act.status}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[var(--text-dim)] truncate">
                      {act.subtitle || act.appName || ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(act.metricText || typeof act.progress === 'number') && (
                      <span className="text-[11px] font-bold text-[var(--text)] tabular mr-1">
                        {act.metricText || `${Math.round(pct)}%`}
                      </span>
                    )}

                    {act.type === 'media' && (
                      <>
                        <button
                          type="button"
                          onClick={() => window.notch?.mediaAction('toggle')}
                          className="w-6 h-6 rounded-lg hover:bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
                          title="Play / Pause"
                        >
                          {act.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.notch?.mediaAction('next')}
                          className="w-6 h-6 rounded-lg hover:bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
                          title="Next"
                        >
                          <SkipForward className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    {act.type === 'timer' && (
                      <>
                        <button
                          type="button"
                          onClick={() => (timer.running ? stopTimer() : startTimer())}
                          className="w-6 h-6 rounded-lg hover:bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
                          title="Pause / Resume Timer"
                        >
                          {timer.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={addTimerMinute}
                          className="px-1.5 h-6 rounded-lg hover:bg-white/10 text-[10px] font-semibold text-[var(--text-dim)] hover:text-[var(--text)]"
                          title="Add 1 minute"
                        >
                          +1m
                        </button>
                      </>
                    )}

                    {(act.type === 'download' || act.type === 'file-op') && act.filePath && (
                      <button
                        type="button"
                        onClick={() => window.notch?.revealFile(act.filePath)}
                        className="w-6 h-6 rounded-lg hover:bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
                        title="Reveal in Explorer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        window.notch?.pinActivity(act.id, !act.pinned);
                        triggerMascot('happy', 450);
                      }}
                      className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${
                        act.pinned
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10'
                      }`}
                      title={act.pinned ? 'Unpin from pill' : 'Pin to pill'}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const iv = intervalsRef.current.get(act.id);
                        if (iv) {
                          clearInterval(iv);
                          intervalsRef.current.delete(act.id);
                        }
                        window.notch?.dismissActivity(act.id);
                      }}
                      className="w-6 h-6 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center"
                      title="Dismiss"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {showBar && (
                  <div className="flex items-center gap-2 mt-2">
                    <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                      {!quiet && act.indeterminate && act.status === 'active' ? (
                        <motion.div
                          className="h-full w-1/3 rounded-full bg-[var(--accent)]"
                          animate={{ x: ['-100%', '300%'] }}
                          transition={{ repeat: Infinity, duration: 1.3, ease: 'easeInOut' }}
                        />
                      ) : (
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{ width: `${pct}%`, background: act.accent || 'var(--accent)' }}
                        />
                      )}
                    </div>
                    {act.detailText && (
                      <span className="text-[10px] text-[var(--text-muted)] tabular shrink-0">{act.detailText}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
