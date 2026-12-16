const { normalizeCaseAddress } = require('./taiwanAddress');

const code = value => String(value || '').normalize('NFKC').toUpperCase().replace(/\s/g, '');
const door = value => normalizeCaseAddress(value).replace(/層/g, '樓');
function floorOf(value) {
  const first = code(value).split('/')[0].replace(/(樓|層|F)$/, '');
  return first ? door(first + '樓') : '';
}

function location(address, floor) {
  const text = door(address);
  const level = floorOf(floor);
  const written = text.match(/號(?:之\d+)?((?:地下)?\d+樓)/)?.[1];
  const full = text.endsWith('號') && level ? text + level : text;
  return { text, full, level: written || level, conflict: Boolean(written && level && written !== level) };
}

// A typed title, community or partial doorplate alone is never an identity.
function surveyTarget(record, properties) {
  const data = record.salesData || {};
  const number = code(data.contract_no);
  const source = location(data.address, data.sale_floor);
  const linked = record.crmPropertyId;
  const missing = { reason: '找不到對應物件，請核對契約編號或完整地址與樓層。' };
  const mismatch = { reason: '契約編號、地址或樓層與物件不符，請核對後再試。' };
  const ambiguous = { reason: '有多筆相符物件，請搜尋指定案件並按「只連結物件」。' };
  if (source.conflict) return mismatch;
  let candidates;
  if (linked) {
    candidates = properties.filter(p => p.id === linked);
  } else if (/^[A-Z0-9-]{5,}$/.test(number) && /\d/.test(number)) {
    candidates = properties.filter(p => code(p.listingNo) === number);
  } else if (!number && /^.{2,4}[縣市].+[區鄉鎮市].+[路街道].*\d+號(?:之\d+)?(?:地下)?\d+樓(?:之\d+|\d+室)?$/.test(source.full)) {
    candidates = properties.filter(p => location(p.address,p.floor).full === source.full);
  } else return missing;
  if (!candidates.length) return missing;
  if (candidates.length !== 1) return ambiguous;
  const property = candidates[0];
  const target = location(property.address, property.floor);
  if (number && number !== code(property.listingNo)) return mismatch;
  if (target.conflict || (target.level && source.level && target.level !== source.level)) return mismatch;
  if (source.text && target.text && source.text !== target.text && source.full !== target.full) return mismatch;
  if (!number && !source.text) return missing;
  return { property };
}
module.exports = { surveyTarget };
