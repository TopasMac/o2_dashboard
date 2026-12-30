// Local-only artwork. Never store a property image in browser storage.
const key = id => 'hausin:airbnb:cover:v1:' + id;

export function coverLayer(id) {
  return localStorage.getItem(key(id)) || undefined;
}

export function saveCoverLayer(id, layer) {
  if (layer) localStorage.setItem(key(id), layer);
  else localStorage.removeItem(key(id));
}
