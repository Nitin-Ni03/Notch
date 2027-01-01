
export const palettes = {
  Obsidian: ['18,19,22','#b9d7ff',96],
  Frost: ['222,238,250','#075a85',83,true],
  Aurora: ['14,26,32','#86e8c6',94],
  Midnight: ['0,0,0','#dedcff',100],
  Platinum: ['216,219,224','#374764',97,true],
  Paper: ['252,250,245','#804024',100,true],
  Sakura: ['255,234,241','#933461',95,true],
  Adaptive: ['22,24,28',null,88]
}
export const ranges = {
  edge:[0,3,1], shadow:[0,80,38], glow:[0,40,0], spacing:[4,12,8],
  stroke:[1,3,2], typeSize:[11,14,12], pillExtra:[0,100,0], extraHeight:[0,12,0],
  springPower:[60,140,100], bounce:[0,35,14], expression:[0,100,60]
}
export function preset(input) {
  if (input?.palette!=='System'&&!Object.hasOwn(palettes,input?.palette)) throw Error('Unknown palette')
  const out={palette:input.palette}
  for(const [key,[min,max]] of Object.entries({...ranges,opacity:[50,100],blurIntensity:[0,36],borderRadius:[12,32]})){
    if(Number.isInteger(input[key])) out[key]=Math.min(max,Math.max(min,input[key]))
  }
  if(/^#[0-9a-f]{6}$/i.test(input.accentHex)) out.accentHex=input.accentHex
  else out.accentHex=null
  for(const [key,values] of Object.entries({accent:['blue','rose','emerald','violet','cyan','amber'],themeMode:['dark','light','auto'],animSpeed:['off','snappy','smooth','bouncy'],mascotStyle:['round','classic','cyber'],accessory:['auto','headphones','none'],transitionStyle:['spring','glide']})){
    if(values.includes(input[key])) out[key]=input[key]
  }
  return out
}
