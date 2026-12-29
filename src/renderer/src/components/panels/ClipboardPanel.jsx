/* ============================================================================
 * Win-Notch 2.0 — Clipboard History Panel
 * ========================================================================== */

import React, { useState } from 'react';
import { Pin, Search, X } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';

function timeAgo(ts) {
  const d = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

export default function ClipboardPanel() {
  const clipboard = useNotchStore((s) => s.clipboard);
  const copyClip = useNotchStore((s) => s.copyClip);
  const togglePinClip = useNotchStore((s) => s.togglePinClip);
  const deleteClip = useNotchStore((s) => s.deleteClip);
  const clearUnpinnedClips = useNotchStore((s) => s.clearUnpinnedClips);

  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  const q = search.trim().toLowerCase();
  const items = q ? clipboard.filter((c) => c.text.toLowerCase().includes(q)) : clipboard;

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      <div className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--accent)]">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clipboard history..."
            className="flex-1 bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none"
          />
        </div>
        <button
          type="button"
          onClick={clearUnpinnedClips}
          className="text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] px-2.5 py-1.5 rounded-xl hover:bg-[var(--surface)]"
        >
          Clear unpinned
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1.5 pr-1">
        {items.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--text-muted)]">
            {q ? 'No matching clips' : 'Copy text anywhere on Windows to capture it here.'}
          </div>
        ) : (
          items.map((c) => {
            const isCopied = copiedId === c.id;
            return (
              <div
                key={c.id}
                onClick={async () => {
                  await copyClip(c.text);
                  setCopiedId(c.id);
                  setTimeout(() => setCopiedId((cur) => (cur === c.id ? null : cur)), 750);
                }}
                title={c.text.slice(0, 280)}
                className={`group flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                  isCopied
                    ? 'bg-emerald-500/15 border-emerald-400/60'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-hover)] border-[var(--border)]'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePinClip(c.id);
                  }}
                  className={`p-1 rounded-lg transition-colors ${
                    c.pinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                  title={c.pinned ? 'Unpin' : 'Pin'}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <div className="flex-1 min-w-0 text-[12px] text-[var(--text)] truncate">
                  {c.text.replace(/\s+/g, ' ').trim()}
                </div>
                <span className="text-[10px] text-[var(--text-muted)] tabular shrink-0">
                  {isCopied ? 'Copied!' : timeAgo(c.createdAt)}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteClip(c.id);
                  }}
                  className="w-6 h-6 rounded-lg opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center transition-opacity"
                  title="Delete clip"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
