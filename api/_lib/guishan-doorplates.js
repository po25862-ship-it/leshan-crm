const { addressLocality, normalize } = require('./cloud-reference');
const { communities: a7Communities } = require('../../src/lib/a7-community-options.json');
const a7Doorplates = require('../../src/lib/a7-communities.json');
const a7Additions = require('../_data/guishan-a7-additions.json');

const guishan = '龜山區';
const fallbackRegions = {
  cities: [['桃園市', '桃園市'], ['新北市', '新北市']],
  districts: [['龜山區', '龜山區', '桃園市'], ['桃園區', '桃園區', '桃園市'], ['蘆竹區', '蘆竹區', '桃園市'], ['林口區', '林口區', '新北市']],
  oldCities: { 桃園縣: '桃園市' },
};
const validDate = /^\d{4}-\d\d-\d\d$/;
const maxCandidates = 3;
const bestAreaDifference = .35;
const layoutFields = ['rooms', 'halls', 'baths'];
const a7ReviewRoads = new Set(['文青路', '文青一路', '文青二路', '樂善一路', '樂善二路', '樂善三路', '牛角坡路',
  '文吉路', '文禾路', '文學路', '樂學路', '文達路', '長慶一街', '長慶二街'].map(normalize));
const correctedPresaleNames = new Map(a7Additions.map((entry) => [nameKey(entry.archiveName), entry]));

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

function transactionLayout(row) {
  const layout = fieldsOfLayout(row.layout);
  for (const key of layoutFields) {
    if (isKnownNumber(row[key]) && row[key] >= 0) layout[key] = row[key];
  }
  return layout;
}

function compatibleLayout(listing, transaction) {
  return layoutFields.every((key) => listing[key] == null || transaction[key] == null || listing[key] === transaction[key]);
}

function roomRemodel(listing, layout) {
  const changes = new Map();
  const pattern = /(?<![\d+])(\d{1,2})(?:房(?:\(室\))?)?(?:已|現況|現)?改(?:成|為)?(\d{1,2})房/g;
  for (const [index, value] of [listing.layout, listing.title].entries()) {
    const text = normalize(value);
    for (const match of text.matchAll(pattern)) {
      const before = Number(match[1]);
      const after = Number(match[2]);
      if (!before || !after || before === after || (index === 1 && layout.rooms != null && layout.rooms !== after)) continue;
      if (/(?:可(?:以|再)?|能|預計|計畫|建議|規劃)(?:將)?$/.test(text.slice(0, match.index))) continue;
      changes.set(`${before}|${after}`, { before, after });
    }
  }
  return changes.size === 1 ? [...changes.values()][0] : null;
}

function compareArea(row, area, netArea, tolerance) {
  const noParking = typeof row.parkingType === 'string' && /^(?:無車位|無)?$/.test(row.parkingType.trim()) && row.parkingPrice === 0;
  const parkingArea = isKnownNumber(row.parkingArea) && row.parkingArea > 0 ? row.parkingArea : noParking ? 0 : null;
  const listed = !isKnownNumber(row.area) || (netArea && parkingArea == null) ? null : row.area - (netArea ? parkingArea : 0);
  const comparable = listed > 0 ? listed : null;
  const gap = area != null && comparable != null ? Math.abs(area - comparable) : null;
  return { comparableArea: comparable, gap, close: gap != null && gap <= Math.max(.35, area * tolerance) };
}

function communityName(value) {
  const literal = String(value || '').trim()
    .replace(/\s*[（(](?:內文所述|刊登所述|原文所述|刊登標示|來源標示|屋主提供|案名所述|依標題|依案名)[）)]$/u, '').trim();
  if (literal.length < 2 || literal.length > 80 || /^(?:無|無社區|未知|未公開|未提供|未載明|未列|未揭露|未辨識|不適用|其他|待查|待核對|[-—]+|租屋|龜山區)$/.test(literal)) return '';
  return literal;
}

function nameKey(value) {
  return normalize(value).replace(/[.·・－_]/g, '').replace(/悦/g, '悅').toLowerCase();
}

function addressCommunityName(value) {
  const annotation = String(value || '').trim().match(/(?:[（(]([^（）()]+)[）)]|[／/]([^／/]+))$/u);
  return communityName(annotation?.[1] || annotation?.[2]);
}

function roomType(value) {
  return String(value || '').match(/分租套房|獨立套房|雅房|整層住家|店面|辦公/)?.[0] || '';
}

function saleUse(value) {
  if (/辦公|事務所|商辦|廠辦/.test(value)) return 'office';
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

function exactNamesInDetails(details, aliases) {
  const hits = new Set();
  for (const line of String(details || '').split(/\r?\n/)) {
    const structuredLine = /^(?:看屋與其他|設備與格局)[：:]/.test(line);
    const text = structuredLine ? line.replace(/^[^：:]+[：:]/, '') : line;
    for (const field of text.split(/[；;]/)) {
      const declared = field.trim().match(/^(?:社區(?:名稱|案名)?|建案(?:名稱)?)[：:]\s*(.+)$/);
      if (!declared && !structuredLine) continue;
      const key = nameKey(communityName(declared?.[1] || field));
      if (!declared && key.length < 3) continue;
      for (const id of aliases.get(key) || []) hits.add(id);
    }
  }
  return hits;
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

function presaleUnitFromSite(address, floor) {
  const unit = String(address || '').normalize('NFKC')
    .match(/(?:地號|[,，、\s])\s*([a-z]{1,3}\d{1,4})\s*-\s*(\d{1,3})\s*F(?:號)?\s*$/i);
  return unit && Number(unit[2]) === floor ? `${unit[1].toUpperCase()}-${unit[2]}F` : '';
}

function layoutLabel(layout) {
  return [[layout.rooms, '房'], [layout.halls, '廳'], [layout.baths, '衛']]
    .filter(([value]) => isKnownNumber(value)).map(([value, unit]) => `${value}${unit}`).join('');
}

function sourceLabel(data) {
  return { years: data.years || [], missingYears: data.missingYears || [], publishedDate: data.publishedDate || '',
    scope: data.scope, stale: Boolean(data.stale) };
}

function visibleCandidates(ranked) {
  const [first, second] = ranked;
  const hasBest = first?.strong && (!second?.strong || first.score - second.score > .001);
  return ranked.slice(0, maxCandidates).map(({ score, strong, rank, ...visible }, index) => ({
    ...visible, ...(hasBest && index === 0 ? { bestMatch: true } : {}),
  }));
}

function createGuishanMatcher(snapshot, a7 = { communities: [...a7Communities, ...a7Additions], doorplates: a7Doorplates }) {
  const regions = snapshot?.regions || fallbackRegions;
  const entries = new Map(Object.entries(snapshot?.communities || {}).filter(([, entry]) => entry.district === guishan));
  const knownDoors = snapshot?.doors || {};
  const aliases = new Map();
  const a7Groups = new Set();
  const a7Doors = new Map();
  const indexedDeals = new WeakMap();
  const indexedPresales = new WeakMap();

  function addAlias(value, ids) {
    const key = nameKey(value);
    const valid = ids.map(String).filter((id) => entries.has(id));
    if (key && valid.length) aliases.set(key, new Set([...(aliases.get(key) || []), ...valid]));
  }
  for (const [alias, ids] of Object.entries(snapshot?.names || {})) addAlias(alias, ids);
  for (const [id, entry] of entries) addAlias(entry.community.name, [id]);
  for (const { name, aliases: alternateNames } of a7.communities) {
    const key = nameKey(name);
    const existing = aliases.get(key);
    if (!key || existing?.size > 1) continue;
    const id = existing?.size === 1 ? [...existing][0] : `a7:${key}`;
    if (!entries.has(id)) entries.set(id, { district: guishan, community: { name, zone: 'A7' } });
    a7Groups.add(id);
    for (const alias of [name, ...name.split('／'), ...(alternateNames || [])]) addAlias(alias, [id]);
  }
  for (const { name, streets } of a7.doorplates) {
    const ids = aliases.get(nameKey(name));
    if (ids?.size !== 1) continue;
    for (const [street, numbers] of Object.entries(streets)) {
      for (const number of numbers) {
        const { base } = catalogAddress(`${street}${number}號`, regions);
        if (base) a7Doors.set(base, new Set([...(a7Doors.get(base) || []), ...ids]));
      }
    }
  }

  function lookupDoor(base) {
    const id = knownDoors[`${guishan}|${base}`];
    if (id != null && entries.has(String(id))) return String(id);
    const candidates = a7Doors.get(base);
    return candidates?.size === 1 ? [...candidates][0] : '';
  }

  function classify(listing, where = catalogAddress(listing.address, regions)) {
    const declared = communityName(listing.community);
    const fromDoor = lookupDoor(where.base);
    const listed = aliases.get(nameKey(declared)) || new Set();
    const annotated = aliases.get(nameKey(addressCommunityName(listing.address))) || new Set();
    const named = new Set([...listed, ...annotated]);
    const fromTitle = guessFromTitle(listing.title, aliases);
    const conflict = { status: 'conflict', name: '' };
    if (where.outside) return conflict;
    if (fromDoor) {
      if ((listed.size && !listed.has(fromDoor)) || (annotated.size && !annotated.has(fromDoor)) ||
        (fromTitle.size === 1 && !fromTitle.has(fromDoor))) return conflict;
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
    if (fromTitle.size) return conflict;
    const fromDetails = exactNamesInDetails(listing.summary, aliases);
    if (fromDetails.size === 1) return matched([...fromDetails][0], 'details');
    return fromDetails.size ? conflict : { status: 'unknown', name: '' };

    function matched(id, method) {
      const { name, zone } = entries.get(id).community;
      return { status: 'matched', key: id, name, method, zone };
    }
  }

  function area(listing, community, where) {
    if (where.outside) return { status: 'other' };
    const zone = String(community.zone || '').normalize('NFKC').trim();
    if (community.status === 'matched') {
      const station = /^A(\d+)/i.exec(zone)?.[1];
      if (station === '7' || (!station && a7Groups.has(community.key))) return { status: 'a7' };
      if (station) return { status: 'other' };
    }
    if (a7ReviewRoads.has(where.road)) return { status: 'a7-review', reason: '刊登地址落在 A7 巡查路段' };
    const title = String(listing.title || '').normalize('NFKC');
    if (/\bA7\b|體育大學站/i.test(title) && !/\bA(?:8|9|10)\b/i.test(title)) {
      return { status: 'a7-review', reason: '刊登案名提到 A7' };
    }
    return { status: 'other' };
  }

  function describe(listing) {
    const where = catalogAddress(listing.address, regions);
    const communityGroup = classify(listing, where);
    return { communityGroup, marketArea: area(listing, communityGroup, where) };
  }

  function identity(listing) {
    const where = catalogAddress(listing.address, regions);
    const community = listing.communityGroup || classify(listing, where);
    const reportedFloor = singleFloor(listing.floor);
    const floorConflict = where.floor != null && reportedFloor != null && where.floor !== reportedFloor;
    return {
      community: community.status === 'conflict' || where.outside ? '' : community.key || '',
      road: where.road || '',
      base: where.ambiguous ? '' : where.base,
      floor: floorConflict ? null : where.floor ?? reportedFloor,
      addressFloor: floorConflict ? null : where.floor ?? null,
      unit: where.unit || '',
      outside: where.outside || where.ambiguous || floorConflict,
      ...fieldsOfLayout(listing.layout),
    };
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
      const layout = transactionLayout(row);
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

  async function registeredCandidates(listing, facts, readRealPrice) {
    const { where, community, kind, publishedFloor, floor, layout, remodel, area, netArea, declaredUse } = facts;
    const hasCommunity = community.status === 'matched';
    const nearBuilding = Boolean(where.base || hasCommunity);
    const leaseType = kind === 'rent' ? roomType(listing.layout) || roomType(listing.title) : '';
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

      const { comparableArea, gap, close: areaMatch } = compareArea(row, area, netArea, kind === 'rent' ? .04 : .03);
      if (gap != null && !areaMatch) continue;
      const originalRooms = Boolean(remodel && nearBuilding && !buildingOnly && areaMatch && deal.layout.rooms === remodel.before);
      if (!originalRooms && !compatibleLayout(layout, deal.layout)) continue;
      const sameRooms = layout.rooms != null && layout.rooms === deal.layout.rooms;
      const sameHalls = layout.halls != null && layout.halls === deal.layout.halls;
      const sameBaths = layout.baths != null && layout.baths === deal.layout.baths;
      if (!nearBuilding && !areaMatch) continue;
      if (buildingOnly && (!areaMatch || !sameRooms || (!sameHalls && !sameBaths))) continue;
      if (!buildingOnly && !areaMatch && (!sameRooms || (!where.base && !sameHalls && !sameBaths))) continue;

      const reasons = [where.base ? '同一棟門牌' : hasCommunity ? '同社區' : where.lane ? '同路段及巷弄' : '同路段'];
      if (!buildingOnly) reasons.push('同樓層');
      if (otherFloor) reasons.push('其他樓層的實價紀錄');
      if (areaMatch) reasons.push(`${netArea ? '扣車' : '總'}坪數差 ${Number(gap.toFixed(2))} 坪`);
      if (originalRooms) reasons.push(`吻合刊登原 ${remodel.before} 房`);
      if (sameRooms) reasons.push(`同 ${layout.rooms} 房${sameHalls ? ` ${layout.halls} 廳` : ''}${sameBaths ? ` ${layout.baths} 衛` : ''}`);
      const key = buildingOnly ? deal.where.base : [deal.where.base, deal.floor ?? '', deal.where.unit].join('|');
      const strong = nearBuilding && !buildingOnly && areaMatch && gap <= bestAreaDifference && (sameRooms || originalRooms);
      const score = (areaMatch ? 4 - gap / Math.max(area, 1) : 0) +
        Number(sameRooms || originalRooms) + Number(sameHalls) + Number(sameBaths);
      const matches = buildingOnly ? buildings : found;
      const previous = matches.get(key);
      if (previous && (previous.score > score || (previous.score === score && previous.date >= row.date))) continue;
      matches.set(key, {
        key, score, strong, address: buildingOnly ? buildingAddress(row.address, deal.where) : row.address,
        communityName: entries.get(deal.communityId)?.community.name || '',
        date: row.date, floor: buildingOnly ? '' : floorLabel(deal.floor),
        area: comparableArea, areaBasis: netArea ? '扣車坪數' : '登錄坪數',
        layout: layoutLabel(deal.layout), price: isKnownNumber(row.price) && row.price > 0 ? row.price : null, reasons,
      });
    }
    const ranked = [...(found.size ? found : buildings).values()]
      .sort((a, b) => Number(b.strong) - Number(a.strong) || b.score - a.score || b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
    return {
      ...empty(ranked.length ? 'found' : 'no-match'), total: ranked.length,
      ...(ranked.length ? { level: found.size ? 'unit' : 'building' } : {}),
      source: sourceLabel(data),
      candidates: visibleCandidates(ranked),
    };
  }

  function byProject(data) {
    if (indexedPresales.has(data)) return indexedPresales.get(data);
    const projects = new Map();
    const aliasesForTitles = new Map();
    const byCommunity = new Map();
    for (const row of data.rows) {
      const original = communityName(row.project);
      const correction = correctedPresaleNames.get(nameKey(original));
      const site = correction && normalize(row.address);
      const project = correction?.archiveRoads.every((road) => site.includes(normalize(road))) ? correction.name : original;
      if (!project || row.special === true || !validDate.test(row.date || '')) continue;
      const key = nameKey(project);
      if (!projects.has(key)) {
        projects.set(key, []);
        aliasesForTitles.set(key, [key]);
        const ids = aliases.get(key);
        if (ids?.size === 1) {
          const [id] = ids;
          if (!byCommunity.has(id)) byCommunity.set(id, new Set());
          byCommunity.get(id).add(key);
        }
      }
      projects.get(key).push({ row, project, floor: singleFloor(row.floor), layout: transactionLayout(row) });
    }
    const index = { projects, aliasesForTitles, byCommunity };
    indexedPresales.set(data, index);
    return index;
  }

  function identifyProject(listing, community, index) {
    const declared = nameKey(communityName(listing.community));
    if (community.status === 'listed' && index.projects.has(declared)) return { key: declared };
    if (community.status === 'matched') {
      const possible = index.byCommunity.get(community.key) || new Set();
      if (possible.has(declared)) return { key: declared };
      if (possible.size === 1) return { key: [...possible][0] };
      if (possible.size > 1) {
        const fromTitle = [...guessFromTitle(listing.title, index.aliasesForTitles)].filter((key) => possible.has(key));
        if (fromTitle.length === 1) return { key: fromTitle[0] };
        return { status: 'ambiguous-project' };
      }
    }
    if (community.status !== 'unknown') return { status: 'no-project-history' };
    const titles = guessFromTitle(listing.title, index.aliasesForTitles);
    if (titles.size === 1) return { key: [...titles][0] };
    return { status: titles.size ? 'ambiguous-project' : 'project-unknown' };
  }

  async function presaleCandidates(listing, facts, readRealPrice) {
    const { where, community, publishedFloor, layout, remodel, area, netArea, declaredUse } = facts;
    const empty = (status) => ({ status, candidates: [], total: 0 });
    if (community.status === 'conflict') return empty('conflict');
    const data = await readRealPrice('presale');
    if (!data) return empty('unavailable');
    const source = sourceLabel(data);
    const index = byProject(data);
    const { key, status } = identifyProject(listing, community, index);
    if (!key) return { ...empty(status), source };

    const floor = where.floor != null && publishedFloor != null && where.floor !== publishedFloor ? null : facts.floor;
    const records = index.projects.get(key);
    const found = new Map();
    for (const deal of records) {
      const { row } = deal;
      const use = saleUse(`${row.use || ''} ${row.type || ''}`);
      const { comparableArea, gap, close } = compareArea(row, area, netArea, .03);
      const sameFloor = floor != null && floor === deal.floor;
      const originalRooms = Boolean(remodel && sameFloor && close && deal.layout.rooms === remodel.before);
      const compatible = (!declaredUse || !use || declaredUse === use) && (originalRooms || compatibleLayout(layout, deal.layout));
      const comparable = compatible && close;
      const rank = comparable ? (sameFloor ? 2 : 1) : 0;
      const sameRooms = layout.rooms != null && layout.rooms === deal.layout.rooms;
      const matchingLayout = compatible && (sameRooms || originalRooms);
      const strong = comparable && sameFloor && gap <= bestAreaDifference && matchingLayout;
      const officialUnit = typeof row.building === 'string' ? row.building.trim().slice(0, 80) : '';
      const building = officialUnit || presaleUnitFromSite(row.address, deal.floor);
      const transactionKey = building ? `${nameKey(building)}|${deal.floor ?? ''}` :
        (row.id || [row.date, row.address, row.area, row.price].join('|'));
      const score = Number(matchingLayout) + Number(sameFloor) + (comparable ? 1 - gap / area : 0);
      const previous = found.get(transactionKey);
      if (previous && (previous.rank > rank || (previous.rank === rank &&
        (previous.score > score || (previous.score === score && previous.date >= row.date))))) continue;
      const reasons = ['同建案'];
      if (sameFloor) reasons.push('同樓層');
      if (comparable) reasons.push(`${netArea ? '扣車' : '總'}坪數差 ${Number(gap.toFixed(2))} 坪`);
      if (matchingLayout) reasons.push(originalRooms ? `吻合刊登原 ${remodel.before} 房` : `同 ${layout.rooms} 房`);
      if (building && !officialUnit) reasons.push('戶別取自預售登錄位置');
      found.set(transactionKey, {
        key: transactionKey, rank, score, strong, building, date: row.date, floor: floorLabel(deal.floor),
        site: typeof row.address === 'string' ? row.address.slice(0, 180) : '',
        layout: layoutLabel(deal.layout), area: comparableArea ?? (isKnownNumber(row.area) && row.area > 0 ? row.area : null),
        areaBasis: netArea && comparableArea !== null ? '扣車坪數' : '登錄坪數',
        price: isKnownNumber(row.price) && row.price > 0 ? row.price : null, reasons,
      });
    }
    const ranked = [...found.values()].sort((a, b) => b.rank - a.rank || Number(b.strong) - Number(a.strong) || b.score - a.score || b.date.localeCompare(a.date));
    const rank = ranked[0]?.rank ?? 0;
    return { status: 'found', project: records[0].project, total: records.length, source,
      level: ['project', 'similar', 'floor'][rank],
      candidates: visibleCandidates(ranked.filter((record) => record.rank === rank)),
    };
  }

  async function candidates(listing, readRealPrice) {
    const where = catalogAddress(listing.address, regions);
    const publishedFloor = singleFloor(listing.floor);
    const kind = listing.kind === 'rent' ? 'rent' : 'sale';
    const layout = fieldsOfLayout(listing.layout);
    const remodel = roomRemodel(listing, layout);
    if (remodel) layout.rooms = remodel.after;
    const facts = {
      where, kind, publishedFloor, floor: where.floor ?? publishedFloor, community: classify(listing, where),
      layout, remodel, area: isKnownNumber(listing.area) && listing.area > 0 ? listing.area : null,
      declaredUse: kind === 'sale' ? saleUse(`${listing.layout} ${listing.floor}`) : '',
      netArea: kind === 'sale' && /(?:扣除|扣掉|未含|不含|扣)車位|扣車/.test(listing.areaText || ''),
    };
    const registered = registeredCandidates(listing, facts, readRealPrice);
    if (kind === 'rent') return registered;
    const [result, presale] = await Promise.all([registered, presaleCandidates(listing, facts, readRealPrice)]);
    return { ...result, presale };
  }

  async function communitySales(key, readRealPrice, rooms = null, { minArea = null, maxArea = null } = {}) {
    if (!entries.has(key)) return { sales: [], source: null };
    const data = await readRealPrice('sale');
    if (!data) return { sales: [], source: null };
    const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    const areaFiltered = minArea !== null || maxArea !== null;
    const records = (byLocation(data).groups.get(key) || []).filter(({ row, layout }) =>
      row.date >= since && Number(row.price) > 0 && (rooms === null || layout.rooms === rooms) &&
      (!areaFiltered || (isKnownNumber(row.area) && row.area > 0 &&
        (minArea === null || row.area >= minArea) && (maxArea === null || row.area <= maxArea))));
    const unique = [...new Map(records.map(({ row, where, floor, layout }) => {
      const key = [where.base, floor, where.unit, row.date, row.price].join('|');
      return [key, { key, date: row.date, floor: floorLabel(floor), ...layout, area: row.area, price: row.price }];
    })).values()].sort((a, b) => b.date.localeCompare(a.date));
    return { count: unique.length, sales: unique.slice(0, 8), source: sourceLabel(data) };
  }

  return { classify, describe, identity, candidates, communitySales };
}

module.exports = { createGuishanMatcher };
