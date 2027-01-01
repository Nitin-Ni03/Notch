import Waveform from '../Waveform';
/* ============================================================================
 * Win-Notch 2.0 — Compact Dynamic Island Pill
 *
 * Displays idle mascot eyes, clock, battery, network status, active media
 * waveform, and priority Live Activity progress with Shift+Scroll / +N cycling.
 * ========================================================================== */

import useQuietMotion from '../useQuietMotion';
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Download,
  FileUp,
  Timer as TimerIcon,
  BatteryCharging,
  BatteryWarning,
  Moon,
  VolumeX,
  Wifi,
  WifiOff,
  Activity,
  Music2,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS, ISLAND_STATES } from '../../engine/islandStateEngine';
import MascotEyes from '../mascot/MascotEyes';

function ActivityIcon({ type }) {
  const cls = 'w-3.5 h-3.5';
  switch (type) {
    case 'download':
      return <Download className={cls} />;
    case 'upload':
    case 'file-op':
      return <FileUp className={cls} />;
    case 'focus':
    case 'timer':
      return <TimerIcon className={cls} />;
    case 'battery':
      return <BatteryCharging className={cls} />;
    case 'media':
      return <Music2 className={cls} />;
    default:
      return <Activity className={cls} />;
  }
}

export default function CompactNotch({ islandState, underlyingState, featuredActivity }) {
  const quiet = useQuietMotion();
  const settings = useNotchStore((s) => s.settings);
  const bridge = useNotchStore((s) => s.bridge);
  const live = useNotchStore((s) => s.live);
  const timer = useNotchStore((s) => s.timer);
  const expandIsland = useNotchStore((s) => s.expandIsland);
  const setVolume = useNotchStore((s) => s.setVolume);
  const showTransientOsd = useNotchStore((s) => s.showTransientOsd);
  const triggerMascot = useNotchStore((s) => s.triggerMascot);

  const [clockText, setClockText] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      setClockText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    };
    const iv = setInterval(updateClock, 5000);
    return () => clearInterval(iv);
  }, []);

  const showLive = underlyingState === ISLAND_STATES.LIVE_ACTIVITY && featuredActivity;
  const showMedia = underlyingState === ISLAND_STATES.MEDIA;
  const activeCycleCount = (live.activities || []).filter((a) => !['completed','error','cancelled'].includes(a.status) && a.type !== 'app').length;

  const media = bridge.media;
  const audio = bridge.audio;
  const sys = bridge.system;
  const dnd = Boolean(bridge.toggles.dnd);

  const handleWheel = (e) => {
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      window.notch?.cycleActivity(e.deltaY > 0 ? 1 : -1);
      return;
    }
    e.preventDefault();
    if (!audio.available) return;
    const delta = e.deltaY < 0 ? 4 : -4;
    const next = Math.max(0, Math.min(100, (audio.volume || 0) + delta));
    setVolume(next);
    showTransientOsd({
      kind: audio.muted ? 'muted' : 'volume',
      label: audio.muted ? 'Audio Muted' : 'Volume',
      valueText: audio.muted ? 'OFF' : `${next}%`,
      percent: audio.muted ? 0 : next,
    });
    if (next >= 100) triggerMascot('happy', 850);
  };

  const handlePillClick = () => {
    if (showMedia) {
      expandIsland(EXPANDED_PANELS.MEDIA, true);
    } else if (showLive) {
      expandIsland(EXPANDED_PANELS.LIVE, true);
    } else {
      expandIsland(EXPANDED_PANELS.CONTROLS, true);
    }
  };

  const origin=React.useRef(null), moved=React.useRef(false), single=React.useRef(null)
  useEffect(()=>()=>clearTimeout(single.current),[])
  function release(e){
    const point=origin.current
    origin.current=null
    if(!point)return
    const dx=e.screenX-point.x,dy=e.screenY-point.y
    moved.current=Math.hypot(dx,dy)>6
    if(moved.current){
      clearTimeout(single.current)
      useNotchStore.getState().updateSettings({
        notchOffsetX:(settings.notchOffsetX||0)+dx,
        notchOffsetY:Math.max(0,(settings.notchOffsetY||0)+dy)
      })
    }
  }
  const timerVisible =
    timer.running ||
    (timer.mode === 'countdown' && timer.remainingSec !== timer.totalSec && timer.remainingSec > 0) ||
    (timer.mode === 'stopwatch' && timer.elapsedSec > 0);
  const timerSecs = timer.mode === 'countdown' ? timer.remainingSec : timer.elapsedSec;
  const timerDisplay = `${String(Math.floor(timerSecs / 60)).padStart(2, '0')}:${String(timerSecs % 60).padStart(2, '0')}`;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Expand WinNotch"
      onKeyDown={e => {
        if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
          e.preventDefault();
          handlePillClick();
        }
      }}
      onPointerDown={e=>{
        moved.current=false
        if(e.button!==0||e.target.closest('button,svg'))return
        origin.current={x:e.screenX,y:e.screenY}
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerCancel={()=>{origin.current=null}}
      onPointerUp={release}
      onClick={e=>{
        if(moved.current)return
        if(!settings.doubleTap||settings.doubleTap==='off'||!e.detail)return handlePillClick()
        clearTimeout(single.current)
        if(e.detail===2)expandIsland(settings.doubleTap,true)
        else single.current=setTimeout(handlePillClick,260)
      }}
      onWheel={handleWheel}
      className="relative w-full h-full grid grid-cols-[1fr_auto_1fr] items-center px-3.5 gap-2 cursor-pointer"
    >
      {/* Left Slot: Media / Live Activity / Network Status */}
      <div className="flex items-center gap-1.5 min-w-0">
        {showLive ? (
          <>
            <span className="w-4 h-4 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] inline-flex items-center justify-center shrink-0">
              <ActivityIcon type={featuredActivity.type} />
            </span>
            <span className="text-[11px] font-medium text-[var(--text-dim)] truncate">
              {featuredActivity.title}
            </span>
          </>
        ) : showMedia ? (
          <>
            {media.thumbnail ? (
              <img
                src={media.thumbnail}
                alt=""
                className="w-[18px] h-[18px] rounded-[5px] object-cover shrink-0 border border-white/10"
              />
            ) : (
              <span className="w-[18px] h-[18px] rounded-[5px] bg-[var(--accent-soft)] text-[var(--accent)] inline-flex items-center justify-center shrink-0">
                <Music2 className="w-3 h-3" />
              </span>
            )}
            <Waveform compact />
            <span className="text-[11px] font-medium text-[var(--text-dim)] truncate">
              {media.title || featuredActivity?.title || 'Now Playing'}
            </span>
          </>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                islandState === ISLAND_STATES.HOVER
                  ? 'bg-[var(--accent)] shadow-[0_0_8px_var(--accent-glow)]'
                  : 'bg-[var(--accent)]/80'
              }`}
            />
            {sys.online == null ? null : sys.online ? (
              <Wifi className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            ) : (
              <WifiOff className="w-3 h-3 text-rose-400 shrink-0" />
            )}
          </div>
        )}
      </div>

      {/* Center Slot: Minimal Animated Mascot Eyes + Optional Clock */}
      <div className="flex items-center justify-center gap-1.5">
        <MascotEyes />
        {settings.showClockInPill && (
          <span className="text-[11.5px] font-semibold tracking-tight text-[var(--text)] tabular">
            {clockText}
          </span>
        )}
      </div>

      {/* Right Slot: Live Metric / Stack Switcher / DND / Mute / Battery */}
      <div className="flex items-center justify-end gap-1.5 min-w-0">
        {showLive && (featuredActivity.metricText || typeof featuredActivity.progress === 'number') && (
          <span className="px-1.5 py-[1px] rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-bold tabular shrink-0">
            {featuredActivity.metricText || `${Math.round(featuredActivity.progress)}%`}
          </span>
        )}

        {activeCycleCount > 1 && (showLive || showMedia) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              window.notch?.cycleActivity(1);
              triggerMascot('happy', 420);
            }}
            title="Cycle active Live Activities (Shift + Scroll)"
            className="px-1.5 h-4 rounded-full bg-white/10 hover:bg-[var(--accent-soft)] text-[9.5px] font-bold text-[var(--text)] tabular transition-colors shrink-0"
          >
            +{activeCycleCount - 1}
          </button>
        )}

        {timerVisible && !showLive && (
          <span className="px-1.5 py-[1px] rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-bold tabular shrink-0">
            {timerDisplay}
          </span>
        )}

        {dnd && <Moon className="w-3 h-3 text-violet-400 shrink-0" title="Do Not Disturb" />}
        {audio.available && audio.muted && (
          <VolumeX className="w-3 h-3 text-rose-400 shrink-0" title="Audio Muted" />
        )}

        {sys.hasBattery && !showLive && !timerVisible && (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-dim)] tabular shrink-0">
            {sys.charging ? (
              <BatteryCharging className="w-3 h-3 text-amber-400" />
            ) : sys.batteryPct <= 20 ? (
              <BatteryWarning className="w-3 h-3 text-rose-400" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
            <span>{sys.batteryPct}%</span>
          </span>
        )}
      </div>

      {/* Bottom Ultra-Thin Progress Rail for Active Transfers / Timer / Downloads */}
      {showLive && (featuredActivity.indeterminate || typeof featuredActivity.progress === 'number') && (
        <div className="absolute left-4 right-4 bottom-0 h-[2px] rounded-full bg-white/10 overflow-hidden pointer-events-none">
          {featuredActivity.indeterminate ? (
            <motion.div
              className="h-full w-1/3 rounded-full bg-[var(--accent)]"
              animate={quiet ? { x: 0 } : { x: ['-100%', '300%'] }}
              transition={{ repeat: quiet ? 0 : Infinity, duration: 1.35, ease: 'easeInOut' }}
            />
          ) : (
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
              style={{ width: `${Math.max(0, Math.min(100, featuredActivity.progress || 0))}%` }}
            />
          )}
        </div>
      )}
    </div>
  );
}
