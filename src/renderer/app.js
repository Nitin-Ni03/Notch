/* WinNotch Renderer Controller — Glassmorphism, In-Notch Controls, Spring Motion & Mascot Face */
(() => {
  const $ = (id) => document.getElementById(id);
  const RING_CIRC_LG = 2 * Math.PI * 52;
  const RING_CIRC_SM = 2 * Math.PI * 18;

  // ---------------- App State ----------------
  const state = {
    mode: 'collapsed', // 'collapsed' | 'osd' | 'expanded'
    activeTab: 'controls',
    hovering: false,
    focusedInput: false,
    draggingSlider: false,
    settingsOpen: false,
    audioMenuOpen: false,
    hasInitializedBridge: false,

    bridge: {
      audio: { available: false, volume: 50, muted: false, devices: [], activeDeviceId: '' },
      media: {
        available: false, hasSession: false, title: '', artist: '', album: '',
        appName: '', status: 'Stopped', isPlaying: false, positionMs: 0,
        durationMs: 0, thumbnail: null, canSeek: false, canNext: false, canPrev: false,
      },
      brightness: { available: false, value: 100 },
      toggles: {
        wifiAvailable: false, wifi: false,
        bluetoothAvailable: false, bluetooth: false,
        airplane: false, dnd: false, nightLight: false,
        windowsLightTheme: false,
      },
      system: {
        cpu: 0, ramPct: 0, ramUsedGb: 0, ramTotalGb: 0,
        hasBattery: false, batteryPct: 100, charging: false, minutesLeft: -1,
        online: true, netName: '',
      },
    },
    mediaSyncedAt: Date.now(),

    tasks: [],
    taskFilter: 'all',
    taskPriorityHigh: false,
    notes: '',
    shelf: [],
    clipboard: [],
    clipSearch: '',
    settings: {
      hoverToExpand: true,
      alwaysOnTop: true,
      showClockInPill: true,
      showMediaInPill: true,
      showOsdToasts: true,
      launchAtStartup: false,
      accent: 'blue',
      autoCollapseMs: 420,
      pinned: false,
      opacity: 82,
      blurIntensity: 24,
      animSpeed: 'bouncy',
      themeMode: 'auto',
      showMascot: true,
      showLiveActivitiesInPill: true,
      trackActiveAppActivity: true,
    },

    // Win-Notch 2.0 — Smart Live Activities state
    live: {
      activities: [],
      featuredId: null,
      activeCount: 0,
      totalCount: 0,
    },
    liveFilter: 'all',

    // Mascot emotional state
    mascot: {
      tempExpr: null, // 'happy' | 'surprised' | 'hover'
      tempTimer: null,
      blushTimer: null,
      tempBlush: false,
      lookX: 0,
      lookY: 0,
      cursorNear: false,
      lastCursorAt: 0,
    },

    // Timer state
    timer: {
      mode: 'countdown',
      running: false,
      totalSec: 25 * 60,
      remainingSec: 25 * 60,
      elapsedSec: 0,
      startedAt: 0,
      anchorSec: 0,
      interval: null,
    },
  };

  let hoverOpenTimer = null;
  let hoverCloseTimer = null;
  let osdTimer = null;
  let notesSaveTimer = null;
  let volDebounceTimer = null;
  let brightDebounceTimer = null;
  let blinkTimer = null;
  let driftTimer = null;
  let clockInterval = null;
  let mediaProgressInterval = null;
  let sharedAudioCtx = null;
  const ipcUnsubscribers = [];
  let lastLocalVolAt = 0;
  let lastLocalBrightAt = 0;
  let toggleBusy = {};

  const notchWrapper = $('notch-wrapper');
  const notch = $('notch');
  const mascotSvg = $('mascot-svg');
  const cornerMascotSvg = $('corner-mascot-svg');
  const mascotEyes = $('mascot-eyes');
  const cornerMascotEyes = $('corner-mascot-eyes');

  // ---------------- Helpers ----------------
  function formatTimeMs(ms) {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function formatTimerSec(total) {
    const s = Math.max(0, Math.floor(total));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return 'File';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
  }

  function timeAgo(ts) {
    const d = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (d < 60) return 'just now';
    if (d < 3600) return `${Math.floor(d / 60)}m ago`;
    if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
    return `${Math.floor(d / 86400)}d ago`;
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function updateSliderVisual(inputEl, tooltipEl, textOverride) {
    const min = Number(inputEl.min || 0);
    const max = Number(inputEl.max || 100);
    const val = Number(inputEl.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inputEl.style.setProperty('--pct', `${pct}%`);
    if (tooltipEl) {
      tooltipEl.style.left = `calc(${pct}% + ${7 - pct * 0.14}px)`;
      tooltipEl.textContent = textOverride !== undefined ? textOverride : `${Math.round(val)}%`;
    }
  }

  function playChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
      const ctx = sharedAudioCtx;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.55);
      });
    } catch {}
  }

  // ---------------- Cute Animated Mascot Brain ----------------
  function applyMascotEyeTransform() {
    const tx = (state.mascot.lookX * 3.1).toFixed(2);
    const ty = (state.mascot.lookY * 1.9).toFixed(2);
    if (mascotEyes) mascotEyes.style.transform = `translate(${tx}px, ${ty}px)`;
    if (cornerMascotEyes) cornerMascotEyes.style.transform = `translate(${(state.mascot.lookX * 1.8).toFixed(2)}px, ${(state.mascot.lookY * 1.1).toFixed(2)}px)`;
  }

  function updateMascotExpression() {
    if (!state.settings.showMascot) return;
    const targets = [mascotSvg, cornerMascotSvg].filter(Boolean);
    const exprClasses = ['expr-idle', 'expr-hover', 'expr-happy', 'expr-music', 'expr-sleepy', 'expr-surprised', 'expr-muted'];

    let expr = 'expr-idle';
    if (state.mascot.tempExpr) {
      expr = `expr-${state.mascot.tempExpr}`;
    } else if (state.bridge.toggles.dnd) {
      expr = 'expr-sleepy';
    } else if (state.hovering || state.mascot.cursorNear) {
      expr = 'expr-hover';
    } else if (state.bridge.audio.available && state.bridge.audio.muted) {
      expr = 'expr-muted';
    } else if (state.bridge.audio.available && state.bridge.audio.volume >= 100) {
      expr = 'expr-surprised';
    } else if (state.bridge.media.isPlaying) {
      expr = 'expr-music';
    }

    const showBlush = state.mascot.tempBlush || state.bridge.media.isPlaying || expr === 'expr-happy';
    targets.forEach((svg) => {
      svg.classList.remove(...exprClasses);
      svg.classList.add(expr);
      svg.classList.toggle('has-blush', Boolean(showBlush));
    });
  }

  function triggerMascotReaction(expr, duration = 760) {
    state.mascot.tempExpr = expr;
    clearTimeout(state.mascot.tempTimer);
    updateMascotExpression();
    state.mascot.tempTimer = setTimeout(() => {
      state.mascot.tempExpr = null;
      updateMascotExpression();
    }, duration);
  }

  function triggerMascotBlush(duration = 1600) {
    state.mascot.tempBlush = true;
    clearTimeout(state.mascot.blushTimer);
    updateMascotExpression();
    state.mascot.blushTimer = setTimeout(() => {
      state.mascot.tempBlush = false;
      updateMascotExpression();
    }, duration);
  }

  function scheduleBlink() {
    clearTimeout(blinkTimer);
    const delay = 2700 + Math.random() * 3200;
    blinkTimer = setTimeout(() => {
      if (state.settings.showMascot && !state.bridge.toggles.dnd && !state.mascot.tempExpr) {
        [mascotSvg, cornerMascotSvg].forEach((s) => s && s.classList.add('is-blinking'));
        setTimeout(() => {
          [mascotSvg, cornerMascotSvg].forEach((s) => s && s.classList.remove('is-blinking'));
          // Occasional cute double-blink!
          if (Math.random() < 0.22) {
            setTimeout(() => {
              [mascotSvg, cornerMascotSvg].forEach((s) => s && s.classList.add('is-blinking'));
              setTimeout(() => {
                [mascotSvg, cornerMascotSvg].forEach((s) => s && s.classList.remove('is-blinking'));
              }, 110);
            }, 130);
          }
        }, 125);
      }
      scheduleBlink();
    }, delay);
  }

  function scheduleIdleDrift() {
    clearTimeout(driftTimer);
    driftTimer = setTimeout(() => {
      // Only drift when cursor isn't actively near
      if (state.settings.showMascot && Date.now() - state.mascot.lastCursorAt > 2500 && !state.bridge.toggles.dnd) {
        const pick = Math.random();
        if (pick < 0.3) {
          state.mascot.lookX = -0.65; state.mascot.lookY = 0;
        } else if (pick < 0.6) {
          state.mascot.lookX = 0.65; state.mascot.lookY = 0;
        } else {
          state.mascot.lookX = 0; state.mascot.lookY = 0;
        }
        applyMascotEyeTransform();
      }
      scheduleIdleDrift();
    }, 3400 + Math.random() * 2400);
  }

  // Boop the corner mascot!
  $('corner-mascot').addEventListener('click', () => {
    triggerMascotReaction('happy', 900);
    triggerMascotBlush(1500);
  });

  // ---------------- Notch Mode & Mouse Pass-Through ----------------
  function setMode(nextMode) {
    state.mode = nextMode;
    notch.classList.remove('mode-collapsed', 'mode-osd', 'mode-expanded');
    notch.classList.add(`mode-${nextMode}`);
    if (window.notch && typeof window.notch.setExpanded === 'function') {
      window.notch.setExpanded(nextMode === 'expanded');
    }

    if (nextMode !== 'expanded') {
      if (state.settingsOpen) {
        state.settingsOpen = false;
        $('settings-sheet').classList.add('hidden');
      }
      if (state.audioMenuOpen) {
        state.audioMenuOpen = false;
        $('audio-dev-menu').classList.add('hidden');
        $('audio-dev-trigger').classList.remove('open');
      }
    }

    if (nextMode === 'expanded' && (state.activeTab === 'system' || state.activeTab === 'controls')) {
      window.notch.refreshMetrics().then((b) => {
        if (b) { state.bridge = b; renderControls(); renderSystem(); }
      });
    }
    updateMascotExpression();
  }

  function showOsd({ iconSvg, label, valueText, percent, duration = 1650 }) {
    if (!state.settings.showOsdToasts) return;
    if (state.mode === 'expanded') return;
    $('osd-icon').innerHTML = iconSvg;
    $('osd-label').textContent = label;
    $('osd-value').textContent = valueText;
    const barWrap = $('osd-bar-wrap');
    if (typeof percent === 'number') {
      barWrap.classList.remove('hidden');
      $('osd-bar-fill').style.width = `${Math.max(0, Math.min(100, percent))}%`;
    } else {
      barWrap.classList.add('hidden');
    }
    setMode('osd');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      if (state.mode === 'osd' && !state.hovering) setMode('collapsed');
    }, duration);
  }

  function scheduleCollapse() {
    clearTimeout(hoverOpenTimer);
    clearTimeout(hoverCloseTimer);
    if (state.settings.pinned || state.focusedInput || state.draggingSlider || state.settingsOpen || state.audioMenuOpen) return;
    hoverCloseTimer = setTimeout(() => {
      if (!state.hovering && !state.settings.pinned && !state.focusedInput && !state.draggingSlider && !state.settingsOpen && !state.audioMenuOpen) {
        setMode('collapsed');
      }
    }, state.settings.autoCollapseMs || 420);
  }

  function expandNotch(tabName, happyReaction = false) {
    clearTimeout(hoverCloseTimer);
    clearTimeout(osdTimer);
    if (tabName) switchTab(tabName);
    if (happyReaction) triggerMascotReaction('happy', 820);
    setMode('expanded');
  }

  notchWrapper.addEventListener('mouseenter', () => {
    state.hovering = true;
    window.notch.setIgnoreMouse(false);
    clearTimeout(hoverCloseTimer);
    updateMascotExpression();
    if (state.settings.hoverToExpand && state.mode !== 'expanded') {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = setTimeout(() => {
        if (state.hovering) expandNotch(null, false);
      }, 105);
    }
  });

  notchWrapper.addEventListener('mouseleave', () => {
    state.hovering = false;
    clearTimeout(hoverOpenTimer);
    updateMascotExpression();
    if (!state.draggingSlider) window.notch.setIgnoreMouse(true);
    if (state.mode === 'expanded') scheduleCollapse();
  });

  // Clicking collapsed pill triggers happy ^ ^ mascot arcs & expands!
  $('pill-view').addEventListener('click', () => expandNotch(null, true));
  $('osd-view').addEventListener('click', () => expandNotch('controls', true));

  // Scroll wheel on collapsed pill adjusts Windows system volume immediately
  $('pill-view').addEventListener('wheel', (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 4 : -4;
    const next = Math.max(0, Math.min(100, (state.bridge.audio.volume || 0) + delta));
    applyVolumeLocal(next);
    showVolumeOsd(next, state.bridge.audio.muted);
    if (next >= 100) triggerMascotReaction('surprised', 900);
  }, { passive: false });

  // Global drag-and-drop onto notch (auto-expands Shelf)
  ['dragenter', 'dragover'].forEach((ev) => {
    notchWrapper.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      notch.classList.add('drag-over');
      $('shelf-dropzone').classList.add('active');
      if (state.mode !== 'expanded') expandNotch('shelf', true);
      else if (state.activeTab !== 'shelf') switchTab('shelf');
    });
  });

  notchWrapper.addEventListener('dragleave', (e) => {
    if (!notchWrapper.contains(e.relatedTarget)) {
      notch.classList.remove('drag-over');
      $('shelf-dropzone').classList.remove('active');
    }
  });

  notchWrapper.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    notch.classList.remove('drag-over');
    $('shelf-dropzone').classList.remove('active');
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    const added = [];
    for (const f of files) {
      const p = window.notch.getPathForFile(f);
      if (!p || state.shelf.some((item) => item.path === p)) continue;
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name || p.split(/[\\/]/).pop(),
        path: p,
        size: f.size || 0,
        addedAt: Date.now(),
      });
    }
    if (added.length) {
      state.shelf = [...added, ...state.shelf].slice(0, 30);
      window.notch.saveShelf(state.shelf);
      renderShelf();
    }
  });

  // Track input focus so notch stays open while typing
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('input[type="text"], input[type="number"], textarea')) {
      state.focusedInput = true;
      window.notch.setFocusable(true);
    }
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.matches('input[type="text"], input[type="number"], textarea')) {
      setTimeout(() => {
        state.focusedInput = Boolean(document.activeElement && document.activeElement.matches('input[type="text"], input[type="number"], textarea'));
        if (!state.hovering && !state.focusedInput) scheduleCollapse();
      }, 60);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.audioMenuOpen) {
        state.audioMenuOpen = false;
        $('audio-dev-menu').classList.add('hidden');
        $('audio-dev-trigger').classList.remove('open');
      } else if (state.settingsOpen) {
        state.settingsOpen = false;
        $('settings-sheet').classList.add('hidden');
      } else if (state.mode === 'expanded' && !state.settings.pinned) {
        setMode('collapsed');
      }
    }
  });

  // Close audio dropdown if clicking outside it
  document.addEventListener('click', (e) => {
    if (state.audioMenuOpen && !e.target.closest('.audio-switcher-card')) {
      state.audioMenuOpen = false;
      $('audio-dev-menu').classList.add('hidden');
      $('audio-dev-trigger').classList.remove('open');
    }
  });

  window.addEventListener('pointerup', () => {
    if (state.draggingSlider) {
      state.draggingSlider = false;
      document.querySelectorAll('.mag-slider-wrap.dragging').forEach((w) => w.classList.remove('dragging'));
      if (!state.hovering) {
        window.notch.setIgnoreMouse(true);
        scheduleCollapse();
      }
    }
  });

  // ---------------- Tabs ----------------
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll('.panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${tab}`);
    });
    if (state.settingsOpen) {
      state.settingsOpen = false;
      $('settings-sheet').classList.add('hidden');
    }
    if (tab === 'system' || tab === 'controls') {
      window.notch.refreshMetrics().then((b) => {
        if (b) { state.bridge = b; renderControls(); renderSystem(); }
      });
    }
    if (tab === 'clipboard') renderClipboard();
    if (tab === 'shelf') renderShelf();
    if (tab === 'live') renderLiveActivities();
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('pin-btn').addEventListener('click', () => {
    state.settings.pinned = !state.settings.pinned;
    $('pin-btn').classList.toggle('active', state.settings.pinned);
    window.notch.saveSettings({ pinned: state.settings.pinned });
  });

  $('settings-btn').addEventListener('click', () => {
    state.settingsOpen = !state.settingsOpen;
    $('settings-sheet').classList.toggle('hidden', !state.settingsOpen);
  });

  $('settings-close-btn').addEventListener('click', () => {
    state.settingsOpen = false;
    $('settings-sheet').classList.add('hidden');
  });

  // Quick jump buttons in System tab (stay inside notch!)
  $('jump-controls-btn').addEventListener('click', () => switchTab('controls'));
  $('jump-prefs-btn').addEventListener('click', () => {
    state.settingsOpen = true;
    $('settings-sheet').classList.remove('hidden');
  });

  // ---------------- OSD Icons ----------------
  const OSD_ICONS = {
    volume: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    muted: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
    brightness: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2"/></svg>`,
    music: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    timer: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5"/></svg>`,
  };

  function showVolumeOsd(vol, muted) {
    showOsd({
      iconSvg: muted ? OSD_ICONS.muted : OSD_ICONS.volume,
      label: muted ? 'Audio Muted' : 'Volume',
      valueText: muted ? 'OFF' : `${vol}%`,
      percent: muted ? 0 : vol,
    });
  }

  // ---------------- Clock & Pill Rendering ----------------
  function renderClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    $('pill-clock').textContent = `${hh}:${mm}`;
    $('pill-clock').classList.toggle('hidden', !state.settings.showClockInPill);

    const dateStr = now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    $('sys-date').textContent = `${dateStr} • ${hh}:${mm}`;
  }

  function renderPill() {
    const m = state.bridge.media;
    const a = state.bridge.audio;
    const s = state.bridge.system;
    const tg = state.bridge.toggles;

    const featured = getFeaturedLiveActivity();
    const showLiveInPill = Boolean(state.settings.showLiveActivitiesInPill && featured && featured.type !== 'app');
    const showMediaFallback = !showLiveInPill && state.settings.showMediaInPill && m.hasSession && (m.isPlaying || m.title);

    notch.classList.toggle('has-media', Boolean(showLiveInPill || showMediaFallback));

    $('pill-mascot').classList.toggle('hidden', !state.settings.showMascot);
    $('corner-mascot').classList.toggle('hidden', !state.settings.showMascot);

    const actIconEl = $('pill-act-icon');
    const actMetricEl = $('pill-act-metric');
    const actCountEl = $('pill-act-count');
    const actBarEl = $('pill-act-bar');
    const actBarFill = $('pill-act-bar-fill');

    const activeCycleList = (state.live.activities || []).filter((act) => act.status !== 'completed');

    if (showLiveInPill) {
      // Compact Live Activity layout inside collapsed pill
      const isMedia = featured.type === 'media';
      $('pill-status-dot').classList.add('hidden');
      $('pill-eq').classList.toggle('hidden', !isMedia);
      $('pill-eq').classList.toggle('paused', isMedia && featured.status !== 'active');

      if (featured.thumbnail) {
        $('pill-art').src = featured.thumbnail;
        $('pill-art-wrap').classList.remove('hidden');
        actIconEl.classList.add('hidden');
      } else {
        $('pill-art-wrap').classList.add('hidden');
        if (!isMedia) {
          actIconEl.innerHTML = getActivityIconSvg(featured.type, 11);
          actIconEl.classList.remove('hidden');
        } else {
          actIconEl.classList.add('hidden');
        }
      }

      $('pill-track').textContent = featured.title || 'Live Activity';
      $('pill-track').classList.remove('hidden');

      const metric = featured.metricText || (typeof featured.progress === 'number' ? `${Math.round(featured.progress)}%` : '');
      actMetricEl.textContent = metric;
      actMetricEl.classList.toggle('hidden', !metric || featured.type === 'timer');

      // Multi-activity stack badge (+N) to cycle cleanly
      const extraCount = activeCycleList.length > 1 ? activeCycleList.length - 1 : 0;
      actCountEl.textContent = `+${extraCount}`;
      actCountEl.classList.toggle('hidden', extraCount === 0);

      // Ultra-thin live progress bar along bottom edge
      if (featured.indeterminate && featured.status === 'active') {
        actBarEl.classList.remove('hidden');
        actBarEl.classList.add('indeterminate');
      } else if (typeof featured.progress === 'number' && featured.status !== 'completed') {
        actBarEl.classList.remove('hidden', 'indeterminate');
        actBarFill.style.width = `${Math.max(0, Math.min(100, featured.progress))}%`;
      } else {
        actBarEl.classList.add('hidden', 'indeterminate');
      }
    } else {
      actIconEl.classList.add('hidden');
      actMetricEl.classList.add('hidden');
      actCountEl.classList.add('hidden');
      actBarEl.classList.add('hidden', 'indeterminate');

      $('pill-status-dot').classList.toggle('hidden', Boolean(showMediaFallback));
      $('pill-eq').classList.toggle('hidden', !showMediaFallback);
      $('pill-eq').classList.toggle('paused', !m.isPlaying);

      if (showMediaFallback && m.thumbnail) {
        $('pill-art').src = m.thumbnail;
        $('pill-art-wrap').classList.remove('hidden');
      } else {
        $('pill-art-wrap').classList.add('hidden');
      }

      if (showMediaFallback && m.title) {
        $('pill-track').textContent = m.title;
        $('pill-track').classList.remove('hidden');
      } else {
        $('pill-track').classList.add('hidden');
      }
    }

    const t = state.timer;
    const showTimer = t.running || (t.mode === 'countdown' && t.remainingSec !== t.totalSec && t.remainingSec > 0) || (t.mode === 'stopwatch' && t.elapsedSec > 0);
    const timerShown = showTimer && (!showLiveInPill || featured.type === 'timer');
    $('pill-timer').classList.toggle('hidden', !timerShown);
    if (timerShown) {
      $('pill-timer').textContent = formatTimerSec(t.mode === 'countdown' ? t.remainingSec : t.elapsedSec);
    }

    $('pill-dnd').classList.toggle('hidden', !tg.dnd);
    $('pill-mute').classList.toggle('hidden', !(a.available && a.muted));

    if (s.hasBattery && !timerShown && !showLiveInPill) {
      $('pill-battery').classList.remove('hidden');
      $('pill-battery').classList.toggle('low', s.batteryPct <= 20 && !s.charging);
      $('pill-battery').classList.toggle('charging', Boolean(s.charging));
      $('pill-battery-text').textContent = `${s.batteryPct}%`;
    } else {
      $('pill-battery').classList.add('hidden');
    }

    updateMascotExpression();
  }

  // Click +N badge in collapsed pill to cycle active Live Activities
  $('pill-act-count').addEventListener('click', (e) => {
    e.stopPropagation();
    window.notch.cycleActivity(1);
    triggerMascotReaction('happy', 420);
  });

  // Shift + wheel on collapsed pill also cycles Live Activities!
  $('pill-view').addEventListener('wheel', (e) => {
    if (!e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    window.notch.cycleActivity(e.deltaY > 0 ? 1 : -1);
  }, { passive: false, capture: true });

  // ---------------- Win-Notch 2.0: Smart Live Activities UI ----------------
  const ACT_ICONS = {
    media: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    download: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    'file-op': `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><path d="m9 15 3-3 3 3"/></svg>`,
    timer: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5"/><path d="M9 2h6"/></svg>`,
    battery: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="6" width="18" height="12" rx="2"/><line x1="23" y1="13" x2="23" y2="11"/><path d="M11 8l-2 4h4l-2 4"/></svg>`,
    task: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
    app: `<svg viewBox="0 0 24 24" width="VAR" height="VAR" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="3" y1="9" x2="21" y2="9"/></svg>`,
  };

  function getActivityIconSvg(type, size = 15) {
    return (ACT_ICONS[type] || ACT_ICONS.task).replace(/VAR/g, String(size));
  }

  function getFeaturedLiveActivity() {
    const list = state.live.activities || [];
    if (!list.length) return null;
    if (state.live.featuredId) {
      const f = list.find((a) => a.id === state.live.featuredId);
      if (f) return f;
    }
    return list[0];
  }

  function priorityTierLabel(act) {
    if (act.status === 'completed') return { text: act.statusLabel || 'Done', cls: 'done' };
    if (act.status === 'error') return { text: 'Error', cls: 'critical' };
    if (act.priority >= 90) return { text: 'Critical', cls: 'critical' };
    if (act.priority >= 70) return { text: act.statusLabel || 'Live', cls: 'high' };
    if (act.priority <= 25) return { text: 'Ambient', cls: '' };
    return { text: act.statusLabel || 'Active', cls: '' };
  }

  function renderLiveActivities() {
    const listEl = $('live-list');
    const all = state.live.activities || [];
    const activeCount = all.filter((a) => a.status === 'active' && a.type !== 'app').length;

    $('live-badge').textContent = activeCount;
    $('live-badge').classList.toggle('hidden', activeCount === 0);
    $('live-summary').textContent = `${state.live.activeCount || 0} active • ${all.length} total`;

    const filtered = all.filter((a) => {
      if (state.liveFilter === 'active') return a.status === 'active' || a.status === 'paused';
      if (state.liveFilter === 'completed') return a.status === 'completed' || a.status === 'error';
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state">${state.liveFilter === 'completed' ? 'No completed activities yet.' : 'No live activities right now — play music, start a timer, download a file, or tap "+ Activity".'}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((act) => {
      const tier = priorityTierLabel(act);
      const isLowBat = act.type === 'battery' && act.priority >= 85;
      const showBar = act.indeterminate || typeof act.progress === 'number';
      const pct = typeof act.progress === 'number' ? Math.max(0, Math.min(100, act.progress)) : 0;
      const barColor = act.accent ? `style="width:${pct}%;background:${escapeHtml(act.accent)}"` : `style="width:${pct}%"`;

      let inlineControls = '';
      if (act.type === 'media') {
        inlineControls = `
          <button class="live-mini-btn" data-act="media-toggle" title="Play / Pause">
            ${act.status === 'active'
              ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'
              : '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'}
          </button>
          <button class="live-mini-btn" data-act="media-next" title="Next track">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
          </button>
        `;
      } else if (act.type === 'timer') {
        inlineControls = `
          <button class="live-mini-btn" data-act="timer-toggle" title="Pause / Resume Timer">
            ${state.timer.running
              ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'
              : '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'}
          </button>
          <button class="live-mini-btn" data-act="timer-plus" title="+1 minute">+1</button>
        `;
      } else if ((act.type === 'download' || act.type === 'file-op') && act.filePath) {
        inlineControls = `
          <button class="live-mini-btn" data-act="reveal" title="Show in Explorer">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          </button>
        `;
      }

      const metricDisplay = act.metricText || (typeof act.progress === 'number' ? `${Math.round(act.progress)}%` : '');

      return `
        <div class="live-card ${act.pinned ? 'pinned' : ''} ${act.priority >= 90 ? 'priority-critical' : ''} status-${escapeHtml(act.status)}" data-id="${escapeHtml(act.id)}">
          <div class="live-card-top">
            <div class="live-card-ico type-${escapeHtml(act.type)} ${isLowBat ? 'low' : ''}">
              ${act.thumbnail ? `<img src="${escapeHtml(act.thumbnail)}" alt="" />` : getActivityIconSvg(act.type, 16)}
            </div>
            <div class="live-card-info">
              <div class="live-card-title-row">
                <span class="live-card-title">${escapeHtml(act.title)}</span>
                <span class="live-prio-pill ${tier.cls}">${escapeHtml(tier.text)}</span>
              </div>
              <div class="live-card-sub">${escapeHtml(act.subtitle || act.appName || '')}</div>
            </div>
            <div class="live-card-actions">
              ${metricDisplay ? `<span class="live-metric tabular">${escapeHtml(metricDisplay)}</span>` : ''}
              ${inlineControls}
              <button class="live-mini-btn ${act.pinned ? 'active' : ''}" data-act="pin" title="${act.pinned ? 'Unpin from pill' : 'Pin to pill'}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="${act.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>
              </button>
              <button class="live-mini-btn danger" data-act="dismiss" title="Dismiss activity">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
          ${showBar ? `
            <div class="live-progress-row">
              <div class="live-bar-track">
                <div class="live-bar-fill ${act.indeterminate && act.status === 'active' ? 'indeterminate' : ''}" ${barColor}></div>
              </div>
              ${act.detailText ? `<span class="live-detail-txt tabular">${escapeHtml(act.detailText)}</span>` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  // Filter buttons
  document.querySelectorAll('.live-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.liveFilter = btn.dataset.lfilter;
      document.querySelectorAll('.live-filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderLiveActivities();
    });
  });

  $('live-clear-btn').addEventListener('click', () => window.notch.clearCompletedActivities());

  $('live-new-btn').addEventListener('click', () => {
    $('live-creator').classList.toggle('hidden');
    if (!$('live-creator').classList.contains('hidden')) {
      $('live-task-title').focus();
    }
  });
  $('live-creator-close').addEventListener('click', () => $('live-creator').classList.add('hidden'));

  // Launch custom background task countdown right inside Live Activities
  const customTaskIntervals = new Map();
  $('live-task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('live-task-title').value.trim() || 'Background Task';
    const totalSec = Math.max(5, Math.min(3600, Number($('live-task-secs').value) || 30));
    const taskId = `task:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    $('live-task-title').value = '';
    $('live-creator').classList.add('hidden');

    await window.notch.registerActivity({
      id: taskId,
      type: 'task',
      title,
      subtitle: 'Running in background',
      status: 'active',
      statusLabel: 'Running',
      progress: 0,
      metricText: '0%',
      detailText: `${totalSec}s left`,
      priority: 76,
      source: 'user',
    });

    let elapsed = 0;
    const iv = setInterval(() => {
      elapsed += 1;
      const pct = Math.min(100, (elapsed / totalSec) * 100);
      const rem = Math.max(0, totalSec - elapsed);
      if (elapsed >= totalSec) {
        clearInterval(iv);
        customTaskIntervals.delete(taskId);
        window.notch.completeActivity(taskId, {
          statusLabel: 'Finished',
          subtitle: `Completed in ${totalSec}s`,
          detailText: 'Done',
          autoDismissMs: 7000,
        });
        playChime();
        triggerMascotReaction('happy', 1100);
      } else {
        window.notch.updateActivity(taskId, {
          progress: pct,
          metricText: `${Math.round(pct)}%`,
          detailText: `${rem}s left`,
        });
      }
    }, 1000);
    customTaskIntervals.set(taskId, iv);
  });

  // Pick a file to copy/move with live progress directly inside the notch!
  $('live-copy-file-btn').addEventListener('click', () => {
    $('live-creator').classList.add('hidden');
    window.notch.pickAndTransferFile('copy');
  });
  $('live-move-file-btn').addEventListener('click', () => {
    $('live-creator').classList.add('hidden');
    window.notch.pickAndTransferFile('move');
  });

  // Card action delegation
  $('live-list').addEventListener('click', (e) => {
    const card = e.target.closest('.live-card');
    if (!card) return;
    const id = card.dataset.id;
    const act = (state.live.activities || []).find((a) => a.id === id);
    const btn = e.target.closest('[data-act]');
    if (!btn || !act) return;

    const action = btn.dataset.act;
    if (action === 'dismiss') {
      const iv = customTaskIntervals.get(id);
      if (iv) { clearInterval(iv); customTaskIntervals.delete(id); }
      window.notch.dismissActivity(id);
    } else if (action === 'pin') {
      window.notch.pinActivity(id, !act.pinned);
      triggerMascotReaction('happy', 450);
    } else if (action === 'reveal' && act.filePath) {
      window.notch.revealFile(act.filePath);
    } else if (action === 'media-toggle') {
      window.notch.mediaAction('toggle');
    } else if (action === 'media-next') {
      window.notch.mediaAction('next');
    } else if (action === 'timer-toggle') {
      if (state.timer.running) stopTimer();
      else startTimer();
    } else if (action === 'timer-plus') {
      state.timer.totalSec += 60;
      state.timer.remainingSec += 60;
      renderTimer();
    }
  });

  // ---------------- Built-in Control Center (Toggles + Sliders + Audio Switcher) ----------------
  function renderControls() {
    const tg = state.bridge.toggles || {};
    const a = state.bridge.audio || {};
    const b = state.bridge.brightness || {};

    const map = [
      ['wifi', Boolean(tg.wifi), tg.wifiAvailable ? (tg.wifi ? 'Connected' : 'Off') : 'Unavailable'],
      ['bluetooth', Boolean(tg.bluetooth), tg.bluetoothAvailable ? (tg.bluetooth ? 'On' : 'Off') : 'Unavailable'],
      ['airplane', Boolean(tg.airplane), tg.airplane ? 'On' : 'Off'],
      ['dnd', Boolean(tg.dnd), tg.dnd ? 'Silenced' : 'Off'],
      ['nightLight', Boolean(tg.nightLight), tg.nightLight ? 'Warm' : 'Off'],
    ];

    map.forEach(([key, isOn, label]) => {
      const tile = $(`tgl-${key}`);
      const st = $(`state-${key}`);
      if (!tile || !st) return;
      tile.classList.toggle('on', isOn);
      tile.classList.toggle('busy', Boolean(toggleBusy[key]));
      st.textContent = toggleBusy[key] ? '...' : label;
    });

    // Volume slider + tooltip
    const volSlider = $('vol-slider');
    if (Date.now() - lastLocalVolAt > 900) {
      volSlider.value = a.volume || 0;
    }
    const vText = a.muted ? 'Muted' : `${volSlider.value}%`;
    $('vol-value').textContent = vText;
    updateSliderVisual(volSlider, $('vol-tooltip'), vText);
    $('vol-icon-on').classList.toggle('hidden', Boolean(a.muted));
    $('vol-icon-muted').classList.toggle('hidden', !a.muted);
    $('vol-mute-btn').classList.toggle('muted', Boolean(a.muted));

    // Brightness slider + tooltip
    const brSlider = $('bright-slider');
    $('brightness-card').classList.toggle('disabled', !b.available);
    brSlider.disabled = !b.available;
    if (b.available) {
      if (Date.now() - lastLocalBrightAt > 900) brSlider.value = b.value;
      $('bright-value').textContent = `${brSlider.value}%`;
      updateSliderVisual(brSlider, $('bright-tooltip'), `${brSlider.value}%`);
    } else {
      $('bright-value').textContent = 'N/A';
      updateSliderVisual(brSlider, $('bright-tooltip'), 'N/A');
    }

    // Audio output device switcher
    const devices = Array.isArray(a.devices) ? a.devices : [];
    const activeDev = devices.find((d) => d.isDefault || d.id === a.activeDeviceId);
    $('audio-dev-current').textContent = activeDev ? activeDev.name : 'Default Speakers';

    const menu = $('audio-dev-menu');
    if (devices.length === 0) {
      menu.innerHTML = `<div class="empty-state" style="padding:10px;">No playback devices found</div>`;
    } else {
      menu.innerHTML = devices.map((d) => `
        <button class="audio-dev-opt ${d.isDefault ? 'active' : ''}" data-dev-id="${escapeHtml(d.id)}">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(d.name)}</span>
          ${d.isDefault ? '<span class="dot"></span>' : ''}
        </button>
      `).join('');
    }
  }

  // Toggle tile clicks with ripple burst & silent OS call
  document.querySelectorAll('.cc-tile').forEach((tile) => {
    tile.addEventListener('click', async () => {
      const name = tile.dataset.toggle;
      if (!name || toggleBusy[name]) return;

      const currentVal = Boolean(state.bridge.toggles[name]);
      const nextVal = !currentVal;

      // Tactile ripple glow burst
      tile.classList.remove('ripple');
      void tile.offsetWidth;
      tile.classList.add('ripple');
      setTimeout(() => tile.classList.remove('ripple'), 380);

      // Optimistic UI feedback
      state.bridge.toggles[name] = nextVal;
      toggleBusy[name] = true;
      renderControls();
      renderPill();

      if (name === 'dnd' && !nextVal) triggerMascotReaction('happy', 700);
      if (name === 'nightLight') triggerMascotBlush(900);

      const res = await window.notch.setToggle(name, nextVal);
      toggleBusy[name] = false;
      if (res && res.toggles) {
        state.bridge.toggles = { ...state.bridge.toggles, ...res.toggles };
      }
      renderControls();
      renderPill();
    });
  });

  // Audio output dropdown switcher
  $('audio-dev-trigger').addEventListener('click', (e) => {
    e.stopPropagation();
    state.audioMenuOpen = !state.audioMenuOpen;
    $('audio-dev-menu').classList.toggle('hidden', !state.audioMenuOpen);
    $('audio-dev-trigger').classList.toggle('open', state.audioMenuOpen);
  });

  $('audio-dev-menu').addEventListener('click', async (e) => {
    const opt = e.target.closest('.audio-dev-opt');
    if (!opt) return;
    const devId = opt.dataset.devId;
    state.audioMenuOpen = false;
    $('audio-dev-menu').classList.add('hidden');
    $('audio-dev-trigger').classList.remove('open');
    const audio = await window.notch.setAudioDevice(devId);
    if (audio) {
      state.bridge.audio = audio;
      renderControls();
      triggerMascotReaction('happy', 620);
    }
  });

  // Magnetic Volume & Brightness sliders
  function applyVolumeLocal(val) {
    lastLocalVolAt = Date.now();
    state.bridge.audio.volume = val;
    const s = $('vol-slider');
    s.value = val;
    const txt = state.bridge.audio.muted ? 'Muted' : `${val}%`;
    $('vol-value').textContent = txt;
    updateSliderVisual(s, $('vol-tooltip'), txt);
    if (val >= 100 && !state.bridge.audio.muted) updateMascotExpression();
    clearTimeout(volDebounceTimer);
    volDebounceTimer = setTimeout(() => window.notch.setVolume(val), 35);
  }

  $('vol-slider').addEventListener('pointerdown', (e) => {
    state.draggingSlider = true;
    e.target.closest('.mag-slider-wrap')?.classList.add('dragging');
  });
  $('vol-slider').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (state.bridge.audio.muted && val > 0) {
      state.bridge.audio.muted = false;
      window.notch.toggleMute(false);
    }
    applyVolumeLocal(val);
  });

  $('vol-mute-btn').addEventListener('click', async () => {
    const audio = await window.notch.toggleMute();
    if (audio) {
      state.bridge.audio = audio;
      renderControls();
      renderPill();
    }
  });

  $('bright-slider').addEventListener('pointerdown', (e) => {
    state.draggingSlider = true;
    e.target.closest('.mag-slider-wrap')?.classList.add('dragging');
  });
  $('bright-slider').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    lastLocalBrightAt = Date.now();
    state.bridge.brightness.value = val;
    $('bright-value').textContent = `${val}%`;
    updateSliderVisual(e.target, $('bright-tooltip'), `${val}%`);
    clearTimeout(brightDebounceTimer);
    brightDebounceTimer = setTimeout(() => window.notch.setBrightness(val), 65);
  });

  // ---------------- Media Rendering ----------------
  function renderMedia() {
    const m = state.bridge.media;
    $('media-app').textContent = m.hasSession ? (m.appName || 'Media') : 'No media';
    $('media-title').textContent = m.hasSession && m.title ? m.title : 'Nothing playing right now';
    $('media-artist').textContent = m.hasSession
      ? [m.artist, m.album].filter(Boolean).join(' — ') || (m.isPlaying ? 'Playing' : 'Paused')
      : 'Play music or video in Spotify, Chrome, Edge, or VLC';

    $('cc-media-title').textContent = m.hasSession && m.title ? m.title : 'No media playing';
    $('cc-media-sub').textContent = m.hasSession ? (m.artist || m.appName || (m.isPlaying ? 'Playing' : 'Paused')) : 'Open Media tab';

    $('media-eq').classList.toggle('hidden', !m.hasSession);
    $('media-eq').classList.toggle('paused', !m.isPlaying);

    $('icon-play').classList.toggle('hidden', m.isPlaying);
    $('icon-pause').classList.toggle('hidden', !m.isPlaying);
    $('cc-icon-play').classList.toggle('hidden', m.isPlaying);
    $('cc-icon-pause').classList.toggle('hidden', !m.isPlaying);

    if (m.hasSession && m.thumbnail) {
      $('media-art').src = m.thumbnail;
      $('media-art').classList.remove('hidden');
      $('media-art-fallback').classList.add('hidden');
      $('cc-media-art').src = m.thumbnail;
      $('cc-media-art').classList.remove('hidden');
      $('cc-media-ico').classList.add('hidden');
    } else {
      $('media-art').classList.add('hidden');
      $('media-art-fallback').classList.remove('hidden');
      $('cc-media-art').classList.add('hidden');
      $('cc-media-ico').classList.remove('hidden');
    }

    const seek = $('media-seek');
    seek.disabled = !(m.hasSession && m.canSeek && m.durationMs > 0);
    updateMediaProgress();
  }

  function updateMediaProgress() {
    const m = state.bridge.media;
    const seek = $('media-seek');
    if (!m.hasSession || !m.durationMs) {
      $('media-pos').textContent = '0:00';
      $('media-dur').textContent = '0:00';
      seek.value = 0;
      updateSliderVisual(seek, null);
      return;
    }
    let pos = m.positionMs || 0;
    if (m.isPlaying) pos = Math.min(m.durationMs, pos + (Date.now() - state.mediaSyncedAt));
    $('media-pos').textContent = formatTimeMs(pos);
    $('media-dur').textContent = formatTimeMs(m.durationMs);
    if (!state.draggingSlider) {
      seek.value = Math.round((pos / m.durationMs) * 1000);
      updateSliderVisual(seek, null);
    }
  }

  const doMediaToggle = () => {
    window.notch.mediaAction('toggle');
    triggerMascotBlush(1500);
  };
  $('media-play').addEventListener('click', doMediaToggle);
  $('cc-media-play').addEventListener('click', doMediaToggle);
  $('media-prev').addEventListener('click', () => window.notch.mediaAction('prev'));
  $('cc-media-prev').addEventListener('click', () => window.notch.mediaAction('prev'));
  $('media-next').addEventListener('click', () => window.notch.mediaAction('next'));
  $('cc-media-next').addEventListener('click', () => window.notch.mediaAction('next'));
  $('media-seek').addEventListener('pointerdown', () => { state.draggingSlider = true; });
  $('media-seek').addEventListener('input', (e) => updateSliderVisual(e.target, null));
  $('media-seek').addEventListener('change', (e) => {
    const m = state.bridge.media;
    if (!m.durationMs) return;
    const ms = Math.round((Number(e.target.value) / 1000) * m.durationMs);
    state.bridge.media.positionMs = ms;
    state.mediaSyncedAt = Date.now();
    window.notch.mediaAction('seek', ms);
  });

  // ---------------- Tasks ----------------
  function renderTasks() {
    const list = $('task-list');
    const activeCount = state.tasks.filter((t) => !t.done).length;
    $('tasks-remaining').textContent = `${activeCount} left`;
    $('tasks-badge').textContent = activeCount;
    $('tasks-badge').classList.toggle('hidden', activeCount === 0);

    const filtered = state.tasks.filter((t) => {
      if (state.taskFilter === 'active') return !t.done;
      if (state.taskFilter === 'done') return t.done;
      return true;
    });

    if (!filtered.length) {
      list.innerHTML = `<div class="empty-state">${state.taskFilter === 'done' ? 'No completed tasks yet' : 'All clear! Add a task above.'}</div>`;
      return;
    }

    list.innerHTML = filtered.map((t) => `
      <div class="task-item ${t.done ? 'done' : ''}" data-id="${escapeHtml(t.id)}">
        <button class="task-check" data-role="toggle" title="Toggle done">
          ${t.done ? '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
        </button>
        ${t.priority === 'high' && !t.done ? '<span class="priority-dot" title="High priority"></span>' : ''}
        <span class="task-text">${escapeHtml(t.text)}</span>
        <button class="row-del" data-role="del" title="Delete">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `).join('');
  }

  $('task-priority-btn').addEventListener('click', () => {
    state.taskPriorityHigh = !state.taskPriorityHigh;
    $('task-priority-btn').classList.toggle('active', state.taskPriorityHigh);
  });

  $('task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('task-input');
    const text = input.value.trim();
    if (!text) return;
    state.tasks.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text, done: false,
      priority: state.taskPriorityHigh ? 'high' : 'normal',
      createdAt: Date.now(),
    });
    input.value = '';
    state.taskPriorityHigh = false;
    $('task-priority-btn').classList.remove('active');
    window.notch.saveTasks(state.tasks);
    renderTasks();
  });

  $('task-list').addEventListener('click', (e) => {
    const itemEl = e.target.closest('.task-item');
    if (!itemEl) return;
    const id = itemEl.dataset.id;
    const roleBtn = e.target.closest('[data-role]');
    if (!roleBtn) return;
    if (roleBtn.dataset.role === 'toggle') {
      state.tasks = state.tasks.map((t) => t.id === id ? { ...t, done: !t.done } : t);
      triggerMascotReaction('happy', 650);
    } else if (roleBtn.dataset.role === 'del') {
      state.tasks = state.tasks.filter((t) => t.id !== id);
    }
    window.notch.saveTasks(state.tasks);
    renderTasks();
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.taskFilter = btn.dataset.filter;
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderTasks();
    });
  });

  $('tasks-clear-done').addEventListener('click', () => {
    state.tasks = state.tasks.filter((t) => !t.done);
    window.notch.saveTasks(state.tasks);
    renderTasks();
  });

  // ---------------- Focus Timer & Stopwatch ----------------
  function renderTimer() {
    const t = state.timer;
    const secs = t.mode === 'countdown' ? t.remainingSec : t.elapsedSec;
    $('timer-display').textContent = formatTimerSec(secs);
    $('timer-mode-lbl').textContent = t.mode === 'countdown'
      ? (t.running ? 'Focusing' : (t.remainingSec === 0 ? 'Done!' : 'Focus'))
      : (t.running ? 'Running' : 'Stopwatch');
    $('timer-start-btn').textContent = t.running ? 'Pause' : 'Start';

    const pct = t.mode === 'countdown'
      ? (t.totalSec > 0 ? t.remainingSec / t.totalSec : 0)
      : (t.elapsedSec % 60) / 60;
    $('timer-ring-fg').style.strokeDashoffset = `${RING_CIRC_LG * (1 - pct)}`;

    $('timer-presets').classList.toggle('hidden', t.mode !== 'countdown');
    $('timer-custom-row').classList.toggle('hidden', t.mode !== 'countdown');
    $('timer-plus-btn').classList.toggle('hidden', t.mode !== 'countdown');

    // Sync Focus Timer / Stopwatch with Win-Notch 2.0 Activity Manager
    const visible = t.running
      || (t.mode === 'countdown' && t.remainingSec !== t.totalSec && t.remainingSec > 0)
      || (t.mode === 'stopwatch' && t.elapsedSec > 0);
    window.notch.syncTimerActivity({
      visible,
      mode: t.mode,
      running: t.running,
      totalSec: t.totalSec,
      remainingSec: t.remainingSec,
      elapsedSec: t.elapsedSec,
      displayText: formatTimerSec(secs),
    });

    renderPill();
  }

  function stopTimer() {
    clearInterval(state.timer.interval);
    state.timer.interval = null;
    state.timer.running = false;
    renderTimer();
  }

  function startTimer() {
    const t = state.timer;
    if (t.mode === 'countdown' && t.remainingSec <= 0) t.remainingSec = t.totalSec;
    t.running = true;
    t.startedAt = Date.now();
    t.anchorSec = t.mode === 'countdown' ? t.remainingSec : t.elapsedSec;
    clearInterval(t.interval);
    t.interval = setInterval(() => {
      const elapsedDelta = Math.max(0, Math.floor((Date.now() - t.startedAt) / 1000));
      if (t.mode === 'countdown') {
        const nextRem = Math.max(0, t.anchorSec - elapsedDelta);
        if (nextRem === t.remainingSec) return;
        t.remainingSec = nextRem;
        if (t.remainingSec === 0) {
          stopTimer();
          playChime();
          triggerMascotReaction('happy', 1800);
          window.notch.notify('WinNotch Focus Complete', 'Your focus timer just finished!');
          showOsd({ iconSvg: OSD_ICONS.timer, label: 'Focus Timer Complete!', valueText: 'Done', percent: 100, duration: 3200 });
          return;
        }
      } else {
        const nextElapsed = t.anchorSec + elapsedDelta;
        if (nextElapsed === t.elapsedSec) return;
        t.elapsedSec = nextElapsed;
      }
      renderTimer();
    }, 250);
    renderTimer();
  }

  $('timer-start-btn').addEventListener('click', () => state.timer.running ? stopTimer() : startTimer());
  $('timer-reset-btn').addEventListener('click', () => {
    stopTimer();
    state.timer.remainingSec = state.timer.totalSec;
    state.timer.elapsedSec = 0;
    renderTimer();
  });
  $('timer-plus-btn').addEventListener('click', () => {
    state.timer.totalSec += 60;
    state.timer.remainingSec += 60;
    if (state.timer.running) state.timer.anchorSec += 60;
    renderTimer();
  });
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopTimer();
      state.timer.mode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderTimer();
    });
  });
  document.querySelectorAll('#timer-presets .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopTimer();
      const mins = Number(btn.dataset.mins);
      state.timer.totalSec = mins * 60;
      state.timer.remainingSec = mins * 60;
      $('timer-custom-mins').value = mins;
      document.querySelectorAll('#timer-presets .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderTimer();
    });
  });
  $('timer-set-custom').addEventListener('click', () => {
    const mins = Math.max(1, Math.min(240, Number($('timer-custom-mins').value) || 25));
    stopTimer();
    state.timer.totalSec = mins * 60;
    state.timer.remainingSec = mins * 60;
    document.querySelectorAll('#timer-presets .chip-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.mins) === mins));
    renderTimer();
  });

  // ---------------- File Shelf ----------------
  function renderShelf() {
    const grid = $('shelf-list');
    if (!state.shelf.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">Shelf is empty — drop files onto the notch or click "+ Add Files".</div>`;
      return;
    }
    grid.innerHTML = state.shelf.map((f) => {
      const extMatch = (f.name || '').match(/\.([^.]+)$/);
      const ext = extMatch ? extMatch[1].slice(0, 4) : 'FILE';
      return `
        <div class="shelf-item" data-id="${escapeHtml(f.id)}" title="${escapeHtml(f.path)}">
          <div class="file-ext">${escapeHtml(ext)}</div>
          <div class="file-meta">
            <div class="file-name">${escapeHtml(f.name)}</div>
            <div class="file-size">${escapeHtml(formatBytes(f.size))}</div>
          </div>
          <div class="shelf-item-btns">
            <button class="mini-icon-btn" data-role="copy-live" title="Copy to folder (Live Progress)">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button class="mini-icon-btn" data-role="reveal" title="Show in Explorer">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button class="mini-icon-btn row-del" data-role="del" title="Remove" style="opacity:0.8">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  $('shelf-add-btn').addEventListener('click', async () => {
    const picked = await window.notch.pickShelfFiles();
    if (!picked || !picked.length) return;
    const dedup = picked.filter((p) => !state.shelf.some((s) => s.path === p.path));
    state.shelf = [...dedup, ...state.shelf].slice(0, 30);
    window.notch.saveShelf(state.shelf);
    renderShelf();
  });

  $('shelf-clear-btn').addEventListener('click', () => {
    state.shelf = [];
    window.notch.saveShelf(state.shelf);
    renderShelf();
  });

  $('shelf-list').addEventListener('click', (e) => {
    const card = e.target.closest('.shelf-item');
    if (!card) return;
    const item = state.shelf.find((s) => s.id === card.dataset.id);
    if (!item) return;
    const roleBtn = e.target.closest('[data-role]');
    if (roleBtn) {
      e.stopPropagation();
      if (roleBtn.dataset.role === 'copy-live') {
        switchTab('live');
        window.notch.transferFile(item.path, 'copy');
      } else if (roleBtn.dataset.role === 'reveal') window.notch.revealFile(item.path);
      else if (roleBtn.dataset.role === 'del') {
        state.shelf = state.shelf.filter((s) => s.id !== item.id);
        window.notch.saveShelf(state.shelf);
        renderShelf();
      }
      return;
    }
    window.notch.openFile(item.path);
  });

  // ---------------- Clipboard History ----------------
  function renderClipboard() {
    const list = $('clip-list');
    const q = state.clipSearch.trim().toLowerCase();
    const items = q ? state.clipboard.filter((c) => c.text.toLowerCase().includes(q)) : state.clipboard;
    if (!items.length) {
      list.innerHTML = `<div class="empty-state">${q ? 'No matching clips' : 'Copy text anywhere on Windows to capture it here.'}</div>`;
      return;
    }
    list.innerHTML = items.map((c) => `
      <div class="clip-item" data-id="${escapeHtml(c.id)}" title="${escapeHtml(c.text.slice(0, 280))}">
        <button class="pin-mini ${c.pinned ? 'pinned' : ''}" data-role="pin" title="${c.pinned ? 'Unpin' : 'Pin'}">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="${c.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>
        </button>
        <div class="clip-text">${escapeHtml(c.text.replace(/\s+/g, ' ').trim())}</div>
        <span class="clip-time tabular">${timeAgo(c.createdAt)}</span>
        <button class="row-del" data-role="del" title="Delete">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `).join('');
  }

  $('clip-search').addEventListener('input', (e) => { state.clipSearch = e.target.value; renderClipboard(); });
  $('clip-clear-btn').addEventListener('click', async () => { state.clipboard = await window.notch.clearClips(); renderClipboard(); });
  $('clip-list').addEventListener('click', async (e) => {
    const row = e.target.closest('.clip-item');
    if (!row) return;
    const id = row.dataset.id;
    const roleBtn = e.target.closest('[data-role]');
    if (roleBtn) {
      e.stopPropagation();
      if (roleBtn.dataset.role === 'pin') state.clipboard = await window.notch.pinClip(id);
      else if (roleBtn.dataset.role === 'del') state.clipboard = await window.notch.deleteClip(id);
      renderClipboard();
      return;
    }
    const item = state.clipboard.find((c) => c.id === id);
    if (!item) return;
    await window.notch.copyText(item.text);
    row.classList.add('copied');
    setTimeout(() => row.classList.remove('copied'), 700);
  });

  // ---------------- Notes ----------------
  function updateNotesStats() {
    const val = $('notes-area').value.trim();
    const words = val ? val.split(/\s+/).length : 0;
    $('notes-stats').textContent = `${words} word${words === 1 ? '' : 's'} • ${$('notes-area').value.length} chars`;
  }

  $('notes-area').addEventListener('input', () => {
    updateNotesStats();
    $('notes-saved').textContent = 'Saving...';
    clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(() => {
      state.notes = $('notes-area').value;
      window.notch.saveNotes(state.notes);
      $('notes-saved').textContent = 'Saved';
    }, 350);
  });

  $('notes-copy-btn').addEventListener('click', async () => {
    await window.notch.copyText($('notes-area').value);
    $('notes-saved').textContent = 'Copied!';
    setTimeout(() => { $('notes-saved').textContent = 'Saved'; }, 900);
  });

  $('notes-clear-btn').addEventListener('click', () => {
    $('notes-area').value = '';
    state.notes = '';
    window.notch.saveNotes('');
    updateNotesStats();
  });

  // ---------------- System & Safe Utilities ----------------
  function setRing(elId, pct, color) {
    const el = $(elId);
    const clamped = Math.max(0, Math.min(100, pct || 0));
    el.style.strokeDashoffset = `${RING_CIRC_SM * (1 - clamped / 100)}`;
    el.style.stroke = color || '';
  }

  function renderSystem() {
    const s = state.bridge.system;
    $('stat-cpu').textContent = `${s.cpu}%`;
    setRing('ring-cpu', s.cpu, s.cpu >= 85 ? '#f87171' : (s.cpu >= 60 ? '#fbbf24' : ''));

    $('stat-ram').textContent = `${s.ramPct}%`;
    $('stat-ram-sub').textContent = s.ramTotalGb ? `${s.ramUsedGb}/${s.ramTotalGb} GB` : 'RAM';
    setRing('ring-ram', s.ramPct, s.ramPct >= 88 ? '#f87171' : (s.ramPct >= 70 ? '#fbbf24' : ''));

    if (s.hasBattery) {
      $('stat-bat').textContent = `${s.batteryPct}%`;
      let sub = s.charging ? 'Charging' : 'Battery';
      if (!s.charging && s.minutesLeft > 0) {
        const h = Math.floor(s.minutesLeft / 60);
        const m = s.minutesLeft % 60;
        sub = h > 0 ? `${h}h ${m}m left` : `${m}m left`;
      }
      $('stat-bat-sub').textContent = sub;
      setRing('ring-bat', s.batteryPct, s.batteryPct <= 20 && !s.charging ? '#f87171' : (s.charging ? '#fbbf24' : '#34d399'));
    } else {
      $('stat-bat').textContent = 'AC';
      $('stat-bat-sub').textContent = 'Plugged in';
      setRing('ring-bat', 100, '#34d399');
    }

    const netEl = $('sys-net');
    if (s.online) {
      netEl.textContent = s.netName ? `${s.netName} Connected` : 'Online';
      netEl.classList.remove('offline');
    } else {
      netEl.textContent = 'Offline';
      netEl.classList.add('offline');
    }
  }

  document.querySelectorAll('.qa-btn[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => window.notch.quickAction(btn.dataset.action));
  });

  // ---------------- In-Notch Preferences ----------------
  function applyThemeMode() {
    const mode = state.settings.themeMode || 'auto';
    const isLight = mode === 'light' || (mode === 'auto' && Boolean(state.bridge.toggles.windowsLightTheme));
    document.body.dataset.theme = isLight ? 'light' : 'dark';
  }

  function applySettingsToUI() {
    const s = state.settings;
    applyThemeMode();
    document.body.dataset.accent = s.accent || 'blue';
    document.body.dataset.anim = s.animSpeed || 'bouncy';

    const op = Math.max(50, Math.min(100, Number(s.opacity ?? 82)));
    const bl = Math.max(0, Math.min(36, Number(s.blurIntensity ?? 24)));
    const dl = Math.max(150, Math.min(1800, Number(s.autoCollapseMs ?? 420)));

    document.documentElement.style.setProperty('--notch-opacity', String((op / 100).toFixed(2)));
    document.documentElement.style.setProperty('--notch-blur', `${bl}px`);

    $('set-opacity').value = op;
    $('pref-opacity-val').textContent = `${op}%`;
    updateSliderVisual($('set-opacity'), null);

    $('set-blur').value = bl;
    $('pref-blur-val').textContent = `${bl}px`;
    updateSliderVisual($('set-blur'), null);

    $('set-delay').value = dl;
    $('pref-delay-val').textContent = `${dl}ms`;
    updateSliderVisual($('set-delay'), null);

    $('pin-btn').classList.toggle('active', Boolean(s.pinned));
    $('set-mascot').checked = Boolean(s.showMascot);
    $('set-hover').checked = Boolean(s.hoverToExpand);
    $('set-ontop').checked = Boolean(s.alwaysOnTop);
    $('set-osd').checked = Boolean(s.showOsdToasts);
    $('set-clock').checked = Boolean(s.showClockInPill);
    $('set-media').checked = Boolean(s.showMediaInPill);
    $('set-live-pill').checked = s.showLiveActivitiesInPill !== false;
    $('set-live-app').checked = s.trackActiveAppActivity !== false;
    $('set-startup').checked = Boolean(s.launchAtStartup);

    document.querySelectorAll('#set-theme-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.themeOpt === (s.themeMode || 'auto'));
    });
    document.querySelectorAll('#set-anim-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.animOpt === (s.animSpeed || 'bouncy'));
    });
    document.querySelectorAll('.swatch').forEach((sw) => {
      sw.classList.toggle('active', sw.dataset.accent === (s.accent || 'blue'));
    });

    window.notch.setMascotTracking(Boolean(s.showMascot));
    renderClock();
    renderPill();
  }

  $('set-opacity').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.settings.opacity = val;
    document.documentElement.style.setProperty('--notch-opacity', String((val / 100).toFixed(2)));
    $('pref-opacity-val').textContent = `${val}%`;
    updateSliderVisual(e.target, null);
  });
  $('set-opacity').addEventListener('change', (e) => window.notch.saveSettings({ opacity: Number(e.target.value) }));

  $('set-blur').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.settings.blurIntensity = val;
    document.documentElement.style.setProperty('--notch-blur', `${val}px`);
    $('pref-blur-val').textContent = `${val}px`;
    updateSliderVisual(e.target, null);
  });
  $('set-blur').addEventListener('change', (e) => window.notch.saveSettings({ blurIntensity: Number(e.target.value) }));

  $('set-delay').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.settings.autoCollapseMs = val;
    $('pref-delay-val').textContent = `${val}ms`;
    updateSliderVisual(e.target, null);
  });
  $('set-delay').addEventListener('change', (e) => window.notch.saveSettings({ autoCollapseMs: Number(e.target.value) }));

  document.querySelectorAll('#set-theme-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.themeMode = btn.dataset.themeOpt;
      window.notch.saveSettings({ themeMode: state.settings.themeMode });
      applySettingsToUI();
    });
  });

  document.querySelectorAll('#set-anim-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.animSpeed = btn.dataset.animOpt;
      window.notch.saveSettings({ animSpeed: state.settings.animSpeed });
      applySettingsToUI();
    });
  });

  [
    ['set-mascot', 'showMascot'],
    ['set-hover', 'hoverToExpand'],
    ['set-ontop', 'alwaysOnTop'],
    ['set-osd', 'showOsdToasts'],
    ['set-clock', 'showClockInPill'],
    ['set-media', 'showMediaInPill'],
    ['set-live-pill', 'showLiveActivitiesInPill'],
    ['set-live-app', 'trackActiveAppActivity'],
    ['set-startup', 'launchAtStartup'],
  ].forEach(([elId, key]) => {
    $(elId).addEventListener('change', (e) => {
      state.settings[key] = e.target.checked;
      window.notch.saveSettings({ [key]: state.settings[key] });
      applySettingsToUI();
    });
  });

  document.querySelectorAll('.swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      state.settings.accent = sw.dataset.accent;
      window.notch.saveSettings({ accent: state.settings.accent });
      applySettingsToUI();
    });
  });

  $('recenter-btn').addEventListener('click', () => window.notch.recenter());
  $('quit-btn').addEventListener('click', () => window.notch.quit());

  // ---------------- IPC Event Listeners ----------------
  ipcUnsubscribers.push(window.notch.onBridgeState(({ state: nextBridge, events }) => {
    state.bridge = nextBridge;
    state.mediaSyncedAt = Date.now();
    applyThemeMode();
    renderPill();
    renderControls();
    renderLiveActivities();
    renderMedia();
    renderSystem();

    if (state.hasInitializedBridge && events) {
      if (events.playStateChanged && nextBridge.media.isPlaying) {
        triggerMascotBlush(1800);
      }
      if (events.volumeChanged && Date.now() - lastLocalVolAt > 1200) {
        showVolumeOsd(nextBridge.audio.volume, nextBridge.audio.muted);
        if (nextBridge.audio.volume >= 100 && !nextBridge.audio.muted) {
          triggerMascotReaction('surprised', 1100);
        }
      } else if (events.brightnessChanged && Date.now() - lastLocalBrightAt > 1200) {
        showOsd({
          iconSvg: OSD_ICONS.brightness,
          label: 'Brightness',
          valueText: `${nextBridge.brightness.value}%`,
          percent: nextBridge.brightness.value,
        });
      } else if (events.trackChanged && nextBridge.media.title) {
        triggerMascotBlush(2000);
        showOsd({
          iconSvg: OSD_ICONS.music,
          label: nextBridge.media.title,
          valueText: nextBridge.media.artist || nextBridge.media.appName || '',
          duration: 2400,
        });
      }
    }
    state.hasInitializedBridge = true;
  }));

  ipcUnsubscribers.push(window.notch.onCursorLook(({ x, y, near }) => {
    state.mascot.lookX = x;
    state.mascot.lookY = y;
    state.mascot.cursorNear = Boolean(near);
    state.mascot.lastCursorAt = Date.now();
    applyMascotEyeTransform();
    updateMascotExpression();
  }));

  ipcUnsubscribers.push(window.notch.onActivitiesUpdate((snapshot) => {
    if (!snapshot) return;
    state.live = snapshot;
    renderLiveActivities();
    renderPill();
  }));

  ipcUnsubscribers.push(window.notch.onClipboardUpdate((items) => {
    state.clipboard = Array.isArray(items) ? items : [];
    renderClipboard();
  }));

  ipcUnsubscribers.push(window.notch.onCommand(({ type, payload }) => {
    if (type === 'toggle-expand') {
      if (state.mode === 'expanded') setMode('collapsed');
      else expandNotch(null, true);
    } else if (type === 'open-tab') {
      expandNotch(payload, true);
    } else if (type === 'open-prefs') {
      expandNotch(null, true);
      state.settingsOpen = true;
      $('settings-sheet').classList.remove('hidden');
    } else if (type === 'settings-updated' && payload) {
      state.settings = { ...state.settings, ...payload };
      applySettingsToUI();
    }
  }));

  // ---------------- Init & Cleanup ----------------
  function cleanupRenderer() {
    clearTimeout(hoverOpenTimer);
    clearTimeout(hoverCloseTimer);
    clearTimeout(osdTimer);
    clearTimeout(notesSaveTimer);
    clearTimeout(volDebounceTimer);
    clearTimeout(brightDebounceTimer);
    clearTimeout(blinkTimer);
    clearTimeout(driftTimer);
    clearTimeout(state.mascot.tempTimer);
    clearTimeout(state.mascot.blushTimer);
    clearInterval(state.timer.interval);
    clearInterval(clockInterval);
    clearInterval(mediaProgressInterval);
    for (const iv of customTaskIntervals.values()) clearInterval(iv);
    customTaskIntervals.clear();
    while (ipcUnsubscribers.length > 0) {
      const unsub = ipcUnsubscribers.pop();
      try { if (typeof unsub === 'function') unsub(); } catch {}
    }
    if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
      try { sharedAudioCtx.close(); } catch {}
    }
  }
  window.addEventListener('beforeunload', cleanupRenderer);

  async function init() {
    const initial = await window.notch.getInitialState();
    if (initial) {
      if (initial.bridge) state.bridge = initial.bridge;
      if (initial.activities) state.live = initial.activities;
      if (initial.store) {
        state.tasks = initial.store.tasks || [];
        state.notes = initial.store.notes || '';
        state.shelf = initial.store.shelf || [];
        state.clipboard = initial.store.clipboard || [];
        state.settings = { ...state.settings, ...(initial.store.settings || {}) };
      }
    }

    $('notes-area').value = state.notes;
    updateNotesStats();
    applySettingsToUI();
    renderControls();
    renderLiveActivities();
    renderMedia();
    renderTasks();
    renderTimer();
    renderShelf();
    renderClipboard();
    renderSystem();

    // Start cute idle mascot life
    scheduleBlink();
    scheduleIdleDrift();

    clockInterval = setInterval(renderClock, 5000);
    mediaProgressInterval = setInterval(() => {
      if (state.mode === 'expanded' && state.activeTab === 'media' && state.bridge.media.isPlaying) {
        updateMediaProgress();
      }
    }, 250);
  }

  init();
})();
