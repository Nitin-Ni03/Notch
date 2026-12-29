/* ============================================================================
 * Win-Notch 2.0 — Focus Timer & Stopwatch Panel
 * ========================================================================== */

import React, { useState } from 'react';
import { useNotchStore } from '../../store/useNotchStore';

const RING_CIRC = 2 * Math.PI * 52;
const PRESETS = [5, 15, 25, 45, 60];

function formatTimerSec(total) {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export default function TimerPanel() {
  const timer = useNotchStore((s) => s.timer);
  const startTimer = useNotchStore((s) => s.startTimer);
  const stopTimer = useNotchStore((s) => s.stopTimer);
  const resetTimer = useNotchStore((s) => s.resetTimer);
  const setTimerMode = useNotchStore((s) => s.setTimerMode);
  const setTimerMinutes = useNotchStore((s) => s.setTimerMinutes);
  const addTimerMinute = useNotchStore((s) => s.addTimerMinute);

  const [customMins, setCustomMins] = useState(Math.round(timer.totalSec / 60));

  const secs = timer.mode === 'countdown' ? timer.remainingSec : timer.elapsedSec;
  const pct =
    timer.mode === 'countdown'
      ? timer.totalSec > 0
        ? timer.remainingSec / timer.totalSec
        : 0
      : (timer.elapsedSec % 60) / 60;
  const dashOffset = RING_CIRC * (1 - pct);

  return (
    <div className="h-full flex items-center justify-center gap-10 px-4">
      {/* Progress Ring */}
      <div className="relative w-44 h-44 shrink-0">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
          <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="7" />
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={RING_CIRC}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-[30px] font-bold tracking-tight text-[var(--text)] tabular">
            {formatTimerSec(secs)}
          </div>
          <div className="text-[10.5px] font-bold uppercase tracking-widest text-[var(--accent)] mt-0.5">
            {timer.mode === 'countdown'
              ? timer.running
                ? 'Focusing'
                : timer.remainingSec === 0
                  ? 'Done!'
                  : 'Focus'
              : timer.running
                ? 'Running'
                : 'Stopwatch'}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 min-w-[260px]">
        <div className="inline-flex self-start bg-[var(--surface)] border border-[var(--border)] rounded-xl p-0.5">
          {['countdown', 'stopwatch'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setTimerMode(m)}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold transition-colors ${
                timer.mode === m
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              {m === 'countdown' ? 'Focus Timer' : 'Stopwatch'}
            </button>
          ))}
        </div>

        {timer.mode === 'countdown' && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((mins) => {
                const active = Math.round(timer.totalSec / 60) === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setCustomMins(mins);
                      setTimerMinutes(mins);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {mins}m
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="240"
                value={customMins}
                onChange={(e) => setCustomMins(e.target.value)}
                className="w-16 px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-center text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <span className="text-[11px] text-[var(--text-dim)]">min</span>
              <button
                type="button"
                onClick={() => setTimerMinutes(customMins)}
                className="px-2.5 py-1 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text)]"
              >
                Set
              </button>
            </div>
          </>
        )}

        <div className="flex items-center gap-2 mt-1">
          <button
            type="button"
            onClick={() => (timer.running ? stopTimer() : startTimer())}
            className="min-w-[92px] px-4 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[12px] font-semibold"
          >
            {timer.running ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={resetTimer}
            className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[12px] font-medium text-[var(--text)]"
          >
            Reset
          </button>
          {timer.mode === 'countdown' && (
            <button
              type="button"
              onClick={addTimerMinute}
              className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[12px] font-medium text-[var(--text)]"
            >
              +1m
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
