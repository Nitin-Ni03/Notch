/* ============================================================================
 * Win-Notch 2.0 — Expanded Dynamic Island Hub & Navigation Bar
 *
 * Renders the top glassmorphic HUD dock (minimal corner mascot, primary Island
 * mode pills, compact workspace tool dock, Quick Launcher, Pin, and Settings)
 * and transitions smoothly between panels via Framer Motion.
 * ========================================================================== */

import useQuietMotion from '../useQuietMotion';
import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Bell,
  Bot,
  CheckSquare,
  Clipboard,
  Cpu,
  FileText,
  FolderArchive,
  Music2,
  Pin,
  Search,
  Settings,
  Sliders,
  Timer,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';
import MascotEyes from '../mascot/MascotEyes';
import ControlCenterPanel from '../panels/ControlCenterPanel';
import MediaPanel from '../panels/MediaPanel';
import LiveActivitiesPanel from '../panels/LiveActivitiesPanel';
import NotificationsPanel from '../panels/NotificationsPanel';
import QuickLauncherPanel from '../panels/QuickLauncherPanel';
import AiAssistantPanel from '../panels/AiAssistantPanel';
import TasksPanel from '../panels/TasksPanel';
import TimerPanel from '../panels/TimerPanel';
import ShelfPanel from '../panels/ShelfPanel';
import ClipboardPanel from '../panels/ClipboardPanel';
import NotesPanel from '../panels/NotesPanel';
import SystemPanel from '../panels/SystemPanel';
import SettingsPanel from '../panels/SettingsPanel';

const PRIMARY_TABS = [
  { id: EXPANDED_PANELS.CONTROLS, label: 'Controls', icon: Sliders },
  { id: EXPANDED_PANELS.MEDIA, label: 'Media', icon: Music2 },
  { id: EXPANDED_PANELS.LIVE, label: 'Live', icon: Activity },
  { id: EXPANDED_PANELS.NOTIFICATIONS, label: 'Alerts', icon: Bell },
  { id: EXPANDED_PANELS.AI, label: 'AI', icon: Bot },
];

const TOOL_TABS = [
  { id: EXPANDED_PANELS.TASKS, label: 'Tasks', icon: CheckSquare },
  { id: EXPANDED_PANELS.TIMER, label: 'Timer', icon: Timer },
  { id: EXPANDED_PANELS.SHELF, label: 'Shelf', icon: FolderArchive },
  { id: EXPANDED_PANELS.CLIPBOARD, label: 'Clips', icon: Clipboard },
  { id: EXPANDED_PANELS.NOTES, label: 'Notes', icon: FileText },
  { id: EXPANDED_PANELS.SYSTEM, label: 'Sys', icon: Cpu },
];

export default function ExpandedHub() {
  const quiet = useQuietMotion();
  const activePanel = useNotchStore((s) => s.activePanel);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);
  const settings = useNotchStore((s) => s.settings);
  const updateSettings = useNotchStore((s) => s.updateSettings);
  const live = useNotchStore((s) => s.live);
  const notifications = useNotchStore((s) => s.notifications);
  const tasks = useNotchStore((s) => s.tasks);
  const triggerMascot = useNotchStore((s) => s.triggerMascot);

  const liveCount = (live.activities || []).filter((a) => a.status === 'active' && a.type !== 'app').length;
  const unreadNotifs = notifications.unreadCount || 0;
  const activeTasks = tasks.filter((t) => !t.done).length;

  const clicks=React.useRef(0);
  const touch=React.useRef(null);
  const focusing=useNotchStore(s=>s.timer.running&&s.timer.mode==='countdown');
  function navigate(direction){
    const tabs=[...PRIMARY_TABS,...TOOL_TABS]
    const index=tabs.findIndex(t=>t.id===activePanel)
    setActivePanel(tabs[(index+direction+tabs.length)%tabs.length].id)
  }
  const isLauncher = activePanel === EXPANDED_PANELS.LAUNCHER;

  const renderPanel = () => {
    switch (activePanel) {
      case EXPANDED_PANELS.CONTROLS:
        return <ControlCenterPanel />;
      case EXPANDED_PANELS.MEDIA:
        return <MediaPanel />;
      case EXPANDED_PANELS.LIVE:
        return <LiveActivitiesPanel />;
      case EXPANDED_PANELS.NOTIFICATIONS:
        return <NotificationsPanel />;
      case EXPANDED_PANELS.LAUNCHER:
        return <QuickLauncherPanel />;
      case EXPANDED_PANELS.AI:
        return <AiAssistantPanel />;
      case EXPANDED_PANELS.TASKS:
        return <TasksPanel />;
      case EXPANDED_PANELS.TIMER:
        return <TimerPanel />;
      case EXPANDED_PANELS.SHELF:
        return <ShelfPanel />;
      case EXPANDED_PANELS.CLIPBOARD:
        return <ClipboardPanel />;
      case EXPANDED_PANELS.NOTES:
        return <NotesPanel />;
      case EXPANDED_PANELS.SYSTEM:
        return <SystemPanel />;
      case EXPANDED_PANELS.SETTINGS:
        return <SettingsPanel />;
      default:
        return <ControlCenterPanel />;
    }
  };

  return (
    <div onKeyDown={e=>{
      if(e.ctrlKey&&['PageUp','PageDown'].includes(e.key)){
        e.preventDefault()
        navigate(e.key==='PageDown'?1:-1)
      }
    }} onTouchStart={e=>{touch.current=e.target.closest('input,textarea,select')?null:e.touches[0]}}
    onTouchEnd={e=>{
      if(!touch.current)return
      const dx=e.changedTouches[0].clientX-touch.current.clientX
      if(Math.abs(dx)>72&&Math.abs(e.changedTouches[0].clientY-touch.current.clientY)<35)navigate(dx<0?1:-1)
      touch.current=null
    }} className="w-full h-full flex flex-col px-3.5 pt-2.5 pb-3">
      {/* Header Navigation Bar */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
        {/* Corner Mascot Badge */}
        {settings.showMascot && !focusing && (
          <button
            type="button"
            onClick={() => triggerMascot(['happy','surprised','confused','annoyed','relaxed'][clicks.current++%5], 900)}
            title="WinNotch Mascot"
            className="h-7 px-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] hover:border-[var(--accent)] flex items-center justify-center shrink-0 transition-colors"
          >
            <MascotEyes mini />
          </button>
        )}

        {/* Primary Mode Tabs */}
        <div className="flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-[3px] rounded-xl">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activePanel === tab.id;
            const badge =
              tab.id === EXPANDED_PANELS.LIVE && liveCount > 0
                ? liveCount
                : tab.id === EXPANDED_PANELS.NOTIFICATIONS && unreadNotifs > 0
                  ? unreadNotifs
                  : 0;
            return (
              <button
                key={tab.id}
                aria-pressed={active}
                aria-label={tab.label} title={tab.label}
                type="button"
                onClick={() => setActivePanel(tab.id)}
                className={`relative inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {active && <span>{tab.label}</span>}
                {badge > 0 && (
                  <span className="px-1.5 h-3.5 leading-[14px] rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-[9px] font-bold tabular">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Compact Workspace Tools Dock (hidden in Launcher compact mode to keep it ultra-clean) */}
        {!isLauncher && (
          <div className="flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-[3px] rounded-xl">
            {TOOL_TABS.map((tool) => {
              const Icon = tool.icon;
              const active = activePanel === tool.id;
              const count = tool.id === EXPANDED_PANELS.TASKS && activeTasks > 0 ? activeTasks : 0;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActivePanel(tool.id)}
                  aria-pressed={active}
                  aria-label={tool.label} title={tool.label}
                  className={`relative inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {active && <span>{tool.label}</span>}
                  {count > 0 && !active && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Right Controls: Launcher, Pin, Settings */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActivePanel(isLauncher ? EXPANDED_PANELS.CONTROLS : EXPANDED_PANELS.LAUNCHER)}
            title="Quick Launcher"
            className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-colors ${
              isLauncher
                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ pinned: !settings.pinned })}
            title={settings.pinned ? 'Unpin Dynamic Island' : 'Pin Dynamic Island open'}
            className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-colors ${
              settings.pinned
                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              setActivePanel(
                activePanel === EXPANDED_PANELS.SETTINGS ? EXPANDED_PANELS.CONTROLS : EXPANDED_PANELS.SETTINGS
              )
            }
            title="WinNotch Settings"
            className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-colors ${
              activePanel === EXPANDED_PANELS.SETTINGS
                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Animated Tab Body */}
      <div className="flex-1 min-h-0 mt-2.5 relative">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activePanel}
            data-panel={activePanel}
            initial={settings.reducedMotion ? { opacity: 0 } : { opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={settings.reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: quiet ? 0 : 0.14 }}
            className="w-full h-full"
          >
            {renderPanel()}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
