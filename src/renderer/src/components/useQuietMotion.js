import { useReducedMotion } from 'framer-motion';
import { useNotchStore } from '../store/useNotchStore';

export default function useQuietMotion() {
  const system = useReducedMotion();
  const disabled = useNotchStore(s => s.settings.reducedMotion || s.settings.animSpeed === 'off');
  return system || disabled;
}
