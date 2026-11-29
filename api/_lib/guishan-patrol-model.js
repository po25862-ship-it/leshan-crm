const { createHash } = require('node:crypto');
const { currentAvailability } = require('./guishan-availability');

const day = 86400000;
const areaTolerance = .35;
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const number = (value) => value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : null;
const purpose = (kind) => kind === 'rent' ? 'rent' : 'sale';
const activePrice = (row) => row && !row.priceReview && Number(row.price) > 0 ? Number(row.price) : null;
const hash = (value) => createHash('sha256').update(value).digest('hex').slice(0, 20);
const dayInTaipei = (time) => new Date(time + 8 * 3600000).toISOString().slice(0, 10);

function seenAt(value) {
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value || '')) return Date.parse(value.replace(' ', 'T') + ':00+08:00');
  return Date.parse(value || '');
}

function parkingType(value) {
  const text = clean(value).normalize('NFKC');
  if (/無(?:附)?車位|不含車位|車位(?:可|需|須)?另(?:租|購|買)/.test(text)) return 'none';
  const flat = /坡道平面|平面(?:式)?車位|平面停車位|平車/.test(text);
  const mechanical = /坡道機械|機械(?:式)?車位|機械式停車|升降(?:車位|停車)|塔式車位/.test(text);
  if (flat && mechanical) return 'present';
  if (flat) return 'flat';
  if (mechanical) return 'mechanical';
  if (/有車位|附車位|含車位|一車位|雙車位/.test(text)) return 'present';
  return '';
}

function listingProfile(row, matcher) {
  const exact = matcher.identity(row);
  const parking = row.parkingType || parkingType([row.title, row.layout, row.summary].filter(Boolean).join(' ')) ||
    (number(row.parking) > 0 ? 'present' : '');
  const net = /扣車|扣除車位|不含車位|未含車位/.test(row.areaText || '');
  const text = [row.title, row.layout].filter(Boolean).join(' ');
  const use = /店面|店舖|店鋪/.test(text) ? 'shop' : /辦公|商辦|事務所|廠辦/.test(text) ? 'office' : '';
  return { ...exact, parking, net, area: number(row.area), use, purpose: purpose(row.kind) };
}

function compatibleProfiles(a, b) {
  return !a.outside && !b.outside && a.purpose === b.purpose &&
    !(a.community && b.community && a.community !== b.community) &&
    !(a.road && b.road && a.road !== b.road) &&
    !(a.base && b.base && (a.base !== b.base || (a.unit && b.unit && a.unit !== b.unit))) &&
    !(a.use && b.use && a.use !== b.use) &&
    !(a.parking && b.parking && a.parking !== b.parking &&
      (a.parking === 'none' || b.parking === 'none' || (a.parking !== 'present' && b.parking !== 'present'))) &&
    ['rooms', 'halls', 'baths'].every((key) => a[key] == null || b[key] == null || a[key] === b[key]);
}

function closeArea(a, b) {
  return a.area > 0 && b.area > 0 && a.net === b.net && Math.abs(a.area - b.area) <= areaTolerance + .0001;
}

function exactAddress(a, b) {
  return !a.outside && !b.outside && a.purpose === b.purpose && a.base && a.base === b.base &&
    a.addressFloor != null && a.addressFloor === b.addressFloor && a.unit === b.unit;
}

function probableSameUnit(a, b) {
  return a.community && a.community === b.community && a.floor != null && a.floor === b.floor &&
    a.rooms != null && a.rooms === b.rooms && (a.halls != null && a.halls === b.halls || a.baths != null && a.baths === b.baths) &&
    compatibleProfiles(a, b) && closeArea(a, b);
}

function mergeMembership(plan, keys, id) {
  const selected = new Set(keys);
  const includes = (group) => group.keys.some((key) => selected.has(key));
  const joined = plan.groups.filter(includes);
  const combined = [...new Set([...selected, ...joined.flatMap((group) => group.keys)])].sort();
  return {
    groups: [...plan.groups.filter((group) => !includes(group)), { id: joined[0]?.id || id, keys: combined }],
    isolated: plan.isolated.filter((key) => !combined.includes(key)),
  };
}

function splitMembership(plan, keys) {
  const selected = new Set(keys);
  return {
    groups: plan.groups.map((group) => ({ ...group, keys: group.keys.filter((key) => !selected.has(key)) }))
      .filter((group) => group.keys.length > 1),
    isolated: [...new Set([...plan.isolated, ...selected])],
  };
}

function suggestDuplicateGroups(groups, byKey, facts, isolated) {
  const buckets = new Map();
  for (const group of groups) {
    const key = group.keys.find((member) => {
      const item = facts.get(member);
      return !isolated.has(member) && !item.outside && item.community && item.floor != null && item.rooms != null && item.area > 0;
    });
    if (!key) continue;
    const item = facts.get(key);
    const bucketKey = [item.purpose, item.community, item.floor, item.rooms, item.net].join('|');
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push({ key, group, item });
  }

  const suggestions = [];
  for (const bucket of buckets.values()) {
    // Check every member so a vague listing cannot bridge two conflicting units.
    const clusters = [];
    bucket.sort((a, b) => Number(!a.group.activeCount) - Number(!b.group.activeCount) ||
      a.item.area - b.item.area || a.key.localeCompare(b.key));
    for (const member of bucket) {
      const cluster = clusters.find((list) => list.every((other) => probableSameUnit(member.item, other.item)));
      if (cluster) cluster.push(member);
      else clusters.push([member]);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2 || !cluster.some(({ group }) => group.activeCount)) continue;
      const keys = cluster.map(({ key }) => key);
      const memberKeys = cluster.flatMap(({ group }) => group.keys)
        .sort((a, b) => Number(Boolean(byKey.get(a).availability)) - Number(Boolean(byKey.get(b).availability)));
      const areas = cluster.map(({ item }) => item.area);
      suggestions.push({ keys, memberKeys, areaDifference: Number((Math.max(...areas) - Math.min(...areas)).toFixed(2)) });
    }
  }
  return suggestions;
}

function buildGroups(rows, plan, matcher) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const facts = new Map(rows.map((row) => [row.key, listingProfile(row, matcher)]));
  const assigned = new Map();
  const isolated = new Set(plan.isolated);
  const groups = [];
  const autoBuckets = new Map();
  const add = (id, members, evidence) => {
    if (!members.length) return;
    const ordered = [...members].sort((a, b) => Number(Boolean(a.availability)) - Number(Boolean(b.availability)) ||
      (activePrice(a) ?? Infinity) - (activePrice(b) ?? Infinity) || a.key.localeCompare(b.key));
    const primary = ordered[0];
    const active = ordered.filter((x) => !x.availability);
    const prices = active.map(activePrice).filter((price) => price !== null);
    const key = primary.communityGroup?.key || '';
    const group = {
      id, evidence, keys: ordered.map(({ key }) => key), primaryKey: primary.key,
      kind: purpose(primary.kind), activeCount: active.length, communityKey: key,
      communityName: primary.communityGroup?.name || primary.community || '', areaStatus: primary.marketArea?.status || '',
      firstSeen: [...members].map(({ date }) => date).filter(Boolean).sort()[0] || '',
      minPrice: prices.length ? Math.min(...prices) : null, maxPrice: prices.length ? Math.max(...prices) : null,
    };
    for (const row of members) assigned.set(row.key, group);
    groups.push(group);
  };
  for (const group of plan.groups) add(group.id, group.keys.map((key) => byKey.get(key)).filter(Boolean), 'manual');

  for (const row of rows) {
    if (assigned.has(row.key)) continue;
    const item = facts.get(row.key);
    if (isolated.has(row.key) || item.outside || !item.base || item.addressFloor == null) {
      add('item-' + hash(row.key), [row], 'single');
      continue;
    }
    const signature = [item.purpose, item.base, item.addressFloor, item.unit].join('|');
    const bucket = autoBuckets.get(signature) || [];
    const cluster = bucket.find((members) => members.every((other) => {
      const comparison = facts.get(other.key);
      return closeArea(item, comparison) && compatibleProfiles(item, comparison);
    }));
    if (cluster) cluster.push(row);
    else bucket.push([row]);
    autoBuckets.set(signature, bucket);
  }
  for (const [signature, clusters] of autoBuckets) {
    clusters.forEach((cluster) => add(
      clusters.length === 1 ? 'door-' + hash(signature) : 'door-' + hash(signature + '|' + cluster[0].key),
      cluster, cluster.length > 1 ? 'address' : 'single',
    ));
  }

  return { groups, suggestions: suggestDuplicateGroups(groups, byKey, facts, isolated), assigned, facts };
}

function normalizedInternalLayout(value) {
  const layout = clean(value);
  const match = /^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/.exec(layout);
  return match ? match[1] + '房' + match[2] + '廳' + match[3] + '衛' : layout;
}

function internalMatches(rows, internal, model, matcher) {
  const output = {};
  const canonicalUrl = (value) => {
    try {
      const parsed = new URL(value);
      if (!['http:', 'https:'].includes(parsed.protocol)) return '';
      return parsed.hostname + parsed.pathname.replace(/\/$/, '') + '|' +
        (['sn', 'saleID'].map((key) => parsed.searchParams.get(key)).find(Boolean) || '');
    } catch { return ''; }
  };
  const candidates = internal.filter((row) => (!row.status || row.status === 'active') && (row.listingNo || row.store))
    .map((record) => {
      const comparable = {
        kind: /租/.test(record.category || '') || (number(record.monthlyRent) > 0 && !number(record.totalPrice)) ? 'rent' : 'agency',
        title: [record.title, record.category].filter(Boolean).join(' '), address: record.address, community: record.communityName, floor: record.floor,
        area: number(record.titlePing), layout: normalizedInternalLayout(record.layout),
        parkingType: parkingType(record.parkingDescription) || (number(record.parkingCount) > 0 || number(record.parkingPing) > 0 ? 'present' : ''),
      };
      return { facts: listingProfile(comparable, matcher), url: canonicalUrl(record.websiteUrl), record };
    });
  for (const row of rows) {
    if (row.availability) continue;
    const facts = model.facts.get(row.key);
    const url = canonicalUrl(row.url);
    const found = candidates.flatMap((candidate) => {
      if (facts.purpose !== candidate.facts.purpose) return [];
      const sameUrl = url && url === candidate.url;
      const sameAddress = exactAddress(facts, candidate.facts);
      const conflictingArea = facts.net === candidate.facts.net && facts.area > 0 && candidate.facts.area > 0 &&
        Math.abs(facts.area - candidate.facts.area) > Math.max(1, candidate.facts.area * .035);
      const sameDoor = sameAddress && !conflictingArea && compatibleProfiles(facts, candidate.facts);
      const likely = probableSameUnit(facts, candidate.facts);
      if (!sameUrl && !sameAddress && !likely) return [];
      const { id, listingNo, title, store } = candidate.record;
      return [{
        id, listingNo: clean(listingNo), title: clean(title), store: clean(store),
        exact: Boolean(sameUrl || sameDoor),
        reason: sameUrl ? '原始刊登連結相同' : sameDoor ? '刊登門牌及樓層一致' :
          sameAddress ? '門牌與樓層相同，坪數或格局等資料需核對' : '社區、樓層、總坪數與格局相近',
      }];
    });
    if (found.length) output[row.key] = found.sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, 4);
  }
  for (const group of model.groups.filter((item) => item.activeCount > 1)) {
    const confirmed = group.keys.flatMap((key) => output[key] || []).filter((match) => match.exact);
    if (!confirmed.length) continue;
    const unique = [...new Map(confirmed.map((item) => [item.id, item])).values()];
    for (const key of group.keys) {
      if (!byActiveKey(rows, key) || output[key]?.some((match) => match.exact)) continue;
      output[key] = unique.slice(0, 4).map((item) => ({ ...item, exact: group.evidence === 'address',
        reason: group.evidence === 'address' ? '同門牌刊登已有內部案' : '已合併的刊登已有內部案' }));
    }
  }
  return output;
}

function byActiveKey(rows, key) {
  return rows.some((row) => row.key === key && !row.availability);
}

function eventFor(row, type, at, before = null, after = null) {
  return {
    key: row.key, type, at, before, after, title: row.title, kind: row.kind,
    source: row.source, address: row.address, community: row.community,
  };
}

function reconcilePartial(before, received, entries) {
  const retained = new Map(before.map((listing) => [listing.key, listing]));
  for (const listing of received) {
    const reviewed = entries.get(listing.key);
    const lastSeen = seenAt(listing.lastSeen || listing.date);
    if (reviewed?.reason === 'snapshot' && !(lastSeen > reviewed.reviewedAt)) continue;
    const previous = retained.get(listing.key);
    if (previous && seenAt(previous.lastSeen) > lastSeen) continue;
    retained.set(listing.key, listing);
  }
  return [...retained.values()].sort((a, b) => a.key.localeCompare(b.key, 'en'));
}

function diffCatalog(before, after, entries, missing, at, previousAt) {
  const old = new Map(before.map((row) => [row.key, row]));
  const events = [];
  for (const row of after) {
    const previous = old.get(row.key);
    const entry = entries.get(row.key);
    const wasPending = currentAvailability(entry, previous);
    if (currentAvailability(entry, row)) continue;
    if (wasPending) events.push(eventFor(row, 'returned', at, null, activePrice(row)));
    else if (!previous && previousAt) {
      const first = seenAt(row.date);
      const type = Number.isFinite(first) && first >= previousAt - 60000 ? 'added' : 'collected';
      events.push(eventFor(row, type, at, null, activePrice(row)));
    }
    const previousPrice = activePrice(previous), nextPrice = activePrice(row);
    if (previousPrice !== null && nextPrice !== null && previousPrice !== nextPrice) {
      events.push(eventFor(row, previousPrice > nextPrice ? 'reduced' : 'raised', at, previousPrice, nextPrice));
    }
  }
  for (const row of missing) events.push(eventFor(row, 'pending', at));
  return events;
}

function withRecentDiscoveries(events, active, since, now, pending = []) {
  const tracked = new Set(events.filter(({ type }) => ['added', 'collected', 'returned'].includes(type)).map(({ key }) => key));
  const seeded = active.flatMap((row) => {
    const time = seenAt(row.date);
    return !tracked.has(row.key) && time >= since && time <= now ? [eventFor(row, 'added', time, null, activePrice(row))] : [];
  });
  const recordedReviews = new Set(events.filter(({ type }) => type === 'pending').map(({ key, at }) => key + '|' + at));
  const reviewed = pending.flatMap((row) => {
    const at = row.availability?.reviewedAt;
    return at >= since && at <= now && !recordedReviews.has(row.key + '|' + at) ? [eventFor(row, 'pending', at)] : [];
  });
  return [...events, ...seeded, ...reviewed].sort((a, b) => b.at - a.at);
}

function communityInventory(groups, events, now) {
  const reduced = new Set(events.filter(({ type, at }) => type === 'reduced' && now - at < 30 * day).map(({ groupId }) => groupId));
  const stats = new Map();
  for (const group of groups) {
    if (!group.communityKey || !group.activeCount || group.kind === 'rent') continue;
    const row = stats.get(group.communityKey) || {
      key: group.communityKey, name: group.communityName, areaStatus: group.areaStatus,
      units: 0, listings: 0, reduced: 0, minPrice: null, maxPrice: null,
    };
    row.units++;
    row.listings += group.activeCount;
    if (reduced.has(group.id)) row.reduced++;
    if (group.minPrice !== null) row.minPrice = row.minPrice === null ? group.minPrice : Math.min(row.minPrice, group.minPrice);
    if (group.maxPrice !== null) row.maxPrice = row.maxPrice === null ? group.maxPrice : Math.max(row.maxPrice, group.maxPrice);
    stats.set(group.communityKey, row);
  }
  return [...stats.values()].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, 'zh-TW'));
}

function disclosedMainArea(row) {
  const description = clean(row.summary).normalize('NFKC');
  const match = /主建物(?:面積|坪數)?[：:\s]*(\d+(?:\.\d+)?)\s*坪/.exec(description);
  return match ? number(match[1]) : null;
}

function disclosedAmenities(row) {
  const text = clean(row.summary).normalize('NFKC');
  const sections = {
    transit: /(?:鄰近捷運|捷運站|捷運|附近交通)[：:]\s*([^、；;\n。]{2,80})/,
    school: /(?:學區|鄰近學校|附近學校)[：:]\s*([^；;\n。]{2,80})/,
    shopping: /(?:採買|超市|賣場|生活機能)[：:]\s*([^；;\n。]{2,80})/,
  };
  return Object.fromEntries(Object.entries(sections).map(([key, pattern]) => [key, pattern.exec(text)?.[1].trim() || '']));
}

module.exports = {
  activePrice, buildGroups, communityInventory, day, dayInTaipei, diffCatalog, disclosedAmenities, disclosedMainArea,
  eventFor, internalMatches, listingProfile, mergeMembership, parkingType, reconcilePartial, seenAt, splitMembership, withRecentDiscoveries,
};
