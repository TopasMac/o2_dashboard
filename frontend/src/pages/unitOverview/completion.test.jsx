import { fieldValue, missingPhotoAreas } from './completion';

test('optional blanks, zero and No are valid', () => {
  expect(fieldValue('  ', true)).toBe('—');
  expect(fieldValue(0)).toBe(0);
  expect(fieldValue('No')).toBe('No');
  expect(fieldValue('  ').props.children).toBe('Missing');
});

test('only active photos cover rooms and enabled shared areas', () => {
  const rooms = [{ id: 1 }, { id: 2 }];
  const data = {
    sharedAreas: [{ key: 'Gym', configured: true }, { key: 'Spa', configured: false }],
    active: [{ type: 'unit', roomId: 1 }, { type: 'unit', roomId: 'other' }],
    archive: [{ type: 'unit', roomId: 2 }, { type: 'condo', division: 'Gym' }],
  };
  expect([...missingPhotoAreas(rooms, data)]).toEqual([2, 'shared/Gym']);
  data.active.push(...data.archive);
  expect(missingPhotoAreas(rooms, data).size).toBe(0);
});
