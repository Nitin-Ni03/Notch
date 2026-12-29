/* ============================================================================
 * Win-Notch 2.0 — Root Application Coordinator
 *
 * Initializes Zustand state from main-process IPC, synchronizes dynamic CSS
 * theme tokens, attaches global keyboard/focus listeners, and renders the
 * DynamicIslandShell with Framer Motion reduced-motion support.
 * ========================================================================== */

import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { useNotchStore } from './store/useNotchStore';
import { EXPANDED_PANELS, SURFACE_MODES } from './engine/islandStateEngine';
import DynamicIslandShell from './components/island/DynamicIslandShell';
import ExpandedHub from './components/island/ExpandedHub';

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
  const settings = useNotchStore((s) => s.settings);
  const windowsLightTheme = useNotchStore((s) => Boolean(s.bridge.toggles.windowsLightTheme));
  const surfaceMode = useNotchStore((s) => s.surfaceMode);
  const expandIsland = useNotchStore((s) => s.expandIsland);
  const collapseIsland = useNotchStore((s) => s.collapseIsland);
  const setFocusedInput = useNotchStore((s) => s.setFocusedInput);
  const setDraggingSlider = useNotchStore((s) => s.setDraggingSlider);
  const ingestBridgeState = useNotchStore((s) => s.ingestBridgeState);
  const showTransientNotification = useNotchStore((s) => s.showTransientNotification);
  const setNotificationsSnapshot = useNotchStore((s) => s.setNotificationsSnapshot);
  const disposeTimers = useNotchStore((s) => s.disposeTimers);

  // Sync theme, accent, opacity, blur, and border radius CSS variables
  useEffect(() => {
    const mode = settings.themeMode || 'auto';
    const isLight = mode === 'light' || (mode === 'auto' && windowsLightTheme);
    document.body.dataset.theme = isLight ? 'light' : 'dark';
    document.body.dataset.accent = settings.accent || 'violet';

    const root = document.documentElement;
    const op = Math.max(50, Math.min(100, Number(settings.opacity ?? 82)));
    const bl = Math.max(0, Math.min(36, Number(settings.blurIntensity ?? 24)));
    const rad = Math.max(12, Math.min(32, Number(settings.borderRadius ?? 24)));

    root.style.setProperty('--notch-opacity', String((op / 100).toFixed(2)));
    root.style.setProperty('--notch-blur', `${bl}px`);
    root.style.setProperty('--notch-radius', `${rad}px`);

    if (settings.accentHex) {
      root.style.setProperty('--accent', settings.accentHex);
      root.style.setProperty('--accent-soft', hexToRgba(settings.accentHex, 0.2) || 'rgba(168, 85, 247, 0.2)');
      root.style.setProperty('--accent-glow', hexToRgba(settings.accentHex, 0.36) || 'rgba(168, 85, 247, 0.36)');
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-soft');
      root.style.removeProperty('--accent-glow');
    }
  }, [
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
          if (type === 'toggle-expand') {
            if (cur.surfaceMode === SURFACE_MODES.EXPANDED) cur.collapseIsland();
            else cur.expandIsland(null, true);
          } else if (type === 'open-tab') {
            cur.expandIsland(payload, true);
          } else if (type === 'open-prefs') {
            cur.expandIsland(EXPANDED_PANELS.SETTINGS, true);
          } else if (type === 'settings-updated' && payload) {
            useNotchStore.setState((s) => ({ settings: { ...s.settings, ...payload } }));
          }
        }));
      }
    }

    const isInputEl = (el) =>
      Boolean(el && el.matches && el.matches('input[type="text"], input[type="number"], input[type="password"], textarea, select'));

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

  // Keep unused surfaceMode selector clean or allow keyboard escape handling
  void surfaceMode;
  void expandIsland;
  void collapseIsland;

  return (
    <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
      <DynamicIslandShell>
        <ExpandedHub />
      </DynamicIslandShell>
    </MotionConfig>
  );
}
