const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkListing, currentAvailability, missingFromComparableSnapshot, probeListings, reviewEntry } = require('../api/_lib/guishan-availability');

const listing = {
  key: '永慶:agency:321', source: '永慶', id: '321', kind: 'agency',
  url: 'https://buy.yungching.com.tw/house/321', lastSeen: '2026-11-29 07:15',
};
const now = Date.parse('2026-11-29T07:30:00+08:00');

test('snapshot absences are recorded only for a source and type with comparable coverage', () => {
  const rows = Array.from({ length: 10 }, (_, id) => ({ ...listing, key: `永慶:agency:${id}` }));
  const other = { ...listing, key: '591:rent:1', kind: 'rent', source: '591' };
  assert.deepEqual(missingFromComparableSnapshot([...rows, other], rows.slice(1)), [rows[0]]);
  assert.deepEqual(missingFromComparableSnapshot(rows, rows.slice(4)), []);
});

test('only the canonical listing URL provides status evidence', async () => {
  const status = (value) => async (url, options) => {
    assert.equal(url, listing.url);
    assert.equal(options.redirect, 'manual');
    return new Response('<html><head><title>兩房平車 | 永慶不動產</title></head></html>', { status: value });
  };
  for (const code of [404, 410]) assert.equal(await checkListing(listing, status(code)), 'missing');
  for (const code of [302, 403, 429, 503]) assert.equal(await checkListing(listing, status(code)), 'unknown');
  assert.equal(await checkListing(listing, status(200)), 'available');
  assert.equal(await checkListing({ ...listing, url: 'https://buy.yungching.com.tw/' }, () => assert.fail()), 'unknown');
});

test('explicit Yongching and Sinyi removal pages are detected even when the page can be opened', async () => {
  const page = (title, extras = '', status = 200) => async () =>
    new Response('<html><head><title>' + title + '</title></head><body>' + extras + '</body></html>', { status });
  assert.equal(await checkListing(listing, page('物件已下架 | 永慶房仲網', '推薦另一筆仍可開啟的物件')), 'removed');
  assert.equal(await checkListing(listing, page('物件已下架 &#124;&nbsp;永慶房仲網')), 'removed');
  assert.equal(await checkListing(listing, page('兩房平車 | 永慶不動產', '<a>其他物件已下架</a>')), 'available');
  assert.equal(await checkListing(listing, page('Just a moment...')), 'unknown');
  assert.equal(await checkListing(listing, page('網站存取驗證')), 'unknown');
  const sinyi = { source: '信義', kind: 'agency', id: 'AB12', url: 'https://www.sinyi.com.tw/buy/house/AB12?breadcrumb=list' };
  assert.equal(await checkListing(sinyi, page('頁面不存在 - 信義房屋', '', 404)), 'removed');
  assert.equal(await checkListing(sinyi, page('頁面不存在 - 信義房屋')), 'removed');
  const verified = await probeListings([listing], {}, now, async () => 'removed');
  assert.equal(verified.reviews[0].reason, 'source-removed');
  assert.deepEqual(verified.probeEvidence, {});
});

test('a listing needs two separate missing responses and a successful response resets the count', async () => {
  const missing = async () => 'missing';
  const tenMinutes = 600_000;
  const first = await probeListings([listing], {}, now, missing);
  assert.deepEqual(first.reviews, []);
  assert.equal(first.probeEvidence[listing.key], now);
  const immediate = await probeListings([listing], first, now + 1000, () => assert.fail());
  assert.deepEqual(immediate.reviews, []);
  const repeated = await probeListings([listing], first, now + tenMinutes, missing);
  assert.equal(repeated.reviews[0].listing, listing);
  assert.equal(repeated.reviews[0].reason, 'unreachable');
  assert.deepEqual(repeated.probeEvidence, {});
  const back = await probeListings([listing], first, now + tenMinutes, async () => 'available');
  assert.deepEqual(back.probeEvidence, {});
});

test('new source sightings clear automatically queued reviews while manual moves stay in the queue', () => {
  assert.equal(currentAvailability(reviewEntry(listing, 'snapshot', now), listing), null);
  const unreachable = reviewEntry(listing, 'unreachable', now);
  assert.equal(currentAvailability(unreachable, listing).reason, 'unreachable');
  assert.equal(currentAvailability(unreachable, { ...listing, lastSeen: '2026-11-29 07:45' }), null);
  assert.equal(currentAvailability(reviewEntry(listing, 'manual', now), listing).reason, 'manual');
  assert.equal(currentAvailability(reviewEntry(listing, 'manual', now, 'restored'), listing), null);
});
