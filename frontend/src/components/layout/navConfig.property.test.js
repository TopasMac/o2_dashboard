import items from './navConfig';

it('keeps Units and Condos as the Management entry points for property photos', () => {
  const links = items.find(item => item.key === 'management').submenu.map(item => item.to);
  expect(links).toEqual(expect.arrayContaining(['/units', '/condos']));
  expect(links).not.toContain('/units-media');
  expect(links).not.toContain('/property-photos');
});
