const { createHash } = require('node:crypto');
const { ensureFirebaseAdmin, requireFirebaseUser } = require('./_lib/market-auth');
const { PUBLISHER_UID } = require('./_lib/market-case-model');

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

function fail(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function readText(record, field, max) {
  const value = record[field];
  if (typeof value !== 'string' || value.length > max) {
    throw fail(400, `匯入欄位有誤（${field}）。`);
  }
  return value.trim();
}

function readNumber(record, field) {
  const value = record[field];
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    throw fail(400, `匯入數值有誤（${field}）。`);
  }
  return value;
}

function readListing(record) {
  if (!record || typeof record !== 'object') throw fail(400, '刊登格式有誤。');
  const { id, kind, source } = record;
  if (typeof kind !== 'string' || typeof source !== 'string'
    || !Object.hasOwn(sourceHosts, kind) || !Object.hasOwn(sourceHosts[kind], source)
    || typeof id !== 'string' || !/^[a-z\d_-]{1,40}$/i.test(id)) {
    throw fail(400, '刊登類型、來源或編號有誤。');
  }
  const url = readText(record, 'url', 1000);
  let parsed;
  try { parsed = new URL(url); } catch { throw fail(400, '原始刊登網址有誤。'); }
  if (parsed.protocol !== 'https:' || parsed.host !== sourceHosts[kind][source]
    || parsed.username || parsed.password) {
    throw fail(400, '原始刊登網址與資料來源不符。');
  }
  const text = Object.fromEntries(Object.entries(textFields)
    .map(([field, max]) => [field, readText(record, field, max)]));
  if (!text.title || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(text.date)) {
    throw fail(400, '有刊登缺少案名或首次發現時間。');
  }
  if (typeof record.priceReview !== 'boolean') throw fail(400, '價格待確認欄位格式有誤。');
  return {
    key: [source, kind, id].join(':'), id, kind, source, url, ...text,
    price: readNumber(record, 'price'), area: readNumber(record, 'area'),
    parking: readNumber(record, 'parking'), priceReview: record.priceReview,
  };
}

function prepareCatalog(body) {
  const snapshotTime = typeof body?.snapshotAt === 'string' ? Date.parse(body.snapshotAt) : NaN;
  if (body?.scanStatus !== 'complete' || !Number.isFinite(snapshotTime)
    || !Array.isArray(body.properties) || !body.properties.length || body.properties.length > 3000) {
    throw fail(400, '請選擇已完成的龜山物件總表 JSON。');
  }
  const snapshotAt = new Date(snapshotTime).toISOString();
  const listings = body.properties.map(readListing).sort((a, b) => a.key.localeCompare(b.key, 'en'));
  const keys = new Set(listings.map(({ key }) => key));
  if (keys.size !== listings.length) throw fail(400, '檔案有重複刊登編號，請核對後重新匯入。');
  const recordsJson = JSON.stringify(listings);
  if (Buffer.byteLength(recordsJson, 'utf8') > 850_000) {
    throw fail(413, '這批資料超過匯入上限。');
  }
  return {
    snapshotAt, recordsJson, count: listings.length,
    checksum: createHash('sha256').update(recordsJson).digest('hex'),
  };
}

function createHandler({ authenticate = requireFirebaseUser, getDb = () => ensureFirebaseAdmin().firestore } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: '操作不支援。' });
    }
    try {
      const user = await authenticate(req);
      const canImport = user.uid === PUBLISHER_UID;
      if (req.method === 'POST' && !canImport) throw fail(403, '僅主要負責人可以匯入。');
      const db = getDb();
      const doc = db.collection('marketCatalogs').doc('guishan');
      if (req.method === 'GET') {
        const current = (await doc.get()).data();
        return res.status(200).json({
          canImport, snapshotAt: current?.snapshotAt || null,
          properties: current ? JSON.parse(current.recordsJson) : [],
        });
      }
      const next = prepareCatalog(req.body);
      const imported = await db.runTransaction(async (transaction) => {
        const current = (await transaction.get(doc)).data();
        if (current?.snapshotAt > next.snapshotAt) throw fail(409, '系統已有更新的批次。');
        if (current?.snapshotAt === next.snapshotAt) {
          if (current.checksum === next.checksum) return false;
          throw fail(409, '相同擷取時間已有一份內容不同的批次，請核對來源。');
        }
        transaction.set(doc, { ...next, importedBy: user.uid, importedAt: new Date() });
        return true;
      });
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
