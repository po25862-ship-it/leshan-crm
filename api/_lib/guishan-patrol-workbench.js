const { randomUUID } = require('node:crypto');
const {
  activePrice, buildGroups, communityInventory, day, disclosedAmenities, disclosedMainArea,
  internalMatches, listingProfile, mergeMembership, seenAt, splitMembership, withRecentDiscoveries,
} = require('./guishan-patrol-model');

const emptyPlan = { groups: [], isolated: [] };
const propertyCache = new WeakMap();
const listingKeyPattern = /^(?:591|永慶|信義|住商|太平洋):(?:rent|owner|agency):[a-z\d_-]{1,40}$/i;

function message(statusCode, text) {
  return Object.assign(new Error(text), { statusCode });
}

function clean(value, length = 300) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

function patrolDoc(doc, name) {
  return doc.collection('patrol').doc(name);
}

function writePatrolEvents(transaction, doc, events, at) {
  const collection = doc.collection('patrolEvents');
  for (let i = 0; i < events.length; i += 150) {
    const batch = events.slice(i, i + 150);
    transaction.set(collection.doc(), { at, keys: [...new Set(batch.map(({ key }) => key))], events: batch });
  }
}

async function readEvents(doc, since) {
  const snapshot = await doc.collection('patrolEvents').where('at', '>=', since).orderBy('at', 'desc').limit(300).get();
  return snapshot.docs.flatMap((item) => item.data().events || []);
}

async function readPatrolTimeline(doc, key) {
  if (typeof key !== 'string' || !listingKeyPattern.test(key)) throw message(400, '刊登編號有誤。');
  const snapshot = await doc.collection('patrolEvents').where('keys', 'array-contains', key).get();
  return snapshot.docs.flatMap((item) => (item.data().events || []).filter((event) => event.key === key))
    .sort((a, b) => b.at - a.at).slice(0, 100);
}

function readInternalProperties(db, now) {
  const cached = propertyCache.get(db);
  if (cached && now - cached.at < 120000) return cached.items;
  const items = db.collection('properties').select(
    'status', 'listingNo', 'title', 'address', 'store', 'communityName', 'floor', 'titlePing', 'layout', 'category',
    'parkingDescription', 'parkingCount', 'parkingPing', 'monthlyRent', 'totalPrice', 'websiteUrl',
  ).get().then((snapshot) => snapshot.docs.map((item) => ({ ...item.data(), id: item.id }))).catch((error) => {
    if (propertyCache.get(db)?.items === items) propertyCache.delete(db);
    throw error;
  });
  propertyCache.set(db, { at: now, items });
  return items;
}

async function readColleagues(db, user) {
  const snapshot = await db.collection('colleagues').select('name').get();
  const people = snapshot.docs.map((item) => ({ uid: item.id, name: clean(item.data().name, 80) })).filter(({ name }) => name);
  if (!people.some(({ uid }) => uid === user.uid)) people.push({ uid: user.uid, name: clean(user.name, 80) || '自己' });
  return people.sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
}

function annotatedEvents(events, rows, model, matcher) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return events.map((event) => {
    const grouping = model.assigned.get(event.key);
    const row = byKey.get(event.key) || matcher.describe(event);
    const postDate = seenAt(row.date);
    const firstDate = seenAt(grouping?.firstSeen);
    const type = event.type === 'added' && firstDate < postDate ? 'another-source' : event.type;
    return { ...event, type, groupId: grouping?.id || event.key, areaStatus: grouping?.areaStatus || row.marketArea?.status || '' };
  });
}

function opportunityRows(active, events, model, matcher, now) {
  const recent = new Map();
  for (const event of events) {
    if (now - event.at > 7 * day || !['added', 'returned', 'reduced'].includes(event.type)) continue;
    if (!recent.has(event.key)) recent.set(event.key, []);
    recent.get(event.key).push({
      type: event.type, at: event.at, before: event.before, after: event.after,
    });
  }
  return active.flatMap((row) => {
    if (row.kind === 'rent' || !recent.has(row.key) || activePrice(row) === null) return [];
    const details = listingProfile(row, matcher);
    if (details.outside) return [];
    return [{
      key: row.key, groupId: model.assigned.get(row.key)?.id || row.key,
      title: row.title, source: row.source, address: row.address, community: row.communityGroup?.name || row.community,
      price: row.price, floor: row.floor, layout: row.layout, mainArea: disclosedMainArea(row),
      rooms: details.rooms, halls: details.halls, baths: details.baths, parkingType: details.parking,
      category: details.use === 'shop' ? '店面' : details.use === 'office' ? '商辦' : /透天|別墅/.test(row.title) ? '透天厝' :
        /華廈/.test(row.title) ? '華廈' : /公寓/.test(row.title) ? '公寓' : /大樓/.test(row.title) ? '電梯大樓' : '',
      changes: recent.get(row.key),
    }];
  });
}

function trackedRows(snapshot, model, events, rows, now) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return snapshot.docs.map((item) => {
    const entry = item.data();
    const group = model.assigned.get(item.id);
    const keys = new Set(group?.keys || [item.id]);
    const reminders = events.filter((event) => keys.has(event.key) &&
      event.at > (entry.activityReviewedAt || entry.startedAt || 0) &&
      ['reduced', 'pending', 'returned', 'restored'].includes(event.type)).slice(0, 8);
    const row = byKey.get(item.id) || byKey.get(group?.primaryKey);
    return {
      ...entry, key: item.id, title: row?.title || entry.title, community: row?.communityGroup?.name || row?.community || entry.community,
      reminders, due: entry.status === 'open' && Boolean(entry.nextFollowUpDate) &&
        entry.nextFollowUpDate <= new Date(now + 8 * 3600000).toISOString().slice(0, 10),
    };
  });
}

async function readPatrolWorkbench({ db, doc, active, pending, matcher, user, canManage, view, now = Date.now() }) {
  const rows = [...active, ...pending].map((row) => ({ ...row, ...matcher.describe(row) }));
  const activeRows = rows.filter((row) => !row.availability);
  const since = now - (view === 'buyers' ? 7 : 30) * day;
  const [saved, history] = await Promise.all([patrolDoc(doc, 'groups').get(), readEvents(doc, since)]);
  const model = buildGroups(rows, saved.data() || emptyPlan, matcher);
  const events = annotatedEvents(withRecentDiscoveries(history, activeRows, since, now, pending), rows, model, matcher);
  if (view === 'buyers') return { opportunities: opportunityRows(activeRows, events, model, matcher, now) };
  const [internal, colleagues, followups] = await Promise.all([
    readInternalProperties(db, now), readColleagues(db, user), doc.collection('patrolFollowups').get(),
  ]);
  const internalByKey = internalMatches(rows, internal, model, matcher);
  return {
    groups: model.groups, suggestions: model.suggestions.slice(0, 250), suggestionCount: model.suggestions.length,
    events, inventory: communityInventory(model.groups, events, now), internalByKey, colleagues, canManage, uid: user.uid,
    followups: trackedRows(followups, model, events, rows, now),
    comparison: Object.fromEntries(activeRows.map((row) => {
      const facts = model.facts.get(row.key);
      const otherAreaBasis = facts.net || /室內|主建物|可使用|不含公設|使用面積/.test(row.areaText || '');
      return [row.key, {
        mainArea: disclosedMainArea(row), parking: facts.parking, amenities: disclosedAmenities(row),
        rooms: facts.rooms, totalArea: !otherAreaBasis && facts.area > 0 ? facts.area : null,
      }];
    })),
  };
}

function validDate(value) {
  return value === '' || /^\d{4}-\d\d-\d\d$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

async function changeMembership(db, doc, action, keys, getRows, canManage, matcher) {
  if (!canManage) throw message(403, '僅主要負責人可以確認合併或拆開。');
  const minimum = action === 'merge' ? 2 : 1;
  if (!Array.isArray(keys) || keys.length < minimum || keys.length > 20 ||
      new Set(keys).size !== keys.length || keys.some((key) => typeof key !== 'string' || !listingKeyPattern.test(key))) {
    throw message(400, '請選擇要處理的有效刊登。');
  }
  const ref = patrolDoc(doc, 'groups');
  const id = 'manual-' + randomUUID();
  return db.runTransaction(async (transaction) => {
    const previous = (await transaction.get(ref)).data() || emptyPlan;
    const rows = await getRows(transaction);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const listingRows = keys.map((key) => byKey.get(key));
    if (listingRows.some((row) => !row)) throw message(404, '部分刊登已找不到，請重新整理。');
    if (action === 'merge' && new Set(listingRows.map((row) => row.kind === 'rent')).size !== 1) {
      throw message(400, '請分別選取售屋或租屋刊登進行合併。');
    }
    const model = action === 'merge' ? buildGroups(rows, previous, matcher) : null;
    const groupKeys = model ? keys.flatMap((key) => model.assigned.get(key).keys) : keys;
    const plan = action === 'merge' ? mergeMembership(previous, groupKeys, id) : splitMembership(previous, keys);
    transaction.set(ref, plan);
  });
}

async function upsertFollowup({ db, doc, body, getRows, user, canManage }) {
  const { listingKey, patrolAction } = body;
  if (typeof listingKey !== 'string' || !listingKeyPattern.test(listingKey)) throw message(400, '刊登編號有誤。');
  const ref = doc.collection('patrolFollowups').doc(listingKey);
  const now = Date.now();
  const lastContactDate = clean(body.lastContactDate, 10);
  const nextFollowUpDate = clean(body.nextFollowUpDate, 10);
  const assignee = clean(body.assignee, 128) || user.uid;
  if (patrolAction === 'follow' && (!validDate(lastContactDate) || !validDate(nextFollowUpDate))) {
    throw message(400, '請輸入有效的聯繫及跟進日期。');
  }
  return db.runTransaction(async (transaction) => {
    const existing = (await transaction.get(ref)).data();
    if (existing && !canManage && existing.assignee !== user.uid && existing.createdBy !== user.uid) {
      throw message(403, '請由負責人或指派同仁更新追蹤。');
    }
    if (['close-follow', 'read-follow'].includes(patrolAction)) {
      if (!existing) throw message(404, '找不到這筆追蹤。');
      transaction.update(ref, patrolAction === 'close-follow'
        ? { status: 'closed', updatedAt: now }
        : { activityReviewedAt: now, updatedAt: now });
      return;
    }
    if (assignee !== user.uid) {
      const colleague = await transaction.get(db.collection('colleagues').doc(assignee));
      if (!colleague.exists || !clean(colleague.data().name)) throw message(400, '請選擇名冊中的同仁。');
    }
    const [listing] = await getRows(transaction, [listingKey]);
    if (!listing && !existing) throw message(404, '找不到這筆刊登。');
    transaction.set(ref, {
      title: listing?.title || existing.title, community: listing?.community || existing?.community || '',
      assignee, status: 'open', lastContactDate, nextFollowUpDate, note: clean(body.note, 500),
      startedAt: existing?.status === 'open' ? existing.startedAt : now,
      createdBy: existing?.createdBy || user.uid, updatedAt: now,
      activityReviewedAt: existing?.activityReviewedAt || 0,
    });
  });
}

async function changePatrolWorkbench(input) {
  const { db, doc, body, getRows, canManage, matcher } = input;
  if (['merge', 'split'].includes(body.patrolAction)) {
    await changeMembership(db, doc, body.patrolAction, body.keys, getRows, canManage, matcher);
    return;
  }
  if (['follow', 'close-follow', 'read-follow'].includes(body.patrolAction)) {
    await upsertFollowup(input);
    return;
  }
  throw message(400, '巡查操作格式有誤。');
}

module.exports = { changePatrolWorkbench, readPatrolEvents: readEvents, readPatrolTimeline, readPatrolWorkbench, writePatrolEvents };
