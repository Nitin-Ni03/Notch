/* ============================================================================
 * Win-Notch 2.0 — System Monitor & Safe Windows Utilities Panel
 * ========================================================================== */

import React, { useState } from 'react';
import WindowTools from './WindowTools';
import {
  Activity,
  Calculator,
  Folder,
  Lock,
  Scissors,
  Settings,
  Sliders,
  Trash2,
} from 'lucide-react';
import { useNotchStore } from '../../store/useNotchStore';
import { EXPANDED_PANELS } from '../../engine/islandStateEngine';

const MINI_CIRC = 2 * Math.PI * 18;

function Trend({value,color}){
  const [values,set]=useState([])
  React.useEffect(()=>{
    if(Number.isFinite(value))set(prev=>[...prev.slice(-23),value])
  },[value])
  if(values.length<2)return null
  return <svg aria-hidden="true" className="ml-auto w-16 h-6" viewBox="0 0 69 26">
    <polyline fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round"
      points={values.map((v,i)=>((24-values.length+i)*3)+','+(25-v*.24)).join(' ')}/>
  </svg>
}

function RingGauge({ value, label, sublabel, color }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const offset = MINI_CIRC * (1 - pct / 100);
  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
      <svg className="w-11 h-11 -rotate-90 shrink-0" viewBox="0 0 44 44">
        <circle cx="22" cy="22" r="18" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="4.5" />
        <circle
          cx="22"
          cy="22"
          r="18"
          fill="none"
          stroke={color || 'var(--accent)'}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={MINI_CIRC}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-300"
        />
      </svg>
      <div className="min-w-0">
        <div className="text-[16px] font-bold text-[var(--text)] tabular leading-tight">{label}</div>
        <div className="text-[10.5px] text-[var(--text-dim)] truncate mt-0.5">{sublabel}</div>
      </div>
      <Trend value={value} color={color}/>
    </div>
  );
}

export default function SystemPanel() {
  const [windows, setWindows] = useState(false);
  const settings = useNotchStore(s => s.settings);
  const update = useNotchStore(s => s.updateSettings);
  const measure = (v, unit) => Number.isFinite(v) ? v + unit : '—';
  const speed = v => v == null ? '—' : v >= 1048576 ? (v / 1048576).toFixed(1) + ' MiB/s' : Math.round(v / 1024) + ' KiB/s';
  const sys = useNotchStore((s) => s.bridge.system);
  const setActivePanel = useNotchStore((s) => s.setActivePanel);

  const dateText = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const cpuColor = sys.cpu >= 85 ? '#f87171' : sys.cpu >= 60 ? '#fbbf24' : 'var(--accent)';
  const ramColor = sys.ramPct >= 88 ? '#f87171' : sys.ramPct >= 70 ? '#fbbf24' : 'var(--accent)';
  const batColor =
    sys.hasBattery && sys.batteryPct <= 20 && !sys.charging
      ? '#f87171'
      : sys.charging
        ? '#fbbf24'
        : '#34d399';

  let batSub = 'No battery data';
  if (sys.hasBattery) {
    if (sys.charging) batSub = 'Charging';
    else if (sys.minutesLeft > 0) {
      const h = Math.floor(sys.minutesLeft / 60);
      const m = sys.minutesLeft % 60;
      batSub = h > 0 ? `${h}h ${m}m left` : `${m}m left`;
    } else batSub = 'Battery';
  }

  const quickItems = [
    { id: 'snip', label: 'Snip', icon: Scissors, onClick: () => window.notch?.quickAction('snip') },
    { id: 'lock', label: 'Lock', icon: Lock, onClick: () => window.notch?.quickAction('lock') },
    { id: 'taskmgr', label: 'Task Mgr', icon: Activity, onClick: () => window.notch?.quickAction('taskmgr') },
    { id: 'calculator', label: 'Calc', icon: Calculator, onClick: () => window.notch?.quickAction('calculator') },
    { id: 'explorer', label: 'Explorer', icon: Folder, onClick: () => window.notch?.quickAction('explorer') },
    { id: 'recycle_bin', label: 'Trash', icon: Trash2, onClick: () => window.notch?.quickAction('recycle_bin') },
    { id: 'controls', label: 'Controls', icon: Sliders, onClick: () => setActivePanel(EXPANDED_PANELS.CONTROLS) },
    { id: 'settings', label: 'Settings', icon: Settings, onClick: () => setActivePanel(EXPANDED_PANELS.SETTINGS) },
  ];

  return (
    <div className="h-full flex flex-col justify-between gap-2.5">
      <div className="flex gap-2 items-center text-[11px]">
        <button className="nt-btn" aria-pressed={!windows} onClick={() => setWindows(false)}>Monitor</button>
        <button className="nt-btn" aria-pressed={windows} onClick={() => setWindows(true)}>Windows</button>
        <span className="flex-1" />
        <label><input type="checkbox" checked={!!settings.watchJobs} onChange={e => update({ watchJobs: e.target.checked })} /> Watch jobs</label>
        <label><input type="checkbox" checked={!!settings.networkActivity} onChange={e => update({ networkActivity: e.target.checked })} /> Network activity</label>
        <select aria-label="Monitor interval" className="nt-input" value={settings.monitorMs || 5000} onChange={e => update({monitorMs:Number(e.target.value)})}>
          {[2,5,10,30].map(n => <option value={n*1000} key={n}>{n}s</option>)}
        </select>
      </div>
      {windows ? <WindowTools /> : <>
      <div className="grid grid-cols-3 gap-2.5 text-[11px]">
        <div className="nt-card">GPU · {measure(sys.gpu,'%')} / {measure(sys.gpuTemp,'°C')}</div>
        <div className="nt-card">Drive · {measure(sys.diskPct,'%')} used · {measure(sys.freeGb,' GB')} free</div>
        <div className="nt-card">↓ {speed(sys.rx)}　↑ {speed(sys.tx)}</div>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        <RingGauge value={sys.cpu} label={measure(sys.cpu,'%')} sublabel={'CPU / '+measure(sys.cpuTemp,'\u00b0C')} color={cpuColor} />
        <RingGauge
          value={sys.ramPct}
          label={measure(sys.ramPct,'%')}
          sublabel={sys.ramTotalGb ? `${sys.ramUsedGb}/${sys.ramTotalGb} GB` : 'RAM'}
          color={ramColor}
        />
        <RingGauge
          value={sys.hasBattery ? sys.batteryPct : 0}
          label={sys.hasBattery ? `${sys.batteryPct}%` : '—'}
          sublabel={batSub+(sys.health!=null?' / '+sys.health+'% health':'')}
          color={batColor}
        />
      </div>

      <div className="flex items-center justify-center gap-2 text-[11px] text-[var(--text-dim)]">
        <span>{dateText}</span>
        <span className="opacity-40">•</span>
        <span
          className={`px-2 py-0.5 rounded-full font-semibold ${
            sys.online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
          }`}
        >
          {sys.online == null ? 'Network unavailable' : sys.online ? (sys.netName ? `${sys.netName} Connected` : 'Online') : 'Offline'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-2 flex-1">
        {quickItems.map((q) => {
          const Icon = q.icon;
          return (
            <button
              key={q.id}
              type="button"
              onClick={q.onClick}
              className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-[var(--surface)] hover:bg-[var(--accent-soft)] border border-[var(--border)] hover:border-[var(--accent)] text-[var(--text)] hover:text-[var(--accent)] text-[11px] font-medium transition-colors"
            >
              <Icon className="w-4 h-4" />
              <span>{q.label}</span>
            </button>
          );
        })}
      </div>
      </>}
    </div>
  );
}
