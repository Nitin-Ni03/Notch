import {useNotchStore} from '../../store/useNotchStore';
import React, { useEffect, useState } from 'react';

export default function WindowTools() {
  const keys=useNotchStore(s=>s.settings.snapKeys || 'off');
  const save=useNotchStore(s=>s.updateSettings);
  const [monitors,setMonitors]=useState([]);
  const [monitor,setMonitor]=useState(-1);
  const [windows, setWindows] = useState([]);
  const [selected, select] = useState('');
  const [message, setMessage] = useState('');
  const [bounds, setBounds] = useState({ x: 40, y: 40, width: 960, height: 700 });

  async function refresh() {
    const list = (await window.notch?.listWindows().catch(()=>[])) || [];
    setWindows(list);
    setMonitors(await window.notch?.monitors()||[]);
    select((list.find((w) => w.active) || list[0])?.id || '');
    setMessage(list.length ? '' : 'No accessible Windows applications');
  }
  useEffect(() => {
    refresh();
  }, []);

  async function apply(action) {
    const result = await window.notch.windowAction({ id: selected, action, monitor, ...bounds }).catch(()=>({error:'Windows service unavailable'}));
    setMessage(result.ok ? 'Window request sent' : result.error);
  }

  return (
    <div className="nt-card flex flex-col gap-2 overflow-auto" onKeyDown={event=>{
      if(!selected || event.repeat || keys==='off' || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return;
      const index=(keys==='digits'?['Digit1','Digit2','Digit3']:['KeyL','KeyC','KeyR']).indexOf(event.code);
      if(index>=0){ event.preventDefault(); apply(['left','center','right'][index]); }
    }}>
      <label>Snap left / center / right while focused <select className="nt-input" value={keys} onChange={e=>save({snapKeys:e.target.value})}>
        <option value="off">Off</option><option value="digits">Ctrl + Shift + 1 / 2 / 3</option><option value="letters">Ctrl + Shift + L / C / R</option>
      </select></label>
      <div className="flex gap-2">
        <select
          aria-label="Application window"
          className="nt-input flex-1 min-w-0"
          value={selected}
          onChange={(e) => select(e.target.value)}
        >
          {windows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.active ? 'Active · ' : ''}
              {w.title}
            </option>
          ))}
        </select>
        <button className="nt-btn" onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="flex gap-2">
        {['switch', 'minimize', 'maximize', 'left', 'right', 'center'].map((action) => (
          <button
            className="nt-btn capitalize"
            disabled={!selected}
            key={action}
            onClick={() => apply(action)}
          >
            {action}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        {Object.entries(bounds).map(([name, value]) => (
          <label key={name} className="capitalize">
            {name}
            <input
              type="number"
              className="nt-input block w-24"
              value={value}
              onChange={(e) => setBounds({ ...bounds, [name]: Number(e.target.value) })}
            />
          </label>
        ))}
        <button className="nt-btn" disabled={!selected} onClick={() => apply('resize')}>
          Move & resize
        </button>
      </div>
      <div className="flex gap-2">
        <select className="nt-input" aria-label="Snap monitor" value={monitor} onChange={e=>setMonitor(+e.target.value)}>
          <option value={-1}>Current screen</option>
          {monitors.map((m,i)=><option key={m} value={i}>{m}</option>)}
        </select>
        {['capture','restore'].map(command=><button key={command} className="nt-btn capitalize"
          onClick={async()=>setMessage(command+' · '+await window.notch.layout(command).catch(()=>0)+' windows')}>{command} layout</button>)}
      </div>
      <span role="status">{message}</span>
    </div>
  );
}
