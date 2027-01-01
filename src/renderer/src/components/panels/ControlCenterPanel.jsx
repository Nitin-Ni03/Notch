/* ============================================================================
 * Win-Notch 2.0 — Control Center HUD Panel
 *
 * Interactive glassmorphic Windows toggles (Wi-Fi, Bluetooth, Airplane, DND,
 * Night Light), Volume & Brightness sliders, Audio Output Selector dropdown,
 * and integrated Media widget.
 * ========================================================================== */

import Camera from './Camera';
import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wifi,
  Bluetooth,
  Plane,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Headphones,
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Music2,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';

const TOGGLE_DEFS = [
  {
    key: 'wifi',
    label: 'Wi-Fi',
    icon: Wifi,
    getStateText: (tg) => (tg.wifiAvailable ? (tg.wifi ? 'On' : 'Off') : 'Unavailable'),
  },
  {
    key: 'bluetooth',
    label: 'Bluetooth',
    icon: Bluetooth,
    getStateText: (tg) => (tg.bluetoothAvailable ? (tg.bluetooth ? 'On' : 'Off') : 'Unavailable'),
  },
  {
    key: 'airplane',
    label: 'Airplane',
    icon: Plane,
    getStateText: (tg) => (tg.airplane ? 'Active' : 'Off'),
  },
  {
    key: 'dnd',
    label: 'Focus DND',
    icon: Moon,
    getStateText: (tg) => (tg.dnd ? 'Silenced' : 'Off'),
  },
  {
    key: 'nightLight',
    label: 'Night Light',
    icon: Sun,
    getStateText: (tg) => (tg.nightLight ? 'Warm' : 'Off'),
  },
];

export default function ControlCenterPanel() {
  const layout=useNotchStore(s=>s.settings.tiles);
  const tiles=layout?layout.filter(t=>t.size).map(t=>({...TOGGLE_DEFS.find(d=>d.key===t.key),size:t.size})):TOGGLE_DEFS;
  const bridge = useNotchStore((s) => s.bridge);
  const toggleBusy = useNotchStore((s) => s.toggleBusy);
  const toggleSystemControl = useNotchStore((s) => s.toggleSystemControl);
  const setVolume = useNotchStore((s) => s.setVolume);
  const toggleMute = useNotchStore((s) => s.toggleMute);
  const setBrightness = useNotchStore((s) => s.setBrightness);
  const setAudioDevice = useNotchStore((s) => s.setAudioDevice);
  const mediaAction = useNotchStore((s) => s.mediaAction);
  const setDraggingSlider = useNotchStore((s) => s.setDraggingSlider);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);

  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (audioMenuOpen && dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setAudioMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [audioMenuOpen]);

  const [camera,setCamera]=useState(false)
  if(camera)return <Camera close={()=>setCamera(false)}/>
  const tg = bridge.toggles || {};
  const audio = bridge.audio || {};
  const bright = bridge.brightness || {};
  const media = bridge.media || {};
  const devices = Array.isArray(audio.devices) ? audio.devices : [];
  const activeDev = devices.find((d) => d.isDefault || d.id === audio.activeDeviceId);

  return (
    <div className="control-grid h-full flex flex-col gap-2.5 overflow-y-auto">
      {/* Row 1: Glassmorphic System Toggle Tiles */}
      <div className="grid gap-2" style={{gridTemplateColumns:tiles.map(t=>(t.size||1)+"fr").join(" ")}}>
        {tiles.map((item,index) => {
          const Icon = item.icon;
          const isOn = Boolean(tg[item.key]);
          const isBusy = Boolean(toggleBusy[item.key]);
          return (
            <motion.button
              key={item.key} style={{'--order':index}}
              type="button"
              whileHover={{ scale: 1.02, y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => toggleSystemControl(item.key)}
              aria-pressed={isOn}
              disabled={!window.notch || isBusy || tg[item.key + 'Available'] === false}
              className={`relative overflow-hidden flex flex-col items-start justify-between gap-2.5 p-2.5 rounded-2xl border text-left transition-colors ${
                isOn
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
              } ${isBusy ? 'opacity-70' : ''}`}
            >
              <span aria-hidden="true" className="switch-track">
                <motion.span animate={{ x: isOn ? 12 : 0 }} transition={{ type: 'spring', stiffness: 500, damping: 32 }} />
              </span>
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                  isOn ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'bg-white/10 text-[var(--text-dim)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </div>
              <div className="w-full min-w-0">
                <div className="text-[11.5px] font-semibold text-[var(--text)] truncate">{item.label}</div>
                <div className={`text-[10px] truncate mt-0.5 ${isOn ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'}`}>
                  {isBusy ? 'Updating…' : window.notch ? item.getStateText(tg) : 'Unavailable'}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Row 2: Volume & Brightness Sliders */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <button
            type="button"
            onClick={toggleMute}
            disabled={!audio.available}
            title="Toggle Mute"
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              audio.muted
                ? 'bg-rose-500/20 text-rose-400'
                : 'bg-white/10 text-[var(--text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
            }`}
          >
            {audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-[var(--text-dim)]">Master Volume</span>
              <span className="font-semibold text-[var(--text)] tabular">
                {!audio.available ? 'N/A' : audio.muted ? 'Muted' : `${audio.volume || 0}%`}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              disabled={!audio.available}
              value={audio.available ? audio.volume : 0}
              onPointerDown={() => setDraggingSlider(true)}
              onPointerUp={() => setDraggingSlider(false)}
              onChange={(e) => setVolume(e.target.value)}
              style={{ '--pct': `${audio.available ? audio.volume : 0}%` }}
              className="hud-range"
              aria-label="Master Volume"
            />
          </div>
        </div>

        <div
          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] ${
            !bright.available ? 'opacity-50' : ''
          }`}
        >
          <div className="w-8 h-8 rounded-xl bg-white/10 text-[var(--text)] flex items-center justify-center shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-[var(--text-dim)]">Display Brightness</span>
              <span className="font-semibold text-[var(--text)] tabular">
                {bright.available ? `${bright.value}%` : 'N/A'}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              disabled={!bright.available}
              value={bright.available ? bright.value : 0}
              onPointerDown={() => setDraggingSlider(true)}
              onPointerUp={() => setDraggingSlider(false)}
              onChange={(e) => setBrightness(e.target.value)}
              style={{ '--pct': `${bright.available ? bright.value : 0}%` }}
              className="hud-range"
              aria-label="Display Brightness"
            />
          </div>
        </div>
      </div>

      {/* Row 3: Audio Output Selector + Mini Media Widget */}
      <div className="grid grid-cols-2 gap-2.5 flex-1 min-h-[74px]">
        <div ref={dropdownRef} className="relative flex flex-col">
          <button
            type="button"
            aria-expanded={audioMenuOpen}
            onClick={() => setAudioMenuOpen((v) => !v)}
            className="w-full h-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] hover:border-[var(--accent)] transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4" />
              </span>
              <div className="text-left min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Audio Output</div>
                <div className="text-[12px] font-semibold text-[var(--text)] truncate">
                  {activeDev ? activeDev.name : audio.available ? 'Default output' : 'Unavailable'}
                </div>
              </div>
            </div>
            <ChevronDown className={`w-4 h-4 text-[var(--text-dim)] transition-transform ${audioMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {audioMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="absolute bottom-[calc(100%+6px)] left-0 right-0 z-30 rounded-xl bg-[var(--bg-sheet)] border border-[var(--border)] shadow-2xl p-1.5 max-h-36 overflow-y-auto hud-scroll"
              >
                {devices.length === 0 ? (
                  <div className="text-[11px] text-[var(--text-muted)] text-center py-2">No playback devices found</div>
                ) : (
                  devices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => {
                        setAudioMenuOpen(false);
                        setAudioDevice(dev.id);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11.5px] text-left transition-colors ${
                        dev.isDefault
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                          : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span className="truncate">{dev.name}</span>
                      {dev.isDefault && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" />}
                    </button>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Mini Media Widget */}
        <div
          onClick={() => setActivePanel(EXPANDED_PANELS.MEDIA)}
          className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] overflow-hidden flex items-center justify-center shrink-0">
            {media.hasSession && media.thumbnail ? (
              <img src={media.thumbnail} alt="" className="w-full h-full object-cover" />
            ) : (
              <Music2 className="w-4 h-4" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-semibold text-[var(--text)] truncate">
              {media.hasSession && media.title ? media.title : 'No media playing'}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
              {media.hasSession ? media.artist || media.appName || (media.isPlaying ? 'Playing' : 'Paused') : 'Open player'}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => mediaAction('prev')}
              disabled={!media.hasSession || !media.canPrev}
              className="w-7 h-7 rounded-full hover:bg-white/10 text-[var(--text)] flex items-center justify-center transition-colors"
              title="Previous"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => mediaAction('toggle')}
              disabled={!media.hasSession}
              className="w-7 h-7 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center transition-transform active:scale-95"
              title="Play / Pause"
            >
              {media.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => mediaAction('next')}
              disabled={!media.hasSession || !media.canNext}
              className="w-7 h-7 rounded-full hover:bg-white/10 text-[var(--text)] flex items-center justify-center transition-colors"
              title="Next"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    <div className="flex gap-1 flex-wrap" aria-label="Open Windows Settings">
        <button className="nt-btn" onClick={()=>setCamera(true)}>Webcam preview</button>
        {Object.entries({'apps-volume':'Volume mixer',powersleep:'Power mode','privacy-microphone':'Mic privacy','privacy-webcam':'Camera privacy'}).map(([page,label])=>
          <button key={page} className="nt-btn" title="Open Windows Settings" onClick={()=>window.notch.systemPage(page)}>{label} &#8599;</button>)}
      </div>
    </div>
  );
}
