/* ============================================================================
 * Win-Notch 2.0 — Dynamic Island State Engine
 *
 * Pure deterministic state machine and geometry resolver managing all 9
 * Dynamic Island states, competing transient events (e.g. incoming notification
 * temporarily interrupting media/live activity without losing underlying state),
 * and Framer Motion spring parameters.
 * ========================================================================== */

export const ISLAND_STATES = Object.freeze({
  IDLE: 'idle',
  HOVER: 'hover',
  MEDIA: 'media',
  NOTIFICATION: 'notification',
  LIVE_ACTIVITY: 'live_activity',
  AI_ASSISTANT: 'ai_assistant',
  CONTROL_CENTER: 'control_center',
  QUICK_LAUNCHER: 'quick_launcher',
  PINNED_EXPANDED: 'pinned_expanded',
});

export const SURFACE_MODES = Object.freeze({
  COMPACT: 'compact',
  TRANSIENT: 'transient',
  EXPANDED: 'expanded',
});

export const EXPANDED_PANELS = Object.freeze({
  CONTROLS: 'controls',
  MEDIA: 'media',
  LIVE: 'live',
  NOTIFICATIONS: 'notifications',
  LAUNCHER: 'launcher',
  AI: 'ai',
  TASKS: 'tasks',
  TIMER: 'timer',
  SHELF: 'shelf',
  CLIPBOARD: 'clipboard',
  NOTES: 'notes',
  SYSTEM: 'system',
  SETTINGS: 'settings',
});

/**
 * Determine which passive background activity owns the compact notch when no
 * transient or expanded interactive state is active.
 */
export function resolveUnderlyingCompactState({
  settings,
  media,
  featuredActivity,
  timerRunning,
}) {
  const showLive = settings?.showLiveActivitiesInPill !== false;
  const showMedia = settings?.showMediaInPill !== false;

  if (showLive && featuredActivity && featuredActivity.type !== 'app' &&
      (featuredActivity.type !== 'media' || showMedia)) {
    if (featuredActivity.type === 'media') {
      return ISLAND_STATES.MEDIA;
    }
    return ISLAND_STATES.LIVE_ACTIVITY;
  }

  if (timerRunning && showLive) {
    return ISLAND_STATES.LIVE_ACTIVITY;
  }

  if (showMedia && media?.hasSession && (media.isPlaying || media.title)) {
    return ISLAND_STATES.MEDIA;
  }

  return ISLAND_STATES.IDLE;
}

/**
 * Resolve the authoritative Dynamic Island state & surface mode given current
 * inputs and transient overlays.
 */
export function resolveIslandState({
  surfaceMode,
  activePanel,
  hovering,
  transientNotification,
  transientOsd,
  settings,
  media,
  featuredActivity,
  timerRunning,
}) {
  const underlyingState = resolveUnderlyingCompactState({
    settings,
    media,
    featuredActivity,
    timerRunning,
  });

  if (surfaceMode === SURFACE_MODES.EXPANDED) {
    let islandState = ISLAND_STATES.CONTROL_CENTER;
    if (settings?.pinned) {
      islandState = ISLAND_STATES.PINNED_EXPANDED;
    } else if (activePanel === EXPANDED_PANELS.AI) {
      islandState = ISLAND_STATES.AI_ASSISTANT;
    } else if (activePanel === EXPANDED_PANELS.LAUNCHER) {
      islandState = ISLAND_STATES.QUICK_LAUNCHER;
    } else if (activePanel === EXPANDED_PANELS.MEDIA) {
      islandState = ISLAND_STATES.MEDIA;
    } else if (activePanel === EXPANDED_PANELS.LIVE) {
      islandState = ISLAND_STATES.LIVE_ACTIVITY;
    } else if (activePanel === EXPANDED_PANELS.NOTIFICATIONS) {
      islandState = ISLAND_STATES.NOTIFICATION;
    }
    return {
      islandState,
      surfaceMode: SURFACE_MODES.EXPANDED,
      underlyingState,
    };
  }

  if (transientNotification) {
    return {
      islandState: ISLAND_STATES.NOTIFICATION,
      surfaceMode: SURFACE_MODES.TRANSIENT,
      underlyingState,
    };
  }

  if (transientOsd) {
    return {
      islandState: underlyingState === ISLAND_STATES.MEDIA ? ISLAND_STATES.MEDIA : ISLAND_STATES.IDLE,
      surfaceMode: SURFACE_MODES.TRANSIENT,
      underlyingState,
    };
  }

  if (hovering) {
    return {
      islandState: ISLAND_STATES.HOVER,
      surfaceMode: SURFACE_MODES.COMPACT,
      underlyingState,
    };
  }

  return {
    islandState: underlyingState,
    surfaceMode: SURFACE_MODES.COMPACT,
    underlyingState,
  };
}

/**
 * Compute target Dynamic Island dimensions for smooth Framer Motion spring morphing.
 */
export function resolveIslandGeometry({
  islandState,
  surfaceMode,
  activePanel,
  underlyingState,
  transientNotification,
  transientOsd,
  settings,
}) {
  const expandedRadius = Math.max(12, Math.min(34, Number(settings?.borderRadius ?? 24)));

  if (surfaceMode === SURFACE_MODES.EXPANDED) {
    if (activePanel === EXPANDED_PANELS.LAUNCHER) {
      return { width: 630, height: 356, borderRadius: expandedRadius };
    }
    return { width: 786, height: 396, borderRadius: expandedRadius };
  }

  if (surfaceMode === SURFACE_MODES.TRANSIENT) {
    if (transientNotification) {
      return { width: 404, height: 76, borderRadius: 24 };
    }
    if (transientOsd) {
      return { width: 348, height: 58, borderRadius: 22 };
    }
  }

  const hasWideContent =
    underlyingState === ISLAND_STATES.MEDIA || underlyingState === ISLAND_STATES.LIVE_ACTIVITY;

  if (islandState === ISLAND_STATES.HOVER) {
    return {
      width: hasWideContent ? 378 : 292,
      height: 38,
      borderRadius: 20,
    };
  }

  if (hasWideContent) {
    return { width: 356, height: 36, borderRadius: 19 };
  }

  return { width: 268, height: 34, borderRadius: 18 };
}

/**
 * Return Framer Motion transition configuration matching user's animation speed
 * and reduced-motion preference.
 */
export function getSpringTransition(animSpeed = 'bouncy', reducedMotion = false) {
  if (reducedMotion || animSpeed === 'off') {
    return { duration: 0.01 };
  }
  if (animSpeed === 'snappy') {
    return { type: 'spring', stiffness: 540, damping: 38, mass: 0.72 };
  }
  if (animSpeed === 'smooth') {
    return { type: 'spring', stiffness: 360, damping: 34, mass: 0.9 };
  }
  // 'bouncy'
  return { type: 'spring', stiffness: 420, damping: 27, mass: 0.82 };
}
