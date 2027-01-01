/* ============================================================================
 * Win-Notch 2.0 — Root Application Coordinator
 *
 * Initializes Zustand state from main-process IPC, synchronizes dynamic CSS
 * theme tokens, attaches global keyboard/focus listeners, and renders the
 * DynamicIslandShell with Framer Motion reduced-motion support.
 * ========================================================================== */

import React, { useEffect } from 'react';
import useQuietMotion from './components/useQuietMotion';
import { MotionConfig } from 'framer-motion';
import { useNotchStore } from './store/useNotchStore';
import { EXPANDED_PANELS, SURFACE_MODES } from './engine/islandStateEngine';
import DynamicIslandShell from './components/island/DynamicIslandShell';
import ExpandedHub from './components/island/ExpandedHub';

import { palettes, ranges } from './studio';
function hexToRgba(hex, alpha) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function App() {
  const initialize = useNotchStore((s) => s.initialize);
  const quiet = useQuietMotion();
  const ready = useNotchStore(s => s.initialized);
  const failed = useNotchStore(s => s.initializationFailed);
  const settings = useNotchStore((s) => s.settings);
  const windowsLightTheme = useNotchStore((s) => Boolean(s.bridge.toggles.windowsLightTheme));
  const setFocusedInput = useNotchStore((s) => s.setFocusedInput);
  const setDraggingSlider = useNotchStore((s) => s.setDraggingSlider);
  const ingestBridgeState = useNotchStore((s) => s.ingestBridgeState);
  const showTransientNotification = useNotchStore((s) => s.showTransientNotification);
  const setNotificationsSnapshot = useNotchStore((s) => s.setNotificationsSnapshot);
  const disposeTimers = useNotchStore((s) => s.disposeTimers);

  const [desktop,setDesktop]=React.useState(null);
  React.useEffect(()=>{
    if(settings.palette==='Adaptive') window.notch?.desktopAccent().then(setDesktop).catch(()=>setDesktop(null));
  },[settings.palette]);
  // Sync theme, accent, opacity, blur, and border radius CSS variables
  useEffect(() => {
    const mode = settings.themeMode || 'auto';
    const isLight = mode === 'light' || (mode === 'auto' && windowsLightTheme);
    document.body.dataset.theme = isLight ? 'light' : 'dark';
    document.body.dataset.accent = settings.accent || 'violet';

    const root = document.body;
    root.dataset.palette=settings.palette||'';
    root.style.setProperty('--bg-rgb',palettes[settings.palette]?.[0]||'');
    for(const [key,[,,fallback]] of Object.entries(ranges)){
      root.style.setProperty('--'+key,String(settings[key]??fallback));
    }
    root.style.setProperty('--accent-ink','');
    const op = Math.max(50, Math.min(100, Number(settings.opacity ?? 82)));
    const bl = Math.max(0, Math.min(36, Number(settings.blurIntensity ?? 24)));
    const rad = Math.max(12, Math.min(32, Number(settings.borderRadius ?? 24)));

    root.style.setProperty('--notch-opacity', String((op / 100).toFixed(2)));
    root.style.setProperty('--notch-blur', `${bl}px`);
    root.style.setProperty('--notch-radius', `${rad}px`);

    const accent=settings.accentHex||(settings.palette==='Adaptive'&&desktop);
    if (accent) {
      const [r,g,b]=accent.slice(1).match(/../g).map(x=>parseInt(x,16));
      root.style.setProperty('--accent-ink',r*.299+g*.587+b*.114>150?'#101214':'#fff');
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--accent-soft', hexToRgba(accent, 0.2) || 'rgba(168, 85, 247, 0.2)');
      root.style.setProperty('--accent-glow', hexToRgba(accent, 0.36) || 'rgba(168, 85, 247, 0.36)');
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-soft');
      root.style.removeProperty('--accent-glow');
    }
  }, [
    desktop, settings,
    settings.themeMode,
    settings.accent,
    settings.accentHex,
    settings.opacity,
    settings.blurIntensity,
    settings.borderRadius,
    windowsLightTheme,
  ]);

  // Initialize IPC subscriptions & global focus/escape handlers
  useEffect(() => {
    initialize();
    const release=useNotchStore.subscribe((s,p)=>{
      if(s.bridge.system.charging&&p.bridge.system.charging===false)s.triggerMascot('excited',1600);
      const low=b=>b.hasBattery && !b.charging && b.batteryPct!=null && b.batteryPct<=15;
      if (!s.initialized || !p.initialized) return;
      if (s.live!==p.live && !s.assistantBusy && s.live.activities.some(a=>!p.live.activities.some(b=>a.id===b.id))) s.triggerMascot('happy',750);
      if (s.settings.contextHints===false || s.bridge.toggles.dnd) return;
      if (!p.timer.running && s.timer.running && s.timer.mode==='countdown') window.notch?.notify('Focus timer started','Enable Do Not Disturb in Controls to silence alerts.');
      if(low(s.bridge.system)&&!low(p.bridge.system)) window.notch?.notify('Low battery','Connect power or turn on battery saver.');
      if(s.live!==p.live) for(const a of s.live.activities) {
        if(a.type==='download' && a.status==='completed' && p.live.activities.some(b=>b.id===a.id && b.status!=='completed')) window.notch?.notify('Download complete','Saved to Downloads');
      }
    });

    const api = window.notch;
    const unsubs = [];

    if (api) {
      if (api.onBridgeState) unsubs.push(api.onBridgeState(ingestBridgeState));
      if (api.onActivitiesUpdate) {
        unsubs.push(api.onActivitiesUpdate((snapshot) => {
          if (snapshot) useNotchStore.setState({ live: snapshot });
        }));
      }
      if (api.onClipboardUpdate) {
        unsubs.push(api.onClipboardUpdate((items) => {
          useNotchStore.setState({ clipboard: Array.isArray(items) ? items : [] });
        }));
      }
      if (api.onNotificationsUpdate) {
        unsubs.push(api.onNotificationsUpdate(setNotificationsSnapshot));
      }
      if (api.onIncomingNotification) {
        unsubs.push(api.onIncomingNotification((record) => {
          if (record) showTransientNotification(record);
        }));
      }
      if (api.onCommand) {
        unsubs.push(api.onCommand(({ type, payload }) => {
          const cur = useNotchStore.getState();
          if (type === 'start_focus') {
            cur.setTimerMinutes(payload.minutes);
            cur.startTimer();
          } else if (type === 'create_task') {
            cur.addTask(payload.title);
          } else if (type === 'toggle-expand') {
            if (cur.surfaceMode === SURFACE_MODES.EXPANDED) cur.collapseIsland();
            else cur.expandIsland(null, true);
          } else if (type === 'open-tab') {
            cur.expandIsland(payload, true);
          } else if (type === 'open-prefs') {
            cur.expandIsland(EXPANDED_PANELS.SETTINGS, true);
          } else if (type === 'settings-updated' && payload) {
            useNotchStore.setState((s) => ({ settings: { ...s.settings, ...payload } }));
            if (payload.pinned && !cur.settings.pinned) cur.expandIsland(null, false);
            if (!payload.pinned && cur.settings.pinned) cur.scheduleAutoCollapse();
          }
        }));
      }
    }

    const isInputEl = (el) =>
      Boolean(el && el.matches && el.matches('input:not([type=range]):not([type=checkbox]), textarea, select'));

    const onFocusIn = (e) => {
      if (isInputEl(e.target)) setFocusedInput(true);
    };
    const onFocusOut = (e) => {
      if (isInputEl(e.target)) {
        setTimeout(() => {
          setFocusedInput(isInputEl(document.activeElement));
        }, 60);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        const cur = useNotchStore.getState();
        if (cur.transientNotification) {
          cur.dismissTransientNotification();
        } else if (cur.surfaceMode === SURFACE_MODES.EXPANDED && !cur.settings.pinned) {
          cur.collapseIsland();
        }
      }
    };
    const onPointerUp = () => {
      if (useNotchStore.getState().draggingSlider) {
        setDraggingSlider(false);
      }
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      release();
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', onPointerUp);
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
      disposeTimers();
    };
  }, [
    initialize,
    ingestBridgeState,
    showTransientNotification,
    setNotificationsSnapshot,
    setFocusedInput,
    setDraggingSlider,
    disposeTimers,
  ]);

  // Never let empty defaults overwrite user data if hydration fails.
  if (window.notch && !ready) {
    if (!failed) return null;
    return (
      <div className="flex justify-center pt-2">
        <button className="notch-glass rounded-full px-4 py-2 text-xs"
          onMouseEnter={() => window.notch.setIgnoreMouse(false)}
          onMouseLeave={() => window.notch.setIgnoreMouse(true)}
          onClick={initialize}>
          Couldn’t load WinNotch. Retry
        </button>
      </div>
    );
  }


  return (
    <MotionConfig reducedMotion={quiet ? 'always' : 'user'}>
      <DynamicIslandShell>
        <ExpandedHub />
      </DynamicIslandShell>
    </MotionConfig>
  );
}
