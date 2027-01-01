import React from 'react';

export const blank = value => value == null || (typeof value === 'string' && !value.trim());

export function fieldValue(value, optional = false) {
  if (!blank(value)) return value;
  return optional ? '—' : <span className="uo-missing">Missing</span>;
}

export const amenityOnly = name => /^(elevator|security|front desk)$/i.test(name?.trim());

export function missingPhotoAreas(rooms, data) {
  if (!data) return new Set();
  const missing = new Set(rooms.map(room => room.id));
  for (const area of data.sharedAreas || []) {
    if (area.configured && !amenityOnly(area.key) && !/^(other|unassigned|archived)$/i.test(area.key)) missing.add('shared/' + area.key);
  }
  for (const photo of data.active) {
    missing.delete(photo.type === 'unit' ? photo.roomId : 'shared/' + photo.division);
  }
  return missing;
}

export function condoPhotoAreas(data) {
  return Object.keys(data?.enabledAmenities || {}).filter(name => !amenityOnly(name));
}

export function missingAmenities(data) {
  const covered = new Set(data.active.map(photo => photo.division));
  return condoPhotoAreas(data).filter(name => !covered.has(name));
}
