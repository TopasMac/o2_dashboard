import { readDraft, writeDraft } from '../ListingDraftStore';
// Overlay only. Never store a property image in browser storage.
const key = id => 'hausin:airbnb:cover:v1:' + id;

export function coverLayer(id) {
  if (process.env.NODE_ENV === "production") return JSON.parse(readDraft("hausin:listing:v1:cover-" + id)).layer;
  return localStorage.getItem(key(id)) || undefined;
}

export function saveCoverLayer(id, layer) {
  if (process.env.NODE_ENV === "production") return writeDraft("hausin:listing:v1:cover-" + id, JSON.stringify({ layer }));
  if (layer) localStorage.setItem(key(id), layer);
  else localStorage.removeItem(key(id));
}
