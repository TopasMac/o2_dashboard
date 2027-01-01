const icons: Record<string,string> = {
  bedroom:'bed', bedrooms:'bed', recámara:'bed', recámaras:'bed', 'sleeping area':'bed', 'área de descanso':'bed',
  'living room':'sofa', sala:'sofa', kitchenette:'kitchen', kitchen:'kitchen', cocina:'kitchen', cocineta:'kitchen',
  'breakfast bar':'dining', desayunador:'dining', bathroom:'bath', baño:'bath', balcony:'terrace', balcón:'terrace',
  workspace:'desk', 'área de trabajo':'desk', 'wi-fi':'wifi', 'linens & toiletries':'linens', 'blancos y artículos de aseo':'linens',
  'courtyard pool':'pool', 'front desk':'desk', security:'shield',
  'rooftop pool':'pool', 'alberca en la azotea':'pool', 'private pool':'pool', 'alberca privada':'pool',
  'rooftop terrace':'terrace', 'terraza en la azotea':'terrace', gym:'gym', gimnasio:'gym',
  garden:'leaf', jardín:'leaf', terrace:'terrace', terraza:'terrace', parking:'parking', estacionamiento:'parking'
};

export function parseDetails(text:string) {
  const items: {label:string; description:string; icon:string}[]=[];
  const before:string[]=[], after:string[]=[];
  for(const line of text.trim().split(/\r?\n/).map(s=>s.trim())) {
    const match=line.match(/^<b>([^<>]+)<\/b>\s*:?\s*(.+)$/i);
    if(!match || (!match[1].endsWith(':') && !line.includes('</b>:'))) {
      (items.length ? after : before).push(line);
      continue;
    }
    const label=match[1].replace(/:$/,'').trim();
    const key=label.toLowerCase();
    items.push({label,description:match[2],icon:Object.hasOwn(icons,key)?icons[key]:'check'});
  }
  const intro=before.join('\n').trim();
  const boilerplate=/^(?:🛋️?|🔑)?\s*(?:Enjoy a comfortable stay with the following amenities|Guests have access to the following amenities|Disfruta de una estancia cómoda con las siguientes comodidades|Los huéspedes tienen acceso a las siguientes amenidades):$/i;
  return {items,intro:items.length && boilerplate.test(intro)?'':intro,notes:after.join('\n').trim()};
}

// Only treat an explicitly headed block as neighborhood copy.
export function parseLocationNotes(text:string) {
  const lines=text.split(/\r?\n/);
  const start=lines.findIndex(line=>/^(?:📍\s*)?<b>(?:Location and surroundings|Ubicación y alrededores)<\/b>$/i.test(line.trim()));
  if(start<0) return {intro:'',places:[],other:text.trim()};
  const body=lines.slice(start+1);
  const next=body.findIndex(line=>/^(?:[^\w<]*\s*)?<b>[^<>]+<\/b>$/i.test(line.trim()));
  const block=parseDetails(body.slice(0,next<0?body.length:next).join('\n'));
  const places=block.items.map(({label,description})=>{
    const icon=/^(avenida|calle|road|street)\b/i.test(label)?'road':
      /chedraui|supermarket|supermercado/i.test(label)?'cart':
      /^(downtown|centro)\b/i.test(label)?'town':'pin';
    return {label,description,icon};
  });
  const other=[lines.slice(0,start).join('\n'),block.notes,next<0?'':body.slice(next).join('\n')];
  return {intro:block.intro,places,other:other.map(part=>part.trim()).filter(Boolean).join('\n\n')};
}
