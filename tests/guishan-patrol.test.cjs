const assert = require('node:assert/strict');
const test = require('node:test');
const { createGuishanMatcher } = require('../api/_lib/guishan-doorplates');
const { reviewEntry } = require('../api/_lib/guishan-availability');
const { buildGroups, communityInventory, diffCatalog, internalMatches, mergeMembership,
  parkingType, reconcilePartial, splitMembership, withRecentDiscoveries } = require('../api/_lib/guishan-patrol-model');

const matcher = createGuishanMatcher({
  communities: { sample: { community: { name: '甲乙花園', zone: 'A7' }, district: '龜山區' } },
  names: { 甲乙花園: ['sample'] },
  doors: { '龜山區|示範1路2巷10號': 'sample' },
});
const plan = { groups: [], isolated: [] };
const now = Date.parse('2026-11-29T13:00:00+08:00');

function row(id, overrides = {}) {
  const listing = {
    key: '永慶:agency:' + id, kind: 'agency', source: '永慶', title: '甲乙花園兩房平車',
    address: '桃園市龜山區示範一路2巷10號8樓之2', community: '甲乙花園',
    url: 'https://buy.yungching.com.tw/house/' + id, price: 1280, area: 35.1,
    floor: '8/15', layout: '2房2廳1衛', date: '2026-11-29 07:35', lastSeen: '2026-11-29 07:35',
    ...overrides,
  };
  return { ...listing, ...matcher.describe(listing) };
}

test('confirmed groups retain sources, earliest discovery and price range while plausible duplicates remain separate', () => {
  const first = row('1', { date: '2026-11-28 09:31' });
  const second = row('2', { source: '信義', price: 1258 });
  const hinted = row('3', { address: '桃園市龜山區示範一路2巷', area: 35.2 });
  const wrongUnit = row('4', { address: '桃園市龜山區示範一路2巷10號8樓之3' });
  const differentBasis = row('5', { areaText: '35.1 坪（扣除車位）' });
  const rent = row('6', { kind: 'rent', price: 26000 });
  const model = buildGroups([first, second, hinted, wrongUnit, differentBasis, rent], plan, matcher);
  const group = model.assigned.get(first.key);
  assert.deepEqual(group.keys, [second.key, first.key]);
  assert.equal(group.firstSeen, first.date);
  assert.equal(group.minPrice, 1258);
  assert.equal(group.maxPrice, 1280);
  assert.notEqual(model.assigned.get(wrongUnit.key).id, group.id);
  assert.notEqual(model.assigned.get(differentBasis.key).id, group.id);
  assert.notEqual(model.assigned.get(rent.key).id, group.id);
  assert.equal(model.suggestions.some((pair) => pair.keys.includes(hinted.key) &&
    pair.keys.some((key) => group.keys.includes(key))), true);
  const edited = mergeMembership(plan, [...group.keys, hinted.key], 'manual-first');
  const grouped = buildGroups([first, second, hinted], edited, matcher);
  assert.equal(grouped.assigned.get(hinted.key).keys.length, 3);
  const afterSplit = buildGroups([first, second, hinted], splitMembership(edited, [first.key]), matcher);
  assert.equal(afterSplit.assigned.get(first.key).keys.length, 1);
  assert.equal(afterSplit.assigned.get(second.key).keys.length, 2);
});

test('internal reminders prove exact cases using source links or published unit and ignore closed cases', () => {
  const first = row('1');
  const hinted = row('2', { address: '龜山區示範一路2巷' });
  const separate = row('3', { address: '龜山區示範一路2巷10號10樓之2', floor: '10/15' });
  const fields = { listingNo: 'CASE-01', store: '測試店', floor: '8/15', communityName: '甲乙花園', layout: '2/2/1', titlePing: 35.05 };
  const model = buildGroups([first, hinted, separate], plan, matcher);
  const results = internalMatches([first, hinted, separate], [
    { ...fields, id: 'active', status: 'active', address: '龜山區示範一路2巷10號8樓之2' },
    { ...fields, id: 'link', websiteUrl: hinted.url + '?utm_source=test', status: 'active' },
    { ...fields, id: 'sold', status: 'sold', websiteUrl: separate.url },
  ], model, matcher);
  assert.equal(results[first.key].find(({ id }) => id === 'active').exact, true);
  assert.equal(results[hinted.key].find(({ id }) => id === 'active').exact, false);
  assert.equal(results[hinted.key].find(({ id }) => id === 'link').exact, true);
  assert.equal(results[separate.key], undefined);
});

test('four matching listings produce one suggestion and retain off-market members', () => {
  const common = { address: '龜山區示範一路2巷', area: 35.83 };
  const sources = [
    row('1', { ...common, availability: { reason: 'unreachable', reviewedAt: now } }),
    row('2', { ...common, availability: { reason: 'unreachable', reviewedAt: now } }),
    row('3', { ...common, availability: { reason: 'unreachable', reviewedAt: now } }),
    row('4', common),
  ];
  const model = buildGroups(sources, plan, matcher);
  assert.equal(model.groups.length, 4);
  assert.equal(model.suggestions.length, 1);
  assert.deepEqual(model.suggestions[0].memberKeys, [sources[3].key, ...sources.slice(0, 3).map((item) => item.key)]);
  assert.equal(model.suggestions[0].areaDifference, 0);
  assert.equal(buildGroups(sources.map((item) => ({ ...item, availability: { reason: 'manual', reviewedAt: now } })), plan, matcher).suggestions.length, 0);
});

test('a listing with an undisclosed door cannot join listings with two different explicit units', () => {
  const a = row('1');
  const b = row('2', { address: '龜山區示範一路2巷' });
  const c = row('3', { address: '龜山區示範一路2巷10號8樓之3' });
  const model = buildGroups([a, b, c], plan, matcher);
  assert.equal(model.suggestions.length, 1);
  assert.equal(model.suggestions[0].memberKeys.length, 2);
  assert.ok(model.suggestions[0].memberKeys.includes(b.key));
  assert.ok(!(model.suggestions[0].memberKeys.includes(a.key) && model.suggestions[0].memberKeys.includes(c.key)));
});

test('a scheduled snapshot records actual changes and keeps sale inventory separate from rentals', () => {
  const reduce = row('1', { price: 1380 });
  const raise = row('2', { price: 1350 });
  const stale = row('3', { date: '2026-11-27 08:20' });
  const returned = row('4');
  const missing = row('5');
  const unknown = row('6', { priceReview: true });
  const latest = [
    { ...reduce, price: 1280 }, { ...raise, price: 1450 }, stale, returned,
    { ...unknown, priceReview: false }, row('7', { date: '2026-11-29 12:15' }),
  ];
  const pending = new Map([[returned.key, reviewEntry(returned, 'snapshot', now - 3600000)]]);
  const events = diffCatalog([reduce, raise, missing, unknown], latest, pending, [missing], now, now - 3600000);
  assert.deepEqual(events.map(({ type }) => type), ['reduced', 'raised', 'collected', 'returned', 'added', 'pending']);
  assert.deepEqual(events[0], {
    key: reduce.key, type: 'reduced', at: now, before: 1380, after: 1280, title: reduce.title,
    kind: 'agency', source: reduce.source, address: reduce.address, community: reduce.community,
  });
  const seeded = withRecentDiscoveries(events, latest, now - 3 * 86400000, now, [
    { ...missing, availability: { reviewedAt: now } },
  ]);
  assert.equal(seeded.filter((event) => event.key === missing.key && event.type === 'pending').length, 1);
  const inventory = communityInventory(buildGroups([latest[0], latest[1], row('8', { kind: 'rent' })], plan, matcher).groups, [], now);
  assert.equal(inventory.length, 1);
  assert.equal(inventory[0].units, 1);
  assert.equal(inventory[0].listings, 2);
  assert.equal(parkingType('本戶不含車位，平面車位可另租'), 'none');
});

test('community sales read only comparable same-community purchases and respect room count', async () => {
  const current = new Date().toISOString().slice(0, 10);
  const base = {
    address: row('1').address, date: current, floor: '八層', price: 12450000, area: 35.1,
    rooms: 2, halls: 2, baths: 1, special: false,
  };
  const response = await matcher.communitySales('sample', async (kind) => {
    assert.equal(kind, 'sale');
    return { rows: [base, base, { ...base, price: 15500000, rooms: 3 },
      { ...base, price: 8000000, special: true },
      { ...base, address: '龜山區示範一路2巷12號8樓之2' },
    ], years: [2026], publishedDate: current };
  }, 2);
  assert.equal(response.count, 1);
  assert.equal(response.sales[0].price, 12450000);
  assert.equal(response.sales[0].rooms, 2);
  assert.equal(response.sales[0].halls, 2);
  assert.equal(response.sales[0].baths, 1);
});

test('community area limits apply before the eight-row display cap and keep inclusive endpoints', async () => {
  const date = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const base = { address: row('1').address, floor: '八層', rooms: 2, halls: 2, baths: 1, special: false };
  const newerOutside = Array.from({ length: 10 }, (_, index) => ({
    ...base, date: date(index + 1), price: 15000000 + index, area: 39,
  }));
  const lower = { ...base, date: date(18), price: 12500000, area: 30.48 };
  const upper = { ...base, date: date(20), price: 13500000, area: 34.27 };
  const unknownArea = { ...base, date: date(21), price: 13000000, area: null };
  const otherLayout = { ...base, date: date(17), price: 13000000, area: 33, rooms: 3 };
  const read = async () => ({ rows: [...newerOutside, lower, upper, unknownArea, otherLayout], years: [2026], publishedDate: date(0) });
  const compared = await matcher.communitySales('sample', read, 2, { minArea: 30.48, maxArea: 34.27 });
  assert.equal(compared.count, 2);
  assert.deepEqual(compared.sales.map(({ area, rooms, halls, baths }) => [area, rooms, halls, baths]), [
    [30.48, 2, 2, 1], [34.27, 2, 2, 1],
  ]);
  const unlimited = await matcher.communitySales('sample', read);
  assert.equal(unlimited.count, 14);
  assert.equal(unlimited.sales.length, 8);
});

test('a partial scan keeps unseen verified listings and only restores a missing listing with a fresh sighting', () => {
  const recent = row('1', { lastSeen: '2026-11-29 10:15' });
  const missing = row('2');
  const archived = row('3');
  const fresh = row('4', { date: '2026-11-29 12:50', lastSeen: '2026-11-29 12:50' });
  const entries = new Map([[archived.key, reviewEntry(archived, 'snapshot', now - 3600000)]]);
  const earlierPrice = { ...recent, price: 1300, lastSeen: '2026-11-29 09:15' };
  const partial = reconcilePartial([recent, missing], [earlierPrice, archived, fresh], entries);
  assert.deepEqual(partial, [recent, missing, fresh]);
  const reappeared = { ...archived, lastSeen: '2026-11-29 12:45' };
  assert.deepEqual(reconcilePartial(partial, [reappeared], entries), [recent, missing, reappeared, fresh]);
});
