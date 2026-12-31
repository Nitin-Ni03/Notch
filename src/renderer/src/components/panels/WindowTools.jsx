import React, { useEffect, useState } from 'react';

export default function WindowTools() {
  const [windows, setWindows] = useState([]);
  const [selected, select] = useState('');
  const [message, setMessage] = useState('');
  const [bounds, setBounds] = useState({ x: 40, y: 40, width: 960, height: 700 });

  async function refresh() {
    const list = (await window.notch?.listWindows()) || [];
    setWindows(list);
    select((list.find((w) => w.active) || list[0])?.id || '');
    setMessage(list.length ? '' : 'No accessible Windows applications');
  }
  useEffect(() => {
    refresh();
  }, []);

  async function apply(action) {
    const result = await window.notch.windowAction({ id: selected, action, ...bounds });
    setMessage(result.ok ? 'Window request sent' : result.error);
  }

  return (
    <div className="nt-card flex flex-col gap-3">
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
      <span role="status">{message}</span>
    </div>
  );
}
