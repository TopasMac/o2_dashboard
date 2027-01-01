const standardBeds = ['king', 'queen', 'single', 'double', 'bunk'] as const;
type RoomBeds = Partial<Record<typeof standardBeds[number] | 'sofa_bed' | 'crib' | 'air_mattress', number>>;
type Room = {type:'bedroom'|'living'|'studio'; beds:RoomBeds};

const labels = {
  king: ['king', 'king'], queen: ['queen', 'queen'],
  single: ['individual', 'twin'], double: ['matrimonial', 'double'], bunk: ['litera', 'bunk']
};

export function sleepingLayout(layout:{bedroom:number; bathroom:number; half_bath?:number}, rooms:Room[], en=false) {
  let beds=0, bedroom=0;
  const sleepingAreas=rooms.map(room=>{
    const name=room.type==='living' ? (en?'Living room':'Sala') :
      room.type==='studio' ? (en?'Sleeping area':'Área de descanso') :
      (en?'Bedroom ':'Recámara ')+(++bedroom);
    const descriptions:string[]=[];
    const icons:string[]=[];
    for(const type of standardBeds){
      const count=room.beds[type] ?? 0;
      if(!count) continue;
      beds+=count;
      const plural=count>1;
      const [esLabel,enLabel]=labels[type];
      const spanish=type==='bunk' ? (plural?'literas':'litera') :
        (plural?'camas ':'cama ')+esLabel+(plural && (type==='single'||type==='double')?'es':'');
      descriptions.push(count+' '+(en?enLabel+(plural?' beds':' bed'):spanish));
      for(let i=0;i<count;i++) icons.push('bed');
    }
    const sofas=room.beds.sofa_bed ?? 0;
    if(sofas){
      descriptions.push(sofas+' '+(en?(sofas===1?'sofa bed':'sofa beds'):(sofas===1?'sofá cama':'sofás cama')));
      for(let i=0;i<sofas;i++) icons.push('sofa');
    }
    return {name,icons,description:descriptions.join(', ')};
  }).filter(area=>area.description);
  return {
    rooms:layout.bedroom,
    roomLabel:layout.bedroom===0 ? (en?'Studio':'Estudio') :
      layout.bedroom+' '+(en?'bedroom':'recámara')+(layout.bedroom===1?'':'s'),
    beds,sleepingAreas,baths:layout.bathroom+(layout.half_bath ?? 0)/2
  };
}
