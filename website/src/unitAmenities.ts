// Sample unit equipment only. Building facilities come from listing.access.
export function unitAmenities(slug:string,en=false){
  const t=(es:string,english:string)=>en?english:es;
  const groups=[
    {name:t('Cocina','Kitchen'),items:[
      t('Cocina equipada','Fully equipped kitchen'),t('Cafetera','Coffee maker'),
      t('Utensilios básicos de cocina','Cooking basics'),t('Estufa','Stove'),
      t('Refrigerador','Refrigerator'),t('Microondas','Microwave'),
      t('Vajilla y cubiertos','Dishes and silverware'),t('Tostador','Toaster'),
      t('Licuadora','Blender'),t('Copas de vino','Wine glasses'),
      ...(slug==='villa-palma'?[t('Horno','Oven')]:[])
    ]},
    {name:t('Sala','Living room'),items:[
      t('Smart TV','Smart TV'),t('Ventilador de techo','Ceiling fan'),
      t('Mesa de comedor','Dining table'),
      ...(slug==='marena-loft'?[t('Área de trabajo','Dedicated workspace')]:[])
    ]},
    {name:t('Recámara','Bedroom'),items:[
      t('Plancha','Iron'),t('Ganchos para ropa','Clothes hangers'),
      t('Cortinas opacas','Blackout curtains'),t('Ropa de cama','Bed linens'),
      t('Almohadas y cobijas adicionales','Extra pillows and blankets'),t('Clóset','Closet')
    ]},
    {name:t('Baño','Bathroom'),items:[
      t('Secadora de pelo','Hair dryer'),t('Agua caliente','Hot water'),
      t('Toallas de baño','Bath towels'),t('Champú','Shampoo'),
      t('Acondicionador','Conditioner'),t('Jabón corporal','Body soap')
    ]},
    {name:t('General','General'),items:[
      'Wi-Fi',t('Aire acondicionado','Air conditioning'),t('Toallas de playa','Beach towels'),
      t('Detector de humo','Smoke detector'),t('Botiquín','First aid kit'),t('Extintor','Fire extinguisher'),
      ...(slug==='villa-palma'?[t('Lavadora','Washing machine')]:[])
    ]}
  ];
  const [kitchen,living,bedroom,bathroom,general]=groups;
  const highlights=[
    ['wifi',general.items[0]],['ac',general.items[1]],['tv',living.items[0]],['kitchen',kitchen.items[0]],
    ['coffee',kitchen.items[1]],['dryer',bathroom.items[0]],['iron',bedroom.items[0]],
    slug==='marena-loft'?['desk',living.items[3]]:slug==='villa-palma'?['laundry',general.items[6]]:['linens',general.items[2]]
  ];
  return {groups,highlights,count:groups.reduce((n,g)=>n+g.items.length,0)};
}
