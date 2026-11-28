const assert = require('node:assert/strict');
const test = require('node:test');
const { createGuishanMatcher } = require('../api/_lib/guishan-doorplates');
const { createRealPriceReader } = require('../api/_lib/guishan-real-price');

const reference = {
  regions: {
    cities: [['桃園市', '桃園市'], ['新北市', '新北市']], districts: [['龜山區', '龜山區', '桃園市'], ['林口區', '林口區', '新北市']],
    oldCities: { 桃園縣: '桃園市' },
  },
  communities: {
    a: { community: { name: '甲乙花園', zone: 'A7' }, district: '龜山區' },
    b: { community: { name: '丙丁花園', zone: 'A8' }, district: '龜山區' },
  },
  names: { 甲乙: ['a'], 丙丁花園: ['b'] },
  doors: { '龜山區|示範1路2巷10號': 'a', '龜山區|示範1路2巷12號': 'b' },
};
const listing = { kind: 'agency', address: '龜山區示範一路２巷', title: 'A7【甲乙花園】兩房平車', floor: '8F/15F', layout: '2房(室)2廳1衛', area: 35 };
const transaction = { address: '桃園市龜山區示範一路二巷１０號八樓之２', date: '2026-08-15', floor: '八層，陽台', rooms: 2, halls: 2, baths: 1, use: '住家用', area: 34.9, price: 12000000, special: false };
const transactions = (rows) => async () => ({ rows, years: [2025, 2026], publishedDate: '2026-11-21', scope: 'district' });

test('community grouping prioritizes exact published doorplates and does not treat a nearby named community as the listing', () => {
  const engine = createGuishanMatcher(reference);
  assert.equal(engine.classify(listing).method, 'title');
  assert.equal(engine.classify({ ...listing, title: '近【甲乙花園】兩房' }).status, 'unknown');
  assert.equal(engine.classify({ ...listing, title: '甲乙花園、丙丁花園比較' }).status, 'conflict');
  assert.equal(engine.classify({ ...listing, address: '桃園縣龜山鄉示範一路二巷10號', title: '兩房' }).method, 'door');
  assert.equal(engine.classify({ ...listing, address: '示範一路2巷12號', community: '甲乙花園' }).status, 'conflict');
  assert.equal(engine.classify({ ...listing, title: '兩房', community: '刊登社區' }).status, 'listed');
  assert.equal(engine.classify({ ...listing, title: '兩房', community: '甲乙花園（內文所述）' }).key, 'a');
  assert.equal(engine.classify({ ...listing, title: '兩房', community: '甲乙花園（二期）' }).name, '甲乙花園（二期）');
});

test('A7 prioritizes verified communities and recognizes explicit detail fields while keeping road and station clues pending', () => {
  const engine = createGuishanMatcher(reference, {
    communities: [{ name: '示範新社區', aliases: ['示範花園'] }],
    doorplates: [{ name: '示範新社區', streets: { 文青二路: [100, 102] } }],
  });
  const unknown = { ...listing, title: '有陽台的兩房', address: '桃園市龜山區文青二路', community: '未列' };
  const byDoor = engine.describe({ ...unknown, address: '龜山區文青二路100號' });
  assert.equal(byDoor.marketArea.status, 'a7');
  assert.equal(byDoor.communityGroup.name, '示範新社區');
  assert.equal(byDoor.communityGroup.method, 'door');
  const byDetails = engine.describe({ ...unknown, summary: '看屋與其他：待約帶看；示範花園；開價未載' });
  assert.equal(byDetails.marketArea.status, 'a7');
  assert.equal(byDetails.communityGroup.method, 'details');
  const byAddressNote = engine.describe({ ...unknown, address: '龜山區文青二路（示範花園）' });
  assert.equal(byAddressNote.marketArea.status, 'a7');
  assert.equal(byAddressNote.communityGroup.method, 'listed');
  const areaOnly = engine.describe({ ...unknown, summary: '交通與生活：隔壁是示範花園' });
  assert.equal(areaOnly.communityGroup.status, 'unknown');
  assert.equal(areaOnly.marketArea.status, 'a7-review');
  assert.equal(engine.describe({ ...unknown, address: '', title: '近 A7 站的兩房' }).marketArea.status, 'a7-review');
  assert.equal(engine.describe({ ...unknown, community: '丙丁花園', title: '交通方便近 A7' }).marketArea.status, 'other');
  assert.equal(engine.describe({ ...unknown, address: '新北市林口區文青二路' }).marketArea.status, 'other');
});

test('same-community results preserve separate units and reject a different community, alley, floor, layout or special sale', async () => {
  const engine = createGuishanMatcher(reference);
  const reply = await engine.candidates(listing, transactions([
    transaction,
    { ...transaction, date: '2026-08-16' },
    { ...transaction, address: '桃園市龜山區示範一路2巷10號8樓之3' },
    { ...transaction, address: '桃園市龜山區示範一路2巷12號8樓' },
    { ...transaction, address: '桃園市龜山區示範一路3巷10號8樓' },
    { ...transaction, address: '桃園市龜山區示範一路2巷10號9樓', floor: '九層' },
    { ...transaction, address: '桃園市龜山區示範一路2巷10號8樓之5', rooms: 1 },
    { ...transaction, address: '桃園市龜山區示範一路2巷10號8樓之6', special: true },
    { ...transaction, address: '桃園市龜山區示範一路2巷10號8樓之7', baths: 2 },
  ]));
  assert.equal(reply.status, 'found');
  assert.equal(reply.level, 'unit');
  assert.equal(reply.total, 2);
  assert.equal(reply.candidates[0].date, '2026-08-16');
  assert.ok(reply.candidates[0].reasons.includes('同樓層'));
  assert.equal(reply.candidates.some((candidate) => candidate.bestMatch), false);
  assert.equal(Object.hasOwn(reply.candidates[0], 'score'), false);
});

test('a known community can suggest a comparable building while keeping other floors and units out of the result', async () => {
  const engine = createGuishanMatcher(reference);
  const differentFloor = { ...transaction, address: '桃園市龜山區示範一路二巷１０號九樓之２', floor: '九層' };
  const read = transactions([
    differentFloor,
    { ...differentFloor, address: '桃園市龜山區示範一路2巷10號7樓之3', floor: '七層' },
    { ...differentFloor, address: '桃園市龜山區示範一路2巷12號9樓' },
  ]);
  const reply = await engine.candidates(listing, read);
  assert.equal(reply.level, 'building');
  assert.equal(reply.total, 1);
  assert.equal(reply.candidates[0].address, '桃園市龜山區示範一路二巷１０號');
  assert.equal(reply.candidates[0].floor, '');
  assert.ok(reply.candidates[0].reasons.includes('其他樓層的實價紀錄'));
  assert.equal((await engine.candidates({ ...listing, title: '兩房' }, read)).status, 'no-match');
  assert.equal((await engine.candidates({ ...listing, address: '龜山區示範一路2巷10號' }, read)).status, 'no-match');
  assert.equal((await engine.candidates(listing, transactions([{ ...differentFloor, baths: 2 }]))).status, 'no-match');
});

test('road-only comparison needs exact road, floor and comparable area and never rewrites the original address', async () => {
  const engine = createGuishanMatcher();
  const unknown = { ...listing, title: '龜山兩房', address: '龜山區示範一路' };
  const reply = await engine.candidates(unknown, transactions([
    transaction,
    { ...transaction, address: '桃園市龜山區示範一街2巷10號8樓' },
    { ...transaction, address: '桃園市龜山區示範一路2巷11號8樓', area: 42 },
    { ...transaction, address: '桃園市龜山區示範一路2巷15號至35號' },
  ]));
  assert.equal(reply.total, 1);
  assert.equal(reply.candidates[0].address, transaction.address);
  assert.equal(unknown.address, '龜山區示範一路');
  for (const floor of ['未公開', '7F~9F/15F', '8F/15F、9F/15F']) {
    assert.equal((await engine.candidates({ ...unknown, floor }, transactions([transaction]))).status, 'insufficient');
  }
});

test('only the rental feed is used for rentals and incompatible individual-room types are removed', async () => {
  const engine = createGuishanMatcher();
  const lease = { kind: 'rent', address: '龜山區示範一路', title: '租屋', floor: '8F/15F', area: 5, layout: '分租套房' };
  const reply = await engine.candidates(lease, (kind) => {
    assert.equal(kind, 'rent');
    return transactions([{ ...transaction, area: 5, type: '獨立套房' }])();
  });
  assert.equal(reply.status, 'no-match');
  assert.equal((await engine.candidates(lease, async () => null)).status, 'unavailable');
});

test('sale and presale load every archive year from the matching district without leaking listings to the data host', async () => {
  const calls = [];
  const files = {
    'official-index.json': {
      publishedDate: '2026-11-21', yearFiles: {
        '龜山區-sale-2026.json': {}, '龜山區-sale-2025.json': {}, '龜山區-sale-2012.json': {},
        '龜山區-presale-2026.json': {}, '龜山區-presale-2012.json': {}, '林口區-presale-2026.json': {},
      },
      rentIndex: { file: 'official-exact-rents.json' },
    },
    '龜山區-sale-2026.json': [{ kind: 'sale', district: '龜山區', ...transaction }],
    '龜山區-sale-2025.json': [{ kind: 'sale', district: '龜山區', ...transaction, date: '2025-08-15' }],
    '龜山區-sale-2012.json': [{ kind: 'sale', district: '龜山區', ...transaction, date: '2012-08-15' }],
    '龜山區-presale-2026.json': [{ kind: 'presale', district: '龜山區', ...transaction, project: '甲乙花園', building: 'A棟1號' }],
    '龜山區-presale-2012.json': [{ kind: 'presale', district: '龜山區', ...transaction, date: '2012-08-15', project: '', building: '' }],
    'official-exact-rents.json': [
      ['龜山區', transaction.address, '2026-08-15', 28000, '', '', 35, '整層住家', '2房2廳1衛'],
      ['林口區', '其他地區', '2026-08-15', 28000, '', '', 35, '整層住家', '2房2廳1衛'],
      ['龜山區', transaction.address, '2024-08-15', 22000, '', '', 35, '整層住家', '2房2廳1衛'],
    ],
  };
  const load = createRealPriceReader(async (url, options) => {
    const filename = decodeURIComponent(new URL(url).pathname.split('/').at(-1));
    calls.push(filename);
    assert.equal(new URL(url).hostname, 'leshan-market.firebaseapp.com');
    assert.equal(options.redirect, 'error');
    assert.equal(Object.hasOwn(options.headers, 'Authorization'), false);
    return new Response(JSON.stringify(files[filename]), { headers: { 'Content-Type': 'application/json' } });
  });
  const [sale, presale, rent] = await Promise.all([load('sale'), load('presale'), load('rent')]);
  assert.deepEqual(sale.years, [2012, 2025, 2026]);
  assert.equal(sale.rows.length, 3);
  assert.deepEqual(presale.years, [2012, 2026]);
  assert.equal(presale.rows[1].building, 'A棟1號');
  assert.deepEqual(rent.years, [2025, 2026]);
  assert.equal(rent.rows.length, 1);
  assert.equal(rent.rows[0].price, 28000);
  assert.equal((await load('sale')).publishedDate, '2026-11-21');
  assert.equal(calls.filter((name) => name === 'official-index.json').length, 1);
});

test('presale history finds compatible units under the same project even when the listing has no registered-door match', async () => {
  const engine = createGuishanMatcher(reference);
  const presale = { ...transaction, date: '2021-09-15', project: '甲乙花園', building: 'A棟A2-08F號', address: '示範段105地號' };
  const read = (kind) => kind === 'sale' ? transactions([])() : transactions([
    presale,
    { ...presale, date: '2021-10-11', building: 'A棟A2-09F號', floor: '九層' },
    { ...presale, building: 'B棟B2-08F號', baths: 2 },
    { ...presale, building: 'A棟A3-08F號', project: '甲乙花園2' },
    { ...presale, building: 'A棟A4-08F號', special: true },
  ])();
  const reply = await engine.candidates(listing, read);
  assert.equal(reply.status, 'no-match');
  assert.equal(reply.presale.project, '甲乙花園');
  assert.equal(reply.presale.level, 'floor');
  assert.equal(reply.presale.total, 3);
  assert.deepEqual(reply.presale.candidates.map(({ building, site }) => [building, site]), [['A棟A2-08F號', '示範段105地號']]);
  assert.equal(Object.hasOwn(reply.presale.candidates[0], 'address'), false);
  const nearby = await engine.candidates({ ...listing, title: '近【甲乙花園】兩房' }, read);
  assert.equal(nearby.presale.status, 'project-unknown');
});

test('an older named sale without a published unit can be shown as project history without filling in a unit', async () => {
  const engine = createGuishanMatcher();
  const old = { ...transaction, date: '2015-08-15', project: '示範建案', building: '', address: '示範段', area: 41 };
  const read = (kind) => kind === 'presale' ? transactions([old])() : null;
  const reply = await engine.candidates({ ...listing, title: '示範建案兩房', floor: '' }, read);
  assert.equal(reply.status, 'insufficient');
  assert.equal(reply.presale.level, 'project');
  assert.equal(reply.presale.candidates[0].date, '2015-08-15');
  assert.equal(reply.presale.candidates[0].building, '');
  assert.equal(reply.presale.candidates[0].site, '示範段');
});

test('explicit remodeling uses the original room count with the same floor and area in sales and presales', async () => {
  const engine = createGuishanMatcher(reference);
  const house = { ...listing, title: '甲乙花園高樓3改2房', layout: '2房2廳1衛（原3房改2房）', areaText: '35 坪（不含車位）' };
  const original = { ...transaction, rooms: 3, parkingArea: null, parkingType: '', parkingPrice: 0 };
  const presale = { ...original, project: '甲乙花園', halls: 1, building: '', address: '示範段14.15地號A09-08F' };
  const read = (kind) => kind === 'sale' ? transactions([
    original,
    { ...original, address: '示範一路2巷10號9樓', floor: '九層' },
  ])() : transactions([
    presale,
    { ...presale, address: '示範段14.15地號A08-08F', area: 43 },
  ])();
  const reply = await engine.candidates(house, read);
  assert.equal(reply.level, 'unit');
  assert.equal(reply.total, 1);
  assert.equal(reply.candidates[0].address, original.address);
  assert.equal(reply.candidates[0].bestMatch, true);
  assert.ok(reply.candidates[0].reasons.includes('吻合刊登原 3 房'));
  assert.equal(reply.presale.level, 'floor');
  assert.equal(reply.presale.candidates[0].building, 'A09-08F');
  assert.equal(reply.presale.candidates[0].bestMatch, true);
  assert.ok(reply.presale.candidates[0].reasons.includes('戶別取自預售登錄位置'));

  const possibleRemodel = { ...house, title: '甲乙花園可3改2房', layout: '2房2廳1衛' };
  assert.equal((await engine.candidates(possibleRemodel, read)).status, 'no-match');

  const inconsistentUnit = { ...presale, address: '示範段14.15地號A09-11F' };
  const mismatch = await engine.candidates(house, (kind) => transactions(kind === 'sale' ? [original] : [inconsistentUnit])());
  assert.equal(mismatch.presale.candidates[0].building, '');
});

test('a less precise area match still appears without highlighting and unknown parking area is not treated as zero', async () => {
  const engine = createGuishanMatcher(reference);
  const near = await engine.candidates(listing, (kind) => transactions(kind === 'sale' ? [{ ...transaction, area: 34.5 }] : [])());
  assert.equal(near.status, 'found');
  assert.equal(near.candidates[0].bestMatch, undefined);

  const netListing = { ...listing, areaText: '35 坪（不含車位）' };
  const unknownParking = { ...transaction, parkingArea: null, parkingType: '坡道平面', parkingPrice: 0 };
  const unchecked = await engine.candidates(netListing, (kind) => transactions(kind === 'sale' ? [unknownParking] : [])());
  assert.equal(unchecked.candidates[0].area, null);
  assert.equal(unchecked.candidates[0].bestMatch, undefined);
});

test('a corrupted archived project name resolves only at its verified development site', async () => {
  const engine = createGuishanMatcher();
  const advertised = { ...listing, title: 'A7【興富發鉑悦鉑悅】C棟兩房', address: '龜山區文化一路' };
  const archived = { ...transaction, project: '鉑?', building: 'C棟02-08F號', address: '桃園市龜山區文化一路與文桃路交叉路口' };
  const result = await engine.candidates(advertised, (kind) => kind === 'sale' ? transactions([])() : transactions([
    archived,
    { ...archived, building: 'B棟02-08F號', address: '桃園市龜山區文化一路與文化五路交叉路口' },
  ])());
  assert.equal(engine.describe(advertised).marketArea.status, 'a7');
  assert.equal(result.presale.project, '興富發鉑悅');
  assert.equal(result.presale.total, 1);
  assert.equal(result.presale.candidates[0].building, 'C棟02-08F號');
});

test('archive reader exposes an unavailable year and picks up new archives automatically when the index changes', async (t) => {
  let now = Date.parse('2026-11-21T00:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const yearFiles = { '龜山區-presale-2015.json': {}, '龜山區-presale-2026.json': {} };
  let missing = true;
  let publishedDate = '2026-11-21';
  const fetcher = async (url) => {
    const name = decodeURIComponent(new URL(url).pathname.split('/').at(-1));
    if (missing && name === '龜山區-presale-2015.json') return new Response('', { status: 503 });
    const body = name === 'official-index.json' ? { publishedDate, yearFiles } :
      [{ kind: 'presale', district: '龜山區', ...transaction, project: '甲乙花園' }];
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  };
  const load = createRealPriceReader(fetcher);
  const partial = await load('presale');
  assert.deepEqual(partial.years, [2026]);
  assert.deepEqual(partial.missingYears, [2015]);
  missing = false;
  now += 5 * 60 * 1000 + 1;
  assert.deepEqual((await load('presale')).years, [2015, 2026]);
  yearFiles['龜山區-presale-2027.json'] = {};
  publishedDate = '2027-01-11';
  now = Date.parse('2027-01-11T00:00:00Z');
  assert.deepEqual((await load('presale')).years, [2015, 2026, 2027]);
});
