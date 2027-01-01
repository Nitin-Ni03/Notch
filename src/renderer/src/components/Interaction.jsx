import React from 'react'
import {useNotchStore} from '../store/useNotchStore'

const names={wifi:'Wi-Fi',bluetooth:'Bluetooth',airplane:'Airplane',dnd:'Focus',nightLight:'Night Light'}
export default function Interaction(){
  const settings=useNotchStore(s=>s.settings), save=useNotchStore(s=>s.updateSettings)
  const tiles=settings.tiles||Object.keys(names).map(key=>({key,size:1}))
  function move(i,d){
    const next=[...tiles]
    next.splice(i+d,0,...next.splice(i,1))
    save({tiles:next})
  }
  return <div className="text-xs space-y-3 pb-2">
    <details>
      <summary className="cursor-pointer">Customize quick settings</summary>
      {tiles.map(({key,size},i)=><div className="flex gap-2 items-center mt-1" key={key}>
        <span className="flex-1">{names[key]}</span>
        <select className="nt-input" aria-label={names[key]+' width'} value={size}
          onChange={e=>save({tiles:tiles.map(t=>t.key===key?{key,size:+e.target.value}:t)})}>
          <option value="0">Hidden</option><option value="1">Normal</option><option value="2">Wide</option>
        </select>
        <button className="nt-btn" aria-label={'Move '+names[key]+' up'} disabled={!i} onClick={()=>move(i,-1)}>Up</button>
        <button className="nt-btn" aria-label={'Move '+names[key]+' down'} disabled={i===tiles.length-1} onClick={()=>move(i,1)}>Down</button>
      </div>)}
    </details>
    <label className="flex justify-between items-center">Double-click the pill
      <select className="nt-input" value={settings.doubleTap||'off'} onChange={e=>save({doubleTap:e.target.value})}>
        {['off','media','launcher','tasks','timer','settings','ai'].map(id=><option key={id}>{id}</option>)}
      </select>
    </label>
    <label className="block"><input type="checkbox" checked={settings.hideFullscreen!==false} onChange={e=>save({hideFullscreen:e.target.checked})}/> Hide during fullscreen playback and games</label>
    <label className="block"><input type="checkbox" checked={settings.contextHints!==false} onChange={e=>save({contextHints:e.target.checked})}/> Context suggestions</label>
  </div>
}
