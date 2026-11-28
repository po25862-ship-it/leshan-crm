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

test('readers use the published two-year files and filter the rental feed without leaking listings to the data host', async () => {
  const calls = [];
  const files = {
    'official-index.json': {
      publishedDate: '2026-11-21', yearFiles: { '龜山區-sale-2026.json': {}, '龜山區-sale-2025.json': {}, '龜山區-sale-2024.json': {} },
      rentIndex: { file: 'official-exact-rents.json' },
    },
    '龜山區-sale-2026.json': [{ kind: 'sale', district: '龜山區', ...transaction }],
    '龜山區-sale-2025.json': [{ kind: 'sale', district: '龜山區', ...transaction, date: '2025-08-15' }],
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
  const [sale, rent] = await Promise.all([load('sale'), load('rent')]);
  assert.equal(sale.rows.length, 2);
  assert.equal(rent.rows.length, 1);
  assert.equal(rent.rows[0].price, 28000);
  assert.equal((await load('sale')).publishedDate, '2026-11-21');
  assert.equal(calls.filter((name) => name === 'official-index.json').length, 1);
});
