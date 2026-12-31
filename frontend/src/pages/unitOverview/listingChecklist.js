import { guideFieldKeys } from './listingGuide';

export function guideTotals(photoKeys, checks, hasCode, progress) {
  const current = new Set(photoKeys);
  const removals = Object.keys(checks || {}).filter(key => /^(photo|cover):[^:]+:0$/.test(key)
    && checks[key] && !current.has(key.slice(0, -2))).length;
  const review = Number(Boolean(checks?.['review:cover'] || checks?.['review:first']));
  const fields = guideFieldKeys(hasCode);
  const total = fields.length + photoKeys.length + removals + review;
  const localDone = progress?.total === total && Number.isInteger(progress.done)
    && progress.done >= 0 && progress.done <= total ? progress.done : 0;
  const done = checks ? fields.filter(key => checks[key]).length
    + photoKeys.filter(key => checks[key + ':0'] && checks[key + ':1']).length : localDone;
  return { done, total };
}

export function checklistState(saved, setup, cleaningFee, guide) {
  const fee = String(cleaningFee ?? '').trim();
  const outbound = Boolean(setup?.private_ical_enabled && setup.export_ready);
  const flags = {
    guide: guide.done === guide.total,
    availability: saved.availability === true,
    cleaning: Boolean(fee) && saved.cleaning === fee,
    outbound: outbound && saved.outbound === true,
    inbound: Boolean(setup?.private_ical_enabled && setup.airbnb_ical && setup.last_success),
    messages: saved.messages === true,
    hosts: saved.hosts === true,
    pricing: saved.pricing === true,
  };
  return { checked: key => flags[key], fee, outbound, guide,
    done: Object.values(flags).filter(Boolean).length, total: Object.keys(flags).length };
}
