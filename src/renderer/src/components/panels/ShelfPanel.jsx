/* ============================================================================
 * Win-Notch 2.0 — File Shelf Panel (Drag-and-Drop & Live Transfers)
 * ========================================================================== */

import React from 'react';
import { Copy, FolderOpen, Plus, X } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return 'File / Folder';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export default function ShelfPanel() {
  const shelf = useNotchStore((s) => s.shelf);
  const dragOverNotch = useNotchStore((s) => s.dragOverNotch);
  const addShelfItems = useNotchStore((s) => s.addShelfItems);
  const removeShelfItem = useNotchStore((s) => s.removeShelfItem);
  const clearShelf = useNotchStore((s) => s.clearShelf);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);

  const handlePickFiles = async () => {
    const picked = await window.notch?.pickShelfFiles();
    if (picked?.length) addShelfItems(picked);
  };

  return (
    <div
      className={`h-full flex flex-col gap-2.5 p-3 rounded-2xl border-[1.5px] border-dashed transition-colors min-h-0 ${
        dragOverNotch
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
          : 'border-[var(--border)] bg-[var(--surface)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--text-dim)]">
          Drag &amp; drop files anywhere on the Dynamic Island to pin them here
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePickFiles}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[11px] font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Files
          </button>
          <button
            type="button"
            onClick={clearShelf}
            className="text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] px-2 py-1 rounded-lg hover:bg-white/5"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll grid grid-cols-3 gap-2 content-start pr-1">
        {shelf.length === 0 ? (
          <div className="col-span-3 py-14 text-center text-[12px] text-[var(--text-muted)]">
            Shelf is empty — drop files onto the notch or click &ldquo;+ Add Files&rdquo;.
          </div>
        ) : (
          shelf.map((f) => {
            const extMatch = (f.name || '').match(/\.([^.]+)$/);
            const ext = extMatch ? extMatch[1].slice(0, 4).toUpperCase() : 'ITEM';
            return (
              <div
                key={f.id}
                onClick={() => window.notch?.openFile(f.path)}
                title={f.path}
                className="group flex items-center gap-2 p-2 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] cursor-pointer transition-colors"
              >
                <div className="min-w-[34px] h-[34px] rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-[9.5px] font-bold shrink-0">
                  {ext}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[11.5px] font-semibold text-[var(--text)] truncate">{f.name}</div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">{formatBytes(f.size)}</div>
                </div>
                <div className="flex flex-col gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePanel(EXPANDED_PANELS.LIVE);
                      window.notch?.transferFile(f.path, 'copy');
                    }}
                    title="Copy with Live Progress"
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => window.notch?.revealFile(f.path)}
                    title="Show in Explorer"
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-white/10"
                  >
                    <FolderOpen className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeShelfItem(f.id)}
                    title="Remove from Shelf"
                    className="p-1 rounded text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
