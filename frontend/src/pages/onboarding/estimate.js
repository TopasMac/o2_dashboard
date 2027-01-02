import { estimateView, requestOptions, ruleLabel, setContents } from './requested';
import { quantity } from '../unitAmenities/minimum';

export function photographyCents(value) {
  if (value == null || String(value).trim() === '') return null;
  const text = String(value).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN;
  const cents = Math.round(Number(text) * 100);
  return cents <= 4294967295 ? cents : NaN;
}

export class EstimateError extends Error {}

export function estimate(draft, catalog, prices, language) {
  const fee = draft.photography_cents;
  // Standalone estimates include kitchen towels unless a copied layout explicitly excludes a kitchen.
  const view = estimateView(draft);
  const { layout } = view;
  const items = new Map(catalog.rows.filter(r => r.kind === 'item' && r.active && r.procurement === 'standard').map(r => [r.id, r]));
  const required = new Map();
  const lines = [];
  const requested = [];
  let test = false;
  const es = language === 'es';
  for (const item of items.values()) {
    const count = quantity(item.settings, view);
    if (typeof count === 'string') throw new EstimateError('Check layout for ' + item.en + '.');
    if (count > 0) required.set(item.id, count);
  }
  const add = (name, count, ref, rule, contents = '', target = lines) => {
    const price = ref?.selling_cents;
    if (ref?.provider?.startsWith('TEST ·')) test = true;
    if (!Number.isInteger(price) || price < 0) throw new EstimateError('Check the selling price for ' + name + '.');
    target.push({ name, count, price, amount: count * price, rule, contents });
  };
  const active = prices.rows.filter(r => r.active && !r.second_option);
  const sizes = { Single: 'Individual', Double: 'Matrimonial' };
  // Each sheet set covers one fitted and one flat sheet plus the included pillowcases.
  for (const [key, set] of Object.entries(prices.sets)) {
    const id = Number(key);
    const count = Math.max(required.get(id) || 0, required.get(set.flat) || 0);
    if (!count) continue;
    const name = es ? 'Juego de sábanas · ' + (sizes[set.size] || set.size) : 'Sheet set · ' + set.size;
    const single = set.size === 'Single';
    const contents = es ? '1 ajustable, 1 plana, ' + (single ? '1 funda de almohada' : '2 fundas de almohada')
      : '1 fitted, 1 flat, ' + (single ? '1 pillowcase' : '2 pillowcases');
    const settings = items.get(required.get(id) === count ? id : set.flat)?.settings;
    add(name, count, active.find(r => r.item_id === id), ruleLabel(settings, view, count, es), contents);
    required.delete(id);
    required.delete(set.flat);
    const cases = (required.get(85) || 0) - count * (set.size === 'Single' ? 1 : 2);
    if (cases > 0) required.set(85, cases);
    else required.delete(85);
  }
  // Count complete sets before individual prices. Use the smallest number covering every component.
  for (const ref of active.filter(r => r.unit === 'set' && r.parts?.length)) {
    if (!items.has(ref.item_id)) continue;
    // A towel set is quoted twice per guest regardless of the number of bathrooms.
    const count = ref.item_id === 136 ? 2 * layout.pax : Math.max(...ref.parts.map(p => Math.ceil((required.get(p.item_id) || 0) / p.qty)));
    if (!count) continue;
    const name = ref.item_id === 136 ? (es ? 'Juego de toallas' : 'Towel set') : ref.set_name;
    const rule = ref.item_id === 136 ? (es ? '2 por huésped' : '2 per guest') : '';
    add(name, count, ref, rule, setContents(ref, catalog, language));
    for (const part of ref.parts) required.delete(part.item_id);
  }
  const individual = new Map();
  for (const ref of active.filter(r => r.unit === 'each')) {
    for (const part of ref.parts?.length ? ref.parts : [ref]) individual.set(part.item_id, { ...part, provider: ref.provider });
  }
  for (const [id, count] of required) {
    const item = items.get(id);
    add(item[language], count, individual.get(id), ruleLabel(item.settings, view, count, es));
  }
  if (!lines.length) throw new EstimateError('No Standard items match this layout. Check Unit Amenities.');
  if (draft.requested_items?.length) {
    const options = new Map(requestOptions(catalog, prices, draft).map(item => [item.id, item]));
    for (const line of draft.requested_items) {
      const item = options.get(line.item_id);
      if (!item) throw new EstimateError('Remove unavailable On request items before generating the PDF.');
      options.delete(item.id);
      if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > 9999) throw new EstimateError('Check the quantity for ' + item.en + '.');
      const ref = item.ref || { selling_cents: line.quote_cents };
      const name = item[language];
      const rule = ruleLabel(item.settings, view, line.qty, es) || (es ? 'a solicitud' : 'as requested');
      add(name, line.qty, ref, rule, setContents(ref, catalog, language), requested);
    }
  }
  const standardTotal = lines.reduce((sum, line) => sum + line.amount, fee ?? 0);
  const requestedTotal = requested.reduce((sum, line) => sum + line.amount, 0);
  const total = standardTotal + requestedTotal;
  if (!Number.isSafeInteger(total)) throw new EstimateError('Check the quantities and prices.');
  return { lines, requested, standardTotal, requestedTotal, fee: fee ?? null, total, test };
}
