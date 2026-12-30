// Local vector overlay. Keep full-resolution source files outside the skill.
const fs = require('node:fs');
const path = require('node:path');
const teal = '#00A6A6'; // HausIn logo accent
const icons = {
  bed: ['M-37 24V5Q-37 0 -32 0H32Q37 0 37 5V24M-37 14H37M-31 0V-16Q-31 -22 -25 -22H25Q31 -22 31 -16V0','M-23 -2V-9H-5V-2M5 -2V-9H23V-2'],
  location: ['M0 29Q-22 3 -22 -7A22 22 0 1 1 22 -7Q22 3 0 29Z','M-10 -7a10 10 0 1 0 20 0a10 10 0 1 0 -20 0'],
  beach: ['M-31 -3Q-23 -33 5 -26Q30 -21 31 6Q17 -3 9 3Q0 -6 -10 0Q-21 -9 -31 -3ZM-10 0Q-7 -19 5 -26Q14 -12 9 3M0 -2L-5 19M5 -26L6 -30','M-36 23q9 -6 18 0t18 0t18 0t18 0'],
  pool: ['M-16 7V-20q0 -13 12 -6M16 7V-20q0 -13 12 -6M-16 -11H16M-16 1H16','M-36 14q9 6 18 0t18 0t18 0t18 0M-36 25q9 6 18 0t18 0t18 0t18 0'],
  wifi: ['M-34 -8Q0 -38 34 -8M-23 3Q0 -18 23 3M-12 14Q0 2 12 14','M-2 24h4'],
  parking: ['M-26 -26H26V26H-26Z','M-7 15V-15H3A9 9 0 0 1 3 3H-7'],
  gym: ['M-36 0H36M-31 -11V11M31 -11V11','M-22 -20V20M22 -20V20'],
  kitchen: ['M-30 -8H30V16Q30 23 23 23H-23Q-30 23 -30 16ZM-36 -8H36M-36 1H-30M30 1H36','M-23 -17H23M-6 -18V-25H6V-18'],
  workspace: ['M-34 12H34M-28 12V27M28 12V27M-22 4V-21H22V4Z','M-24 4H24'],
  balcony: ['M-33 0H33M-30 0V24H30V0M-15 0V24M0 0V24M15 0V24','M-18 -9V-25H18V-9M0 -25V-9'],
};
function overlay(plan) {
  const items=plan.cover?.icons;
  if(plan.cover?.approved!==true || !Number.isSafeInteger(plan.unitId) || plan.unitId<1 ||
    !Array.isArray(items) || items.length!==4 || new Set(items.map(i=>i.icon)).size!==4)
    throw Error('Approve four different icons and labels for this unit first.');
  const asset='hausin-dashboard-horizontal.svg';
  const local=path.join(__dirname,asset);
  const logo=fs.readFileSync(fs.existsSync(local)?local:path.resolve(__dirname,'../../../frontend/public/branding/hausin',asset),'utf8')
    .split('<!-- Tagline -->')[0].split('<defs>')[1].replaceAll('#003B43','#FFFFFF').replaceAll('#00A6A6',teal).replace('y="12"','y="22"');
  const rows=items.map(({icon,label},i)=>{
    if(!Object.hasOwn(icons,icon)||typeof label!=='string'||!label.trim()||label.length>19||/[<>\x00-\x1f]/.test(label))throw Error('Check cover icon or short label');
    const [line,accent]=icons[icon];
    return `<g transform="translate(138 ${281+i*182})"><g fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path stroke="white" d="${line}"/><path stroke="white" stroke-opacity=".75" stroke-width="6" d="${accent}"/><path stroke="${teal}" d="${accent}"/></g>
    <text y="57" fill="white" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="${Math.min(23,350/label.length)}">${label.replaceAll('&','&amp;')}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1536 1024" preserveAspectRatio="none" width="1536" height="1024">
  <defs><linearGradient id="fade"><stop stop-color="#003B43" stop-opacity=".73"/><stop offset=".5" stop-color="#003B43" stop-opacity=".52"/><stop offset="1" stop-color="#003B43" stop-opacity="0"/></linearGradient></defs>
  <rect width="354" height="1024" fill="url(#fade)"/>
  <svg x="51" y="74" width="329" height="86" viewBox="0 0 385 100"><defs>${logo}</svg>
  ${rows.join('')}</svg>`;
}
async function render(input,plan,output){
  const os=require('node:os');
  const runtime=path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp');
  const sharp=require(fs.existsSync(runtime)?runtime:'sharp');
  const photo=sharp(input,{limitInputPixels:32000000}).rotate();
  const meta=await photo.metadata();
  const {width,height}=meta.autoOrient||meta;
  if(width<=height || !output.endsWith('.png'))throw Error('Use a landscape original and a fresh .png output.');
  const layer=overlay(plan).replace('width="1536" height="1024"',`width="${width}" height="${height}"`)
    .replace('viewBox="0 0 1536 1024" preserveAspectRatio="none"',`viewBox="0 0 ${1024*width/height} 1024" preserveAspectRatio="none"`);
  const png=await photo.composite([{input:Buffer.from(layer)}]).png().toBuffer();
  fs.writeFileSync(output,png,{flag:'wx',mode:0o600});
}
module.exports={overlay,render};
if(require.main===module){
  const [file,source,out]=process.argv.slice(2);
  const plan=JSON.parse(fs.readFileSync(file,'utf8'));
  if(source==='--svg')process.stdout.write(overlay(plan));
  else if(source==='--layer'){
    const runtime=path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp');
    const sharp=require(fs.existsSync(runtime)?runtime:'sharp');
    sharp(Buffer.from(overlay(plan))).extract({left:0,top:0,width:384,height:1024}).png().toBuffer()
      .then(bytes=>process.stdout.write(bytes)).catch(e=>{console.error(e.message);process.exitCode=1});
  }
  else render(source,plan,out).catch(e=>{console.error(e.message);process.exitCode=1});
}
