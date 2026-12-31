/* ============================================================================
 * Win-Notch 2.0 — Transient Notification Preview & Hardware OSD Peek
 *
 * Temporarily takes over the Dynamic Island when a notification arrives or
 * volume/brightness changes, then restores the underlying Media / Live state.
 * ========================================================================== */

import React from 'react';
import { motion } from 'framer-motion';
import {
  Bell,
  Volume2,
  VolumeX,
  Sun,
  Music2,
  X,
  Sparkles,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';

export default function TransientToast() {
  const transientNotification = useNotchStore((s) => s.transientNotification);
  const transientOsd = useNotchStore((s) => s.transientOsd);
  const dismissTransientNotification = useNotchStore((s) => s.dismissTransientNotification);
  const expandIsland = useNotchStore((s) => s.expandIsland);

  if (transientNotification) {
    const n = transientNotification;
    return (
      <motion.div
        initial={{ opacity: 0, y: -4, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4, scale: 0.97 }}
        transition={{ duration: 0.18 }}
        onClick={() => {
          window.notch?.markNotificationRead(n.id, true);
          dismissTransientNotification();
          expandIsland(EXPANDED_PANELS.NOTIFICATIONS, true);
        }}
        aria-live="polite" className="w-full h-full flex items-center gap-3 px-4 cursor-pointer"
      >
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
            n.important
              ? 'bg-violet-500/25 border-violet-400/50 text-violet-300'
              : 'bg-[var(--accent-soft)] border-[var(--border)] text-[var(--accent)]'
          }`}
        >
          {n.important ? <Sparkles className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
              {n.appName || 'WinNotch'}
            </span>
            {n.important && (
              <span className="px-1.5 py-[1px] rounded-full bg-violet-500/25 text-violet-200 text-[9px] font-bold">
                Priority
              </span>
            )}
          </div>
          <div className="text-[12.5px] font-semibold text-[var(--text)] truncate leading-tight mt-0.5">
            {n.title}
          </div>
          {n.body && (
            <div className="text-[11px] text-[var(--text-dim)] truncate leading-tight mt-0.5">
              {n.body}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismissTransientNotification();
          }}
          title="Dismiss preview"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </motion.div>
    );
  }

  if (transientOsd) {
    const o = transientOsd;
    const Icon =
      o.kind === 'muted'
        ? VolumeX
        : o.kind === 'volume'
          ? Volume2
          : o.kind === 'brightness'
            ? Sun
            : Music2;

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        onClick={() => expandIsland(o.kind === 'media' ? EXPANDED_PANELS.MEDIA : EXPANDED_PANELS.CONTROLS, true)}
        aria-live="polite" className="w-full h-full flex items-center gap-3 px-4 cursor-pointer"
      >
        <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[12px] font-semibold text-[var(--text)] truncate">{o.label}</span>
            <span className="text-[11px] text-[var(--text-dim)] tabular shrink-0">{o.valueText}</span>
          </div>
          {typeof o.percent === 'number' && (
            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150"
                style={{ width: `${Math.max(0, Math.min(100, o.percent))}%` }}
              />
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return null;
}
