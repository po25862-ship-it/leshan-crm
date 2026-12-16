function chineseNumber(value) {
  const map = { '〇': 0, '零': 0, '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  if (!/[十百]/.test(value)) return [...value].map(c => map[c] ?? c).join('');
  let sum = 0, current = 0;
  for (const c of value) {
    if (c === '十' || c === '百') {
      sum += (current || 1) * (c === '十' ? 10 : 100);
      current = 0;
    } else current = map[c] || 0;
  }
  return String(sum + current);
}

function normalizeCaseAddress(value) {
  return String(value || '').normalize('NFKC').replace(/臺/g, '台').replace(/[\s，,。．.]/g, '')
    .replace(/([零〇一二兩三四五六七八九十百]+)(?=[段巷弄號樓層鄰])/g, chineseNumber)
    .replace(/([市縣][^市縣路街]{1,6}[區鄉鎮市])([^路街道段巷弄號]{1,12}[里村])?(?:[\d]+鄰)?/, '$1');
}

module.exports = { normalizeCaseAddress };
