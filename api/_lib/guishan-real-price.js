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

function archiveFiles(index, kind) {
  const pattern = kind === 'presale' ? /^龜山區-presale-(\d{4})\.json$/ : /^龜山區-sale-(\d{4})\.json$/;
  return Object.keys(index.yearFiles || {}).flatMap((name) => {
    const year = pattern.exec(name)?.[1];
    return year ? [{ name, year: Number(year) }] : [];
  }).sort((a, b) => a.year - b.year);
}

async function readArchive(filename, kind, fetcher) {
  const file = await readJson(filename, fetcher);
  if (!Array.isArray(file) || !file.length) throw new Error('real_price_archive_incomplete');
  return file.flatMap((row) => {
    if (row?.kind !== kind || row.district !== '龜山區' || row.special !== false) return [];
    const { id, address, date, floor, type, use, area, price, parkingArea, parkingType, parkingPrice, rooms, halls, baths, project, building } = row;
    return [{ id, address, date, floor, type, use, area, price, parkingArea, parkingType, parkingPrice, rooms, halls, baths, project, building }];
  });
}

function createRealPriceReader(fetcher = fetch) {
  const cache = new Map();

  function cached(key, read) {
    const current = cache.get(key);
    if (current && current.expiresAt > Date.now()) return current.pending || Promise.resolve(current.data);
    const entry = { data: current?.data || null, expiresAt: Infinity };
    cache.set(key, entry);
    entry.pending = Promise.resolve().then(() => read(entry.data)).then((data) => {
      entry.data = data;
      entry.expiresAt = Date.now() + (data?.missingYears?.length ? retryAfter : refreshAfter);
      return data;
    }).catch(() => {
      entry.expiresAt = Date.now() + retryAfter;
      entry.data = entry.data ? { ...entry.data, stale: true } : null;
      return entry.data;
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  }

  return function loadGuishanRealPrice(kind) {
    return cached(kind, async (previous) => {
      const index = await cached('index', () => readJson('official-index.json', fetcher));
      if (!index || index.stale || !/^\d{4}-\d{2}-\d{2}$/.test(index.publishedDate)) throw new Error('real_price_index_unavailable');
      const archive = archiveFiles(index, kind);
      if (!archive.length) throw new Error('real_price_years_unavailable');
      const source = { publishedDate: index.publishedDate, scope: 'district', stale: false };
      const version = JSON.stringify([index.version, index.publishedDate,
        kind === 'rent' ? [index.rentIndex, ...archive.slice(-2)] : archive.map(({ name }) => [name, index.yearFiles[name]])]);
      if (previous?.version === version && !previous.missingYears?.length) {
        return previous.stale ? { ...previous, stale: false } : previous;
      }
      if (kind === 'rent') {
        const filename = 'official-exact-rents.json';
        if (index.rentIndex?.file !== filename) throw new Error('rental_feed_unavailable');
        const rentFile = await readJson(filename, fetcher);
        const years = archive.slice(-2).map(({ year }) => year);
        if (!Array.isArray(rentFile)) throw new Error('rental_feed_unavailable');
        const rows = translatedRents(rentFile, years);
        if (!rows.length) throw new Error('real_price_feed_empty');
        return { ...source, rows, years, version };
      }

      const results = await Promise.allSettled(archive.map(({ name }) => readArchive(name, kind, fetcher)));
      const years = [];
      const missingYears = [];
      const rows = [];
      for (const [i, result] of results.entries()) {
        if (result.status === 'fulfilled') {
          years.push(archive[i].year);
          rows.push(...result.value);
        } else {
          missingYears.push(archive[i].year);
        }
      }
      if (!years.length || (missingYears.length && previous?.years.length && !previous.missingYears?.length)) {
        throw new Error('real_price_archive_incomplete');
      }
      return { ...source, rows, years, missingYears, version };
    });
  };
}

module.exports = { createRealPriceReader, loadGuishanRealPrice: createRealPriceReader() };
