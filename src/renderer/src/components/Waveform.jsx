import React from 'react';
import { motion } from 'framer-motion';
import { useNotchStore } from '../store/useNotchStore';
import useQuietMotion from './useQuietMotion';

export default function Waveform({ compact = false }) {
  const playing = useNotchStore(s => s.bridge.media.hasSession && s.bridge.media.isPlaying);
  const enabled = useNotchStore(s => s.settings.waveformAnimation !== false);
  const quiet = useQuietMotion();
  const running = playing && enabled && !quiet;
  return (
    <span className={`waveform ${compact ? 'mini' : ''}`} aria-hidden="true">
      {Array.from({ length: compact ? 4 : 12 }, (_, i) => (
        <motion.i key={i}
          animate={{ scaleY: running ? [0.24, 1, 0.42, 0.75, 0.24] : 0.32 }}
          transition={running ? { repeat: Infinity, duration: 0.78 + (i % 4) * 0.09, delay: i * 0.055 } : { duration: 0 }}
        />
      ))}
    </span>
  );
}
