const catalog = require('./a7-community-options.json');
const FIELDS = Object.freeze([
  ['school', '學校'], ['park', '公園'], ['market', '市場'], ['transport', '交通'],
  ['completion_date', '建築完成日期'], ['community_units', '社區總戶數'],
  ['security', '警衛管理'], ['garbage', '垃圾處理']
]);
const MAX_PRESETS = 100;
const MAX_TOWERS = 100;
const keyFor = name => String(name ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const clean = value => typeof value === 'string' ? value.trim() : '';
const byAlias = new Map(catalog.communities.flatMap(({name,aliases=[]})=>[name,...aliases].map(alias=>[keyFor(alias),name])));
const canonicalCommunity = name => byAlias.get(keyFor(name)) || clean(name);
const communityKey = name => keyFor(canonicalCommunity(name));

// Source: 竹城甲子園捷運四房車（A 棟）物調表，契約 2603104。
const STARTER_MASTER = [{
  name: '竹城甲子園',
  values: {
    school: '樂善國小、文青國中小', park: '樂善公園', market: '文德黃昏市場', transport: '體育大學捷運站',
    community_units: '1209 戶', security: '24 小時', garbage: '集中處理'
  },
  towers: [{name:'A棟',completionDate:'民國110年11月19日'}],
  revision: 0
}];

function communityValues(data) {
  return Object.fromEntries(FIELDS.map(([key]) => [key, clean(data?.[key])]).filter(([, value]) => value));
}
function normalizeCommunityPreset(preset) {
  const name = clean(preset?.name);
  if (!name || name.length > 80) throw new Error('請填寫 80 字以內的社區名稱。');
  const values = communityValues(preset.values);
  if (Object.keys(values).length === 0) throw new Error('請先填寫至少一項社區資料。');
  if (Object.values(values).some(value => value.length > 180)) throw new Error('每項社區資料請填寫 180 字以內。');
  return { name, values };
}

function normalizeSharedCommunity(entry) {
  const name = canonicalCommunity(entry?.name);
  if (!name || name.length > 80) throw new Error('請填寫 80 字以內的社區名稱。');
  const values = communityValues(entry.values);
  if (Object.values(values).some(value=>value.length>180)) throw new Error('每項社區資料請填寫 180 字以內。');
  if (!Array.isArray(entry.towers) || entry.towers.length>MAX_TOWERS) throw new Error(`每個社區最多可儲存 ${MAX_TOWERS} 筆棟別日期。`);
  const towers = [], seen = new Set();
  for (const row of entry.towers) {
    const tower = {name:clean(row?.name),completionDate:clean(row?.completionDate)};
    if (!tower.name && !tower.completionDate) continue;
    if (!tower.name || !tower.completionDate || tower.name.length>60 || tower.completionDate.length>80) throw new Error('請為每筆棟別填寫名稱及完工日。');
    const key = keyFor(tower.name);
    if (seen.has(key)) throw new Error('同一社區的棟別名稱不能重複。');
    seen.add(key);
    towers.push(tower);
  }
  if (towers.length) delete values.completion_date;
  if (!towers.length && !Object.keys(values).length) throw new Error('請至少填寫一項社區資料或棟別日期。');
  return {name,values,towers};
}

function indexCommunities(entries) {
  // Prefer the most recently saved row when legacy private names share an alias.
  return new Map(entries.map(entry=>[communityKey(entry.name),entry]));
}

function applyCommunity(data, previous, name, preset, towerName='') {
  const towers = preset?.towers || [];
  const tower = towerName && towers.find(item=>keyFor(item.name)===keyFor(towerName));
  const salesData = { ...data, community_name: name, community_tower: tower?.name || '' };
  const applied = {}, retained = [];
  const switching = communityKey(data.community_name) !== communityKey(name)
    || keyFor(data.community_tower) !== keyFor(salesData.community_tower);
  for (const [key, label] of FIELDS) {
    const value = clean(salesData[key]);
    const inherited = value && value === previous?.[key];
    const next = key==='completion_date'&&towers.length ? tower?.completionDate : preset?.values?.[key];
    if (!value || inherited) {
      if (inherited&&!preset&&!switching){applied[key]=value;continue;}
      if (next || inherited) salesData[key] = next || '';
      if (next) applied[key] = next;
    } else if (value !== next && (next || switching)) {
      retained.push(label);
    }
  }
  return { salesData, communityAppliedValues: applied, retained };
}

module.exports = {
  FIELDS, MAX_PRESETS, MAX_TOWERS, STARTER_MASTER, keyFor, canonicalCommunity, communityKey, communityValues,
  normalizeCommunityPreset, normalizeSharedCommunity, indexCommunities, applyCommunity
};
