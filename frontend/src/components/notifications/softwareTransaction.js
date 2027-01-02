import { SOFTWARE_CATEGORY_ID } from '../../utils/recurringSoftware';

const months = 'January February March April May June July August September October November December'.split(' ');

export function softwareTransaction(payload) {
  if (payload?.provider !== 'AWS') return { defaults: {} };

  // The transaction form records MXN. Never silently use a USD total as pesos.
  const amount = /^\$((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}) MXN(?: · |$)/.exec(payload.summary);
  const defaults = { categoryId: SOFTWARE_CATEGORY_ID, notes: 'AWS', amount: amount?.[1].replace(/,/g, '') };
  const period = /^([A-Za-z]+) (20\d{2})$/.exec(payload.billing_period);
  const month = period && months.indexOf(period[1]) + 1;
  if (!month) return { defaults };

  const year = period[2];
  defaults.date = new Date(Date.UTC(Number(year), month, 0)).toISOString().slice(0, 10);
  defaults.awsBillingMonth = defaults.date.slice(0, 7);
  return {
    defaults,
    billUrl: `https://console.aws.amazon.com/billing/home#/bills?year=${year}&month=${month}`,
  };
}
