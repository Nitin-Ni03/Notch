import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, SlidersHorizontal, Square } from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import useQuietMotion from '../useQuietMotion';

const suggestions = ['Plan a focus session', 'Suggest three tasks for today', 'Check CPU and RAM'];
const permissions = {
  aiVoice: 'Microphone button · default Windows input',
  aiSpeech: 'Read replies with a local system voice',
  aiTools: 'Offer desktop actions for confirmation',
  aiHistory: 'Save the last 40 messages on disk',
};

export default function AiAssistantPanel() {
  const settings = useNotchStore((s) => s.settings);
  const update = useNotchStore((s) => s.updateSettings);
  const mascot = useNotchStore((s) => s.triggerMascot);
  const hasKey = useNotchStore((s) => s.aiStatus?.cloud?.hasApiKey);
  const [failure, setFailure] = useState('');
  const quiet = useQuietMotion();
  const [config, configure] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [memory, setMemory] = useState('');
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState(window.notch ? 'Ready to connect' : 'Open the desktop app to connect');
  const [action, setAction] = useState('');
  const [context, setContext] = useState({});
  const [phase, setPhase] = useState('');
  const [level, setLevel] = useState(0);
  const log = useRef(null);
  const active = useRef(false);
  const version = useRef(0);
  const api = window.notch;

  useEffect(() => {
    if (!api) return;
    let mounted = true;
    api.aiHistory().then((state) => {
      if (mounted) {
        setMessages(state.messages);
        setMemory(state.memory);
      }
    });
    const stopDelta = api.onDelta((text) => {
      if (active.current) setDraft((prev) => prev + text);
    });
    const stopLevel = api.onLevel((value) => {
      setStatus('Listening · default microphone');
      setLevel(value);
    });
    return () => {
      mounted = false;
      stopDelta();
      stopLevel();
      if (active.current) {
        active.current = false;
        api.cancelAi();
        api.stopVoice();
        window.speechSynthesis?.cancel();
        useNotchStore.setState({ assistantBusy: false });
        mascot(null, 0);
      }
    };
  }, [api, mascot]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, draft, action, phase]);

  function change(next) {
    active.current = Boolean(next);
    setPhase(next);
    useNotchStore.setState({ assistantBusy: active.current });
    mascot(next || null, 0);
  }

  function cancel() {
    version.current++;
    api.cancelAi();
    api.stopVoice();
    window.speechSynthesis?.cancel();
    change('');
    setDraft('');
    setStatus('Stopped');
  }

  function speak(text) {
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find((v) => v.localService);
    if (!voice) {
      setStatus('No local speech voice available');
      return;
    }
    const line = new SpeechSynthesisUtterance(text.slice(0, 3000));
    line.voice = voice;
    line.onend = line.onerror = () => {
      if (active.current) change('');
    };
    change('speaking');
    synth.speak(line);
  }

  async function run(mode) {
    if (!api || active.current) return;
    setFailure('');
    const request = ++version.current;
    change(mode === 'listen' ? 'listening' : 'thinking');
    setStatus(mode === 'listen' ? 'Waiting for microphone permission…' : 'Connecting…');
    setAction('');
    setDraft('');
    setLevel(0);
    try {
      const response =
        mode === 'listen'
          ? await api.listen()
          : await api.ask({ mode, prompt, ...context, tools: !!settings.aiTools });
      if (!active.current || request !== version.current) return;
      if (response.error) throw new Error(response.error);
      change('');
      if (mode === 'listen') {
        setPrompt(response.text);
        setStatus('Review the transcript before sending');
        return;
      }
      setStatus(
        [response.provider, response.model, response.usage?.tokens && response.usage.tokens + ' tokens']
          .filter(Boolean)
          .join(' · '),
      );
      if (mode === 'chat') {
        setMessages(response.messages);
        setPrompt('');
        setDraft('');
        setContext({});
        if (response.action) setAction(JSON.stringify(response.action, null, 2));
        if (settings.aiSpeech) speak(response.messages.at(-1).content);
      }
    } catch (error) {
      if (!active.current || request !== version.current) return;
      change('');
      setStatus('Request failed');
      setFailure(error.message);
      setDraft('');
      mascot('error', 1600);
    }
  }

  return (
    <div className="h-full flex flex-col gap-2 text-[11px]">
      <div className="flex items-center gap-2">
        <select
          className="nt-input"
          aria-label="AI routing"
          disabled={!!phase}
          value={settings.aiProvider}
          onChange={(e) => update({ aiProvider: e.target.value })}
        >
          <option value="local">Ollama · local</option>
          <option value="auto">Automatic</option>
          <option value="cloud" disabled={settings.localOnlyMode}>
            OpenAI · cloud
          </option>
        </select>
        <button className="nt-btn" disabled={!api || !!phase} onClick={() => run('check')}>
          Check
        </button>
        <span role="status" title={status} className="flex-1 min-w-0 text-[var(--text-dim)] line-clamp-2">
          {status}
        </span>
        <button
          className="nt-btn"
          disabled={!!phase || !api}
          onClick={async () => {
            await api.clearChat();
            setMessages([]);
            setAction('');
            setContext({});
            setStatus('Conversation cleared');
          }}
        >
          Clear chat
        </button>
        <button
          className="nt-btn"
          disabled={!!phase}
          aria-pressed={config}
          title="Assistant settings"
          onClick={() => configure(!config)}
        >
          <SlidersHorizontal size={15} />
        </button>
      </div>

      {failure && <div role="alert" className="nt-card text-red-300">{failure}</div>}
      {hasKey && (settings.aiProvider !== 'cloud' || settings.localOnlyMode !== false) && (
          <button type="button" className="nt-btn" disabled={!!phase}
            onClick={() => update({ aiProvider: 'cloud', localOnlyMode: false })}>
            {settings.localOnlyMode !== false ? 'Turn off Local-Only and use OpenAI' : 'Use OpenAI'}
          </button>
        )}
      {config ? (
        <div className="nt-card overflow-y-auto hud-scroll flex-1 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {['aiLocalModel', 'aiCloudModel'].map((key) => (
              <label key={key}>
                {key === 'aiLocalModel' ? 'Ollama model' : 'OpenAI model'}
                <input
                  className="nt-input block w-full"
                  defaultValue={settings[key]}
                  onBlur={(e) => update({ [key]: e.target.value.trim() })}
                />
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <label>
              <input
                type="checkbox"
                checked={!!settings.localOnlyMode}
                onChange={(e) =>
                  update(
                    e.target.checked
                      ? { localOnlyMode: true, aiProvider: 'local' }
                      : { localOnlyMode: false },
                  )
                }
              />{' '}
              Block cloud access
            </label>
            <button
              className="nt-btn"
              onClick={() => {
                const store = useNotchStore.getState();
                store.setSettingsSection('privacy');
                store.setActivePanel('settings');
              }}
            >
              Manage API key
            </button>
            <label>
              Timeout{' '}
              <input
                className="nt-input w-16"
                type="number"
                min={5}
                max={120}
                defaultValue={(settings.aiTimeoutMs || 30000) / 1000}
                onBlur={(e) => update({ aiTimeoutMs: Number(e.target.value) * 1000 })}
              />{' '}
              s
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(permissions).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!!settings[key]}
                  onChange={(e) => update({ [key]: e.target.checked })}
                />{' '}
                {label}
              </label>
            ))}
          </div>
          <p>
            History and saved preferences use local, unencrypted storage. Context is opt-in for each message.
          </p>
          <div className="flex gap-2">
            <input
              className="nt-input flex-1"
              value={memory}
              maxLength={1200}
              onChange={(e) => setMemory(e.target.value)}
              placeholder="Preferences to remember"
            />
            <button
              className="nt-btn"
              disabled={!api}
              onClick={async () => {
                await api.aiMemory(memory);
                setStatus('Preferences saved');
              }}
            >
              Save
            </button>
            <button
              className="nt-btn"
              disabled={!api}
              onClick={async () => {
                await api.aiMemory('');
                setMemory('');
                setContext({});
                setStatus('Preferences cleared');
              }}
            >
              Clear memory
            </button>
          </div>
        </div>
      ) : (
        <>
          <div ref={log} className="flex-1 min-h-0 overflow-y-auto hud-scroll pr-1">
            {!messages.length && !phase && (
              <div className="nt-card h-full flex flex-col items-center justify-center gap-3">
                <h2 className="text-lg font-semibold">How can I help?</h2>
                <p className="text-[var(--text-dim)]">
                  {settings.localOnlyMode ? 'Cloud access is blocked.' : 'Select Allow once to send each cloud request.'}{' '}
                  Select context below for one message.
                </p>
                <div className="flex gap-2">
                  {suggestions.map((s) => (
                    <button key={s} className="nt-btn" onClick={() => setPrompt(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} data-role={m.role} className="nt-log nt-card">
                {m.content}
              </div>
            ))}
            {phase === 'thinking' && <div className="nt-card nt-log">{draft || 'Thinking…'}</div>}
            {action && <pre className="nt-card nt-log">{action}</pre>}
            {phase === 'listening' && (
              <div className="flex h-20 gap-1 items-center justify-center">
                Listening · {level}%{' '}
                {Array.from({ length: 18 }, (_, i) => (
                  <i
                    className="w-1 rounded bg-[var(--accent)]"
                    key={i}
                    style={{ height: quiet ? 6 : 3 + level * (1 - Math.abs(i - 9) / 10) * 0.6 }}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="flex gap-3 items-center text-[var(--text-dim)]">
            Include once
            {Object.entries({
              history: 'Last 6 messages',
              tasks: 'Recent tasks',
              settings: 'Appearance',
              memory: 'Saved preferences',
            }).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!!context[key]}
                  disabled={!!phase}
                  onChange={(e) => setContext({ ...context, [key]: e.target.checked })}
                />{' '}
                {label}
              </label>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim()) run('chat');
            }}
          >
            <select className="nt-input w-28" aria-label="Prepare text for review" value="" disabled={!!phase}
              onChange={e=>setPrompt((e.target.value+' '+prompt).slice(0,4000))}>
              <option value="" disabled>Text tools</option>
              {['Summarize this text','Correct grammar','Translate into English','Explain this code','Analyze this pasted content'].map(label=>
                <option key={label} value={label+':'}>{label}</option>)}
            </select>
            <input
              type="text"
              className="nt-input flex-1"
              placeholder="Ask WinNotch…"
              value={prompt}
              disabled={!!phase}
              maxLength={4000}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <button
              type="button"
              disabled={!settings.aiVoice || !api || !!phase}
              className="nt-btn"
              title="Dictate one phrase"
              onClick={() => run('listen')}
            >
              <Mic size={16} />
            </button>
            {phase ? (
              <button type="button" title="Stop" className="nt-btn" onClick={cancel}>
                <Square size={16} />
              </button>
            ) : (
              <button type="submit" title="Send" className="nt-btn" disabled={!api || !prompt.trim()}>
                <ArrowUp size={16} />
              </button>
            )}
          </form>
        </>
      )}
    </div>
  );
}
