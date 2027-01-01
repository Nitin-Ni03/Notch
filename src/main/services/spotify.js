const http = require('node:http')
const {randomBytes,createHash} = require('node:crypto')
const redirect_uri='http://127.0.0.1:43871/callback'
const key='spotify_session'
const nonce=()=>randomBytes(32).toString('base64url')
const scope='user-read-playback-state user-modify-playback-state user-read-recently-played playlist-read-private user-library-modify'

function authorize(client_id,shell){
  const state=nonce(), code_verifier=nonce()
  const code_challenge=createHash('sha256').update(code_verifier).digest('base64url')
  const params=new URLSearchParams({client_id,state,redirect_uri,scope,response_type:'code',code_challenge,code_challenge_method:'S256'})
  return new Promise((resolve,reject)=>{
    function finish(error,code){
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
      if(error) reject(Error('Spotify authorization cancelled, timed out or port busy.'))
      else resolve({client_id,code_verifier,redirect_uri,code,grant_type:'authorization_code'})
    }
    const server=http.createServer((req,res)=>{
      let url
      try{url=new URL(req.url,redirect_uri)}catch{return res.writeHead(400).end()}
      if(req.headers.host!=='127.0.0.1:43871'||url.pathname!=='/callback'||url.searchParams.get('state')!==state)
        return res.writeHead(400).end()
      const code=url.searchParams.get('code')
      res.end('Return to WinNotch. You can close this tab.',()=>finish(!code,code))
    })
    const timer=setTimeout(()=>finish(true),120000)
    server.once('error',finish)
    server.listen(43871,'127.0.0.1',()=>shell.openExternal('https://accounts.spotify.com/authorize?'+params).catch(finish))
  })
}

async function request(url,options){
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)})
  if(!response.ok) throw Error(({
    400:'Check your client ID and redirect URI or reconnect.',
    401:'Session expired. Disconnect and reconnect.',
    403:'Access restricted. Check Spotify Premium, app access and device permissions.',
    404:'Start playback on an available Spotify device.',
    429:'Rate limit reached. Try later.'
  })[response.status]||'Spotify unavailable ('+response.status+')')
  return response.status===204||options.method==='PUT'?null:response.json()
}

module.exports=function spotify(vault,shell){
  let busy=false
  return async(action,value)=>{
    if(busy)return {error:'Finish the pending Spotify request first.'}
    busy=true
    try{
      let session=JSON.parse(vault.getSecret(key)||'null')
      if(action==='status')return {connected:!!session}
      if(action==='disconnect'){
        if(!vault.deleteSecret(key).ok)throw Error('Unable to clear saved connection.')
        return {connected:false}
      }
      if(action==='connect'||!session){
        if(action!=='connect'||typeof value!=='string'||!/^([a-f0-9]{32})$/i.test(value))throw Error('Enter a Spotify app client ID.')
        if(!vault.isEncryptionAvailable())throw Error('Windows encrypted storage unavailable.')
        session={client_id:value}
      }
      if(!session.expires||session.expires<Date.now()+30000){
        const params=action==='connect'?await authorize(value,shell):{
          client_id:session.client_id,grant_type:'refresh_token',refresh_token:session.refresh_token
        }
        const tokens=await request('https://accounts.spotify.com/api/token',{method:'POST',body:new URLSearchParams(params)})
        session={...session,...tokens,expires:Date.now()+tokens.expires_in*1000}
        if(!vault.setSecret(key,JSON.stringify(session)).ok)throw Error('Could not save encrypted session.')
      }
      if(action==='connect')return {connected:true}
      const api=(path,method='GET',body)=>request('https://api.spotify.com/v1/me/'+path,{
        method,headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)
      })
      const put=(path,body)=>api(path,'PUT',body)
      if(action==='devices')return {rows:(await api('player/devices')).devices.filter(d=>d.id&&!d.is_restricted).map(d=>({name:d.name,id:d.id}))}
      if(action==='recent')return {rows:(await api('player/recently-played?limit=20')).items.map(({track})=>({name:track.name+' / '+track.artists.map(a=>a.name).join(', '),id:track.uri}))}
      if(action==='playlists')return {rows:(await api('playlists?limit=30')).items.filter(Boolean).map(p=>({name:p.name,id:p.uri}))}
      if(action==='device'&&typeof value==='string'&&value.length<=128)await put('player',{device_ids:[value]})
      else if(action==='play'&&typeof value==='string'&&/^spotify:(track|playlist):[a-zA-Z0-9]{22}$/.test(value))
        await put('player/play',value.startsWith('spotify:track:')?{uris:[value]}:{context_uri:value})
      else if(action==='volume'&&Number.isInteger(value)&&value>=0&&value<=100)await put('player/volume?volume_percent='+value)
      else if(['save','shuffle','repeat','current'].includes(action)){
        const player=await api('player')
        if(!player)throw Error('Start Spotify playback first.')
        if(action==='current')return {name:player.item?.name,volume:player.device?.volume_percent,shuffle:player.shuffle_state,repeat:player.repeat_state}
        if(action==='save'){
          if(player.item?.type!=='track')throw Error('Play a track to save it.')
          await put('library?uris='+encodeURIComponent(player.item.uri))
        }
        if(action==='shuffle')await put('player/shuffle?state='+!player.shuffle_state)
        if(action==='repeat')await put('player/repeat?state='+({off:'context',context:'track',track:'off'}[player.repeat_state]||'off'))
      }else throw Error('Unsupported Spotify action.')
      return {ok:true}
    }catch(error){return {error:error.message}}
    finally{busy=false}
  }
}
