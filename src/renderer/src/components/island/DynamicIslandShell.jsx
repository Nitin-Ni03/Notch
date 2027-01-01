/* ============================================================================
 * Win-Notch 2.0 — Dynamic Island Shell & Spring Geometry Engine
 *
 * Smoothly morphs between all 9 Dynamic Island states with Framer Motion
 * springs, static GPU-friendly frosted glass backdrop, floating pill,
 * subtle hover/idle glow, and global file drop-to-Shelf support.
 * ========================================================================== */

import useQuietMotion from '../useQuietMotion';
import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNotchStore } from '../../store/useNotchStore';
import {
  EXPANDED_PANELS,
  ISLAND_STATES,
  SURFACE_MODES,
  getSpringTransition,
} from '../../engine/islandStateEngine';
import CompactNotch from './CompactNotch';
import TransientToast from './TransientToast';

export default function DynamicIslandShell({ children }) {
  const settings = useNotchStore((s) => s.settings);
  const dragOverNotch = useNotchStore((s) => s.dragOverNotch);
  const onMouseEnterNotch = useNotchStore((s) => s.onMouseEnterNotch);
  const onMouseLeaveNotch = useNotchStore((s) => s.onMouseLeaveNotch);
  const expandIsland = useNotchStore((s) => s.expandIsland);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);
  const setDragOverNotch = useNotchStore((s) => s.setDragOverNotch);
  const addShelfItems = useNotchStore((s) => s.addShelfItems);

  // Subscribe to relevant slices so getIslandSnapshot re-evaluates cleanly
  useNotchStore((s) => s.surfaceMode);
  useNotchStore((s) => s.activePanel);
  useNotchStore((s) => s.hovering);
  useNotchStore((s) => s.transientNotification);
  useNotchStore((s) => s.transientOsd);
  useNotchStore((s) => s.live);
  useNotchStore((s) => s.bridge.media);
  useNotchStore((s) => s.timer.running);

  const snapshot = useNotchStore.getState().getIslandSnapshot();
  const { islandState, surfaceMode, underlyingState, geometry, featuredActivity } = snapshot;

  const quiet = useQuietMotion();
  const transition = getSpringTransition(settings.animSpeed, quiet);
  if(transition.type==='spring'){
    if(settings.transitionStyle==='glide'){
      transition.type='tween';
      transition.duration=settings.animSpeed==='snappy'?.16:.3;
      transition.ease=[.2,.8,.22,1];
    }else{
      transition.stiffness*=(settings.springPower??100)/100;
      if(settings.bounce!=null) transition.damping=2*Math.sqrt(transition.mass*transition.stiffness)*(1-settings.bounce/100);
    }
  }
  const showBreath =
    surfaceMode === SURFACE_MODES.COMPACT &&
    islandState === ISLAND_STATES.IDLE &&
    settings.idleBreathing !== false &&
    !quiet;

  const showHoverGlow =
    (islandState === ISLAND_STATES.HOVER || surfaceMode === SURFACE_MODES.EXPANDED || dragOverNotch) &&
    settings.hoverGlow !== false;

  const handleDragEnterOrOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverNotch(true);
    if (surfaceMode !== SURFACE_MODES.EXPANDED) {
      expandIsland(EXPANDED_PANELS.SHELF, true);
    } else {
      setActivePanel(EXPANDED_PANELS.SHELF);
    }
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setDragOverNotch(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverNotch(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    const added = [];
    for (const f of files) {
      const p = window.notch?.getPathForFile(f);
      if (!p) continue;
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name || p.split(/[\\/]/).pop(),
        path: p,
        size: f.size || 0,
        addedAt: Date.now(),
      });
    }
    if (added.length) addShelfItems(added);
  };

  return (
    <div className="w-full h-full flex justify-center items-start pointer-events-none">
      <div
        onMouseEnter={onMouseEnterNotch}
        onMouseLeave={onMouseLeaveNotch}
        onDragEnter={handleDragEnterOrOver}
        onDragOver={handleDragEnterOrOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="flex items-start pointer-events-auto"
      >

        {/* Morphing Dynamic Island Container */}
        <motion.div
          role="region"
          aria-label="WinNotch 2.0 Dynamic Island"
          initial={false}
          data-quiet={quiet || undefined}
          data-surface={surfaceMode}
          data-island-state={islandState}
          animate={{
            width: geometry.width + (surfaceMode===SURFACE_MODES.COMPACT ? settings.pillExtra || 0 : 0),
            height: geometry.height + (surfaceMode===SURFACE_MODES.COMPACT ? settings.extraHeight || 0 : 0),
            borderRadius: geometry.borderRadius,
          }}
          transition={transition}
          style={{
            marginTop: 6,
            boxShadow: dragOverNotch
              ? '0 0 0 2px var(--accent) inset, 0 0 28px var(--accent-glow), 0 18px 42px rgba(0,0,0,0.58)'
              : showHoverGlow
                ? 'inset 0 1px var(--inner-rim), var(--studio-shadow)'
                : undefined,
          }}
          className="relative overflow-hidden notch-glass will-change-[width,height]"
        >
          {/* Specular Inner Glass Rim */}
          <div className="absolute inset-0 notch-specular pointer-events-none rounded-[inherit] z-0" />

          {/* Lightweight Opacity-Only Idle Breathing Accent Edge */}
          {showBreath && (
            <div
              className="breath-edge absolute inset-x-6 bottom-0 h-[1.5px] rounded-full pointer-events-none z-10"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, var(--accent) 50%, transparent 100%)',
              }}
            />
          )}

          {/* Active Surface View */}
          <div className="relative z-10 w-full h-full">
            <AnimatePresence mode="wait" initial={false}>
              {surfaceMode === SURFACE_MODES.COMPACT && (
                <motion.div
                  key="compact"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: quiet ? 0 : 0.14 }}
                  className="w-full h-full"
                >
                  <CompactNotch
                    islandState={islandState}
                    underlyingState={underlyingState}
                    featuredActivity={featuredActivity}
                  />
                </motion.div>
              )}

              {surfaceMode === SURFACE_MODES.TRANSIENT && (
                <motion.div
                  key="transient"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: quiet ? 0 : 0.14 }}
                  className="w-full h-full"
                >
                  <TransientToast />
                </motion.div>
              )}

              {surfaceMode === SURFACE_MODES.EXPANDED && (
                <motion.div
                  key="expanded"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: quiet ? 0 : 0.16 }}
                  className="w-full h-full"
                >
                  {children}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>

      </div>
    </div>
  );
}
