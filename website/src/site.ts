export const controller = 'HausIn Rental Management';
export const address = import.meta.env.HAUSIN_LEGAL_ADDRESS?.trim() || 'C. 2 Nte. Bis LB, Centro, 77710 Playa del Carmen, Q.R., México';
export const live = import.meta.env.PROD && import.meta.env.PUBLIC_FORM_DEMO !== 'true' && import.meta.env.HAUSIN_INDEX_SITE === 'true';
export const routes = {
  home: ['/', '/en/'],
  privacy: ['/aviso-de-privacidad/', '/en/privacy/'],
};
