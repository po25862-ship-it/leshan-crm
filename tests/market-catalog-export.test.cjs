// 市場開發系統唯讀匯出（GET /api/market-catalog?export=market-dev，Authorization: Bearer MARKET_DEV_EXPORT_SECRET）
const assert = require('node:assert/strict');
const test = require('node:test');
const { createHandler } = require('../api/market-catalog');

const day = 24 * 60 * 60 * 1000;
const listing = (id, extra = {}) => ({
  key: `永慶:agency:${id}`, id, kind: 'agency', source: '永慶', url: `https://buy.yungching.com.tw/house/${id}`,
  title: `刊登 ${id}`, address: '桃園市龜山區長慶三街', community: '和發大境', corrected: '', areaText: '', layout: '3房',
  floor: '12F', date: '2026-12-20 12:01', lastSeen: '2026-12-21 12:30', publication: '', summary: 'x'.repeat(3000),
  contact: '', price: 1950, area: 49.26, parking: 1, priceReview: false, ...extra,
});

function fakeDb({ now }) {
  const writes = [];
  const reads = [];
  const deny = () => { writes.push('write'); throw new Error('export must not write'); };
  const rows = [listing('A1'), listing('A2'), listing('A3')];
  const availability = [{ id: '永慶:agency:A3', data: () => ({ status: 'review', reason: 'manual', reviewedAt: now - day, listing: rows[2] }) }];
  const eventDocs = [
    { at: now - 2 * day, events: [{ key: '永慶:agency:A1', type: 'reduced', at: now - 2 * day, before: 2000, after: 1950 }] },
    { at: now - 40 * day, events: [{ key: '永慶:agency:A2', type: 'raised', at: now - 40 * day, before: 1900, after: 1950 }] },
  ];
  const doc = {
    get: async () => { reads.push('catalog'); return { data: () => ({ snapshotAt: '2026-12-21T04:30:00.000Z', recordsJson: JSON.stringify(rows) }) }; },
    set: deny, update: deny,
    collection: (name) => {
      if (name === 'availability') return { get: async () => { reads.push(name); return { docs: availability }; } };
      if (name === 'patrolEvents') {
        let since = 0;
        const q = {
          where: (field, op, value) => { assert.equal(field, 'at'); assert.equal(op, '>='); since = value; return q; },
          orderBy: () => q, limit: () => q,
          get: async () => { reads.push(name); return { docs: eventDocs.filter((d) => d.at >= since).map((d) => ({ data: () => d })) }; },
        };
        return q;
      }
      throw new Error(`unexpected collection ${name}`);
    },
  };
  return {
    writes, reads,
    collection: (name) => { assert.equal(name, 'marketCatalogs'); return { doc: (id) => { assert.equal(id, 'guishan'); return doc; } }; },
    runTransaction: deny,
  };
}

function call(handler, req) {
  return new Promise((resolve) => {
    const res = {
      headers: {}, statusCode: 0,
      setHeader(k, v) { this.headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body, headers: this.headers }); return this; },
    };
    handler(req, res);
  });
}

function setup(env = { MARKET_DEV_EXPORT_SECRET: 'export-secret-0123456789' }) {
  const now = Date.now();
  const db = fakeDb({ now });
  let authed = 0;
  const handler = createHandler({
    authenticate: async () => { authed += 1; const e = new Error('no user'); e.statusCode = 401; throw e; },
    getDb: () => db, config: () => env, source: async () => { throw new Error('export must not sync'); },
    getReference: () => null, readRealPrice: async () => null,
  });
  return { handler, db, authed: () => authed };
}

const req = (query, authorization, method = 'GET') => ({ method, query, headers: authorization ? { authorization } : {}, body: undefined });

test('沒設定匯出金鑰：一律拒絕、不讀資料', async () => {
  const { handler, db } = setup({});
  const r = await call(handler, req({ export: 'market-dev' }, 'Bearer anything'));
  assert.equal(r.status, 401);
  assert.deepEqual(db.reads, []);
});

test('金鑰不對、export 值不對、用 POST：拒絕', async () => {
  const { handler, db } = setup();
  assert.equal((await call(handler, req({ export: 'market-dev' }, 'Bearer wrong'))).status, 401);
  assert.equal((await call(handler, req({ export: 'other' }, 'Bearer export-secret-0123456789'))).status, 401);
  assert.equal((await call(handler, req({ export: 'market-dev' }, 'Bearer export-secret-0123456789', 'POST'))).status, 401);
  assert.deepEqual(db.reads, []);
});

test('金鑰正確：回目前批次、下架待確認、近 30 天異動；只讀不寫、不同步', async () => {
  const { handler, db, authed } = setup();
  const r = await call(handler, req({ export: 'market-dev' }, 'Bearer export-secret-0123456789'));
  assert.equal(r.status, 200);
  assert.equal(r.headers['Cache-Control'], 'private, no-store');
  assert.equal(r.body.scanStatus, 'complete');
  assert.equal(r.body.snapshotAt, '2026-12-21T04:30:00.000Z');
  assert.deepEqual(r.body.properties.map((x) => x.id), ['A1', 'A2']);
  assert.equal(r.body.availabilityReview.length, 1);
  assert.equal(r.body.availabilityReview[0].id, 'A3');
  assert.equal(r.body.availabilityReview[0].availability.reason, 'manual');
  assert.deepEqual(r.body.events.map((e) => e.type), ['reduced']);
  assert.ok(r.body.properties.every((x) => x.summary.length === 800));
  assert.deepEqual(db.writes, []);
  assert.equal(authed(), 0);
});

test('沒有 export 參數：照原本流程要 CRM 登入', async () => {
  const { handler, authed } = setup();
  const r = await call(handler, req({}, 'Bearer export-secret-0123456789'));
  assert.equal(r.status, 401);
  assert.equal(authed(), 1);
});
