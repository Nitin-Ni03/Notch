/* ============================================================================
 * Win-Notch 2.0 — Tasks Panel
 * ========================================================================== */

import React, { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';

export default function TasksPanel() {
  const tasks = useNotchStore((s) => s.tasks);
  const addTask = useNotchStore((s) => s.addTask);
  const toggleTask = useNotchStore((s) => s.toggleTask);
  const deleteTask = useNotchStore((s) => s.deleteTask);
  const clearDoneTasks = useNotchStore((s) => s.clearDoneTasks);

  const [input, setInput] = useState('');
  const [highPriority, setHighPriority] = useState(false);
  const [filter, setFilter] = useState('all');

  const remaining = tasks.filter((t) => !t.done).length;
  const filtered = tasks.filter((t) => {
    if (filter === 'active') return !t.done;
    if (filter === 'done') return t.done;
    return true;
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim()) return;
    addTask(input, highPriority);
    setInput('');
    setHighPriority(false);
  };

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Add a quick task and press Enter..."
          maxLength={160}
          className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--accent)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none"
        />
        <button
          type="button"
          onClick={() => setHighPriority((v) => !v)}
          title="Mark high priority"
          className={`w-8 h-8 rounded-xl border text-[12px] font-extrabold transition-colors ${
            highPriority
              ? 'bg-rose-500/20 border-rose-400 text-rose-400'
              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)]'
          }`}
        >
          !
        </button>
        <button
          type="submit"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[12px] font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </button>
      </form>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {['all', 'active', 'done'].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize transition-colors ${
                filter === f
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)] tabular">{remaining} left</span>
          <button
            type="button"
            onClick={clearDoneTasks}
            className="text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] px-2 py-0.5 rounded-lg hover:bg-[var(--surface)]"
          >
            Clear done
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-1.5 pr-1">
        {filtered.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--text-muted)]">
            {filter === 'done' ? 'No completed tasks yet.' : 'All clear! Add a task above.'}
          </div>
        ) : (
          filtered.map((t) => (
            <div
              key={t.id}
              className="group flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] transition-colors"
            >
              <button
                type="button"
                onClick={() => toggleTask(t.id)}
                className={`w-[18px] h-[18px] rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                  t.done
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--text-muted)] hover:border-[var(--accent)]'
                }`}
                title="Toggle complete"
              >
                {t.done && <Check className="w-3 h-3" strokeWidth={3} />}
              </button>
              {t.priority === 'high' && !t.done && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" title="High priority" />
              )}
              <span
                className={`flex-1 text-[12.5px] break-words ${
                  t.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text)]'
                }`}
              >
                {t.text}
              </span>
              <button
                type="button"
                onClick={() => deleteTask(t.id)}
                className="w-6 h-6 rounded-lg opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/15 flex items-center justify-center transition-opacity"
                title="Delete task"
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
