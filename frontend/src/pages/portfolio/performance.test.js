import { defaultFilters, overview, prepare } from './performance';
const rental = {
  unit_id: 1,
  arrival: '2025-01-30',
  departure: '2025-02-03',
  channel: 'Airbnb',
  kind: 'guest',
  rate: 1000,
  base: 3600,
  commission: 720,
};
const unit = {
  id: 1,
  name: 'Test',
  city: 'Playa',
  type: 'Studio',
  payment: 'CLIENT',
  start: null,
  end: '2025-02-28',
  CFE: 1,
  cycle: 'BiMonthly',
};
const report = (changes = {}, stays = [rental]) =>
  overview(
    { ...defaultFilters({ through: '2025-12-31' }), ...changes },
    prepare({
      units: [unit],
      stays,
      bills: [{ unit_id: 1, service: 'CFE', month: '2025-02', amount: 800 }],
      through: '2025-12-31',
    }),
  );
test('estimated start, checkout exclusion, monthly allocation and distinct stays', () => {
  const result = report({ model: 'Historical earnings' });
  expect(result.summary).toMatchObject({ active: 2, full: 0, revenue: 2000, owner: 1440 });
  expect(result.channels[0]).toMatchObject({ reservations: 1, nights: 4 });
  expect(result.detail[0].estimated).toBe(true);
  expect(report({ eligibility: 'Full-period units only' }).error).toBeTruthy();
  expect(report().summary.owner).toBe(1488);
});
test('blocks and owner stays remove availability, repeated reservations do not double count', () => {
  const result = report({}, [
    rental,
    rental,
    { ...rental, kind: 'owner', arrival: '2025-02-03', departure: '2025-02-05' },
    { ...rental, kind: 'block', arrival: '2025-02-04', departure: '2025-02-06' },
  ]);
  expect(result.summary.occupancy).toBe(14.8);
  expect(result.summary.revenue).toBe(2000);
  expect(result.overlaps).toBe(4);
});
test('independent utility coverage and missing bills', () => {
  const f = { city: 'Playa', type: ['Studio'], included: ['CFE'], channel: 'Private' };
  expect(report(f).utilities.total).toBe(400);
  expect(report({ ...f, included: ['Water'] }).utilities.total).toBeNull();
  expect(report(f).summary.revenue).toBe(0);
});

test('deducts only services with coverage and suppresses empty estimates', () => {
  const filters = { city: 'Playa', type: ['Studio'] };
  const result = report(filters);
  expect(result.utilities.total).toBe(400);
  expect(result.summary.after).toBe(result.summary.owner - 400);
  expect(report({ ...filters, included: [] }).summary.after).toBeNull();
});

test('unit options follow period, city, type, payment and eligibility without narrowing to the selection', () => {
  const base = { ...unit, start: '2025-01-01', end: null, city: 'Playa del Carmen', type: '1 Bdr' };
  const data = prepare({
    units: [
      {},
      { start: '2026-04-01' },
      { end: '2025-12-31' },
      { city: 'Tulum' },
      { type: 'Studio' },
      { payment: 'OWNERS2' },
    ].map((extra, id) => ({ ...base, ...extra, id, name: 'Unit ' + id })),
    stays: [rental],
    bills: [],
    through: '2026-12-31',
  });
  const filters = { ...defaultFilters(data), city: base.city, type: ['1 Bedroom'], unit: ['Unit 0'] };
  expect(filters.year).toBe('2026');
  expect(overview(filters, data).options).toEqual(['Unit 0', 'Unit 1', 'Unit 5']);
  expect(
    overview({ ...filters, payment: 'CLIENT', eligibility: 'Full-period units only' }, data).options,
  ).toEqual(['Unit 0']);
});

test('custom months include both boundaries and allow a single month', () => {
  const range = { period: 'Custom period', start: '2025-01', end: '2025-02' };
  expect(report(range).channels[0].nights).toBe(4);
  expect(report({ ...range, end: '2025-01' }).channels[0].nights).toBe(2);
  expect(report({ ...range, start: '2025-02' }).channels[0].nights).toBe(2);
  expect(report({ ...range, start: '2025-03' }).error).toBeTruthy();
});

test('channel revenue mix uses filtered room revenue independently of reservation counts', () => {
  const stays = [
    rental,
    { ...rental, channel: 'Private', arrival: '2025-02-03', departure: '2025-02-05' },
  ];
  const { channels } = report({}, stays);
  expect(channels.map((c) => c.mix)).toEqual([50, 50]);
  expect(channels.map((c) => c.revenueMix)).toEqual([66.7, 33.3]);
  expect(report({ channel: 'Private' }, stays).channels[0].revenueMix).toBe(100);
  expect(report({ channel: 'Private' }).channels[0].revenueMix).toBeNull();
});

test('unit comparison uses recorded earnings and each available service average', () => {
  const bills = [
    { unit_id: 1, month: '2025-02', service: 'CFE', amount: 800 },
    ...['2025-01', '2025-02'].flatMap((month) => [
      { unit_id: 1, month, service: 'Water', amount: 0 },
      { unit_id: 1, month, service: 'Internet', amount: 200 },
    ]),
  ];
  const compare = (payments, stay = rental, changes = {}) => {
    const data = prepare({
      units: [{ ...unit, Water: 1, Internet: 1 }],
      stays: [stay],
      bills: payments,
      through: '2025-12-31',
    });
    return overview({ ...defaultFilters(data), city: 'Playa', type: ['Studio'], ...changes }, data)
      .detail[0];
  };
  const actual = compare(bills);
  expect(actual).toMatchObject({ owner: 1440, after: 840 });
  expect(compare(bills, rental, { model: 'Historical earnings', included: [], commission: 90 })).toEqual(
    actual,
  );
  expect(compare(bills.slice(0, -1)).after).toBe(840);
  expect(compare(bills.slice(0, 1)).after).toBe(1040);
  expect(compare([bills[1]]).after).toBe(1440);
  expect(compare([]).after).toBeNull();
  expect(compare([...bills.slice(0, -1), { ...bills[4], amount: 400 }]).after).toBe(740);
  expect(compare(bills, { ...rental, base: null })).toMatchObject({ owner: null, after: null });
});

test('unit warnings identify incomplete rates, missing commissions and overlapping nights', () => {
  const stay = { ...rental, rate: null, commission: null };
  expect(report({}, [stay, stay]).detail[0]).toMatchObject({
    missingRates: 4,
    missingEarnings: 4,
    overlaps: 4,
    estimated: true,
  });
});

describe('Last 12 months', () => {
  const data = prepare({
    units: [{ ...unit, start: '2024-01-01', end: null }],
    stays: [rental, { ...rental, arrival: '2026-12-19', departure: '2026-12-23' }],
    bills: [],
    through: '2026-12-20',
  });
  const rolling = (month) =>
    overview({ ...defaultFilters(data), period: 'Last 12 months', month }, data);

  test.each(['2027-01', '2027-06'])(
    'rejects future Through month %s without partial results',
    (month) => {
      const result = rolling(month);
      expect(result.error).toMatch(/Through month.*2026-12/);
      expect(result.monthly).toBeUndefined();
      expect(result.summary).toBeUndefined();
    },
  );

  test('includes the cutoff month only through the last reportable night', () => {
    const result = rolling('2026-12');
    expect(result.monthly).toHaveLength(12);
    expect(result.monthly[11]).toMatchObject({ id: '2026-12', nights: 2, occupancy: 10 });
  });

  test.each([
    ['2025-12', '2025-01'],
    ['2026-06', '2025-07'],
  ])('includes exactly twelve months through %s', (month, first) => {
    const result = rolling(month);
    expect(result.monthly).toHaveLength(12);
    expect(result.monthly[0].id).toBe(first);
    expect(result.monthly[11].id).toBe(month);
  });

  test('rejects insufficient history even when management began earlier', () => {
    expect(rolling('2025-11').error).toMatch(/available history/);
  });
});
