/* ============================================================================
 * Win-Notch 2.0 — AI Assistant Panel (Prepared Phase 1+2 Interface)
 *
 * Exposes provider configuration visibility (Local Ollama vs Cloud OpenAI-
 * compatible), DPAPI credential status, privacy lock feedback, and prompt
 * composer ready for Phase 3/5 provider execution without fake LLM responses.
 * ========================================================================== */

import React, { useEffect, useState } from 'react';
import { Bot, Cpu, Cloud, Lock, Send, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';

export default function AiAssistantPanel() {
  const aiStatus = useNotchStore((s) => s.aiStatus);
  const settings = useNotchStore((s) => s.settings);
  const updateSettings = useNotchStore((s) => s.updateSettings);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);
  const setSettingsSection = useNotchStore((s) => s.setSettingsSection);
  const triggerMascot = useNotchStore((s) => s.triggerMascot);

  const [prompt, setPrompt] = useState('');
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    window.notch?.getAiStatus().then((st) => {
      if (st) useNotchStore.setState({ aiStatus: st });
    });
  }, []);

  const provider = settings.aiProvider || 'local';
  const localOnly = settings.localOnlyMode !== false;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    triggerMascot('thinking', 900);
    const res = await window.notch?.prepareAiPrompt({ prompt });
    setFeedback(res);
  };

  return (
    <div className="h-full flex flex-col gap-2.5 min-h-0">
      {/* Provider Switcher & Privacy Status Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-[var(--text)] flex items-center gap-1.5">
              <span>AI Assistant Interface</span>
              <span className="px-1.5 py-[1px] rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[9.5px] font-bold">
                Prepared
              </span>
            </div>
            <div className="text-[10.5px] text-[var(--text-dim)] truncate">
              {provider === 'local'
                ? `Local Ollama (${settings.aiLocalModel || 'llama3.2'})`
                : `Cloud OpenAI (${settings.aiCloudModel || 'gpt-4o-mini'}) • ${
                    aiStatus?.cloud?.hasApiKey ? 'Key encrypted' : 'No key saved'
                  }`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex bg-black/25 border border-[var(--border)] rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => updateSettings({ aiProvider: 'local' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                provider === 'local'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Cpu className="w-3 h-3" />
              Local
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ aiProvider: 'cloud' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                provider === 'cloud'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--text-dim)] hover:text-[var(--text)]'
              }`}
            >
              <Cloud className="w-3 h-3" />
              Cloud
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setSettingsSection('privacy');
              setActivePanel(EXPANDED_PANELS.SETTINGS);
            }}
            className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 border border-[var(--border)] text-[var(--text-dim)] hover:text-[var(--text)] flex items-center justify-center"
            title="Configure AI credentials & privacy"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Capabilities & Privacy Boundary View */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          {(aiStatus?.capabilities || []).map((cap) => (
            <button
              key={cap.id}
              type="button"
              onClick={() => setPrompt(`Prepare action: ${cap.label}`)}
              className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-left transition-colors"
            >
              <span className="text-[11.5px] font-medium text-[var(--text)]">{cap.label}</span>
              <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-white/10 text-[var(--text-muted)]">
                Interface Ready
              </span>
            </button>
          ))}
        </div>

        <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-start gap-2.5">
          {localOnly ? (
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          )}
          <div className="text-[11px] text-[var(--text-dim)] leading-relaxed">
            {feedback ? (
              <span className="text-[var(--text)] font-medium">{feedback.message}</span>
            ) : (
              <span>
                Phase 1–2 prepares the main-process AI provider boundary, DPAPI key storage, and{' '}
                <strong>{localOnly ? 'Local-Only Privacy Guard (enabled)' : 'Cloud/Local switching'}</strong>.
                Full LLM inference adapters will attach cleanly in the next phase without modifying renderer security.
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--accent)]"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Test AI interface contract or draft a prompt..."
          className="flex-1 bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-[11.5px] font-semibold"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
