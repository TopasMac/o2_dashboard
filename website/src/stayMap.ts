import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './stayMap.css';

function createMap(canvas:HTMLElement, en:boolean) {
  const map = L.map(canvas, {scrollWheelZoom:false, zoomControl:false});
  L.control.zoom({
    zoomInTitle:en?'Zoom in':'Acercar',
    zoomOutTitle:en?'Zoom out':'Alejar',
  }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  map.attributionControl.setPrefix(false);

  return map;
}

export function setupLocation(canvas:HTMLElement, en:boolean) {
  const [lat,lng] = canvas.dataset.point!.split(',').map(Number);
  const map = createMap(canvas,en).setView([lat,lng],15);
  L.circle([lat,lng],{radius:220,color:'#007970',weight:2,fillOpacity:.18}).addTo(map);
  new ResizeObserver(()=>{
    if(canvas.clientWidth) map.invalidateSize({animate:false});
  }).observe(canvas);
}

export function setupMap(results: HTMLElement, cards: HTMLElement[], en: boolean, preview:(card:HTMLElement, trigger?:HTMLElement)=>void) {
  const canvas = results.querySelector<HTMLElement>('.map-canvas')!;
  const toggle = results.querySelector<HTMLButtonElement>('.map-toggle')!;
  const map = createMap(canvas,en);

  function showMap(show:boolean) {
    results.classList.toggle('show-map', show);
    toggle.ariaPressed = String(show);
    toggle.textContent = show ? (en?'Show list':'Ver lista') : (en?'Show map':'Ver mapa');
  }
  toggle.onclick = () => showMap(!results.classList.contains('show-map'));

  const homes = cards.map(card=>{
    const [lat,lng] = card.dataset.point!.split(',').map(Number);
    const name = card.querySelector('h3')!.textContent!;
    const marker = L.marker([lat,lng], {
      title:name, keyboard:true,
      icon:L.divIcon({className:'stay-pin',html:'',iconSize:[34,34]}),
    }).bindTooltip(name,{direction:'top',offset:[0,-18]});
    marker.on('add',()=>{
      marker.getElement()?.setAttribute('aria-label',name);
    });
    marker.on('mouseover',()=>card.classList.add('highlight'));
    marker.on('mouseout',()=>card.classList.remove('highlight'));
    marker.on('click',()=>{
      marker.closeTooltip();
      card.classList.remove('highlight');
      preview(card,marker.getElement());
    });
    function highlight(on:boolean) {
      marker.getElement()?.classList.toggle('active',on);
      marker.setZIndexOffset(on?100:0);
      if(on && map.hasLayer(marker)) marker.openTooltip();
      else marker.closeTooltip();
    }
    card.onmouseenter = ()=>highlight(true);
    card.onmouseleave = ()=>highlight(false);
    card.addEventListener('focusin',()=>highlight(true));
    card.addEventListener('focusout',()=>highlight(false));
    return {card,marker};
  });

  // Separate nearby pins at regional zoom without changing their coordinates.
  function spread(){
    for(const {card,marker} of homes){
      const visible = homes.filter(h=>!h.card.hidden && h.card.dataset.city===card.dataset.city);
      const index = visible.findIndex(h=>h.marker===marker);
      const offset = map.getZoom()<12 ? (index-(visible.length-1)/2)*38 : 0;
      marker.getElement()?.style.setProperty('margin-left', (offset-17)+'px');
    }
  }
  map.on('zoomend',spread);
  function sync(){
    const visible = homes.filter(h=>!h.card.hidden);
    if(!visible.length) showMap(false);
    if(!canvas.clientWidth) return;
    map.invalidateSize();
    for(const {card,marker} of homes){
      if(card.hidden) marker.remove();
      else marker.addTo(map);
    }
    if(visible.length) map.fitBounds(visible.map(h=>h.marker.getLatLng()),{padding:[50,52],maxZoom:15,animate:false});
    // On the first map view Leaflet creates the pin elements during fitBounds.
    for(const {card,marker} of visible){
      const pin = marker.getElement();
      if(pin) pin.textContent = card.querySelector('.city b')!.textContent;
    }
    spread();
  }
  new ResizeObserver(sync).observe(canvas);
  return sync;
}
