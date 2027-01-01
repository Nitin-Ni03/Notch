import Interaction from "../Interaction";
/* ============================================================================
 * Win-Notch 2.0 — 7-Page Modern Settings Hub
 *
 * Sections:
 *   1. Appearance  2. Animation  3. Startup  4. General
 *   5. System      6. Mascot     7. Privacy
 * ========================================================================== */

import React, { useState } from 'react';
import {
  Cpu,
  Eye,
  FolderOpen,
  Lock,
  Palette,
  Power,
  RefreshCw,
  Shield,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import MascotEyes from '../mascot/MascotEyes';

import { palettes, ranges, preset } from '../../studio';

function Studio({settings,update}) {
  const [error,setError]=React.useState('')
  const snapshot=()=>preset({...settings,palette:settings.palette||'System'})
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}))
    const link=document.createElement('a')
    link.href=url
    link.download='WinNotch.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="space-y-2 pb-3">
    <div className="grid grid-cols-4 gap-2">
      {Object.entries(palettes).map(([palette,[rgb,accentHex,opacity,light]])=>
        <button key={palette} className="studio-chip" aria-pressed={settings.palette===palette}
          style={{background:'rgb('+rgb+')',color:accentHex||'white'}}
          onClick={()=>update({palette,accentHex,opacity,themeMode:light?'light':'dark'})}>
          {palette}
        </button>)}
    </div>
    <div className="flex items-center gap-2">
      <button className="nt-btn" onClick={download}>Save preset</button>
      <input type="file" aria-label="Import preset" className="text-xs min-w-0" accept=".json" onChange={async e=>{
        const file=e.target.files[0]
        e.target.value=''
        if(!file)return
        try{
          if(file.size>8192)throw Error()
          await update(preset(JSON.parse(await file.text())))
          setError('')
        }catch{setError('Choose a valid WinNotch preset under 8 KB.')}
      }}/>
    </div>
    {error&&<small role="alert">{error}</small>}
    <details><summary className="text-xs cursor-pointer">Geometry, motion and mascot</summary>
      {Object.entries(ranges).map(([key,[min,max,initial]],i)=>
        <SliderRow key={key} label={['Border','Shadow','Glow','Tile spacing','Icon weight','Text size','Extra width','Extra height','Spring strength','Bounce','Expression'][i]}
          min={min} max={max} value={settings[key]??initial} valueText={settings[key]??initial} onChange={v=>update({[key]:v})}/>)}
      {Object.entries({transitionStyle:['spring','glide'],accessory:['auto','headphones','none']}).map(([key,items])=>
        <SegRow key={key} label={key==='accessory'?'Headset':'Transition'} value={settings[key]||items[0]}
          options={items.map(id=>({id,label:id}))} onChange={v=>update({[key]:v})}/>)}
    </details>
  </section>
}

const NAV_SECTIONS = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'animation', label: 'Animation', icon: Sparkles },
  { id: 'startup', label: 'Startup', icon: Power },
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'system', label: 'System', icon: Wrench },
  { id: 'mascot', label: 'Mascot', icon: Eye },
  { id: 'privacy', label: 'Privacy', icon: Shield },
];

const ACCENTS = [
  { id: 'violet', hex: '#bd9aff', label: 'Violet' },
  { id: 'blue', hex: '#60a5fa', label: 'Blue' },
  { id: 'emerald', hex: '#34d399', label: 'Emerald' },
  { id: 'amber', hex: '#fbbf24', label: 'Amber' },
  { id: 'rose', hex: '#fb7185', label: 'Rose' },
  { id: 'cyan', hex: '#22d3ee', label: 'Cyan' },
];

function ToggleRow({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1.5 cursor-pointer">
      <div className="min-w-0">
        <div className="text-[12px] font-medium text-[var(--text)]">{label}</div>
        {hint && <div className="text-[10px] text-[var(--text-muted)] truncate">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={Boolean(checked)}
        onClick={() => onChange(!checked)}
        className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${
          checked ? 'bg-[var(--accent)]' : 'bg-white/20'
        }`}
      >
        <span
          className={`absolute top-[2px] left-[2px] w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[14px]' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

function SliderRow({ label, valueText, min, max, step = 1, value, onChange }) {
  const pct = max > min ? ((Number(value) - min) / (max - min)) * 100 : 0;
  return (
    <div className="py-1">
      <div className="flex items-center justify-between text-[11.5px] mb-1">
        <span className="text-[var(--text-dim)]">{label}</span>
        <span className="font-semibold text-[var(--text)] tabular">{valueText}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${pct}%` }}
        className="hud-range"
      />
    </div>
  );
}

function SegRow({ label, value, options, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-[12px] text-[var(--text-dim)]">{label}</span>
      <div className="inline-flex bg-black/25 border border-[var(--border)] rounded-xl p-0.5 gap-0.5">
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors ${
              value === opt.id
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--text-dim)] hover:text-[var(--text)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SettingsPanel() {
  const settings = useNotchStore((s) => s.settings);
  const section = useNotchStore((s) => s.settingsSection);
  const setSettingsSection = useNotchStore((s) => s.setSettingsSection);
  const updateSettings = useNotchStore((s) => s.updateSettings);
  const displays = useNotchStore((s) => s.displays);
  const startup = useNotchStore((s) => s.startup);
  const health = useNotchStore((s) => s.health);
  const aiStatus = useNotchStore((s) => s.aiStatus);
  const clearUnpinnedClips = useNotchStore((s) => s.clearUnpinnedClips);
  const setNotificationsSnapshot = useNotchStore((s) => s.setNotificationsSnapshot);
  const notifications = useNotchStore((s) => s.notifications);

  const [previewMascot, setPreviewMascot] = useState(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretMsg, setSecretMsg] = useState('');

  const handleSaveApiKey = async (e) => {
    e.preventDefault();
    const res = await window.notch?.setAiSecret('ai_cloud_api_key', apiKeyInput.trim());
    if (res?.status) useNotchStore.setState({ aiStatus: res.status });
    setApiKeyInput('');
    setSecretMsg(res?.ok ? 'Encrypted and stored via Windows DPAPI.' : res?.error || 'Could not store key.');
  };

  const handleClearApiKey = async () => {
    const res = await window.notch?.clearAiSecret();
    if (res?.status) useNotchStore.setState({ aiStatus: res.status });
    setSecretMsg('Stored cloud API key removed.');
  };

  return (
    <div className="h-full grid grid-cols-[152px_1fr] gap-3 min-h-0">
      {/* Left 7-Category Navigation Rail */}
      <div className="flex flex-col justify-between bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-1.5">
        <div className="flex flex-col gap-0.5">
          {NAV_SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = section === s.id;
            return (
              <button
                key={s.id}
                aria-current={active ? "page" : undefined}
                type="button"
                onClick={() => setSettingsSection(s.id)}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium text-left transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => window.notch?.quit()}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-rose-400 hover:bg-rose-500/15 text-left transition-colors"
        >
          Quit WinNotch
        </button>
      </div>

      {/* Right Active Settings Page */}
      <div key={section} className="min-h-0 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 overflow-y-auto hud-scroll flex flex-col gap-2">
        <h2 className="text-base font-semibold tracking-tight">{NAV_SECTIONS.find(item => item.id === section)?.label}</h2>
        {section === 'appearance' && (
          <>
            <Studio settings={settings} update={updateSettings} />
            <Interaction />
            <SegRow
              label="Theme Mode"
              value={settings.themeMode || 'auto'}
              options={[
                { id: 'auto', label: 'Auto' },
                { id: 'dark', label: 'Dark' },
                { id: 'light', label: 'Light' },
              ]}
              onChange={(themeMode) => updateSettings({ themeMode,palette:null,accentHex:null })}
            />

            <div className="flex items-center justify-between gap-3 py-1.5">
              <span className="text-[12px] text-[var(--text-dim)]">Accent Glow</span>
              <div className="flex items-center gap-2">
                {ACCENTS.map((a) => {
                  const active = settings.accent === a.id && !settings.accentHex;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => updateSettings({ accent: a.id, accentHex: null,...(settings.palette==='Adaptive'?{palette:null}:{}) })}
                      title={a.label}
                      style={{ background: a.hex }}
                      className={`w-4 h-4 rounded-full border-2 transition-transform ${
                        active ? 'border-white scale-115' : 'border-transparent hover:scale-110'
                      }`}
                    />
                  );
                })}
                <input
                  type="color"
                  value={settings.accentHex || '#bd9aff'}
                  onChange={(e) => updateSettings({ accent: 'custom', accentHex: e.target.value })}
                  title="Custom accent color"
                  className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                />
              </div>
            </div>

            <SliderRow
              label="Glass Opacity"
              valueText={`${settings.opacity ?? 82}%`}
              min={50}
              max={100}
              value={settings.opacity ?? 82}
              onChange={(opacity) => updateSettings({ opacity })}
            />
            <SliderRow
              label="Blur Intensity"
              valueText={`${settings.blurIntensity ?? 24}px`}
              min={0}
              max={36}
              value={settings.blurIntensity ?? 24}
              onChange={(blurIntensity) => updateSettings({ blurIntensity })}
            />
            <SliderRow
              label="Expanded Corner Radius"
              valueText={`${settings.borderRadius ?? 24}px`}
              min={12}
              max={32}
              value={settings.borderRadius ?? 24}
              onChange={(borderRadius) => updateSettings({ borderRadius })}
            />
          </>
        )}

        {section === 'animation' && (
          <>
            <SegRow
              label="Motion Speed"
              value={settings.animSpeed || 'bouncy'}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'snappy', label: 'Fast' },
                { id: 'smooth', label: 'Smooth' },
                { id: 'bouncy', label: 'Spring' },
              ]}
              onChange={(animSpeed) => updateSettings({ animSpeed })}
            />
            <ToggleRow
              label="Reduced Motion Mode"
              hint="Minimize spring travel and looping effects"
              checked={settings.reducedMotion}
              onChange={(reducedMotion) => updateSettings({ reducedMotion })}
            />
            <ToggleRow
              label="Idle Breathing Accent Rim"
              hint="Lightweight opacity-only glow along resting pill edge"
              checked={settings.idleBreathing !== false}
              onChange={(idleBreathing) => updateSettings({ idleBreathing })}
            />
            <ToggleRow
              label="Hover Violet Edge Glow"
              hint="Soft rim highlight when cursor enters Dynamic Island"
              checked={settings.hoverGlow !== false}
              onChange={(hoverGlow) => updateSettings({ hoverGlow })}
            />
            <ToggleRow
              label="Audio Waveform Animations"
              hint="Animated bars in compact pill and Media HUD"
              checked={settings.waveformAnimation !== false}
              onChange={(waveformAnimation) => updateSettings({ waveformAnimation })}
            />
          </>
        )}

        {section === 'startup' && (
          <>
            <ToggleRow
              label="Launch on Windows Sign-in"
              hint="Registers WinNotch in Windows startup via Electron login item"
              checked={settings.launchAtStartup}
              onChange={(launchAtStartup) => updateSettings({ launchAtStartup })}
            />
            <ToggleRow
              label="Start Minimized (Compact Notch Mode)"
              hint="Open compactly on manual launch. Windows sign-in always starts compact."
              checked={settings.startMinimized !== false}
              onChange={(startMinimized) => updateSettings({ startMinimized })}
            />
            <ToggleRow
              label="Always on Top"
              hint="Keep Dynamic Island above fullscreen and desktop windows"
              checked={settings.alwaysOnTop}
              onChange={(alwaysOnTop) => updateSettings({ alwaysOnTop })}
            />

            {displays.length > 0 && (
              <div className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-[12px] text-[var(--text-dim)]">Target Display</span>
                <select
                  value={settings.displayId ?? ''}
                  onChange={(e) =>
                    updateSettings({ displayId: e.target.value ? Number(e.target.value) : null })
                  }
                  className="px-2.5 py-1 rounded-xl bg-black/30 border border-[var(--border)] text-[11.5px] text-[var(--text)] outline-none"
                >
                  <option value="">Primary Display</option>
                  {displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.width}x{d.height}){d.primary ? ' • Primary' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <SliderRow
              label="Vertical Notch Offset"
              valueText={`${settings.notchOffsetY || 0}px`}
              min={0}
              max={60}
              value={settings.notchOffsetY || 0}
              onChange={(notchOffsetY) => updateSettings({ notchOffsetY })}
            />

            <div className="mt-1 p-2.5 rounded-xl bg-black/20 border border-[var(--border)] flex items-center justify-between gap-2 text-[10.5px]">
              <span className="text-[var(--text-dim)]">
                Mode: <strong className="text-[var(--text)]">{startup.isPackaged ? 'Packaged App' : 'Development Build'}</strong> •{' '}
                Login Item: <strong className="text-[var(--text)]">{startup.openAtLogin ? 'Enabled' : 'Disabled'}</strong>
              </span>
              <button
                type="button"
                onClick={() => window.notch?.recenter()}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[var(--text)] font-semibold"
              >
                Re-center
              </button>
            </div>
          </>
        )}

        {section === 'general' && (
          <>
            <ToggleRow
              label="Hover to Expand"
              hint="Automatically open Dynamic Island when cursor rests on pill"
              checked={settings.hoverToExpand}
              onChange={(hoverToExpand) => updateSettings({ hoverToExpand })}
            />
            <SliderRow
              label="Auto-Collapse Delay"
              valueText={`${settings.autoCollapseMs ?? 420}ms`}
              min={150}
              max={1800}
              step={30}
              value={settings.autoCollapseMs ?? 420}
              onChange={(autoCollapseMs) => updateSettings({ autoCollapseMs })}
            />
            <ToggleRow
              label="Pin Notch Open"
              hint="Keep expanded panel visible until unpinned or Esc pressed"
              checked={settings.pinned}
              onChange={(pinned) => updateSettings({ pinned })}
            />
            <ToggleRow
              label="Show Clock in Pill"
              checked={settings.showClockInPill}
              onChange={(showClockInPill) => updateSettings({ showClockInPill })}
            />
            <ToggleRow
              label="Show Media in Pill"
              checked={settings.showMediaInPill}
              onChange={(showMediaInPill) => updateSettings({ showMediaInPill })}
            />
            <ToggleRow
              label="Show Live Activities in Pill"
              checked={settings.showLiveActivitiesInPill !== false}
              onChange={(showLiveActivitiesInPill) => updateSettings({ showLiveActivitiesInPill })}
            />
            <ToggleRow
              label="Show OSD Toasts on Hardware Changes"
              checked={settings.showOsdToasts}
              onChange={(showOsdToasts) => updateSettings({ showOsdToasts })}
            />
            <SegRow
              label="Quick Launcher Shortcut"
              value={settings.launcherShortcut || 'CommandOrControl+Shift+J'}
              options={[
                { id: 'CommandOrControl+Shift+J', label: 'Ctrl+Shift+J' },
                { id: 'CommandOrControl+Shift+K', label: 'Ctrl+Shift+K' },
              ]}
              onChange={(launcherShortcut) => updateSettings({ launcherShortcut })}
            />
            <small>Registered shortcut · {startup.launcherShortcut || 'Unavailable — use the search icon'}</small>
          </>
        )}

        {section === 'system' && (
          <>
            <ToggleRow
              label="Track Foreground App Activity"
              hint="Ambient card showing current active Windows application"
              checked={settings.trackActiveAppActivity !== false}
              onChange={(trackActiveAppActivity) => updateSettings({ trackActiveAppActivity })}
            />
            <ToggleRow
              label="Watch Downloads Folder"
              hint="Auto-track browser .crdownload / .part files in Live Activities"
              checked={settings.downloadsWatcherEnabled !== false}
              onChange={(downloadsWatcherEnabled) => updateSettings({ downloadsWatcherEnabled })}
            />
            <div className="p-3 rounded-xl bg-black/20 border border-[var(--border)] flex flex-col gap-2 mt-1">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-dim)]">
                  <Cpu className="w-3.5 h-3.5 text-[var(--accent)]" />
                  PowerShell Native Bridge
                </span>
                <span className={`font-semibold ${health.bridgeReady ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {health.bridgeReady ? 'Connected' : 'Reconnecting'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>Windows Notification Listener</span>
                <span>{notifications.windowsListener?.active ? 'Collecting' : 'Off'}</span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => window.notch?.restartBridge()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-[var(--text)]"
                >
                  <RefreshCw className="w-3 h-3" />
                  Restart Bridge
                </button>
                <button
                  type="button"
                  onClick={() => window.notch?.openLogsFolder()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-[var(--text)]"
                >
                  <FolderOpen className="w-3 h-3" />
                  Open Logs
                </button>
              </div>
            </div>
          </>
        )}

        {section === 'mascot' && (
          <>
            <ToggleRow
              label="Enable Minimal Mascot Eyes"
              checked={settings.showMascot}
              onChange={(showMascot) => updateSettings({ showMascot })}
            />
            <ToggleRow
              label="Idle Eye Drift"
              hint="Subtle ambient glances when cursor is away"
              checked={settings.mascotIdleDrift !== false}
              onChange={(mascotIdleDrift) => updateSettings({ mascotIdleDrift })}
            />
            <SegRow
              label="Eye Style"
              value={settings.mascotStyle || 'classic'}
              options={[
                { id: 'classic', label: 'Classic' },
                { id: 'round', label: 'Round' },
                { id: 'cyber', label: 'HUD' },
              ]}
              onChange={(mascotStyle) => updateSettings({ mascotStyle })}
            />
            <SegRow
              label="Cursor Tracking"
              value={settings.mascotTrackingFreq || 'balanced'}
              options={[
                { id: 'off', label: 'Off' },
                { id: 'low', label: 'Low' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'high', label: 'High' },
              ]}
              onChange={(mascotTrackingFreq) => updateSettings({ mascotTrackingFreq })}
            />
            <SegRow
              label="Personality"
              value={settings.mascotPreset || 'playful'}
              options={[
                { id: 'playful', label: 'Playful' },
                { id: 'calm', label: 'Calm' },
                { id: 'energetic', label: 'Energetic' },
                { id: 'minimal', label: 'Minimal' },
              ]}
              onChange={(mascotPreset) => updateSettings({ mascotPreset })}
            />

            <div className="mt-1 p-2.5 rounded-xl bg-black/20 border border-[var(--border)] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--text-dim)]">Expression Preview</span>
                <MascotEyes forcedState={previewMascot || 'idle'} />
              </div>
              <div className="flex flex-wrap gap-1">
                {['idle', 'blinking', 'listening', 'thinking', 'speaking', 'happy', 'error', 'sleeping'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPreviewMascot(st)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold capitalize ${
                      previewMascot === st
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {section === 'privacy' && (
          <>
            <ToggleRow
              label="Capture Windows Clipboard History"
              hint="Automatically save text copied on Windows locally"
              checked={settings.clipboardCaptureEnabled !== false}
              onChange={(clipboardCaptureEnabled) => updateSettings({ clipboardCaptureEnabled })}
            />
            <ToggleRow
              label="Retain Notification History"
              hint="Store notification cards locally for Notification Center"
              checked={settings.notificationHistoryEnabled !== false}
              onChange={(notificationHistoryEnabled) => updateSettings({ notificationHistoryEnabled })}
            />
            <ToggleRow
              label="Local-Only AI Privacy Guard"
              hint="Block outbound cloud AI prompts unless explicitly disabled"
              checked={settings.localOnlyMode !== false}
              onChange={(localOnlyMode) => updateSettings({ localOnlyMode })}
            />

            <div className="flex items-center gap-2 py-1">
              <button
                type="button"
                onClick={clearUnpinnedClips}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 text-[11px] font-semibold text-[var(--text-dim)]"
              >
                Clear Unpinned Clipboard
              </button>
              <button
                type="button"
                onClick={async () => {
                  const snap = await window.notch?.clearAllNotifications();
                  if (snap) setNotificationsSnapshot(snap);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 text-[11px] font-semibold text-[var(--text-dim)]"
              >
                Clear Notification History
              </button>
            </div>

            {/* DPAPI Encrypted Cloud API Key Vault */}
            <form
              onSubmit={handleSaveApiKey}
              className="p-2.5 rounded-xl bg-black/20 border border-[var(--border)] flex flex-col gap-2 mt-1"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                  OpenAI API key (encrypted)
                </span>
                <span className="text-[var(--text-muted)]">
                  {aiStatus?.cloud?.hasApiKey ? `Saved (${aiStatus.cloud.maskedPreview})` : 'Not configured'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="Enter API key (stored encrypted in main process)..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/30 border border-[var(--border)] text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-[11px] font-semibold"
                >
                  Save
                </button>
                {aiStatus?.cloud?.hasApiKey && (
                  <button
                    type="button"
                    onClick={handleClearApiKey}
                    className="px-2 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-semibold"
                  >
                    Clear
                  </button>
                )}
              </div>
              {aiStatus?.cloud?.hasApiKey && (settings.aiProvider !== 'cloud' || settings.localOnlyMode !== false) && (
          <button type="button" className="nt-btn"
            onClick={() => updateSettings({ aiProvider: 'cloud', localOnlyMode: false })}>
            {settings.localOnlyMode !== false ? 'Turn off Local-Only and use OpenAI' : 'Use OpenAI'}
          </button>
        )}
              {settings.aiProvider === 'cloud' && settings.localOnlyMode === false && aiStatus?.cloud?.hasApiKey &&
                <span>OpenAI selected. Approve each question with Allow once.</span>}
              {secretMsg && <div className="text-[10px] text-emerald-400">{secretMsg}</div>}
            </form>
          </>
        )}
      </div>
    </div>
  );
}
