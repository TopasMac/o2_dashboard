export const controller = 'HausIn Rental Management';
export const address = import.meta.env.HAUSIN_LEGAL_ADDRESS?.trim() || 'C. 2 Nte. Bis LB, Centro, 77710 Playa del Carmen, Q.R., México';
export const live = import.meta.env.PROD && import.meta.env.PUBLIC_FORM_DEMO !== 'true' && import.meta.env.HAUSIN_INDEX_SITE === 'true';
export const cities = { playa: 'Playa del Carmen', tulum: 'Tulum' } as const;
export type City = keyof typeof cities;
export const routes = {
  tulum: ['/tulum/', '/en/tulum/'],
  playa: ['/playa-del-carmen/', '/en/playa-del-carmen/'],
  brokers: ['/brokers/', '/en/brokers/'],
  home: ['/', '/en/'],
  privacy: ['/aviso-de-privacidad/', '/en/privacy/'],
};
export const socialProfiles = {
  instagram: 'https://www.instagram.com/myhausin/',
  facebook: 'https://www.facebook.com/myhausin',
};

export const guestRoutes = {
  intro: ['/huespedes/', '/guests/'],
  search: ['/alojamientos/', '/stays/'],
};
