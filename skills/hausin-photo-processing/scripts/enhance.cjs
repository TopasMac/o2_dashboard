// Local photographic corrections only. No geometry changes or invented detail.
const fs = require('node:fs');
const path = require('node:path');
const runtime = path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp');
const sharp = require(fs.existsSync(runtime) ? runtime : 'sharp');
const clip = (x, lo, hi) => Math.max(lo, Math.min(x, hi));

async function processPhoto(input) {
  const photo = sharp(input, {limitInputPixels:32000000}).rotate();
  const {format} = await photo.metadata();
  const sample = await photo.clone().resize(512,512,{fit:'inside',withoutEnlargement:true}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  let sum=0, squares=0, shadows=0, highlights=0, chroma=0, neutrals=0;
  const cast=[0,0,0], count=sample.length/3;
  for(let i=0;i<sample.length;i+=3){
    const r=sample[i],g=sample[i+1],b=sample[i+2];
    const y=.2126*r+.7152*g+.0722*b;
    const spread=Math.max(r,g,b)-Math.min(r,g,b);
    sum+=y; squares+=y*y; chroma+=spread;
    if(y<85) shadows++;
    if(y>210) highlights++;
    // Estimate color cast only from unclipped, near-neutral surfaces.
    if(y>105 && y<235 && spread<24){
      neutrals++;
      for(let c=0;c<3;c++) cast[c]+=sample[i+c]-y;
    }
  }
  const mean=sum/count, deviation=Math.sqrt(Math.max(0,squares/count-mean*mean));
  if(mean<38 || mean>232 || deviation<8) return input;
  const balance=cast.map(v=>neutrals>count*.07 ? clip(-.42*v/neutrals,-4,4) : 0);
  const exposure=clip((157-mean)*.115,-4,10);
  const lift=clip(shadows/count*29,0,10), rolloff=clip(highlights/count*13,0,6);
  const contrast=clip((66-deviation)*.0025,0,.085);
  const vibrance=clip((65-chroma/count)*.0012,0,.06);
  if(Math.max(Math.abs(exposure),lift,rolloff,...balance.map(Math.abs),contrast*50,vibrance*40)<1.3) return input;
  const {data,info}=await photo.removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  // Smooth luminance curve tapers to zero correction at black and white.
  const curve=Array.from({length:256},(_,y)=>{
    const t=y/255;
    return 4*t*(1-t)*(exposure+lift*(1-t)**3-rolloff*t**3+contrast*(y-128));
  });
  for(let i=0;i<data.length;i+=3){
    const r=data[i],g=data[i+1],b=data[i+2];
    const y=Math.round(.2126*r+.7152*g+.0722*b);
    const sat=vibrance*Math.max(0,1-(Math.max(r,g,b)-Math.min(r,g,b))/135);
    for(let c=0;c<3;c++){
      const v=data[i+c], edge=Math.min(1,v/32,(255-v)/32);
      data[i+c]=clip(Math.round(v+edge*(curve[y]+balance[c]+sat*(v-y))),0,255);
    }
  }
  let result=sharp(data,{raw:{width:info.width,height:info.height,channels:3}});
  if(Math.min(info.width,info.height)>=360)
    result=result.sharpen({sigma:.75,m1:0,m2:.55,x1:3,y2:3,y3:3});
  if(format==='jpeg') result=result.jpeg({quality:96,chromaSubsampling:'4:4:4'});
  if(format==='webp') result=result.webp({quality:96});
  if(format==='png') result=result.png();
  return result.toBuffer();
}
processPhoto(fs.readFileSync(0)).then(buf=>process.stdout.write(buf)).catch(e=>{console.error(e.message);process.exitCode=1});
