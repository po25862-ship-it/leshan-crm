const { addressLocality, normalize } = require('./cloud-reference');

const guishan = '龜山區';
const fallbackRegions = {
  cities: [['桃園市', '桃園市'], ['新北市', '新北市']],
  districts: [['龜山區', '龜山區', '桃園市'], ['桃園區', '桃園區', '桃園市'], ['蘆竹區', '蘆竹區', '桃園市'], ['林口區', '林口區', '新北市']],
  oldCities: { 桃園縣: '桃園市' },
};
const validDate = /^\d{4}-\d\d-\d\d$/;
const maxCandidates = 3;
const layoutFields = ['rooms', 'halls', 'baths'];

function catalogAddress(value, regions) {
  const { city, district, rest } = addressLocality(value, regions);
  const outside = Boolean((city && city !== '桃園市') || (district && district !== guishan));
  const address = rest.replace(/^(?:桃園市|龜山區|[-:])+/u, '').replace(/[\u200b-\u200d]/g, '');
  const street = address.match(/^([\p{Script=Han}\da-z]{1,20}?(?:大道|路|街)(?:\d+段)?)(?:(\d+)巷)?(?:(\d+)弄)?/iu);
  if (outside || !street) return { outside, road: '', base: '' };
  const [, road, lane, alley] = street;
  const precinct = { outside, road, lane, alley, base: '' };
  const number = address.slice(street[0].length).match(/^(\d{1,5})(?:之(\d{1,4}))?號(?:之(\d{1,4}))?/);
  if (!number) return precinct;
  const suffix = address.slice(street[0].length + number[0].length);
  if (/^[~〜～至到-]|\d+號/.test(suffix)) return { ...precinct, ambiguous: true };
  const sub = number[2] || number[3];
  const base = `${street[0]}${number[1]}${sub ? `之${sub}` : ''}號`;
  const unit = suffix.match(/^((?:地下|b)?\d{1,3})(?:樓|層|f)(?:之(\d{1,4}))?/i);
  const floor = unit ? floorNumber(unit[1]) : null;
  return { ...precinct, base, floor, unit: unit?.[2] || '' };
}

function floorNumber(value) {
  const floor = String(value).match(/^(地下|b)?(\d{1,3})$/i);
  if (!floor || Number(floor[2]) === 0) return null;
  return (floor[1] ? -1 : 1) * Number(floor[2]);
}

function singleFloor(value) {
  const floor = normalize(value).match(/^((?:地下|b)?\d{1,3})(?:樓|層|f)?(?:之\d+)?(?:陽台|平台|雨遮)?(?:\/\d{1,3}(?:樓|層|f)?(?:華廈|電梯大樓|公寓|透天厝)?)?$/i);
  return floor ? floorNumber(floor[1]) : null;
}

function isKnownNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function fieldsOfLayout(value) {
  const layout = normalize(value);
  const rooms = layout.match(/(\d+(?:\+\d+)?)房|(?<![\d+])(\d+)bedrooms?/i);
  const halls = layout.match(/(\d+)廳|(\d+)livingrooms?/i);
  const baths = layout.match(/(\d+)衛|(\d+)bathrooms?/i);
  return {
    rooms: /^\d+$/.test(rooms?.[1] || rooms?.[2] || '') ? Number(rooms[1] || rooms[2]) : null,
    halls: halls ? Number(halls[1] || halls[2]) : null,
    baths: baths ? Number(baths[1] || baths[2]) : null,
  };
}

function communityName(value) {
  const literal = String(value || '').trim()
    .replace(/\s*[（(](?:內文所述|刊登所述|原文所述|刊登標示|來源標示|屋主提供|案名所述)[）)]$/u, '').trim();
  if (literal.length < 2 || literal.length > 80 || /^(?:無|未知|未公開|未提供|未載明|不適用|其他|待查|待核對|[-—]+|租屋|龜山區)$/.test(literal)) return '';
  return literal;
}

function nameKey(value) {
  return normalize(value).replace(/[.·・－_]/g, '').replace(/悦/g, '悅').toLowerCase();
}

function roomType(value) {
  return String(value || '').match(/分租套房|獨立套房|雅房|整層住家|店面|辦公/)?.[0] || '';
}

function saleUse(value) {
  if (/辦公|事務所|商辦/.test(value)) return 'office';
  if (/店面|店舖|店鋪/.test(value)) return 'shop';
  if (/住家|住宅|電梯大樓|華廈|公寓|透天|別墅|套房/.test(value)) return 'home';
  return '';
}

function guessFromTitle(title, aliases) {
  const name = nameKey(title);
  const spans = [];
  for (const [alias, ids] of aliases) {
    if (alias.length < 2 || !/\p{Script=Han}/u.test(alias)) continue;
    let start = name.indexOf(alias);
    while (start >= 0) {
      const end = start + alias.length;
      const before = name.slice(0, start).replace(/[【「[<(]+$/u, '');
      const after = name.slice(end).replace(/^[】」\])>]+/u, '');
      const bracketed = /[【「[(]/u.test(name[start - 1] || '') && /[】」\])]/u.test(name[end] || '');
      if ((alias.length >= 3 || bracketed) &&
        !/(?:近|旁|對面|鄰|面向|遠望|比鄰|步行到|靠近)$/.test(before) && !/^(?:旁|斜?對面|附近|一帶)/.test(after)) {
        spans.push({ start, end, ids });
      }
      start = name.indexOf(alias, start + alias.length);
    }
  }
  const independent = spans.filter((hit) => !spans.some((other) => (
    other.start <= hit.start && other.end >= hit.end && other.end - other.start > hit.end - hit.start
  )));
  return new Set(independent.flatMap(({ ids }) => [...ids]));
}

function nearbyStreet(original, transaction) {
  return original.road === transaction.road &&
    (!original.lane || original.lane === transaction.lane) &&
    (!original.alley || original.alley === transaction.alley) &&
    (!original.base || original.base === transaction.base);
}

function buildingAddress(value, where) {
  return value.match(/^[^號]+號(?:\s*之\s*[0-9０-９零〇一二三四五六七八九十百]+)?/u)?.[0] || `桃園市龜山區${where.base}`;
}

function floorLabel(floor) {
  if (floor === null || floor === undefined) return '';
  return floor < 0 ? `地下${Math.abs(floor)}樓` : `${floor}樓`;
}

function layoutLabel(layout) {
  return [[layout.rooms, '房'], [layout.halls, '廳'], [layout.baths, '衛']]
    .filter(([value]) => isKnownNumber(value)).map(([value, unit]) => `${value}${unit}`).join('');
}

function createGuishanMatcher(snapshot) {
  const regions = snapshot?.regions || fallbackRegions;
  const entries = new Map(Object.entries(snapshot?.communities || {}).filter(([, entry]) => entry.district === guishan));
  const knownDoors = snapshot?.doors || {};
  const aliases = new Map();
  const indexedDeals = new WeakMap();

  function addAlias(value, ids) {
    const key = nameKey(value);
    const valid = ids.map(String).filter((id) => entries.has(id));
    if (key && valid.length) aliases.set(key, new Set([...(aliases.get(key) || []), ...valid]));
  }
  for (const [alias, ids] of Object.entries(snapshot?.names || {})) addAlias(alias, ids);
  for (const [id, entry] of entries) addAlias(entry.community.name, [id]);

  function lookupDoor(base) {
    const id = knownDoors[`${guishan}|${base}`];
    return id != null && entries.has(String(id)) ? String(id) : '';
  }

  function classify(listing, where = catalogAddress(listing.address, regions)) {
    const declared = communityName(listing.community);
    const fromDoor = lookupDoor(where.base);
    const named = aliases.get(nameKey(declared)) || new Set();
    const fromTitle = guessFromTitle(listing.title, aliases);
    const conflict = { status: 'conflict', name: '' };
    if (where.outside) return conflict;
    if (fromDoor) {
      if ((named.size && !named.has(fromDoor)) || (fromTitle.size === 1 && !fromTitle.has(fromDoor))) return conflict;
      return matched(fromDoor, 'door');
    }
    if (named.size > 1) return conflict;
    if (named.size === 1) {
      const id = [...named][0];
      if (fromTitle.size === 1 && !fromTitle.has(id)) return conflict;
      return matched(id, 'listed');
    }
    if (declared) return { status: 'listed', method: 'listed', name: declared, key: `listed:${nameKey(declared)}` };
    if (fromTitle.size === 1) return matched([...fromTitle][0], 'title');
    return fromTitle.size ? conflict : { status: 'unknown', name: '' };

    function matched(id, method) {
      const { name, zone } = entries.get(id).community;
      return { status: 'matched', key: id, name, method, zone };
    }
  }

  function byLocation(data) {
    if (indexedDeals.has(data)) return indexedDeals.get(data);
    const roads = new Map();
    const groups = new Map();
    for (const row of data.rows) {
      if (row.special === true || !validDate.test(row.date || '') || typeof row.address !== 'string') continue;
      const where = catalogAddress(row.address, regions);
      if (!where.base || where.outside) continue;
      const moveFloor = singleFloor(row.floor);
      if (where.floor != null && moveFloor != null && where.floor !== moveFloor) continue;
      const floor = where.floor ?? moveFloor;
      const layout = fieldsOfLayout(row.layout);
      for (const key of layoutFields) {
        if (isKnownNumber(row[key]) && row[key] >= 0) layout[key] = row[key];
      }
      const communityId = lookupDoor(where.base);
      const record = { row, where, floor, layout, communityId };
      if (!roads.has(where.road)) roads.set(where.road, []);
      roads.get(where.road).push(record);
      if (communityId) {
        if (!groups.has(communityId)) groups.set(communityId, []);
        groups.get(communityId).push(record);
      }
    }
    const index = { roads, groups };
    indexedDeals.set(data, index);
    return index;
  }

  async function candidates(listing, readRealPrice) {
    const where = catalogAddress(listing.address, regions);
    const community = classify(listing, where);
    const kind = listing.kind === 'rent' ? 'rent' : 'sale';
    const publishedFloor = singleFloor(listing.floor);
    const floor = where.floor ?? publishedFloor;
    const layout = fieldsOfLayout(listing.layout);
    const area = isKnownNumber(listing.area) && listing.area > 0 ? listing.area : null;
    const hasCommunity = community.status === 'matched';
    const nearBuilding = Boolean(where.base || hasCommunity);
    const leaseType = kind === 'rent' ? roomType(listing.layout) || roomType(listing.title) : '';
    const declaredUse = kind === 'sale' ? saleUse(`${listing.layout} ${listing.floor}`) : '';
    const netArea = kind === 'sale' && /(?:扣除|扣掉|未含|不含|扣)車位|扣車/.test(listing.areaText || '');
    const empty = (status) => ({ status, kind, community, candidates: [], total: 0 });

    if (community.status === 'conflict' || where.ambiguous ||
      (where.floor != null && publishedFloor != null && where.floor !== publishedFloor)) return empty('conflict');
    if ((!where.road && !hasCommunity) || (!nearBuilding && (floor == null || area == null)) ||
      (nearBuilding && floor == null && (area == null || layout.rooms == null)) ||
      (nearBuilding && floor != null && area == null && layout.rooms == null)) return empty('insufficient');

    let data = await readRealPrice(kind);
    if (!data && kind === 'sale' && hasCommunity) {
      const reference = entries.get(community.key);
      if (reference?.deals?.length) data = { rows: reference.deals, years: reference.years, publishedDate: snapshot.publishedDate, scope: 'community', stale: true };
    }
    if (!data) return empty('unavailable');

    const index = byLocation(data);
    const choices = (where.road ? index.roads.get(where.road) : index.groups.get(community.key)) || [];
    const found = new Map();
    const buildings = new Map();
    for (const deal of choices) {
      const row = deal.row;
      if (where.road && !nearbyStreet(where, deal.where)) continue;
      if (hasCommunity && deal.communityId !== community.key) continue;
      if (where.unit && where.unit !== deal.where.unit) continue;
      const otherFloor = floor != null && floor !== deal.floor;
      if (otherFloor && (!hasCommunity || where.base || deal.floor == null)) continue;
      const buildingOnly = floor == null || otherFloor;
      if (leaseType && roomType(row.type) && leaseType !== roomType(row.type)) continue;
      const registeredUse = declaredUse ? saleUse(`${row.use || ''} ${row.type || ''}`) : '';
      if (registeredUse && declaredUse !== registeredUse) continue;
      if (layoutFields.some((key) => layout[key] != null && deal.layout[key] != null && layout[key] !== deal.layout[key])) continue;

      const parking = isKnownNumber(row.parkingArea) && row.parkingArea > 0 ? row.parkingArea : null;
      const comparableArea = !isKnownNumber(row.area) || (netArea && parking == null) ? null : row.area - (netArea ? parking : 0);
      const gap = area != null && comparableArea > 0 ? Math.abs(area - comparableArea) : null;
      const areaMatch = gap != null && gap <= Math.max(.35, area * (kind === 'rent' ? .04 : .03));
      if (gap != null && !areaMatch) continue;
      const sameRooms = layout.rooms != null && layout.rooms === deal.layout.rooms;
      const sameHalls = layout.halls != null && layout.halls === deal.layout.halls;
      const sameBaths = layout.baths != null && layout.baths === deal.layout.baths;
      if (!nearBuilding && !areaMatch) continue;
      if (buildingOnly && (!areaMatch || !sameRooms || (!sameHalls && !sameBaths))) continue;
      if (!buildingOnly && !areaMatch && (!sameRooms || (!where.base && !sameHalls && !sameBaths))) continue;

      const reasons = [where.base ? '同一棟門牌' : hasCommunity ? '同社區' : where.lane ? '同路段及巷弄' : '同路段'];
      if (!buildingOnly) reasons.push('同樓層');
      if (otherFloor) reasons.push('其他樓層的實價紀錄');
      if (areaMatch) reasons.push(`${netArea ? '扣車' : ''}坪數差 ${Number(gap.toFixed(2))} 坪`);
      if (sameRooms) reasons.push(`同 ${layout.rooms} 房${sameHalls ? ` ${layout.halls} 廳` : ''}${sameBaths ? ` ${layout.baths} 衛` : ''}`);
      const key = buildingOnly ? deal.where.base : [deal.where.base, deal.floor ?? '', deal.where.unit].join('|');
      const score = (areaMatch ? 4 - gap / Math.max(area, 1) : 0) +
        Number(sameRooms) + Number(sameHalls) + Number(sameBaths);
      const matches = buildingOnly ? buildings : found;
      const previous = matches.get(key);
      if (previous && (previous.score > score || (previous.score === score && previous.date >= row.date))) continue;
      matches.set(key, {
        key, score, address: buildingOnly ? buildingAddress(row.address, deal.where) : row.address,
        date: row.date, floor: buildingOnly ? '' : floorLabel(deal.floor),
        area: comparableArea > 0 ? comparableArea : null, areaBasis: netArea ? '扣車坪數' : '登錄坪數',
        layout: layoutLabel(deal.layout), price: isKnownNumber(row.price) && row.price > 0 ? row.price : null, reasons,
      });
    }
    const ranked = [...(found.size ? found : buildings).values()]
      .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
    return {
      ...empty(ranked.length ? 'found' : 'no-match'), total: ranked.length,
      ...(ranked.length ? { level: found.size ? 'unit' : 'building' } : {}),
      source: { years: data.years || [], publishedDate: data.publishedDate || '', scope: data.scope, stale: Boolean(data.stale) },
      candidates: ranked.slice(0, maxCandidates).map(({ score, ...visible }) => visible),
    };
  }

  return { classify, candidates };
}

module.exports = { createGuishanMatcher };
