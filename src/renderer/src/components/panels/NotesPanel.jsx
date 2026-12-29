/* ============================================================================
 * Win-Notch 2.0 — Quick Notes Panel (Auto-Saved Scratchpad)
 * ========================================================================== */

import React, { useState } from 'react';
import { useNotchStore } from '../../store/useNotchStore';

export default function NotesPanel() {
  const notes = useNotchStore((s) => s.notes);
  const notesStatus = useNotchStore((s) => s.notesStatus);
  const setNotesText = useNotchStore((s) => s.setNotesText);
  const clearNotes = useNotchStore((s) => s.clearNotes);

  const [copiedFlash, setCopiedFlash] = useState(false);

  const trimmed = notes.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      <textarea
        value={notes}
        onChange={(e) => setNotesText(e.target.value)}
        placeholder="Jot down quick notes, links, or reminders..."
        className="flex-1 w-full resize-none rounded-2xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none hud-scroll"
      />
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--text-dim)] tabular">
          {words} word{words === 1 ? '' : 's'} • {notes.length} chars
        </span>
        <div className="flex items-center gap-3">
          <span className="text-emerald-400 font-medium">
            {copiedFlash ? 'Copied!' : notesStatus}
          </span>
          <button
            type="button"
            onClick={async () => {
              await window.notch?.copyText(notes);
              setCopiedFlash(true);
              setTimeout(() => setCopiedFlash(false), 900);
            }}
            className="text-[var(--text-dim)] hover:text-[var(--text)]"
          >
            Copy all
          </button>
          <button
            type="button"
            onClick={clearNotes}
            className="text-[var(--text-dim)] hover:text-rose-400"
          >
            Clear
          </button>
        </div>
      </div>
    </div>
  );
}
