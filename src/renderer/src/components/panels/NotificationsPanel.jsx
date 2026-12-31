/* ============================================================================
 * Win-Notch 2.0 — Smart Notification Center Panel (Phase 2 UI + Prepared Hook)
 *
 * Interactive notification cards, read/unread state, priority highlights,
 * group summaries, preview toast tester, and explicit Phase 3 WinRT listener
 * integration status banner.
 * ========================================================================== */

import React, { useState } from 'react';
import { Bell, CheckCheck, Sparkles, Trash2, Volume2, VolumeX, X, Radio } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';

function timeAgo(ts) {
  const d = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

export default function NotificationsPanel() {
  const dnd = useNotchStore(s => s.bridge.toggles.dnd);
  const notifications = useNotchStore((s) => s.notifications);
  const settings = useNotchStore((s) => s.settings);
  const updateSettings = useNotchStore((s) => s.updateSettings);
  const setNotificationsSnapshot = useNotchStore((s) => s.setNotificationsSnapshot);
  const collapseIsland = useNotchStore((s) => s.collapseIsland);

  const [busy, setBusy] = useState(false);
  const [group, setGroup] = useState('');
  const [filter, setFilter] = useState('all');

  const items = notifications.items || [];
  const filtered = items.filter((n) => {
    if (group && n.groupKey !== group) return false;
    if (filter === 'unread') return !n.read;
    if (filter === 'important') return n.important;
    return true;
  });

  const handleTestToast = async () => {
    collapseIsland();
    setTimeout(() => {
      window.notch?.pushNotificationPreview({
        title: 'Dynamic Island Alert',
        body: 'Notification preview seamlessly interrupts and restores your underlying state.',
        appName: 'WinNotch',
        priority: 'high',
        important: true,
      });
    }, 260);
  };

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-[var(--surface)] border border-[var(--border)] p-0.5 rounded-xl">
          {[
            { id: 'all', label: `All (${items.length})` },
            { id: 'unread', label: `Unread (${notifications.unreadCount || 0})` },
            { id: 'important', label: 'Priority' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                filter === opt.id
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateSettings({ notificationSounds: !settings.notificationSounds })}
            className="w-7 h-7 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
            title={settings.notificationSounds ? 'Mute notification chimes' : 'Enable notification chimes'}
          >
            {settings.notificationSounds ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            disabled={dnd || !window.notch}
            onClick={handleTestToast}
            className="px-2.5 py-1 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11px] font-semibold hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] transition-colors"
            title="Collapse notch and preview an incoming Dynamic Island toast"
          >
            Preview Toast
          </button>

          <button
            type="button"
            onClick={async () => {
              const snap = await window.notch?.markAllNotificationsRead();
              if (snap) setNotificationsSnapshot(snap);
            }}
            className="w-7 h-7 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
            title="Mark all as read"
          >
            <CheckCheck className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={async () => {
              const snap = await window.notch?.clearAllNotifications();
              if (snap) setNotificationsSnapshot(snap);
            }}
            className="w-7 h-7 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text-dim)] hover:text-rose-400 flex items-center justify-center"
            title="Clear all notifications"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Phase 3 Windows System Ingestion Boundary Banner */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[10.5px]">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span className="text-[var(--text-dim)] truncate">
            {dnd ? 'Do Not Disturb' : notifications.windowsListener?.note || 'Windows collection off'}
          </span>
        </div>
        <select className="nt-input max-w-[145px]" aria-label="Notification group" value={group} onChange={e => setGroup(e.target.value)}>
          <option value="">All apps ({items.length})</option>
          {[...new Set(items.map(n => n.groupKey))].map(key => <option value={key} key={key}>{items.find(n => n.groupKey === key).appName} ({items.filter(n => n.groupKey === key).length})</option>)}
        </select>
        <button disabled={busy || !window.notch} className="nt-btn shrink-0" onClick={async () => {
          setBusy(true);
          try { setNotificationsSnapshot(await window.notch.listenWindows(!notifications.windowsListener?.active)); }
          finally { setBusy(false); }
        }}>{busy ? 'Requesting…' : notifications.windowsListener?.active ? 'Stop collection' : 'Allow Windows alerts'}</button>
      </div>

      {/* Notification Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1.5 pr-1">
        {filtered.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)] text-[12px]">
            <Bell className="w-6 h-6 opacity-50" />
            <span>{filter === 'all' ? 'Notification Center is clear.' : 'No matching notifications.'}</span>
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              onClick={async () => {
                if (!n.read) {
                  const snap = await window.notch?.markNotificationRead(n.id, true);
                  if (snap) setNotificationsSnapshot(snap);
                }
              }}
              className={`group flex items-start gap-2.5 p-2.5 rounded-2xl border cursor-pointer transition-colors ${
                n.important
                  ? 'bg-violet-500/10 border-violet-400/40'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-hover)]'
              } ${n.read ? 'opacity-70' : ''}`}
            >
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
                {n.important ? <Sparkles className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                    {n.appName || 'WinNotch'}
                  </span>
                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />}
                  <span className="text-[10px] text-[var(--text-muted)] ml-auto tabular">
                    {timeAgo(n.createdAt)}
                  </span>
                </div>
                <div className="text-[12px] font-semibold text-[var(--text)] truncate">{n.title}</div>
                {n.body && <div className="text-[11px] text-[var(--text-dim)] line-clamp-2 mt-0.5">{n.body}</div>}
              </div>

              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const snap = await window.notch?.dismissNotification(n.id);
                  if (snap) setNotificationsSnapshot(snap);
                }}
                className="w-6 h-6 rounded-lg opacity-60 group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center shrink-0"
                title="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
