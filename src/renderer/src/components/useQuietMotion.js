import { useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useNotchStore } from '../store/useNotchStore';

const subscribe=fn=>{
  document.addEventListener('visibilitychange',fn)
  return ()=>document.removeEventListener('visibilitychange',fn)
}
const hidden=()=>document.hidden
export default function useQuietMotion() {
  const paused=useSyncExternalStore(subscribe,hidden)
  const system = useReducedMotion();
  const disabled = useNotchStore(s => s.settings.reducedMotion || s.settings.animSpeed === 'off');
  const batterySaver=useNotchStore(s=>s.bridge.system.hasBattery&&!s.bridge.system.charging&&s.bridge.system.batteryPct<=25);
  return paused || system || disabled || batterySaver;
}
