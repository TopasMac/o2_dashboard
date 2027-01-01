// Sample equivalents of the dashboard's listing.property and listing.access fields.
export function sampleFeatures(slug:string,en:boolean){
  const t=(es:string,english:string)=>en?english:es;
  const villa=slug==='villa-palma', azul=slug==='casa-azul', loft=slug==='marena-loft';
  const shared=azul||loft;
  const property=[
    '<b>'+(loft?t('Recámara','Bedroom'):t('Recámaras','Bedrooms'))+':</b> '+t('Aire acondicionado y espacio para guardar tu ropa.','Air conditioning and storage for your clothes.'),
    villa?t('<b>Sala:</b> Las puertas de cristal se abren al jardín.','<b>Living room:</b> Glass doors open onto the garden.')
      :azul?t('<b>Sala:</b> Vista al mar y acceso directo al balcón.','<b>Living room:</b> Ocean views and direct balcony access.')
      :loft?t('<b>Área de trabajo:</b> Un escritorio para trabajar a distancia.','<b>Workspace:</b> A dedicated desk for remote work.')
      :t('<b>Terraza:</b> Un espacio al aire libre con vista al jardín.','<b>Terrace:</b> Outdoor seating overlooking the garden.'),
    t('<b>Cocina:</b> Equipada para preparar tus comidas.','<b>Kitchen:</b> Equipped for preparing your meals.'),
    t('<b>Baño:</b> Regadera con cancel de cristal.','<b>Bathroom:</b> Glass-enclosed shower.'),
    villa?t('<b>Terraza:</b> Mesa a la sombra junto a la alberca.','<b>Terrace:</b> A shaded table beside the pool.')
      :azul?t('<b>Balcón:</b> Espacio privado con una mesa y dos sillas.','<b>Balcony:</b> Private outdoor space with a table and two chairs.')
      :t('<b>Desayunador:</b> Barra con dos asientos.','<b>Breakfast bar:</b> Counter seating for two.'),
    t('<b>Wi-Fi:</b> Disponible en todo el alojamiento.','<b>Wi-Fi:</b> Available throughout the home.'),
    t('<b>Blancos y artículos de aseo:</b> Incluimos ropa de cama, toallas de baño y de playa y artículos de aseo esenciales.','<b>Linens & toiletries:</b> Bed linens, bath towels, beach towels and essential toiletries are provided.')
  ].join('\n');
  const access=loft && en ? `🔑 Guests have access to the following amenities:

<b>Courtyard pool:</b> Enjoy a refreshing swim surrounded by tropical greenery and a cascading waterfall.
<b>Rooftop pool:</b> Take a dip while enjoying panoramic views over the treetops.
<b>Rooftop terrace:</b> Unwind on a sun lounger and soak up the Caribbean sunshine.
<b>Gym:</b> Keep up with your workout routine with cardio and strength-training equipment.
<b>Parking:</b> Available on a first-come, first-served basis.
<b>Front desk:</b> The front desk is staffed 24 hours a day.
<b>Security:</b> Building security is provided around the clock.

Use of shared amenities is subject to the condominium’s rules and operating hours.` : shared?[
    t('<b>Alberca en la azotea:</b> Disfruta de un baño con vistas a la ciudad y al mar Caribe.','<b>Rooftop pool:</b> Enjoy a swim with views of the city and the Caribbean Sea.'),
    t('<b>Terraza en la azotea:</b> Descansa en un camastro o comparte una comida al aire libre.','<b>Rooftop terrace:</b> Relax on a sun lounger or share a meal at the outdoor table.'),
    t('<b>Gimnasio:</b> Equipos de cardio y entrenamiento de fuerza.','<b>Gym:</b> Keep up with your workout routine with cardio and strength-training equipment.'),
    '',
    t('El uso de las amenidades compartidas está sujeto al reglamento y los horarios del condominio.','Use of shared amenities is subject to the condominium’s rules and operating hours.')
  ].join('\n'):villa?t('<b>Alberca privada:</b> Exclusiva para tu grupo.\n<b>Jardín:</b> Acceso privado desde la sala.','<b>Private pool:</b> Exclusively for your group.\n<b>Garden:</b> Private access from the living room.')
    :t('Tendrás acceso a toda la casa y a la terraza.','You’ll have access to the entire home and terrace.');
  const notes=villa?t(`📍 <b>Ubicación y alrededores</b>

Disfruta de la comodidad de hospedarte en el centro de Tulum, con fácil acceso tanto al centro de la ciudad como a la costa del Caribe.

<b>Avenida Cobá:</b> A unos pasos del alojamiento, esta avenida te conecta con las playas y la zona hotelera de Tulum.
<b>Chedraui Selecto:</b> Un supermercado cercano para comprar alimentos y artículos de uso diario.
<b>Centro de Tulum:</b> Descubre restaurantes, cafés, boutiques y auténtica cocina mexicana.`,`📍 <b>Location and surroundings</b>

Enjoy the convenience of staying in downtown Tulum, with easy access to both the town center and the Caribbean coast.

<b>Avenida Cobá:</b> Just steps away, connecting you to Tulum’s beaches and hotel zone.
<b>Chedraui Selecto:</b> A nearby supermarket for groceries and everyday essentials.
<b>Downtown Tulum:</b> Discover local restaurants, cafés, boutiques and authentic Mexican cuisine.`):'';
  return {property,access,shared,notes};
}
