export const services = ['CFE', 'Water', 'Internet'];
const day = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000;
const isoDate = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

export function prepare({ units, stays, bills, through }) {
  const byId = new Map(
    units.map((u) => [
      Number(u.id),
      {
        ...u,
        type: { '1 Bdr': '1 Bedroom', '2 Bdr': '2 Bedrooms' }[u.type] || u.type || 'Unspecified',
        estimated: !u.start,
        inventory: new Map(),
        costs: {},
      },
    ]),
  );
  // Mark unavailable dates before assigning rental nights. Earliest check-in wins a conflict.
  const excluded = (s) => ['block', 'owner'].includes(s.kind);
  for (const s of [...stays].sort(
    (a, b) => Number(excluded(b)) - Number(excluded(a)) || a.arrival.localeCompare(b.arrival),
  )) {
    const unit = byId.get(Number(s.unit_id));
    if (!unit) continue;
    if (!excluded(s) && !unit.start) unit.start = s.arrival;
    const first = day(s.arrival),
      last = day(s.departure);
    const record = excluded(s)
      ? null
      : {
          ...s,
          rate: Number(s.rate),
          historical:
            s.base == null || s.commission == null ? null : (s.base - s.commission) / (last - first),
        };
    for (let n = first; n < last && n <= day(through); n++) {
      const prior = unit.inventory.get(n);
      if (prior === undefined) unit.inventory.set(n, { record, overlap: false });
      else if (record) prior.overlap = true;
    }
  }
  for (const { unit_id, month, amount, service } of bills) {
    const unit = byId.get(Number(unit_id));
    if (!unit) continue;
    const cycle = service === 'CFE' && unit.cycle?.toLowerCase() === 'bimonthly' ? 2 : 1;
    for (let i = 0; i < cycle; i++) {
      const key = isoDate(day(month + '-01') - i).slice(0, 7);
      const costs = (unit.costs[key] ??= {});
      costs[service] = (costs[service] ?? 0) + Number(amount) / cycle;
    }
  }
  const eligible = [...byId.values()].filter(
    (u) => u.start && u.start <= through && (!u.end || u.start <= u.end),
  );
  const first =
    stays
      .filter((s) => !excluded(s))
      .map((s) => s.arrival)
      .sort()[0] || through;
  const years = Array.from(
    { length: Number(through.slice(0, 4)) - Number(first.slice(0, 4)) + 1 },
    (_, i) => String(Number(through.slice(0, 4)) - i),
  );
  return { units: eligible, years, through, skipped: units.length - eligible.length };
}
export function defaultFilters({ through }) {
  const year = through.slice(0, 4);
  return {
    period: 'Calendar year',
    year,
    month: through.slice(0, 7),
    start: year + '-01',
    end: through.slice(0, 7),
    city: 'All cities',
    // null follows all eligible options. An empty array explicitly selects none.
    type: null,
    unit: null,
    channel: 'All',
    payment: 'All',
    eligibility: 'All eligible units',
    model: 'Standardized projection',
    deduction: 7,
    commission: 20,
    included: services,
  };
}

function periodMonths(f, through, years) {
  let start = f.year + '-01-01',
    end = f.year + '-12-31';
  if (f.period === 'Last 12 months') {
    if (!f.month) return [];
    const d = new Date(f.month + '-01T00:00:00Z');
    end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    d.setUTCMonth(d.getUTCMonth() - 11);
    start = d.toISOString().slice(0, 10);
  } else if (f.period === 'Custom period') {
    if (!f.start || !f.end || f.start > f.end || f.end > through.slice(0, 7)) return [];
    start = f.start + '-01';
    const [year, month] = f.end.split('-').map(Number);
    end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }
  if (end > through) end = through;
  if (!start || !end || start > end || start.slice(0, 4) < years[years.length - 1]) return [];
  const months = [];
  for (
    let d = new Date(start.slice(0, 7) + '-01');
    d <= new Date(end);
    d.setUTCMonth(d.getUTCMonth() + 1)
  ) {
    const id = d.toISOString().slice(0, 7),
      index = d.getUTCMonth();
    const days = new Date(Date.UTC(d.getUTCFullYear(), index + 1, 0)).getUTCDate();
    const first = id === start.slice(0, 7) ? Number(start.slice(-2)) : 1;
    const last = id === end.slice(0, 7) ? Number(end.slice(-2)) : days;
    months.push({
      id,
      index,
      days,
      start: day(id + '-01') + first - 1,
      finish: day(id + '-01') + last - 1,
      first,
      last,
      month: d.toLocaleString('en-US', {
        month: 'short',
        year: start.slice(0, 4) !== end.slice(0, 4) ? '2-digit' : undefined,
        timeZone: 'UTC',
      }),
    });
  }
  return months;
}

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const round = (value) => Math.round(value * 10) / 10;
function benchmark(peers, f) {
  if (f.city === 'All cities' || f.type?.length !== 1) return null;
  const items = services.map((service) => {
    const ids = new Set();
    let amount = 0,
      covered = 0;
    for (const { unit, period } of peers) {
      if (Number(unit[service]) !== 1) continue;
      const cost = unit.costs[period.id]?.[service];
      if (cost == null) continue;
      ids.add(unit.id);
      amount += cost;
      covered++;
    }
    return {
      service,
      selected: covered > 0 && f.included.includes(service),
      count: ids.size,
      covered,
      cost: covered ? Math.round(amount / covered) : null,
    };
  });
  const selected = items.filter((item) => item.selected);
  return { items, total: selected.length ? sum(selected, 'cost') : null };
}

function sample({ unit, period }, f) {
  const historical = f.model === 'Historical earnings';
  const channels = ['Airbnb', 'Private']
    .filter((c) => f.channel === 'All' || f.channel === c)
    .map((channel) => ({ channel, nights: 0, revenue: 0, owner: 0, records: [] }));
  let recordedOwner = 0,
    missingRates = 0,
    missingEarnings = 0;
  let available = 0,
    missing = 0,
    overlaps = 0;
  for (
    let n = Math.max(period.start, day(unit.start));
    n <= Math.min(period.finish, day(unit.end));
    n++
  ) {
    const slot = unit.inventory.get(n);
    if (slot?.overlap) overlaps++;
    if (slot?.record === null) continue;
    available++;
    const stay = slot?.record;
    if (!stay) continue;
    const row = channels.find((c) => c.channel === stay.channel);
    if (!row) continue;
    row.records.push(stay);
    row.nights++;
    if (!(stay.rate > 0)) missingRates++;
    if (stay.historical == null) missingEarnings++;
    if (!(stay.rate > 0) || (historical && stay.historical == null)) missing++;
    recordedOwner =
      recordedOwner == null || stay.historical == null ? null : recordedOwner + stay.historical;
    row.revenue += stay.rate;
    row.owner += historical
      ? (stay.historical ?? 0)
      : stay.rate * (1 - f.deduction / 100) * (1 - f.commission / 100);
  }
  return {
    unit,
    period,
    available,
    recordedOwner,
    missingRates,
    missingEarnings,
    missing,
    overlaps,
    channels,
    nights: sum(channels, 'nights'),
    revenue: sum(channels, 'revenue'),
    owner: sum(channels, 'owner'),
  };
}

// Historical bills remain relevant even if the unit's current management flags changed.
function unitEarnings(group) {
  if (group.some((row) => row.recordedOwner == null)) return { owner: null, after: null };
  const monthlyOwner = sum(group, 'recordedOwner') / group.length;
  const coverage = [];
  let expenses = 0;
  for (const service of services) {
    const costs = group
      .map(({ unit, period }) => unit.costs[period.id]?.[service])
      .filter((cost) => cost != null);
    if (!costs.length) continue;
    const average = costs.reduce((total, cost) => total + cost, 0) / costs.length;
    expenses += average;
    coverage.push({ service, months: costs.length, average });
  }
  return {
    owner: Math.round(monthlyOwner),
    after: coverage.length ? Math.round(monthlyOwner - expenses) : null,
    coverage,
  };
}

export function isFutureThroughMonth(filters, through) {
  return filters.period === 'Last 12 months' && filters.month > through.slice(0, 7);
}

export function unitScope(f, { units: source, through, years }) {
  if (isFutureThroughMonth(f, through)) {
    return { options: [], error: 'Through month cannot be later than ' + through.slice(0, 7) + '.' };
  }
  const periods = periodMonths(f, through, years);
  if (!periods.length)
    return { options: [], error: 'Select dates within the available history through ' + through + '.' };
  const units = source
    .filter(
      (u) =>
        (f.city === 'All cities' || f.city === u.city) && (f.type === null || f.type.includes(u.type)),
    )
    .map((u) => {
      const end = u.end || through;
      return {
        ...u,
        end,
        full: day(u.start) <= periods[0].start && day(end) >= periods[periods.length - 1].finish,
      };
    });
  const options = units
    .filter(
      (u) =>
        day(u.start) <= periods[periods.length - 1].finish &&
        day(u.end) >= periods[0].start &&
        (f.payment === 'All' || f.payment === u.payment) &&
        (f.eligibility === 'All eligible units' || u.full),
    )
    .map((u) => u.name);
  return { periods, units, options };
}

export function overview(f, data) {
  const { periods, units, options, error } = unitScope(f, data);
  if (error) return { error, options };
  const selected = new Set(f.unit ?? options);
  const peers = units.flatMap((unit) =>
    periods
      .filter((p) => p.finish >= day(unit.start) && p.start <= day(unit.end))
      .map((period) => ({ unit, period })),
  );
  const utilities = benchmark(peers, f);
  const rows = peers
    .filter(({ unit }) => selected.has(unit.name) && options.includes(unit.name))
    .map((pair) => sample(pair, f));
  if (!rows.length)
    return {
      options,
      utilities,
      error:
        f.type?.length === 0
          ? 'Select at least one unit type.'
          : f.unit?.length === 0
            ? 'Select at least one unit.'
            : 'No matching active units. Adjust the filters or reset your selection.',
    };
  function metrics(group) {
    const active = group.length,
      nights = sum(group, 'nights'),
      available = sum(group, 'available'),
      revenue = sum(group, 'revenue'),
      owner = sum(group, 'owner') / active;
    return {
      active,
      units: new Set(group.map((r) => r.unit)).size,
      nights: round(nights / active),
      occupancy: available ? round((100 * nights) / available) : null,
      adr: nights ? Math.round(revenue / nights) : null,
      revpar: available ? Math.round(revenue / available) : null,
      revenue: Math.round(revenue / active),
      owner: Math.round(owner),
      after: utilities?.total == null ? null : Math.round(owner - utilities.total),
    };
  }
  const detail = units.flatMap(({ id, name, city, type, full, estimated, start }) => {
    const group = rows.filter((r) => r.unit.id === id);
    return group.length
      ? [
          {
            id: 'unit-' + id,
            name,
            city,
            type,
            full,
            estimated,
            start,
            ...metrics(group),
            ...unitEarnings(group),
            missingRates: sum(group, 'missingRates'),
            missingEarnings: sum(group, 'missingEarnings'),
            overlaps: sum(group, 'overlaps'),
          },
        ]
      : [];
  });
  const full = detail.filter((u) => u.full).length;
  const summary = {
    id: 'summary',
    month: 'Summary',
    ...metrics(rows),
    full,
    partial: detail.length - full,
  };
  const monthly = periods.flatMap(({ id, month }) => {
    const group = rows.filter((r) => r.period.id === id);
    return group.length ? [{ id, month, ...metrics(group) }] : [];
  });
  const stays = rows.flatMap((r) => r.channels);
  const totalRevenue = sum(stays, 'revenue');
  const reservationCount = new Set(stays.flatMap((s) => s.records)).size;
  const channels = [...new Set(stays.map((s) => s.channel))].map((channel) => {
    const group = stays.filter((s) => s.channel === channel),
      nights = sum(group, 'nights'),
      reservations = new Set(group.flatMap((s) => s.records)).size,
      revenue = sum(group, 'revenue');
    return {
      id: channel,
      channel,
      reservations,
      nights,
      revenue,
      revenueMix: totalRevenue ? round((100 * revenue) / totalRevenue) : null,
      mix: reservationCount ? round((100 * reservations) / reservationCount) : 0,
      stay: reservations ? round(nights / reservations) : null,
      adr: nights ? Math.round(revenue / nights) : null,
      owner: Math.round(sum(group, 'owner')),
    };
  });
  return {
    options,
    utilities,
    summary,
    monthly,
    channels,
    detail,
    overlaps: sum(rows, 'overlaps'),
    missing: sum(rows, 'missing'),
    estimated: detail.filter((u) => u.estimated).length,
  };
}
