/* ============================================================================
 * Win-Notch 2.0 — Quick Launcher Island Panel
 *
 * Debounced keyboard-first launcher searching Windows Start Menu apps,
 * Notch tabs, system toggles, quick utilities, File Shelf items, Clipboard
 * history, and HTTP(S) URLs with safe allowlisted execution.
 * ========================================================================== */

import React, { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Clipboard,
  Command,
  File,
  Globe,
  RefreshCw,
  Search,
  Sliders,
  Zap,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';

function KindIcon({ kind }) {
  const cls = 'w-4 h-4';
  switch (kind) {
    case 'app':
      return <AppWindow className={cls} />;
    case 'toggle':
      return <Sliders className={cls} />;
    case 'action':
      return <Zap className={cls} />;
    case 'indexed':
    case 'shelf-file':
      return <File className={cls} />;
    case 'clip':
      return <Clipboard className={cls} />;
    case 'url':
      return <Globe className={cls} />;
    default:
      return <Command className={cls} />;
  }
}

export default function QuickLauncherPanel() {
  const pins=useNotchStore(s=>s.settings.launchPins)
  const update=useNotchStore(s=>s.updateSettings)
  const collapseIsland = useNotchStore((s) => s.collapseIsland);
  const triggerMascot = useNotchStore((s) => s.triggerMascot);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('');
  const [thinking, setThinking] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const items = await window.notch?.searchLauncher(query);
      if (!cancelled && Array.isArray(items)) {
        setResults(items);
        setSelectedIdx(0);
      }
    }, query ? 85 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query,pins]);

  const selected=results[selectedIdx]
  const pin=selected?.kind==='url'?selected.value:selected?.kind==='app'?selected.id:null
  const pinned=pins?.includes(pin)
  function togglePin(){
    const next=pinned?pins.filter(v=>v!==pin):[pin,...(pins||[])]
    if(next.length>12)return setStatus('Unpin an item first (12 maximum)')
    update({launchPins:next})
    setStatus(pinned?'Unpinned':'Pinned to launcher')
  }

  const executeItem = async (item) => {
    if (!item) return;
    const res = await window.notch?.executeLauncherItem({
      kind: item.kind,
      id: item.id,
      value: item.value,
    });
    if (res?.ok) {
      triggerMascot('happy', 600);
      if (item.kind !== 'tab') {
        collapseIsland();
      }
    } else {
      setStatus(res?.error || 'Unable to open item');
      triggerMascot('error', 800);
    }
  };

  async function naturalSearch() {
    setThinking(true);
    setStatus('Interpreting your search…');
    try {
      const res = await window.notch.ask({ mode: 'search', prompt: query });
      if (res.ok) setQuery(res.query);
      setStatus(res.ok ? 'Review results before opening' : res.error);
    } finally { setThinking(false); }
  }

  async function folders(clear) {
    const count = await window.notch.indexFolders(clear);
    setStatus(count + ' documents indexed for this session');
    setResults(await window.notch.searchLauncher(query));
    setSelectedIdx(0);
  }

  const handleKeyDown = (e) => {
    if (e.target !== inputRef.current || thinking) return;
    if (e.ctrlKey && e.key === 'Enter' && query.trim() && window.notch) {
      e.preventDefault();
      return naturalSearch();
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter' && results[selectedIdx]) {
      e.preventDefault();
      executeItem(results[selectedIdx]);
    }
  };

  const handleRefreshIndex = async () => {
    setRefreshing(true);
    await window.notch?.refreshLauncherIndex();
    const items = await window.notch?.searchLauncher(query);
    if (Array.isArray(items)) setResults(items);
    setRefreshing(false);
  };

  return (
    <div className="h-full flex flex-col gap-2.5 min-h-0" onKeyDown={handleKeyDown}>
      {/* Spotlight Search Input */}
      <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--accent)]">
        <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Windows apps, Notch panels, toggles, shelf files, or URL..."
          className="flex-1 bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none"
        />
        <button
          type="button"
          onClick={handleRefreshIndex}
          title="Refresh Start Menu index"
          className="w-7 h-7 rounded-lg hover:bg-white/10 text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex gap-2 items-center text-[11px]">
        <button className="nt-btn" disabled={!window.notch} onClick={() => folders(false)}>Select folders</button>
        <button className="nt-btn" disabled={!window.notch} onClick={() => folders(true)}>Forget</button>
        <button className="nt-btn" disabled={!window.notch || !query.trim()} onClick={thinking ? () => window.notch.cancelAi() : naturalSearch}>{thinking ? 'Cancel' : 'AI search'}</button>
        {pin&&<button className="nt-btn" onClick={togglePin} title={selected.title}>{pinned?'Unpin':'Pin'}</button>}
        <span className="truncate" role="status">{status || 'Ctrl + Enter to interpret a request'}</span>
      </div>
      {/* Results List */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1 pr-1">
        {results.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--text-muted)]">
            No matching apps, actions, or files.
          </div>
        ) : (
          results.map((item, idx) => {
            const selected = idx === selectedIdx;
            return (
              <button
                key={item.kind==='url'?item.value:item.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => executeItem(item)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors ${
                  selected
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/60'
                    : 'bg-transparent border-transparent hover:bg-[var(--surface)]'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    selected ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'bg-[var(--surface)] text-[var(--accent)]'
                  }`}
                >
                  <KindIcon kind={item.kind} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] font-semibold text-[var(--text)] truncate">{item.title}</div>
                  <div className="text-[10.5px] text-[var(--text-dim)] truncate">{item.subtitle}</div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[9.5px] font-semibold text-[var(--text-dim)] shrink-0">
                  {item.category}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
