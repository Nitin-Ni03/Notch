import Spotify from './Spotify';
import Waveform from '../Waveform';
/* ============================================================================
 * Win-Notch 2.0 — Media HUD Panel (Real WinRT GSMTC Integration)
 *
 * Displays genuine Windows media playback metadata, album art, playback source,
 * Framer Motion waveform visualizer, interactive timeline scrubber, and transport.
 * ========================================================================== */

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';

function formatTimeMs(ms) {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function MediaPanel() {
  const [spotify,open]=useState(false);
  const [tint,setTint]=useState('');
  const media = useNotchStore((s) => s.bridge.media);
  const mediaSyncedAt = useNotchStore((s) => s.mediaSyncedAt);
  const mediaAction = useNotchStore((s) => s.mediaAction);
  const setDraggingSlider = useNotchStore((s) => s.setDraggingSlider);
  const draggingSlider = useNotchStore((s) => s.draggingSlider);

  const [scrubValue, setScrubValue] = useState(0);
  const [tickNow, setTickNow] = useState(Date.now());

  useEffect(() => {
    if (spotify || !media.hasSession || !media.isPlaying) return;
    const iv = setInterval(() => setTickNow(Date.now()), 250);
    return () => clearInterval(iv);
  }, [spotify, media.hasSession, media.isPlaying]);

  const durationMs = media.durationMs || 0;
  let posMs = media.positionMs || 0;
  if (media.hasSession && media.isPlaying && durationMs > 0) {
    posMs = Math.min(durationMs, posMs + Math.max(0, tickNow - mediaSyncedAt));
  }
  const sliderVal = draggingSlider ? scrubValue : durationMs > 0 ? Math.round((posMs / durationMs) * 1000) : 0;
  const pct = (sliderVal / 1000) * 100;

  if(spotify)return <Spotify back={()=>open(false)}/>;
  return (
    <div style={{'--art':tint||'var(--accent-soft)'}} className="media-stage h-full flex items-center gap-5 p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
      {/* Album Artwork */}
      <div className="album-cover w-44 h-44 rounded-2xl overflow-hidden bg-white/5 border border-[var(--border)] flex items-center justify-center shrink-0 shadow-lg">
        {media.hasSession && media.thumbnail ? (
          <img key={media.title} onLoad={e=>{
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=1;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(e.target,0,0,1,1);
            const [r,g,b]=ctx.getImageData(0,0,1,1).data;
            setTint('rgba('+[r,g,b].join(',')+',.48)');
          }} src={media.thumbnail} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-[var(--text-muted)]">
            <Music2 className="w-10 h-10 opacity-70" />
            <span className="text-[10.5px]">No Artwork</span>
          </div>
        )}
      </div>

      {/* Track Metadata & Controls */}
      <div className="flex-1 min-w-0 flex flex-col justify-between h-52 py-0.5">
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold">
              {media.hasSession ? media.appName || 'Windows Media' : 'No Active Session'}
            </span>

            {!!media.sources?.length && <select className="nt-input max-w-[175px]" aria-label="Playback source"
              value={media.selected || ''} onChange={e => mediaAction('select', e.target.value)}>
              <option value="">Follow Windows</option>
              {media.sources.map(id => <option key={id} value={id}>{id}</option>)}
            </select>}
            <button className="nt-btn" onClick={()=>open(true)}>Spotify</button>
            <Waveform />
          </div>

          <h2 className="text-[21px] font-bold text-[var(--text)] truncate mt-2">
            {media.hasSession && media.title ? media.title : 'Nothing playing right now'}
          </h2>
          <p className="text-[12.5px] text-[var(--text-dim)] truncate mt-0.5">
            {media.hasSession
              ? [media.artist, media.album].filter(Boolean).join(' — ') || (media.isPlaying ? 'Playing' : 'Paused')
              : 'Start playback in Spotify, Chrome, Edge, VLC, or Apple Music'}
          </p>
        </div>

        {/* Scrubber */}
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-[10.5px] text-[var(--text-muted)] tabular w-9">{formatTimeMs(posMs)}</span>
            <input
              type="range"
              min="0"
              max="1000"
              disabled={!(media.hasSession && media.canSeek && durationMs > 0)}
              value={sliderVal}
              onPointerDown={() => {
                setScrubValue(sliderVal);
                setDraggingSlider(true);
              }}
              onPointerUp={() => setDraggingSlider(false)}
              onInput={(e) => setScrubValue(Number(e.target.value))}
              onChange={(e) => {
                if (!durationMs) return;
                const ms = Math.round((Number(e.target.value) / 1000) * durationMs);
                mediaAction('seek', ms);
              }}
              style={{ '--pct': `${pct}%` }}
              className="hud-range flex-1"
              aria-label="Playback position"
            />
            <span className="text-[10.5px] text-[var(--text-muted)] tabular w-9 text-right">
              {formatTimeMs(durationMs)}
            </span>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center gap-3 mt-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => mediaAction('prev')}
              disabled={!media.hasSession || !media.canPrev}
              className="w-9 h-9 rounded-full hover:bg-white/10 text-[var(--text)] flex items-center justify-center transition-colors disabled:opacity-40"
              title="Previous"
            >
              <SkipBack className="w-4 h-4" />
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.93 }}
              onClick={() => mediaAction('toggle')}
              disabled={!media.hasSession}
              className="w-11 h-11 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_4px_16px_var(--accent-glow)] flex items-center justify-center disabled:opacity-40"
              title="Play / Pause"
            >
              {media.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => mediaAction('next')}
              disabled={!media.hasSession || !media.canNext}
              className="w-9 h-9 rounded-full hover:bg-white/10 text-[var(--text)] flex items-center justify-center transition-colors disabled:opacity-40"
              title="Next"
            >
              <SkipForward className="w-4 h-4" />
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}
