const { createHash, timingSafeEqual } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { ensureFirebaseAdmin, requireFirebaseUser } = require('./_lib/market-auth');
const { PUBLISHER_UID } = require('./_lib/market-case-model');
const { fetchSnapshot } = require('./_lib/guishan-catalog-source');
const { getMarketReferenceSnapshot } = require('./_lib/market-reference');
const { createGuishanMatcher } = require('./_lib/guishan-doorplates');
const { loadGuishanRealPrice } = require('./_lib/guishan-real-price');
const { currentAvailability, missingFromComparableSnapshot, probeListings, reviewEntry } = require('./_lib/guishan-availability');
const { diffCatalog, eventFor, reconcilePartial } = require('./_lib/guishan-patrol-model');
const { changePatrolWorkbench, readPatrolEvents, readPatrolTimeline, readPatrolWorkbench, writePatrolEvents } = require('./_lib/guishan-patrol-workbench');

const autoCheckInterval = 5 * 60 * 1000;
const exportDays = 30;
const exportSummaryLength = 800;
const maxUncompressedBytes = 5_000_000;

const sourceHosts = {
  rent: { '591': 'rent.591.com.tw' },
  owner: { '591': 'sale.591.com.tw' },
  agency: {
    永慶: 'buy.yungching.com.tw',
    信義: 'www.sinyi.com.tw',
    住商: 'www.hbhousing.com.tw',
    太平洋: 'www.pacific.com.tw',
  },
};
const textFields = {
  title: 300, address: 300, community: 200, corrected: 300,
  areaText: 200, layout: 300, floor: 200, date: 40, lastSeen: 40,
  publication: 300, summary: 6000, contact: 300,
};

function fail(statusCode, message, syncIssue) {
  return Object.assign(new Error(message), { statusCode, syncIssue });
}

function readText(record, field, max) {
  const value = record[field];
  if (typeof value !== 'string' || value.length > max) {
    throw fail(400, `匯入欄位有誤（${field}）。`, 'catalog_field_' + field);
  }
  return value.trim();
}

function readNumber(record, field) {
  const value = record[field];
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    throw fail(400, `匯入數值有誤（${field}）。`, 'catalog_number_' + field);
  }
  return value;
}

function readListing(record) {
  if (!record || typeof record !== 'object') throw fail(400, '刊登格式有誤。');
  const { id, kind, source } = record;
  if (typeof kind !== 'string' || typeof source !== 'string'
    || !Object.hasOwn(sourceHosts, kind) || !Object.hasOwn(sourceHosts[kind], source)
    || typeof id !== 'string' || !/^[a-z\d_-]{1,40}$/i.test(id)) {
    throw fail(400, '刊登類型、來源或編號有誤。', 'catalog_listing_identity');
  }
  const url = readText(record, 'url', 1000);
  let parsed;
  try { parsed = new URL(url); } catch { throw fail(400, '原始刊登網址有誤。', 'catalog_listing_url'); }
  if (parsed.protocol !== 'https:' || parsed.host !== sourceHosts[kind][source]
    || parsed.username || parsed.password) {
    throw fail(400, '原始刊登網址與資料來源不符。', 'catalog_listing_origin');
  }
  const text = Object.fromEntries(Object.entries(textFields)
    .map(([field, max]) => [field, readText(record, field, max)]));
  if (!text.title || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(text.date)) {
    throw fail(400, '有刊登缺少案名或首次發現時間。', 'catalog_listing_date');
  }
  if (typeof record.priceReview !== 'boolean') throw fail(400, '價格待確認欄位格式有誤。', 'catalog_price_review');
  return {
    key: [source, kind, id].join(':'), id, kind, source, url, ...text,
    price: readNumber(record, 'price'), area: readNumber(record, 'area'),
    parking: readNumber(record, 'parking'), priceReview: record.priceReview,
  };
}

function prepareCatalog(body, acceptPartial = false) {
  const snapshotTime = typeof body?.snapshotAt === 'string' ? Date.parse(body.snapshotAt) : NaN;
  const partial = acceptPartial && body?.scanStatus === 'needs_attention';
  if ((!partial && body?.scanStatus !== 'complete') || !Number.isFinite(snapshotTime)
    || !Array.isArray(body.properties) || !body.properties.length || body.properties.length > 3000) {
    throw fail(400, '請選擇已完成的龜山物件總表 JSON。', 'catalog_snapshot_status_or_shape');
  }
  const snapshotAt = new Date(snapshotTime).toISOString();
  const listings = body.properties.map(readListing).sort((a, b) => a.key.localeCompare(b.key, 'en'));
  const keys = new Set(listings.map(({ key }) => key));
  if (keys.size !== listings.length) throw fail(400, '檔案有重複刊登編號，請核對後重新匯入。', 'catalog_duplicate_keys');
  return { snapshotAt, partial, ...compressListings(listings) };
}

function compressListings(listings) {
  const recordsJson = JSON.stringify(listings);
  if (Buffer.byteLength(recordsJson, 'utf8') > maxUncompressedBytes) {
    throw fail(413, '這批資料超過匯入上限。');
  }
  const recordsGzip = gzipSync(recordsJson);
  if (recordsGzip.length > 850_000) {
    throw fail(413, '這批資料超過匯入上限。');
  }
  return {
    recordsGzip, count: listings.length,
    checksum: createHash('sha256').update(recordsJson).digest('hex'),
  };
}

async function saveSnapshot(db, doc, next, importedBy, automatic = false) {
  return db.runTransaction(async (transaction) => {
    const current = (await transaction.get(doc)).data();
    if (current?.snapshotAt > next.snapshotAt) {
      if (automatic) return false;
      throw fail(409, '系統已有更新的批次。');
    }
    if (current?.snapshotAt === next.snapshotAt) {
      if ((current.sourceChecksum || current.checksum) === next.checksum) return false;
      throw fail(409, '相同擷取時間已有一份內容不同的批次，請核對來源。');
    }
    let persisted = next;
    if (current) {
      const before = readProperties(current);
      const received = readProperties(next);
      const at = Date.parse(next.snapshotAt);
      const collection = doc.collection('availability');
      const saved = await transaction.get(collection.where('status', '==', 'review'));
      const entries = new Map(saved.docs.map((item) => [item.id, item.data()]));
      const after = next.partial ? reconcilePartial(before, received, entries) : received;
      if (next.partial) persisted = { ...next, ...compressListings(after), sourceChecksum: next.checksum };
      const missing = automatic && !next.partial ? missingFromComparableSnapshot(before, after)
        .filter((listing) => !currentAvailability(entries.get(listing.key), listing)) : [];
      for (const listing of missing) transaction.set(collection.doc(listing.key), reviewEntry(listing, 'snapshot', at));
      writePatrolEvents(transaction, doc, diffCatalog(before, after, entries, missing, at, Date.parse(current.snapshotAt)), at);
    }
    transaction.set(doc, { ...persisted, importedBy, importedAt: new Date() });
    return true;
  });
}

function readProperties(current) {
  if (!current) return [];
  if (current.recordsGzip) {
    return JSON.parse(gunzipSync(current.recordsGzip, { maxOutputLength: maxUncompressedBytes }).toString('utf8'));
  }
  return JSON.parse(current.recordsJson);
}

async function refreshCatalog(db, doc, meta, credentials, source, notified) {
  const interval = notified ? 1000 : autoCheckInterval;
  const checked = (await meta.get()).data() || {};
  if (Date.now() - (checked.lastAttemptAt || 0) < interval) return checked;
  const lastAttemptAt = Date.now();
  const claimed = await db.runTransaction(async (transaction) => {
    const previous = (await transaction.get(meta)).data() || {};
    if (lastAttemptAt - (previous.lastAttemptAt || 0) < interval) return false;
    transaction.set(meta, { lastAttemptAt }, { merge: true });
    return true;
  });
  if (!claimed) return (await meta.get()).data() || {};

  let result;
  let probed;
  try {
    const next = prepareCatalog(await source(credentials), true);
    const imported = await saveSnapshot(db, doc, next, 'scheduled-guishan-source', true);
    result = { lastAttemptAt, lastSuccessAt: Date.now(), outcome: next.partial ? 'partial' : 'ok', imported };
    console.info('guishan_catalog_sync', { imported, count: next.count, snapshotAt: next.snapshotAt, partial: next.partial });
  } catch (error) {
    result = { lastAttemptAt, outcome: 'error', imported: false };
    const reason = error.syncIssue || (error.name === 'Error' && /^catalog_[a-z\d_]+$/.test(error.message) ? error.message : error.name);
    console.warn('guishan_catalog_sync_failed', { status: error.statusCode, reason });
  }
  if (lastAttemptAt - (checked.lastProbeAt || 0) >= autoCheckInterval) {
    try {
      const current = (await doc.get()).data();
      if (current) {
        const { active } = await readCatalogAvailability(doc, readProperties(current));
        probed = { snapshotAt: current.snapshotAt, ...await probeListings(active, checked, lastAttemptAt) };
      }
    } catch (error) {
      console.warn('guishan_listing_check_failed', { reason: error.name });
    }
  }
  return db.runTransaction(async (transaction) => {
    const latest = (await transaction.get(meta)).data() || {};
    if (latest.lastAttemptAt !== lastAttemptAt) return latest;
    if (probed) {
      const current = (await transaction.get(doc)).data();
      if (current?.snapshotAt === probed.snapshotAt) {
        const refs = probed.reviews.map(({ listing }) => doc.collection('availability').doc(listing.key));
        const previous = refs.length ? await transaction.getAll(...refs) : [];
        const archived = [];
        probed.reviews.forEach((entry, i) => {
          const existing = previous[i].data();
          if (currentAvailability(existing, entry.listing) || (existing?.status === 'restored' &&
              existing.reviewedAt >= lastAttemptAt - 24 * 60 * 60 * 1000)) return;
          transaction.set(refs[i], entry);
          archived.push(eventFor(entry.listing, 'pending', lastAttemptAt));
        });
        writePatrolEvents(transaction, doc, archived, lastAttemptAt);
        result = { ...result, probeEvidence: probed.probeEvidence, probeCursor: probed.probeCursor, lastProbeAt: probed.lastProbeAt };
      }
    }
    transaction.update(meta, result);
    return { ...latest, ...result };
  });
}

function validListingKey(key) {
  return typeof key === 'string' && /^[^/:]{1,16}:(?:rent|owner|agency):[a-z\d_-]{1,40}$/i.test(key);
}

async function changeAvailability(db, doc, { availabilityAction, listingKey }) {
  if (!['review', 'restore'].includes(availabilityAction) || !validListingKey(listingKey)) {
    throw fail(400, '刊登編號或下架操作格式有誤。');
  }
  const ref = doc.collection('availability').doc(listingKey);
  return db.runTransaction(async (transaction) => {
    const [current, saved] = await transaction.getAll(doc, ref);
    const entry = saved.data();
    const live = readProperties(current.data()).find(({ key }) => key === listingKey);
    const listing = live || entry?.listing;
    if (!listing) throw fail(404, '找不到這筆刊登。');
    const now = Date.now();
    if (availabilityAction === 'review' && !currentAvailability(entry, live)) {
      transaction.set(ref, reviewEntry(listing, 'manual', now));
      writePatrolEvents(transaction, doc, [eventFor(listing, 'pending', now)], now);
    } else if (availabilityAction === 'restore' && currentAvailability(entry, live)) {
      transaction.set(ref, reviewEntry(listing, 'manual', now, 'restored'));
      writePatrolEvents(transaction, doc, [eventFor(listing, 'restored', now, null, listing.price)], now);
    }
  });
}

async function getPatrolRows(transaction, doc, keys) {
  const current = (await transaction.get(doc)).data();
  const active = new Map(readProperties(current).map((row) => [row.key, row]));
  if (!keys) {
    const reviews = await transaction.get(doc.collection('availability'));
    for (const item of reviews.docs) {
      const entry = item.data();
      const listing = active.get(item.id);
      if (!listing || currentAvailability(entry, listing)) {
        active.set(item.id, { ...(listing || entry.listing), availability: currentAvailability(entry, listing) });
      }
    }
    return [...active.values()];
  }
  const missing = keys.filter((key) => !active.has(key));
  if (missing.length) {
    const snapshots = await transaction.getAll(...missing.map((key) => doc.collection('availability').doc(key)));
    for (const item of snapshots) if (item.exists) active.set(item.id, item.data().listing);
  }
  return keys.map((key) => active.get(key));
}

async function readCatalogAvailability(doc, listings) {
  const saved = await doc.collection('availability').get();
  const live = new Map(listings.map((listing) => [listing.key, listing]));
  const pending = [];
  for (const snapshot of saved.docs) {
    const entry = snapshot.data();
    const listing = live.get(snapshot.id);
    const availability = currentAvailability(entry, listing);
    if (availability) {
      live.delete(snapshot.id);
      pending.push({ ...(listing || entry.listing), availability });
    } else if (!listing && entry.status === 'restored') {
      live.set(snapshot.id, entry.listing);
    }
  }
  return { active: [...live.values()], pending };
}

// 市場開發系統（另一個 Firebase 專案）的本機程式唯讀匯出：目前批次、下架待確認、近 30 天巡查異動。
// 只讀：不觸發同步、不查核原始刊登頁、不寫入任何資料。金鑰 MARKET_DEV_EXPORT_SECRET（Authorization: Bearer）。
async function exportCatalog(db, now = Date.now()) {
  const doc = db.collection('marketCatalogs').doc('guishan');
  const current = (await doc.get()).data();
  const { active, pending } = await readCatalogAvailability(doc, readProperties(current));
  const trim = (listing) => ({ ...listing, summary: (listing.summary || '').slice(0, exportSummaryLength) });
  return {
    scanStatus: 'complete', snapshotAt: current?.snapshotAt || null,
    properties: active.map(trim), availabilityReview: pending.map(trim),
    events: await readPatrolEvents(doc, now - exportDays * 24 * 60 * 60 * 1000),
  };
}

function matchesCron(request, secret) {
  if (request.method !== 'GET' || !secret || typeof request.headers?.authorization !== 'string') return false;
  const provided = Buffer.from(request.headers.authorization);
  const expected = Buffer.from(`Bearer ${secret}`);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function readAreaLimit(value) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value))) {
    throw fail(400, '請輸入有效的總坪數。');
  }
  return Number(value);
}

function createHandler({
  authenticate = requireFirebaseUser, getDb = () => ensureFirebaseAdmin().firestore,
  source = fetchSnapshot, config = () => process.env,
  getReference = getMarketReferenceSnapshot, readRealPrice = loadGuishanRealPrice,
} = {}) {
  let previousReference;
  let matcher = createGuishanMatcher();
  function matchingEngine() {
    let reference;
    try { reference = getReference(); } catch { /* Listings and street comparison remain available. */ }
    if (previousReference !== reference) {
      matcher = createGuishanMatcher(reference);
      previousReference = reference;
    }
    return matcher;
  }

  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: '操作不支援。' });
    }
    try {
      const env = config();
      if (req.query?.export !== undefined) {
        if (req.query.export !== 'market-dev' || !matchesCron(req, env.MARKET_DEV_EXPORT_SECRET)) throw fail(401, 'export_unauthorized');
        return res.status(200).json(await exportCatalog(getDb()));
      }
      const notified = matchesCron(req, env.GUISHAN_CATALOG_NOTIFY_SECRET);
      const unattended = notified || matchesCron(req, env.CRON_SECRET);
      const user = unattended ? null : await authenticate(req);
      const canImport = user?.uid === PUBLISHER_UID;
      if (req.method === 'POST' && req.body?.patrolAction === undefined && !canImport) throw fail(403, '僅主要負責人可以匯入。');
      const db = getDb();
      const doc = db.collection('marketCatalogs').doc('guishan');
      if (req.method === 'GET') {
        const listingKey = req.query?.listingKey;
        const view = req.query?.workbench;
        if (!unattended && view !== undefined) {
          if (view === 'timeline') return res.status(200).json({ events: await readPatrolTimeline(doc, listingKey) });
          if (view === 'community') {
            const { community, rooms } = req.query;
            if (typeof community !== 'string' || !community || community.length > 200 ||
                (rooms !== undefined && (typeof rooms !== 'string' || !/^\d{1,2}$/.test(rooms)))) {
              throw fail(400, '社區或房數無法辨識。');
            }
            const minArea = readAreaLimit(req.query.minArea);
            const maxArea = readAreaLimit(req.query.maxArea);
            if (minArea !== null && maxArea !== null && minArea > maxArea) {
              throw fail(400, '總坪數下限須小於或等於上限。');
            }
            const roomCount = rooms === undefined ? null : Number(rooms);
            return res.status(200).json(await matchingEngine().communitySales(community, readRealPrice, roomCount, { minArea, maxArea }));
          }
          if (!['dashboard', 'buyers'].includes(view)) throw fail(400, '巡查功能格式有誤。');
          const current = (await doc.get()).data();
          const { active, pending } = await readCatalogAvailability(doc, readProperties(current));
          return res.status(200).json(await readPatrolWorkbench({
            db, doc, active, pending, view, matcher: matchingEngine(), user, canManage: canImport,
          }));
        }
        if (!unattended && listingKey !== undefined) {
          if (!validListingKey(listingKey)) throw fail(400, '刊登編號格式有誤。');
          const current = (await doc.get()).data();
          const listing = readProperties(current).find(({ key }) => key === listingKey) ||
            (await doc.collection('availability').doc(listingKey).get()).data()?.listing;
          if (!listing) throw fail(404, '本筆刊登已不在巡查清單，請重新整理。');
          return res.status(200).json(await matchingEngine().candidates(listing, readRealPrice));
        }
        const credentials = { siteToken: env.GUISHAN_CATALOG_SOURCE_TOKEN, readSecret: env.GUISHAN_CATALOG_READ_SECRET };
        const syncEnabled = Boolean(credentials.siteToken && credentials.readSecret);
        if (unattended && !syncEnabled) return res.status(503).json({ error: '自動同步尚未設定。' });
        const meta = db.collection('marketCatalogs').doc('guishan-sync');
        const sync = syncEnabled ? await refreshCatalog(db, doc, meta, credentials, source, notified) : {};
        if (unattended) return res.status(sync.outcome === 'error' ? 502 : 200).json({ imported: sync.imported === true });
        const current = (await doc.get()).data();
        const { active, pending } = await readCatalogAvailability(doc, readProperties(current));
        const engine = matchingEngine();
        const describe = (listing) => ({ ...listing, ...engine.describe(listing) });
        return res.status(200).json({
          canImport, snapshotAt: current?.snapshotAt || null,
          properties: active.map(describe), availabilityReview: pending.map(describe),
          autoSync: syncEnabled ? { lastSuccessAt: sync.lastSuccessAt || null, outcome: sync.outcome || null, lastProbeAt: sync.lastProbeAt || null } : null,
        });
      }
      if (req.body?.patrolAction !== undefined) {
        await changePatrolWorkbench({
          db, doc, body: req.body, user, canManage: canImport, matcher: matchingEngine(),
          getRows: (transaction, keys) => getPatrolRows(transaction, doc, keys),
        });
        return res.status(200).json({ updated: true });
      }
      if (req.body?.availabilityAction !== undefined) {
        await changeAvailability(db, doc, req.body);
        return res.status(200).json({ updated: true });
      }
      const next = prepareCatalog(req.body);
      const imported = await saveSnapshot(db, doc, next, user.uid);
      return res.status(200).json({ imported, count: next.count, snapshotAt: next.snapshotAt });
    } catch (error) {
      const status = error.statusCode || 500;
      if (status >= 500) console.error('market_catalog_failed', { name: error.name, code: error.code });
      const message = status === 401 ? '請重新登入 CRM。' : status >= 500 ? '市場巡查暫時無法讀取或匯入。' : error.message;
      return res.status(status).json({ error: message });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.prepareCatalog = prepareCatalog;
module.exports.config = { api: { bodyParser: { sizeLimit: '1mb' } } };
