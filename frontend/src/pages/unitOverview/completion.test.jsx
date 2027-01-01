import { fieldValue, missingAmenities, missingPhotoAreas } from './completion';

import { matchRoom, matchDescription } from './importRooms';

test('Sleeping Area matches the studio ZIP and needs its own active unit photo', () => {
  const rooms = [{ id: 7, type: 'studio', name: 'Sleeping Area' }];
  const data = { active: [{ type: 'unit', roomId: null }], archive: [{ type: 'unit', roomId: 7 }] };
  expect(missingPhotoAreas(rooms, data)).toEqual(new Set([7]));
  expect(matchDescription('Sleeping Area', rooms, rooms)).toBe(7);
  expect(matchRoom('Bedroom 1', rooms)).toBeNull();
  data.active[0].roomId = matchRoom('Sleeping Area', rooms);
  expect(missingPhotoAreas(rooms, data).size).toBe(0);
});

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

test('Security, Front Desk and Elevator never require photos in condo or linked unit warnings', () => {
  const enabledAmenities = { Security: true, 'Front Desk': true, Elevator: true, Gym: true };
  const sharedAreas = Object.keys(enabledAmenities).map(key => ({ key, configured: true }));
  const data = { enabledAmenities, sharedAreas, active: [] };
  expect(missingAmenities(data)).toEqual(['Gym']);
  expect(missingPhotoAreas([], data)).toEqual(new Set(['shared/Gym']));
});
