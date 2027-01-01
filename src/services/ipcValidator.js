/* ============================================================================
 * Win-Notch 2.0 — Strict IPC Input Validation & Allowlists
 *
 * Ensures every IPC payload arriving from renderer JavaScript is validated,
 * bounded, and sanitized before reaching main-process state, filesystem,
 * or PowerShell bridge handlers.
 * ========================================================================== */

const path = require('path');

const ALLOWED_TOGGLES = new Set(['wifi', 'bluetooth', 'airplane', 'dnd', 'nightLight']);
const ALLOWED_QUICK_ACTIONS = new Set([
  'lock',
  'snip',
  'taskmgr',
  'calculator',
  'explorer',
  'recycle_bin',
  'sleep',
]);
const ALLOWED_MEDIA_ACTIONS = new Set(['play', 'pause', 'toggle', 'next', 'prev', 'seek']);
const ALLOWED_ACCENTS = new Set(['blue', 'emerald', 'amber', 'rose', 'violet', 'cyan', 'custom']);
const ALLOWED_ANIM_SPEEDS = new Set(['off', 'snappy', 'smooth', 'bouncy']);
const ALLOWED_THEME_MODES = new Set(['auto', 'dark', 'light']);
const ALLOWED_TRACKING_FREQS = new Set(['off', 'low', 'balanced', 'high']);
const ALLOWED_MASCOT_PRESETS = new Set(['playful', 'calm', 'energetic', 'minimal']);
const ALLOWED_MASCOT_STYLES = new Set(['classic', 'round', 'cyber']);
const ALLOWED_AI_PROVIDERS = new Set(['local', 'cloud', 'auto']);

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampString(val, maxLen, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function validateSafeId(val, maxLen = 120) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen || /[\0\r\n]/.test(trimmed)) return null;
  return trimmed;
}

function validateFilePath(filePath) {
  if (typeof filePath !== 'string') return null;
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > 1024 || trimmed.includes('\0')) return null;
  // Shelf records use Windows paths even when inspected on another host.
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) return path.win32.normalize(trimmed);
  if (!path.isAbsolute(trimmed)) return null;
  return path.normalize(trimmed);
}

function validateToggleInput(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!ALLOWED_TOGGLES.has(name)) return null;
  return { name, value: Boolean(payload.value) };
}

function validateQuickAction(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return ALLOWED_QUICK_ACTIONS.has(trimmed) ? trimmed : null;
}

function validateMediaAction(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const action = typeof payload.action === 'string' ? payload.action.trim() : '';
  if (!ALLOWED_MEDIA_ACTIONS.has(action)) return null;
  let value;
  if (action === 'seek') {
    const ms = Number(payload.value);
    if (!Number.isFinite(ms) || ms < 0) return null;
    value = Math.min(86400000, Math.round(ms));
  }
  return { action, value };
}

function validateAudioDeviceId(deviceId) {
  if (typeof deviceId !== 'string') return null;
  const trimmed = deviceId.trim();
  if (!trimmed || trimmed.length > 512 || /[\0\r\n]/.test(trimmed)) return null;
  return trimmed;
}

function validateTasks(tasks) {
  if (!Array.isArray(tasks)) return null;
  const out = [];
  for (let i = 0; i < Math.min(tasks.length, 500); i++) {
    const item = tasks[i];
    if (!item || typeof item !== 'object') continue;
    const id = validateSafeId(item.id, 80) || `${Date.now()}-${i}`;
    const text = clampString(item.text, 300).trim();
    if (!text) continue;
    out.push({
      id,
      text,
      done: Boolean(item.done),
      priority: item.priority === 'high' ? 'high' : 'normal',
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    });
  }
  return out;
}

function validateNotes(notes) {
  if (typeof notes !== 'string') return null;
  return notes.slice(0, 200000);
}

function validateShelf(shelf) {
  if (!Array.isArray(shelf)) return null;
  const out = [];
  for (let i = 0; i < Math.min(shelf.length, 100); i++) {
    const item = shelf[i];
    if (!item || typeof item !== 'object') continue;
    const filePath = validateFilePath(item.path);
    if (!filePath) continue;
    const id = validateSafeId(item.id, 80) || `${Date.now()}-${i}`;
    const name = clampString(item.name, 260) || path.basename(filePath);
    out.push({
      id,
      name,
      path: filePath,
      size: Number.isFinite(item.size) && item.size >= 0 ? item.size : 0,
      addedAt: Number.isFinite(item.addedAt) ? item.addedAt : Date.now(),
    });
  }
  return out;
}

function validateHexColor(val) {
  if (val === null) return null;
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

function validateSettingsPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return null;
  const clean = {};

  const boolKeys = [
    'contextHints', 'watchJobs', 'networkActivity', 'aiTools', 'aiSpeech', 'aiVoice', 'aiHistory',
    'hoverToExpand',
    'alwaysOnTop',
    'showClockInPill',
    'showMediaInPill',
    'showOsdToasts',
    'launchAtStartup',
    'startMinimized',
    'pinned',
    'hideFullscreen',
    'showMascot',
    'mascotIdleDrift',
    'reducedMotion',
    'idleBreathing',
    'hoverGlow',
    'waveformAnimation',
    'showLiveActivitiesInPill',
    'trackActiveAppActivity',
    'downloadsWatcherEnabled',
    'clipboardCaptureEnabled',
    'notificationHistoryEnabled',
    'localOnlyMode',
    'notificationSounds',
  ];
  for (const key of boolKeys) {
    if (typeof patch[key] === 'boolean') clean[key] = patch[key];
  }

  if ('opacity' in patch) clean.opacity = clampInt(patch.opacity, 50, 100, 82);
  if ('blurIntensity' in patch) clean.blurIntensity = clampInt(patch.blurIntensity, 0, 36, 24);
  if ('borderRadius' in patch) clean.borderRadius = clampInt(patch.borderRadius, 8, 36, 24);
  if ('autoCollapseMs' in patch) clean.autoCollapseMs = clampInt(patch.autoCollapseMs, 150, 3000, 420);
  for(const [key,[min,max,initial]] of Object.entries({
    edge:[0,3,1], shadow:[0,80,38], glow:[0,40,0], spacing:[4,12,8],
    stroke:[1,3,2], typeSize:[11,14,12], extraHeight:[0,12,0],
    springPower:[60,140,100], bounce:[0,35,14], expression:[0,100,60]
  })) if(key in patch) clean[key]=clampInt(patch[key],min,max,initial);
  if(patch.palette===null||patch.palette==='System')clean.palette=null;
  if(['Obsidian','Frost','Aurora','Midnight','Platinum','Paper','Sakura','Adaptive'].includes(patch.palette)) clean.palette=patch.palette;
  if(['spring','glide'].includes(patch.transitionStyle)) clean.transitionStyle=patch.transitionStyle;
  if(['auto','headphones','none'].includes(patch.accessory)) clean.accessory=patch.accessory;
  const keys=['wifi','bluetooth','airplane','dnd','nightLight'];
  if(Array.isArray(patch.tiles)&&patch.tiles.length===keys.length&&
    keys.every(key=>patch.tiles.some(t=>t?.key===key&&[0,1,2].includes(t.size)))){
    clean.tiles=patch.tiles.map(({key,size})=>({key,size}));
  }
  if(Array.isArray(patch.agenda)){
    clean.agenda=patch.agenda.slice(0,50).filter(e=>Number.isSafeInteger(e?.at)&&e.at>0&&e.at<8640000000000000&&
      typeof e.title==='string'&&e.title.trim()).map(e=>({at:e.at,title:e.title.trim().slice(0,80)}));
  }
  if(Array.isArray(patch.launchPins)){
    clean.launchPins=[...new Set(patch.launchPins.filter(id=>typeof id==='string'&&id.length<=1024))].slice(0,12);
  }
  if ('pillExtra' in patch) clean.pillExtra = clampInt(patch.pillExtra, 0, 100, 0);
  if(['off','media','launcher','tasks','timer','settings','ai'].includes(patch.doubleTap))clean.doubleTap=patch.doubleTap;
  if ('notchOffsetX' in patch) clean.notchOffsetX=clampInt(patch.notchOffsetX,-8192,8192,0);
  if ('notchOffsetY' in patch) clean.notchOffsetY = clampInt(patch.notchOffsetY, -20, 200, 0);
  if ([2000, 5000, 10000, 30000].includes(patch.monitorMs)) clean.monitorMs = patch.monitorMs;
  for (const key of ['aiCloudModel', 'aiLocalModel']) {
    if (typeof patch[key] === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,95}$/.test(patch[key])) clean[key] = patch[key];
  }
  if ('aiTimeoutMs' in patch) clean.aiTimeoutMs = clampInt(patch.aiTimeoutMs, 5000, 120000, 30000);

  if (typeof patch.accent === 'string' && ALLOWED_ACCENTS.has(patch.accent)) {
    clean.accent = patch.accent;
  }
  if ('accentHex' in patch) {
    const hex = validateHexColor(patch.accentHex);
    if (hex !== undefined) clean.accentHex = hex;
  }
  if (typeof patch.animSpeed === 'string' && ALLOWED_ANIM_SPEEDS.has(patch.animSpeed)) {
    clean.animSpeed = patch.animSpeed;
  }
  if (typeof patch.themeMode === 'string' && ALLOWED_THEME_MODES.has(patch.themeMode)) {
    clean.themeMode = patch.themeMode;
  }
  if (typeof patch.mascotTrackingFreq === 'string' && ALLOWED_TRACKING_FREQS.has(patch.mascotTrackingFreq)) {
    clean.mascotTrackingFreq = patch.mascotTrackingFreq;
  }
  if (typeof patch.mascotPreset === 'string' && ALLOWED_MASCOT_PRESETS.has(patch.mascotPreset)) {
    clean.mascotPreset = patch.mascotPreset;
  }
  if (typeof patch.mascotStyle === 'string' && ALLOWED_MASCOT_STYLES.has(patch.mascotStyle)) {
    clean.mascotStyle = patch.mascotStyle;
  }
  if (typeof patch.aiProvider === 'string' && ALLOWED_AI_PROVIDERS.has(patch.aiProvider)) {
    clean.aiProvider = patch.aiProvider;
  }
  if (['off','digits','letters'].includes(patch.snapKeys)) clean.snapKeys=patch.snapKeys;
  if (typeof patch.launcherShortcut === 'string') {
    const sc = patch.launcherShortcut.trim().slice(0, 40);
    if (['CommandOrControl+Shift+J','CommandOrControl+Shift+K'].includes(sc)) clean.launcherShortcut = sc;
  }
  if (typeof patch.displayId === 'number' && Number.isFinite(patch.displayId)) {
    clean.displayId = patch.displayId;
  } else if (patch.displayId === null) {
    clean.displayId = null;
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

function validateActivityPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const out = {};
  if (payload.id !== undefined) {
    const id = validateSafeId(String(payload.id), 100);
    if (!id) return null;
    out.id = id;
  }
  if (typeof payload.type === 'string') out.type = payload.type.slice(0, 24);
  if (payload.title !== undefined) out.title = clampString(String(payload.title), 140);
  if (payload.subtitle !== undefined) out.subtitle = clampString(String(payload.subtitle), 180);
  if (['active', 'paused', 'completed', 'error', 'running', 'failed', 'cancelled'].includes(payload.status)) out.status = payload.status;
  if (payload.statusLabel !== undefined) out.statusLabel = clampString(String(payload.statusLabel), 32);
  if (payload.metricText !== undefined) out.metricText = clampString(String(payload.metricText), 32);
  if (payload.detailText !== undefined) out.detailText = clampString(String(payload.detailText), 80);
  if (payload.progress === null || (typeof payload.progress === 'number' && Number.isFinite(payload.progress))) {
    out.progress = payload.progress === null ? null : Math.max(0, Math.min(100, payload.progress));
  }
  if (typeof payload.indeterminate === 'boolean') out.indeterminate = payload.indeterminate;
  if (typeof payload.priority === 'number' && Number.isFinite(payload.priority)) {
    out.priority = clampInt(payload.priority, 0, 120, 40);
  }
  if (typeof payload.pinned === 'boolean') out.pinned = payload.pinned;
  if (typeof payload.dismissible === 'boolean') out.dismissible = payload.dismissible;
  if (typeof payload.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(payload.accent)) {
    out.accent = payload.accent;
  }
  if (typeof payload.appName === 'string') out.appName = payload.appName.slice(0, 60);
  if (['system', 'user', 'app'].includes(payload.source)) out.source = payload.source;
  if (typeof payload.autoDismissMs === 'number' && Number.isFinite(payload.autoDismissMs)) {
    out.autoDismissMs = clampInt(payload.autoDismissMs, 0, 60000, 5500);
  }
  return out;
}

function validateNotificationInput(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const title = clampString(String(payload.title || ''), 120).trim();
  const body = clampString(String(payload.body || ''), 400).trim();
  if (!title && !body) return null;
  const priority = ['low', 'normal', 'high', 'critical'].includes(payload.priority) ? payload.priority : 'normal';
  const appName = clampString(String(payload.appName || 'WinNotch'), 60).trim() || 'WinNotch';
  const groupKey = clampString(String(payload.groupKey || appName.toLowerCase()), 80).trim();
  return {
    title: title || 'WinNotch',
    body,
    priority,
    appName,
    groupKey,
    important: Boolean(payload.important || priority === 'high' || priority === 'critical'),
    silent: Boolean(payload.silent),
    showOsToast: payload.showOsToast !== false,
  };
}

function validateLauncherQuery(query) {
  if (typeof query !== 'string') return '';
  return query.slice(0, 120).trim();
}

function validateLauncherExecute(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const kind = typeof payload.kind === 'string' ? payload.kind.trim() : '';
  const allowedKinds = new Set(['toggle', 'action', 'tab', 'shelf-file', 'indexed', 'url', 'app', 'clip']);
  if (!allowedKinds.has(kind)) return null;
  const id = validateSafeId(String(payload.id || ''), 200);
  if (!id) return null;
  const value = payload.value !== undefined ? clampString(String(payload.value), 512) : undefined;
  return { kind, id, value };
}

function validateSecretInput(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const allowedKeys = new Set(['ai_cloud_api_key']);
  const key = typeof payload.key === 'string' ? payload.key.trim() : '';
  if (!allowedKeys.has(key)) return null;
  const value = payload.value === null || payload.value === undefined ? '' : clampString(String(payload.value), 512);
  return { key, value };
}

function validateTransferMode(mode) {
  return mode === 'move' ? 'move' : 'copy';
}

module.exports = {
  ALLOWED_TOGGLES,
  ALLOWED_QUICK_ACTIONS,
  ALLOWED_MEDIA_ACTIONS,
  clampInt,
  validateSafeId,
  validateFilePath,
  validateToggleInput,
  validateQuickAction,
  validateMediaAction,
  validateAudioDeviceId,
  validateTasks,
  validateNotes,
  validateShelf,
  validateSettingsPatch,
  validateActivityPayload,
  validateNotificationInput,
  validateLauncherQuery,
  validateLauncherExecute,
  validateSecretInput,
  validateTransferMode,
};
