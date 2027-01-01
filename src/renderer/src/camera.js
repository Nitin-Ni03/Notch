import { HandLandmarker } from '@mediapipe/tasks-vision';
import { defaults, detector } from './gestures.mjs';
import {useNotchStore as store} from './store/useNotchStore';

export async function capture(signal) {
  const base = new URL('./vision/',location.href).href;
  const video=document.createElement('video');
  const detect=detector();
  let model,stream,timer,wasm;
  function close(){
    clearInterval(timer);
    if(wasm) URL.revokeObjectURL(wasm);
    stream?.getTracks().forEach(t=>t.stop());
    video.srcObject=null;
    model?.close();
    model=null;
  }
  signal.addEventListener('abort',close,{once:true});
  try {
    signal.throwIfAborted();
    stream=await navigator.mediaDevices.getUserMedia({video:{width:480,height:360,frameRate:{ideal:12,max:15}},audio:false});
    signal.throwIfAborted();
    store.setState({camera:'Camera on'});
    stream.getVideoTracks()[0].onended=()=>store.getState().stopCamera();
    video.muted=true;
    video.srcObject=stream;
    await video.play();
    const binary=await fetch(base+'vision_wasm_internal.wasm',{signal});
    wasm=URL.createObjectURL(new Blob([await binary.arrayBuffer()],{type:'application/wasm'}));
    signal.throwIfAborted();
    model=await HandLandmarker.createFromOptions({
      wasmLoaderPath:base+'vision_wasm_internal.js',wasmBinaryPath:wasm
    },{baseOptions:{modelAssetPath:base+'hand_landmarker.task'}, runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:.75,minTrackingConfidence:.7});
    signal.throwIfAborted();
    let frame=-1;
    store.setState({camera:'Tracking'});
    timer=setInterval(()=>{
      if(video.readyState<2 || frame===video.currentTime) return;
      frame=video.currentTime;
      try {
        const time=performance.now(), s=store.getState();
        const gesture=detect(model.detectForVideo(video,time).landmarks[0],time,s.settings);
        if(!gesture) return;
        const action=s.settings.gestures?.[gesture]??defaults[gesture];
        if(['controls','media','launcher'].includes(action)) s.expandIsland(action);
        if(['prev','next','toggle'].includes(action)) s.mediaAction(action).catch(()=>{});
        if(['louder','quieter'].includes(action)&&s.bridge.audio.available) s.setVolume(s.bridge.audio.volume+(action==='louder'?5:-5));
      } catch {store.getState().stopCamera('Tracking failed');}
    },100);
  } catch(error) {
    close();
    if(!signal.aborted) throw error;
  }
}
