import { roomKeys } from './assessment';
import { simulationBeds } from './simulation';
import { quantity } from '../unitAmenities/minimum';
import { catalogRows } from '../unitAmenities/alternatives';
import { unitType } from '../unitOverview/layoutFields';

export function estimateView(draft) {
  const layout = { ...draft.layout, cooking: draft.layout.cooking ?? 'kitchen', half_bath: draft.layout.half_bath ?? 0 };
  return { layout, beds: simulationBeds(draft.beds), rooms: roomKeys(layout), pax: layout.pax, type: unitType(layout.bedroom) };
}

export function requestOptions(catalog, prices, draft) {
  const view = estimateView(draft);
  const refs = new Map();
  for (const ref of prices.rows.filter(r => r.active && !r.second_option)) {
    if (ref.unit === 'each' && ref.parts?.length) {
      for (const part of ref.parts) refs.set(part.item_id, { ...part, provider: ref.provider });
    } else if (ref.unit !== 'set' || !refs.has(ref.item_id)) {
      // An explicit request for a single item uses its own price when both are current.
      refs.set(ref.item_id, ref);
    }
  }
  return catalogRows(catalog.rows, 'item').filter(i => i.active && i.procurement === 'on_request').map(item => {
    const ref = refs.get(item.id);
    const suggested = item.settings && quantity(item.settings, view);
    return { ...item, ref, suggested: Number.isInteger(suggested) && suggested > 0 ? suggested : 1 };
  });
}

export function ruleLabel(rule, view, count, es) {
  if (!rule || count !== quantity(rule, view)) return '';
  const n = rule.qty;
  if (rule.basis === 'guest' && n * view.pax === count) return n + (es ? ' por huésped' : ' per guest');
  if (rule.basis === 'bed') {
    const rates = new Set(Object.values(view.beds).flatMap(group =>
      Object.keys(group).map(key => rule.beds[key]).filter(Boolean)));
    if (rates.size === 1) {
      const rate = [...rates][0];
      const bunkOnly = rule.beds.bunk === rate && Object.values(view.beds).some(group => group.bunk);
      if (bunkOnly) return rate + (es ? ' por litera' : ' per bunk');
      return rate + (es ? ' por cama' : ' per bed');
    }
    return es ? 'según camas' : 'by bed type';
  }
  if (rule.basis === 'unit' && rule.rooms.length && rule.rooms.every(r => ['kitchen','kitchenette'].includes(r))) {
    return n + (es ? ' por cocina' : ' per kitchen');
  }
  if (rule.basis === 'unit') return n + (es ? ' por unidad' : ' per unit');
  if (rule.basis === 'room') {
    if (rule.rooms.length === 1 && rule.rooms[0] === 'bathroom') return n + (es ? ' por baño completo' : ' per full bath');
    return n + (es ? ' por estancia' : ' per room');
  }
  if (rule.basis === 'dining_seat') return n + (es ? ' por asiento' : ' per seat');
  return es ? 'según ocupación' : 'by occupancy';
}

export function setContents(ref, catalog, language) {
  if (ref?.unit !== 'set' || !ref.parts?.length) return '';
  const names = language === 'es' ? { 136: 'baño', 138: 'manos' } : { 136: 'bath', 138: 'hand' };
  return ref.parts.map(part => {
    const item = catalog.rows.find(r => r.kind === 'item' && r.id === part.item_id);
    return part.qty + ' ' + (names[part.item_id] || item?.[language] || item?.en || '');
  }).join(', ');
}
