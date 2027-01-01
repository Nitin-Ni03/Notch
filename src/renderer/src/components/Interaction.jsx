import React from 'react';
import {defaults} from '../gestures.mjs';
import {useNotchStore as store} from '../store/useNotchStore';

function start(){
  const session=new AbortController();
  const stopCamera=(message='')=>{
    session.abort();
    store.setState({camera:null,cameraError:message});
  };
  store.setState({camera:'Starting camera',stopCamera,cameraError:''});
  import('../camera').then(m=>m.capture(session.signal)).catch(()=>{
    if(!session.signal.aborted) stopCamera('Camera unavailable. Check permission and local vision files.');
  });
}

export function Indicator(){
  const camera=store(s=>s.camera);
  return camera && <button className="absolute top-1 right-4 z-50 rounded-full px-2 py-1 bg-red-800 text-white text-xs" onClick={()=>store.getState().stopCamera()}>{camera} · Stop</button>;
}

export default function Interaction(){
  const settings=store(s=>s.settings), save=store(s=>s.updateSettings);
  const camera=store(s=>s.camera), error=store(s=>s.cameraError);
  return <>
    <label><input type="checkbox" checked={settings.contextHints!==false} onChange={e=>save({contextHints:e.target.checked})}/> Context suggestions</label>
    <details className="nt-card shrink-0">
      <summary className="cursor-pointer">Hand controls · {camera||'Off'}</summary>
      <p className="my-2">One hand, processed locally. Hold a pose briefly, then release. Swipe as seen in a mirror.</p>
      <button className="nt-btn" onClick={()=>camera?store.getState().stopCamera():start()}>{camera?'Stop camera':'Start camera'}</button>
      <span role="status">{error}</span>
      {Object.keys(defaults).map((key,i)=><label key={key} className="flex justify-between items-center mt-1">
        {['Open palm','Closed fist','Swipe left','Swipe right','Thumb up','Thumb down','Pinch','Two fingers','Vertical movement'][i]}
        <select className="nt-input" value={settings.gestures?.[key]??defaults[key]} onChange={e=>save({gestures:{...settings.gestures,[key]:e.target.value}})}>
          {[...new Set([...Object.values(defaults),'launcher'])].map(v=><option key={v}>{v}</option>)}
        </select></label>)}
    </details>
    {[['pillExtra','Extra pill width',0,100,10,0],['sensitivity','Gesture sensitivity',0,100,5,50],['cooldown','Cooldown (ms)',500,4000,100,1200]].map(([key,label,min,max,step,initial])=>
      <label key={key} className="flex justify-between">{label} {settings[key]??initial}
        <input type="range" min={min} max={max} step={step} value={settings[key]??initial} onChange={e=>save({[key]:+e.target.value})}/></label>)}
  </>;
}
