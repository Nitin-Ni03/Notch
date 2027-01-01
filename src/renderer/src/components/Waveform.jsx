import React from 'react';
import { motion } from 'framer-motion';
import { useNotchStore } from '../store/useNotchStore';
import useQuietMotion from './useQuietMotion';

export default function Waveform({ compact = false }) {
  const playing = useNotchStore(s => s.bridge.media.hasSession && s.bridge.media.isPlaying);
  const enabled = useNotchStore(s => s.settings.waveformAnimation !== false);
  const quiet = useQuietMotion();
  const running = playing && enabled && !quiet;
  const [samples,update]=React.useState([]);
  React.useEffect(()=>{
    if(!running || !window.notch?.outputPeak) return;
    let stopped=false,timer;
    async function read(){
      const peak=await window.notch.outputPeak().catch(()=>0);
      if(stopped) return;
      update(old=>[Math.sqrt(peak),...old.slice(0,11)]);
      timer=setTimeout(read,110);
    }
    read();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[running]);
  return (
    <span className={`waveform ${compact ? 'mini' : ''}`} aria-hidden="true">
      {Array.from({ length: compact ? 4 : 12 }, (_, i) => (
        <motion.i key={i}
          animate={{ scaleY: running ? .12+.88*(samples[i]||0) : 0.32 }}
          transition={{ duration: quiet ? 0 : .13 }}
        />
      ))}
    </span>
  );
}
