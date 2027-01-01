import { sampleFeatures } from './sampleFeatures';
import { sleepingLayout } from './guestBeds';
export function guestHomes(en=false){
const t = (es:string, english:string) => en ? english : es;
const playa = 'Playa del Carmen';
const amenities = {
 ocean:['ocean',t('Vista al mar','Ocean view')],
 rooftop:['pool',t('Alberca en azotea','Rooftop pool')],
 privatePool:['pool',t('Alberca privada','Private pool')],
 parking:['parking',t('Estacionamiento','Parking')],
 garden:['leaf',t('Jardín','Garden')],
 pets:['paw',t('Admite mascotas','Pet friendly')],
 work:['desk',t('Área de trabajo','Workspace')],
 terrace:['terrace',t('Terraza','Terrace')],
};
// Manual sample selections. Card features and preview highlights can be supplied independently.
const wifi = 'Wi-Fi';
const ac = t('Aire acondicionado','Air conditioning');
const kitchen = t('Cocina','Kitchen');
return [
  {slug:'casa-azul',listing:{summary:t('Disfruta de las vistas al mar desde la sala y termina el día en la alberca de la azotea.','Enjoy sea views from the living room and end the day by the rooftop pool.')},point:[20.636, -87.067],name:'Casa Azul',city:playa,photos:['condo', 'bedroom', 'pool', 'coffee', 'coast'],guests:4,...sleepingLayout({bedroom:2,bathroom:2},[{type:'bedroom',beds:{king:1}}, {type:'bedroom',beds:{single:2}}, {type:'living',beds:{sofa_bed:1}}],en),features:[amenities.ocean, amenities.rooftop, amenities.parking],
   highlights:[amenities.ocean[1], amenities.rooftop[1], amenities.parking[1], wifi, ac, kitchen]},
  {slug:'villa-palma',listing:{summary:t('Empieza el día junto a tu <b>alberca privada</b>. Abre las puertas de cristal al jardín y desayuna a la sombra de la terraza.\n\nEsta villa de <b>tres recámaras</b> en Tulum es ideal para compartir en familia. También puedes traer a tu mascota.','Slow mornings start by your <b>private pool</b>. Open the glass doors to the garden and enjoy breakfast on the shaded terrace.\n\nWith <b>three bedrooms</b> and a garden, this Tulum villa gives the whole family room to unwind, pets included.')},point:[20.199, -87.458],name:'Villa Palma',city:'Tulum',photos:['villa', 'terrace', 'home', 'bedroom', 'coffee'],guests:6,...sleepingLayout({bedroom:3,bathroom:3},[{type:'bedroom',beds:{king:1}}, {type:'bedroom',beds:{single:2}}, {type:'bedroom',beds:{single:2}}],en),features:[amenities.privatePool, amenities.garden, amenities.pets],
   highlights:[amenities.privatePool[1], amenities.garden[1], amenities.pets[1], wifi, ac, kitchen]},
  {slug:'marena-loft',listing:{summary:t('Un espacio para dos con área de trabajo y una alberca en la azotea para refrescarte al final del día.','A retreat for two with a dedicated workspace and a rooftop pool for an afternoon swim.')},point:[20.624, -87.078],name:'Marena Loft',city:playa,photos:['bedroom', 'condo', 'coffee', 'pool', 'coast'],guests:2,...sleepingLayout({bedroom:1,bathroom:1},[{type:'bedroom',beds:{queen:1, sofa_bed:1}}],en),features:[amenities.rooftop, amenities.work],
   highlights:[amenities.rooftop[1], amenities.work[1], wifi, ac, kitchen, t('Cafetera','Coffee maker')]},
  {slug:'casa-ceiba',listing:{summary:t('Empieza el día en la terraza con vista al jardín. Dos recámaras y estacionamiento para explorar Tulum a tu ritmo.','Start the day on the garden terrace. Two bedrooms and on-site parking make it easy to explore Tulum at your own pace.')},point:[20.203, -87.474],name:'Casa Ceiba',city:'Tulum',photos:['terrace', 'home', 'bedroom', 'coffee', 'villa'],guests:4,...sleepingLayout({bedroom:2,bathroom:1},[{type:'bedroom',beds:{queen:1}}, {type:'bedroom',beds:{double:1}}],en),features:[amenities.terrace, amenities.garden, amenities.parking],
   highlights:[amenities.terrace[1], amenities.garden[1], amenities.parking[1], wifi, ac, kitchen]},
].map(home=>({...home,listing:{...home.listing,...sampleFeatures(home.slug,en)}}));
}
