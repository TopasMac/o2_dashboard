import {sampleShift} from './stayAvailability';

const page=document.querySelector<HTMLElement>('.stay-detail')!;
const en=document.documentElement.lang==='en';
const t=(es:string,english:string)=>en?english:es;
const params=new URLSearchParams(location.search);
for(const link of document.querySelectorAll<HTMLAnchorElement>('.return,a.lang')) link.search=location.search;

const gallery=page.querySelector('guest-gallery')!;
const favorite=gallery.querySelector<HTMLButtonElement>('.save')!;
const bookmarks=page.querySelectorAll<HTMLButtonElement>('.bookmark');
const sync=()=>{for(const bookmark of bookmarks) bookmark.ariaPressed=favorite.ariaPressed};
gallery.addEventListener('favorite-change',sync);
customElements.whenDefined('guest-gallery').then(sync);
for(const bookmark of bookmarks) bookmark.onclick=()=>favorite.click();

const bar=page.querySelector<HTMLElement>('.stay-bar')!;
const hero=page.querySelector<HTMLElement>('.hero-gallery')!;
const sections=Array.from(bar.querySelectorAll<HTMLAnchorElement>('.sections a'),link=>({
  link, target:page.querySelector<HTMLElement>(link.hash)!
}));
function updateBar(){
  const offset=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||96;
  bar.hidden=hero.getBoundingClientRect().bottom>offset;
  if(bar.hidden) return;
  const current=sections.filter(({target})=>target.getBoundingClientRect().top<=offset+2).pop() ?? sections[0];
  for(const section of sections) section.link.ariaCurrent=section===current?'location':null;
}
window.addEventListener('scroll',updateBar,{passive:true});
window.addEventListener('resize',updateBar);
new ResizeObserver(updateBar).observe(page);
updateBar();

const map=page.querySelector<HTMLElement>('.area-map')!;
const observer=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting)) return;
  observer.disconnect();
  import('./stayMap').then(({setupLocation})=>setupLocation(map,en));
},{rootMargin:'350px'});
observer.observe(map);

const plan=page.querySelector<HTMLElement>('#plan')!;
const mobile=page.querySelector<HTMLAnchorElement>('.mobile-plan')!;
const calendar=page.querySelector<HTMLElement>('#availability')!;
const visibility=new IntersectionObserver(entries=>{
  for(const entry of entries) entry.target.classList.toggle('on-screen',entry.isIntersecting);
  mobile.hidden=plan.classList.contains('on-screen') || calendar.classList.contains('on-screen');
});
visibility.observe(plan);
visibility.observe(calendar);

const capacity=Number(page.dataset.capacity);
const index=Number(page.dataset.index);
const [minus,plus]=plan.querySelectorAll<HTMLButtonElement>('.party button');
const response=plan.querySelector<HTMLElement>('.response')!;
let guests=Math.min(capacity,Math.max(1,Math.floor(Number(params.get('count')))||1));
function updateGuests(delta:number) {
  guests=Math.max(1,Math.min(guests+delta,capacity));
  plan.querySelector('output')!.value=String(guests);
  minus.disabled=guests===1;
  plus.disabled=guests===capacity;
}
minus.onclick=()=>{updateGuests(-1);render()};
plus.onclick=()=>{updateGuests(1);render()};
updateGuests(0);

const day=86400000;
const now=new Date();
const today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
const offset=(key:string)=>(Date.parse(params.get(key) || '')-today)/day;
const nights=offset('departure')-offset('arrival');
const shift=sampleShift(index,offset('arrival'),nights,Number(params.get('flexibility')));
let start=shift===undefined?-1:offset('arrival')+shift;
let end=start<0?-1:start+nights;
if (params.has('arrival') && params.has('departure') && start<0) {
  response.textContent=t('Selecciona otras fechas para este alojamiento.','Choose different dates for this home.');
}
let choosingEnd=false;
const date=(n:number)=>new Date(today+n*day);
const format=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(en?'en-US':'es-MX',{...options,timeZone:'UTC'}).format;
const monthTitle=format({year:'numeric',month:'long'});
const weekday=format({weekday:'short'});
const short=format({day:'numeric',month:'short',year:'numeric'});
const monthOf=(n:number)=>date(n).getUTCFullYear()*12+date(n).getUTCMonth();
let month=monthOf(Math.max(0,start));
const picker=page.querySelector<HTMLDialogElement>('.date-picker')!;
const [pickStart,pickEnd]=picker.querySelectorAll<HTMLButtonElement>('.dates button');
const pickerClear=picker.querySelector<HTMLButtonElement>('.clear-dates')!;
const [back,forward]=picker.querySelectorAll<HTMLButtonElement>('.month-nav button');
const [prev,next]=calendar.querySelectorAll<HTMLButtonElement>('.month-nav button');
const [arrival,departure]=plan.querySelectorAll<HTMLButtonElement>('.dates button');
const selection=calendar.querySelector('output')!;
const clear=calendar.querySelector<HTMLButtonElement>('.selection button')!;
function render(){
  const alternate=document.querySelector<HTMLAnchorElement>('header a.lang')!;
  const languageParams=new URLSearchParams(params);
  languageParams.delete('flexibility');
  for(const [key,n] of [['arrival',start],['departure',end]] as const){
    if(n>=0) languageParams.set(key,date(n).toISOString().slice(0,10));
    else languageParams.delete(key);
  }
  languageParams.set('count',String(guests));
  alternate.search=languageParams.toString();
  const empty=t('Agregar fecha','Add date');
  arrival.querySelector('b')!.textContent=start<0?empty:short(date(start));
  departure.querySelector('b')!.textContent=end<0?empty:short(date(end));
  pickStart.querySelector('b')!.textContent=arrival.querySelector('b')!.textContent;
  pickEnd.querySelector('b')!.textContent=departure.querySelector('b')!.textContent;
  pickEnd.disabled=start<0;
  pickStart.ariaPressed=String(!choosingEnd);
  pickEnd.ariaPressed=String(choosingEnd);
  const length=end-start;
  for(const container of [calendar,picker]){
    const heading=container.querySelector('h2')!;
    if(end<0){
      heading.textContent=start<0?t('Selecciona tu llegada','Select check-in date'):t('Selecciona tu salida','Select check-out date');
    }else{
      const duration=document.createElement('em');
      duration.textContent=length+t(length===1?' noche':' noches',length===1?' night':' nights');
      heading.replaceChildren('Total: ',duration);
    }
  }
  back.disabled=prev.disabled=month<=monthOf(0);
  pickerClear.disabled=start<0;
  clear.hidden=start<0;
  selection.value=start<0?t('Elige tu llegada','Choose check-in'):
    short(date(start))+' → '+(end<0?t('Elige tu salida','Choose check-out'):short(date(end)));
  renderMonths(calendar);
  if(picker.open){
    renderMonths(picker);
    placePicker();
  }
}
function renderMonths(container:HTMLElement){
  const months=container.querySelector<HTMLElement>('.months')!;
  months.replaceChildren();
  for(const m of [month,month+1]){
    const first=Date.UTC(Math.floor(m/12),m%12,1);
    const until=Date.UTC(Math.floor(m/12),m%12+1,1);
    const grid=document.createElement('div');
    grid.className='month';
    const heading=document.createElement('h3');
    heading.textContent=monthTitle(first);
    grid.append(heading);
    for(let i=0;i<7;i++){
      const name=document.createElement('span');
      name.textContent=weekday(Date.UTC(2024,0,1+i));
      grid.append(name);
    }
    for(let ts=first;ts<until;ts+=day){
      const n=(ts-today)/day;
      const cell=document.createElement('button');
      cell.textContent=String(date(n).getUTCDate());
      cell.ariaLabel=short(ts);
      if(ts===first) cell.style.gridColumnStart=String(date(n).getUTCDay()||7);
      const checkout=choosingEnd && n>start;
      cell.disabled=checkout?sampleShift(index,start,n-start)===undefined:sampleShift(index,n,1)===undefined;
      if(n>=0 && (n===start || n===end)) cell.className='edge';
      else if(start>=0 && n>start && n<end) cell.className='inside';
      cell.ariaPressed=String(cell.className==='edge');
      cell.onclick=()=>{
        response.textContent='';
        if(checkout){
          end=n;
          choosingEnd=false;
        }else{
          start=n;
          end=-1;
          choosingEnd=true;
        }
        render();
        if(checkout && picker.open){
          picker.close();
        } else if(checkout && matchMedia('(max-width:960px)').matches){
          plan.querySelector<HTMLButtonElement>('.check')!.focus({preventScroll:true});
          plan.scrollIntoView({block:'start'});
        } else {
          months.querySelector<HTMLButtonElement>('[aria-label="'+short(ts)+'"]')?.focus({preventScroll:true});
        }
      };
      grid.append(cell);
    }
    months.append(grid);
  }
}
function placePicker(){
  if(!picker.open) return;
  const anchor=arrival.getBoundingClientRect();
  const right=departure.getBoundingClientRect().right;
  const left=innerWidth<=960 ? (innerWidth-picker.offsetWidth)/2 : right+24-picker.offsetWidth;
  const top=innerWidth<=960 ? (innerHeight-picker.offsetHeight)/2 : anchor.top-40;
  picker.style.left=Math.max(8,Math.min(left,innerWidth-picker.offsetWidth-8))+'px';
  picker.style.top=Math.max(8,Math.min(top,innerHeight-picker.offsetHeight-8))+'px';
}
window.addEventListener('resize',placePicker);
function pick(checkout:boolean){
  choosingEnd=checkout && start>=0;
  month=monthOf(Math.max(0,choosingEnd && end>=0?end:start));
  if(!picker.open) picker.showModal();
  render();
  (choosingEnd?pickEnd:pickStart).focus({preventScroll:true});
}
arrival.onclick=()=>pick(false);
departure.onclick=()=>pick(true);
pickStart.onclick=()=>pick(false);
pickEnd.onclick=()=>pick(true);
picker.querySelector<HTMLButtonElement>('.finish-dates')!.onclick=()=>picker.close();
picker.onclick=event=>{
  const rect=picker.getBoundingClientRect();
  if(event.target===picker && (event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)) picker.close();
};
picker.onclose=()=>{choosingEnd=start>=0 && end<0;render()};
back.onclick=prev.onclick=()=>{month--;render()};
forward.onclick=next.onclick=()=>{month++;render()};
pickerClear.onclick=clear.onclick=()=>{start=end=-1;choosingEnd=false;response.textContent='';render()};
plan.querySelector<HTMLButtonElement>('.check')!.onclick=()=>{
  if(start<0 || end<0) return pick(start>=0);
  response.textContent=t('Disponible en este ejemplo. Confirma tus fechas con nuestro equipo.','Available in this example. Please confirm dates with our team.');
};
render();

const track=page.querySelector<HTMLElement>('.sleep-track');
const controls=page.querySelector<HTMLElement>('.sleep-controls');
if(track && controls){
  const [previous,next]=controls.querySelectorAll('button');
  const update=()=>{
    const end=track.scrollWidth-track.clientWidth;
    controls.hidden=end<=1;
    previous.disabled=track.scrollLeft<=1;
    next.disabled=track.scrollLeft>=end-1;
  };
  const move=(direction:number)=>{
    const step=track.children[1].getBoundingClientRect().left-track.children[0].getBoundingClientRect().left;
    track.scrollBy({left:direction*step,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
  previous.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  track.addEventListener('scroll',update,{passive:true});
  new ResizeObserver(update).observe(track);
  update();
}
