const repeatInterval = 10 * 60 * 1000;
const evidenceLifetime = 7 * 24 * 60 * 60 * 1000;
const probeLimit = 12;
const maxPageHeadBytes = 64 * 1024;
const removedPageTitles = {
  永慶: /^物件已下架\s*[|｜-]\s*永慶房仲網$/,
  信義: /^頁面不存在\s*[-–—|｜]\s*信義房屋$/,
};

// A partial source group is insufficient evidence that any of its listings disappeared.
function missingFromComparableSnapshot(before, after) {
  const group = ({ source, kind }) => `${source}:${kind}`;
  const count = (rows) => {
    const groups = new Map();
    for (const row of rows) groups.set(group(row), (groups.get(group(row)) || 0) + 1);
    return groups;
  };
  const beforeCounts = count(before);
  const afterCounts = count(after);
  const currentKeys = new Set(after.map(({ key }) => key));
  return before.filter((row) => !currentKeys.has(row.key) &&
    (afterCounts.get(group(row)) || 0) >= .85 * beforeCounts.get(group(row)));
}

function reviewEntry(listing, reason, reviewedAt, status = 'review') {
  return { listing, reason, reviewedAt, status };
}

function currentAvailability(entry, listing) {
  if (!entry || entry.status !== 'review' || (entry.reason === 'snapshot' && listing)) return null;
  const seen = listing?.lastSeen;
  if (['unreachable', 'source-removed'].includes(entry.reason) && seen && seen > entry.listing.lastSeen &&
      Date.parse(seen.replace(' ', 'T') + ':00+08:00') > entry.reviewedAt) return null;
  return { reason: entry.reason, reviewedAt: entry.reviewedAt };
}

function listingEndpoint({ source, kind, id }) {
  if (!/^[a-z\d_-]{1,40}$/i.test(id)) return null;
  const endpoints = {
    '591:rent': `https://rent.591.com.tw/${id}`,
    '591:owner': `https://sale.591.com.tw/home/house/detail/2/${id}.html`,
    '永慶:agency': `https://buy.yungching.com.tw/house/${id}`,
    '信義:agency': `https://www.sinyi.com.tw/buy/house/${id}`,
    '住商:agency': `https://www.hbhousing.com.tw/detail?sn=${id}`,
    '太平洋:agency': `https://www.pacific.com.tw/Object/ObjectDetail/?saleID=${id}`,
  };
  return endpoints[`${source}:${kind}`] || null;
}

async function readPageTitle(body) {
  if (!body) return '';
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let remaining = maxPageHeadBytes;
  let head = '';
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      head += decoder.decode(value.subarray(0, remaining), { stream: true });
      const title = /<title\b[^>]*>([^<]{1,300})<\/title\s*>/i.exec(head);
      if (title) return title[1].replace(/&nbsp;/gi, ' ').replace(/&#(x[\da-f]{1,6}|\d{1,7});/gi, (entity, code) => {
        const point = Number(code[0].toLowerCase() === 'x' ? '0' + code : code);
        return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
      }).trim();
      if (/<\/head\s*>/i.test(head)) break;
      remaining -= value.length;
    }
    return '';
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function checkListing(listing, request = fetch) {
  const endpoint = listingEndpoint(listing);
  if (!endpoint) return 'unknown';
  try {
    const original = new URL(listing.url);
    const canonical = new URL(endpoint);
    if (original.origin !== canonical.origin || original.pathname !== canonical.pathname ||
        [...canonical.searchParams].some(([key, value]) => original.searchParams.get(key) !== value)) return 'unknown';
    const response = await request(endpoint, {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(2500),
      headers: { Accept: 'text/html' },
    });
    const missing = [404, 410].includes(response.status);
    const removedTitle = removedPageTitles[listing.source];
    if ((response.ok || missing) && removedTitle) {
      let title;
      try { title = await readPageTitle(response.body); } catch { title = ''; }
      if (removedTitle.test(title)) return 'removed';
      if (missing) return 'missing';
      if (!title || /captcha|access denied|just a moment|驗證|拒絕存取/i.test(title)) return 'unknown';
      return 'available';
    }
    if (response.body) void response.body.cancel().catch(() => {});
    if (missing) return 'missing';
    return response.ok ? 'available' : 'unknown';
  } catch {
    return 'unknown';
  }
}

async function probeListings(listings, previous, now, check = checkListing) {
  const evidence = Object.fromEntries(Object.entries(previous.probeEvidence || {})
    .filter(([, time]) => now - time < evidenceLifetime));
  const ordered = [...listings].sort((a, b) => a.key.localeCompare(b.key, 'en'));
  const eligible = ordered.filter(({ key }) => evidence[key] === undefined || now - evidence[key] >= repeatInterval);
  const followUp = eligible.filter(({ key }) => evidence[key] !== undefined).slice(0, probeLimit);
  const fresh = eligible.filter(({ key }) => evidence[key] === undefined);
  const cursor = previous.probeCursor || '';
  const start = fresh.findIndex(({ key }) => key.localeCompare(cursor, 'en') > 0);
  const position = Math.max(0, start);
  const batch = [...fresh.slice(position), ...fresh.slice(0, position)].slice(0, probeLimit - followUp.length);
  const selected = [...followUp, ...batch];
  const results = await Promise.all(selected.map(check));
  const reviews = [];
  selected.forEach((listing, index) => {
    const verdict = results[index];
    if (verdict === 'available') {
      delete evidence[listing.key];
      return;
    }
    if (verdict !== 'missing' && verdict !== 'removed') return;
    if (verdict === 'missing' && evidence[listing.key] === undefined) {
      evidence[listing.key] = now;
      return;
    }
    delete evidence[listing.key];
    reviews.push(reviewEntry(listing, verdict === 'removed' ? 'source-removed' : 'unreachable', now));
  });
  return { reviews, probeEvidence: evidence, probeCursor: batch.at(-1)?.key || cursor, lastProbeAt: selected.length ? now : previous.lastProbeAt || null };
}

module.exports = { checkListing, currentAvailability, missingFromComparableSnapshot, probeListings, reviewEntry };
