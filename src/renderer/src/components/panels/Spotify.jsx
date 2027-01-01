import React,{useEffect,useState} from 'react'

export default function Spotify({back}){
  const [connected,connect]=useState(false)
  const [client,setClient]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,show]=useState('')
  const [list,setList]=useState({})
  const [current,setCurrent]=useState({})
  async function run(action,value){
    setBusy(true)
    show(action==='connect'?'Finish signing in through your browser...':'')
    try{
      const data=await window.notch.spotify(action,value)
      if(data.error)return show(data.error)
      if(data.connected!=null){
        connect(data.connected)
        setList({})
        setCurrent({})
        if(data.connected)return await run('current')
      }
      if(action==='current')setCurrent(data)
      if(data.rows){
        setList({action,rows:data.rows})
        if(!data.rows.length)show('No items available.')
      }
      if(data.ok){
        if(action==='save') show('Saved to your library.')
        else await run('current')
      }
    }catch{show('Unable to reach Spotify.')}
    finally{setBusy(false)}
  }
  useEffect(()=>{run('status')},[])
  return <section className="nt-card h-full overflow-y-auto space-y-2">
    <div className="flex gap-3 items-center"><button className="nt-btn" onClick={back}>Windows player</button>
      <strong>Spotify Connect</strong>
      {connected&&<button className="nt-btn ml-auto" disabled={busy} onClick={()=>run('disconnect')}>Disconnect</button>}
    </div>
    <div role="status">{message}</div>
    {!connected?<div className="space-y-3">
      <p>Register this redirect URI in your Spotify app. Player controls require Premium and an active device.</p>
      <code className="select-text">http://127.0.0.1:43871/callback</code>
      <div><input className="nt-input w-72" placeholder="Client ID" aria-label="Spotify client ID" value={client} onChange={e=>setClient(e.target.value.trim())}/>
      <button disabled={busy} className="nt-btn" onClick={()=>run('connect',client)}>Sign in</button></div>
    </div>:<fieldset disabled={busy} className="space-y-2">
      <div className="flex gap-2 items-center">
        <strong className="truncate flex-1">{current.name||'Spotify'}</strong>
        {current.volume!=null&&<label>Volume <input type="range" key={current.volume} defaultValue={current.volume} onPointerUp={e=>run('volume',+e.target.value)} onKeyUp={e=>{if(+e.target.value!==current.volume)run('volume',+e.target.value)}}/></label>}
      </div>
      <div className="flex flex-wrap gap-1">
        {Object.entries({current:'Refresh',devices:'Devices',recent:'Recent',playlists:'Playlists',shuffle:current.shuffle?'Shuffle on':'Shuffle',repeat:'Repeat '+(current.repeat||''),save:'Save track'}).map(([action,label])=>
          <button key={action} className="nt-btn" onClick={()=>run(action)}>{label}</button>)}
      </div>
      {list.rows?.map((row,i)=><button key={i} className="nt-btn block w-full truncate text-left" onClick={()=>run(list.action==='devices'?'device':'play',row.id)}>
        {list.action==='devices'?'Transfer to ':'Play '}{row.name}</button>)}
    </fieldset>}
  </section>
}
