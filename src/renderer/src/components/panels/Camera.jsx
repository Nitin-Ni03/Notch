import React,{useRef,useState,useEffect} from 'react'
export default function Camera({close}){
  const video=useRef(null)
  const [status,set]=useState('Waiting for camera permission')
  useEffect(()=>{
    let disposed=false,stream
    function stop(){
      disposed=true
      stream?.getTracks().forEach(track=>track.stop())
    }
    async function start(){
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{width:640,height:360},audio:false})
        if(disposed)return stop()
        video.current.srcObject=stream
        stream.getVideoTracks()[0].onended=()=>set('Camera disconnected')
        set('Camera on / Microphone off')
      }catch{if(!disposed)set('Camera unavailable or permission declined')}
    }
    const timer=setTimeout(start,0)
    const hidden=()=>{if(document.hidden){stop();close()}}
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('pagehide',stop)
    return ()=>{clearTimeout(timer);stop();document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',stop)}
  },[])
  return <section className="h-full flex flex-col items-center gap-2">
    <div className="flex items-center gap-4 text-xs"><span role="status">{status}</span>
      <button className="nt-btn" onClick={close}>Close preview</button></div>
    <video className="min-h-0 rounded-2xl" ref={video} autoPlay muted playsInline/>
  </section>
}
