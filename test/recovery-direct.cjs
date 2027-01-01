// Run inside Electron without the Playwright debugger attached.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
const os=require('node:os')
const dir=app.getPath('userData')
assert.equal(path.dirname(dir),path.normalize(os.tmpdir()))
assert.ok(path.basename(dir).startsWith('notch-qa-'))
const restart=process.argv.includes('--check-restart')
const limit=setTimeout(()=>{console.error('Recovery timed out');app.exit(1)},10000)
let crashed=false
app.on('browser-window-created',(_,window)=>{
  const wc=window.webContents
  wc.on('render-process-gone',()=>{crashed=true;console.log('Renderer exit detected')})
  wc.on('did-finish-load',async()=>{
    try{
      const notes=await wc.executeJavaScript('window.notch.getInitialState().then(s=>s.store.notes)')
      if(crashed||restart){
        assert.equal(notes,'recovery sample')
        clearTimeout(limit)
        console.log(restart?'Quit and restart passed':'Renderer recovery passed')
        app.exit(0)
      }else{
        await wc.executeJavaScript("window.notch.saveNotes('recovery sample')")
        setTimeout(()=>{
          console.log('Testing renderer exit',wc.getOSProcessId())
          wc.forcefullyCrashRenderer()
          setTimeout(()=>console.log('Crash status',wc.isCrashed(),wc.getOSProcessId(),wc.isLoading()),3000)
        },1500)
      }
    }catch(error){console.error(error);app.exit(1)}
  })
})
require('../src/main')
