const test=require('node:test')
const assert=require('node:assert/strict')
const {validateSettingsPatch}=require('../src/services/ipcValidator')
const {ActivityService}=require('../src/main/services/activityService')
const {StoreService}=require('../src/storage/store')
const spotify=require('../src/main/services/spotify')

test('theme files cannot alter permissions, providers or meetings',async()=>{
  const {preset,palettes}=await import('../src/renderer/src/studio.js')
  for(const palette of Object.keys(palettes)){
    const patch=preset({palette,accentHex:'#abcd12',edge:1000,aiVoice:true,agenda:[],launchAtStartup:true})
    assert.deepEqual(validateSettingsPatch(patch),{palette,accentHex:'#abcd12',edge:3})
  }
  assert.throws(()=>preset({palette:'unknown'}))
})
test('tile order is a permutation and local meetings are bounded',()=>{
  const tiles=['airplane','wifi','bluetooth','nightLight','dnd'].map(key=>({key,size:2}))
  assert.deepEqual(validateSettingsPatch({tiles}).tiles,tiles)
  assert.equal(validateSettingsPatch({tiles:tiles.fill(tiles[0])})?.tiles,undefined)
  assert.deepEqual(validateSettingsPatch({agenda:[null,{at:42,title:' Work '},{at:-1}]}).agenda,[{at:42,title:'Work'}])
})
test('load alerts have hysteresis and meeting cards expire',()=>{
  const items=new Map()
  const settings={agenda:[{at:Date.now()+1000,title:'Check in'}]}
  const activity=Object.create(ActivityService.prototype)
  activity.storeService={getSettings:()=>settings}
  activity.manager={upsert:item=>items.set(item.id,item),remove:id=>items.delete(id)}
  activity._syncJobs({gpu:95,ramPct:99})
  assert.equal(items.size,3)
  settings.agenda=[]
  activity._syncJobs({gpu:90,ramPct:70})
  assert.deepEqual([...items.keys()],['load:gpu'])
  activity._syncJobs({gpu:42})
  assert.equal(items.size,0)
})
test('Spotify refresh stays in main process and only known commands are sent',async t=>{
  let session={client_id:'client',refresh_token:'refresh'}
  const vault={getSecret:()=>JSON.stringify(session),setSecret:(_,v)=>{session=JSON.parse(v);return {ok:true}}}
  const urls=[]
  t.mock.method(global,'fetch',async(url,options)=>{
    urls.push(url)
    if(url.includes('token'))return Response.json({access_token:'private',expires_in:300})
    assert.equal(options.headers.Authorization,'Bearer private')
    if(url.endsWith('/player'))return Response.json({shuffle_state:true,item:{type:'track',uri:'spotify:track:123'}})
    return new Response(null,{status:204})
  })
  const run=spotify(vault,{})
  assert.deepEqual(await run('shuffle'),{ok:true})
  assert.match(urls.at(-1),/shuffle.state=false/)
  assert.deepEqual(await run('save'),{ok:true})
  assert.match(urls.at(-1),/library.uris=spotify%3Atrack%3A123/)
  assert.ok((await run('play','https://example.com')).error)
  assert.equal(urls.length,5)
  assert.deepEqual(await run('status'),{connected:true})
})
test('Windows vault protects persisted clipboard and restores it after restart',t=>{
  const fs=require('node:fs'),path=require('node:path')
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'studio-test-'))
  const filePath=path.join(dir,'profile.json')
  const vault={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}
  const first=new StoreService({filePath})
  first.protectClipboard(vault)
  first.setClipboard([{text:'sample-private'}])
  assert.ok(first.saveSync())
  assert.ok(!fs.readFileSync(filePath,'utf8').includes('sample-private'))
  const next=new StoreService({filePath})
  next.protectClipboard(vault)
  assert.deepEqual(next.getAll().clipboard,[{text:'sample-private'}])
  fs.unlinkSync(filePath)
  fs.rmdirSync(dir)
})
