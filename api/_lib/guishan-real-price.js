const baseUrl = 'https://leshan-market.firebaseapp.com/realprice/';
const refreshAfter = 60 * 60 * 1000;
const retryAfter = 5 * 60 * 1000;
const maxBytes = 8_000_000;

async function readJson(filename, fetcher) {
  const response = await fetcher(baseUrl + encodeURIComponent(filename), {
    headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(6500),
  });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('real_price_feed_unavailable');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error('real_price_feed_too_large');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
}

function translatedRents(rows, years) {
  return rows.flatMap((row) => {
    if (!Array.isArray(row) || row[0] !== '龜山區' || typeof row[1] !== 'string' || typeof row[2] !== 'string'
      || !years.includes(Number(row[2].slice(0, 4)))) return [];
    return [{ address: row[1], date: row[2], price: row[3], area: row[6], type: row[7], layout: row[8] }];
  });
}

function createRealPriceReader(fetcher = fetch) {
  const cache = new Map();

  function cached(key, read) {
    const current = cache.get(key);
    if (current && current.expiresAt > Date.now()) return current.pending || Promise.resolve(current.data);
    const entry = { data: current?.data || null, expiresAt: Infinity };
    cache.set(key, entry);
    entry.pending = Promise.resolve().then(read).then((data) => {
      entry.data = data;
      entry.expiresAt = Date.now() + refreshAfter;
      return data;
    }).catch(() => {
      entry.expiresAt = Date.now() + retryAfter;
      entry.data = entry.data ? { ...entry.data, stale: true } : null;
      return entry.data;
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  }

  return function loadGuishanRealPrice(kind) {
    return cached(kind, async () => {
      const index = await cached('index', () => readJson('official-index.json', fetcher));
      if (!index || index.stale || !/^\d{4}-\d{2}-\d{2}$/.test(index.publishedDate)) throw new Error('real_price_index_unavailable');
      const saleFiles = Object.keys(index.yearFiles || {}).filter((key) => /^龜山區-sale-\d{4}\.json$/.test(key)).sort().reverse().slice(0, 2);
      const years = saleFiles.map((filename) => Number(filename.slice(-9, -5)));
      if (!years.length) throw new Error('real_price_years_unavailable');
      let rows;
      if (kind === 'rent') {
        const filename = 'official-exact-rents.json';
        if (index.rentIndex?.file !== filename) throw new Error('rental_feed_unavailable');
        const rentFile = await readJson(filename, fetcher);
        rows = translatedRents(rentFile, years);
      } else {
        const files = await Promise.all(saleFiles.map((filename) => readJson(filename, fetcher)));
        if (files.some((file) => !Array.isArray(file) || !file.length)) throw new Error('sale_feed_incomplete');
        rows = files.flat().filter((row) => row?.kind === 'sale' && row.district === '龜山區' && row.special === false);
      }
      if (!rows.length) throw new Error('real_price_feed_empty');
      return { rows, years, publishedDate: index.publishedDate, scope: 'district', stale: false };
    });
  };
}

module.exports = { createRealPriceReader, loadGuishanRealPrice: createRealPriceReader() };
